import test from 'node:test'
import assert from 'node:assert/strict'
import { nii2volume, writeVolume } from '@niivue/niivue'
import {
  buildCatLiteRgbaComposite,
  buildTissueNativeHeaderOverrides,
  createPveOverlayCache,
  decodeTissueVolumeToFloat32,
} from '../../src/pve-overlay.js'
import { parseUncompressedNifti1 } from '../../src/io.js'

// 2x2x2 voxel tissue maps with distinct dominance patterns:
//   v0: GM only · v1: WM only · v2: GM+WM mix · v3: CSF only
//   v4/v5: background · v6: WM+CSF mix (no GM) · v7: GM max
const GM = new Uint8Array([200, 0, 100, 0, 0, 0, 0, 255])
const WM = new Uint8Array([0, 180, 100, 0, 0, 0, 90, 0])
const CSF = new Uint8Array([0, 0, 0, 220, 0, 0, 90, 0])
const MAPS = [GM, WM, CSF]

const RAS_LAYOUT_2X2X2 = {
  dimsRAS: [3, 2, 2, 2],
  img2RASstart: [1, 0, 0],
  img2RASstep: [-1, 2, 4],
}

const voxel = (rgba, i) => Array.from(rgba.subarray(i * 4, i * 4 + 4))

/**
 * Invariant: the cache's rgba, activeAlphaOffsets and activeBaseAlpha must
 * describe the same composite generation — every offset lands on an alpha byte
 * of the current buffer and reproduces its value from the base-alpha table.
 */
function assertCacheGenerationConsistent(cache) {
  const { rgba, activeAlphaOffsets, activeBaseAlpha } = cache
  assert.ok(rgba instanceof Uint8Array, 'cache must hold an rgba buffer')
  assert.equal(activeAlphaOffsets.length, activeBaseAlpha.length)
  const opScale = Math.round(cache.opacity * 256)
  for (let k = 0; k < activeAlphaOffsets.length; k++) {
    const off = activeAlphaOffsets[k]
    assert.equal(off % 4, 3, 'offset table must only address alpha bytes')
    assert.ok(off >= 0 && off < rgba.length, 'offset must stay inside the current buffer')
    assert.equal(
      rgba[off],
      (activeBaseAlpha[k] * opScale + 128) >> 8,
      `alpha at offset ${off} must match base-alpha table entry ${k}`,
    )
  }
}

test('PVE cache compositing: tints, alpha, background, and offset-table invariants', () => {
  const cache = createPveOverlayCache()
  const comp = cache.compose({ maps: MAPS, opacity: 1 })

  assert.equal(comp.rgba.length, 32)
  assert.equal(cache.generation, 1)
  assert.equal(cache.isRasOrdered, false)
  assert.equal(cache.rasLayout, null)

  // Single-tissue voxels normalize to the tint scaled by the probability ramp;
  // only p = 1 (v7) reaches the exact tint
  assert.deepEqual(voxel(comp.rgba, 7).slice(0, 3), [255, 64, 64], 'p=1 GM voxel keeps exact GM tint')
  const [r0, g0, b0] = voxel(comp.rgba, 0)
  assert.ok(r0 > 200 && r0 < 255 && g0 < 70 && b0 < 70, 'GM-dominant voxel stays reddish')
  const [r3, g3, b3] = voxel(comp.rgba, 3)
  assert.ok(b3 > 200 && g3 > 90 && g3 < 140 && r3 < 80, 'CSF-dominant voxel stays bluish')
  assert.ok(comp.rgba[3] > 150 && comp.rgba[3] <= 255, 'GM alpha reflects probability weight')

  // Background voxels stay fully transparent and out of the offset table
  assert.deepEqual(voxel(comp.rgba, 4), [0, 0, 0, 0])
  assert.deepEqual(voxel(comp.rgba, 5), [0, 0, 0, 0])
  assert.equal(comp.activeAlphaOffsets.length, 6, 'six active voxels (v0,v1,v2,v3,v6,v7)')

  assertCacheGenerationConsistent(cache)
})

test('PVE cache compositing in RAS layout matches manually reordered native composite', () => {
  const cache = createPveOverlayCache()
  const native = buildCatLiteRgbaComposite(MAPS, null, null, 0.8, null)
  const ras = cache.compose({ maps: MAPS, opacity: 0.8, rasLayout: RAS_LAYOUT_2X2X2 })

  assert.equal(ras.isRasOrdered, true)
  assert.equal(cache.isRasOrdered, true)
  assert.deepEqual(cache.rasLayout, RAS_LAYOUT_2X2X2)

  // srcIdx = 1 - rx + 2*ry + 4*rz for the x-flipped layout
  for (let rz = 0; rz < 2; rz++) {
    for (let ry = 0; ry < 2; ry++) {
      for (let rx = 0; rx < 2; rx++) {
        const dst = rx + 2 * ry + 4 * rz
        const src = 1 - rx + 2 * ry + 4 * rz
        assert.deepEqual(
          voxel(ras.rgba, dst),
          voxel(native.rgba, src),
          `RAS voxel (${rx},${ry},${rz}) must come from native index ${src}`,
        )
      }
    }
  }
  assertCacheGenerationConsistent(cache)
})

test('PVE opacity drags are alpha-only and byte-identical to a fresh re-composite', () => {
  const cache = createPveOverlayCache()
  cache.compose({ maps: MAPS, opacity: 1 })
  const rgbSnapshot = Array.from({ length: 8 }, (_, i) => voxel(cache.rgba, i).slice(0, 3))

  for (const opacity of [0.73, 0.21, 1, 0.5, 0]) {
    assert.equal(cache.setOpacity(opacity), true)
    const fresh = buildCatLiteRgbaComposite(MAPS, null, null, opacity, null)
    assert.deepEqual(
      cache.rgba,
      fresh.rgba,
      `incremental update at opacity ${opacity} must equal a full re-composite`,
    )
    for (let i = 0; i < 8; i++) {
      assert.deepEqual(
        voxel(cache.rgba, i).slice(0, 3),
        rgbSnapshot[i],
        `opacity ${opacity} must not touch RGB of voxel ${i}`,
      )
    }
    assertCacheGenerationConsistent(cache)
  }
})

test('PVE tissue isolation keeps only the selected tissue and un-isolation fully restores', () => {
  const cache = createPveOverlayCache()
  const full = cache.compose({ maps: MAPS, opacity: 1 })
  const fullBytes = Uint8Array.from(full.rgba)

  // Isolate GM (index 0): WM-only, CSF-only and WM+CSF voxels must vanish
  const isoGm = cache.compose({ isolatedIndex: 0 })
  assert.deepEqual(voxel(isoGm.rgba, 1), [0, 0, 0, 0], 'WM-only voxel hidden under GM isolation')
  assert.deepEqual(voxel(isoGm.rgba, 3), [0, 0, 0, 0], 'CSF-only voxel hidden under GM isolation')
  assert.deepEqual(voxel(isoGm.rgba, 6), [0, 0, 0, 0], 'WM+CSF voxel hidden under GM isolation')
  // GM-only voxels are untouched; the GM+WM mix renders exactly as if WM/CSF
  // maps were zeroed (pure ramped GM tint, no WM brightening)
  assert.deepEqual(voxel(isoGm.rgba, 0), voxel(fullBytes, 0))
  assert.deepEqual(voxel(isoGm.rgba, 7), voxel(fullBytes, 7))
  const zeros = new Uint8Array(8)
  const gmOnly = buildCatLiteRgbaComposite([GM, zeros, zeros], null, null, 1)
  assert.deepEqual(voxel(isoGm.rgba, 2), voxel(gmOnly.rgba, 2), 'mix voxel renders as GM-only')
  assert.ok(
    fullBytes[2 * 4 + 1] > voxel(isoGm.rgba, 2)[1],
    'non-isolated mix voxel must be brightened by the WM contribution',
  )
  assert.equal(isoGm.activeAlphaOffsets.length, 3, 'only GM-supporting voxels stay active')
  assertCacheGenerationConsistent(cache)

  // Isolating WM or CSF must hide GM-only voxels
  for (const [idx, hiddenVoxel] of [[1, 0], [2, 0]]) {
    const iso = cache.compose({ isolatedIndex: idx })
    assert.deepEqual(voxel(iso.rgba, hiddenVoxel), [0, 0, 0, 0])
    assertCacheGenerationConsistent(cache)
  }

  // Un-isolate: the composite must be restored byte-for-byte
  const restored = cache.compose({ isolatedIndex: null })
  assert.deepEqual(restored.rgba, fullBytes, 'un-isolation must fully restore the composite')
  assertCacheGenerationConsistent(cache)
})

test('PVE cache lifecycle: re-compose never lets stale tables touch the new buffer', () => {
  const cache = createPveOverlayCache()
  cache.compose({ maps: MAPS, opacity: 1 })
  const oldRgba = cache.rgba
  const oldOffsets = cache.activeAlphaOffsets
  const oldSnapshot = Uint8Array.from(oldRgba)

  // Any input change (here: isolation + opacity) swaps the whole generation
  cache.compose({ isolatedIndex: 2, opacity: 0.5 })
  assert.equal(cache.generation, 2)
  assert.notEqual(cache.rgba, oldRgba, 're-composite must allocate a fresh buffer')
  assert.notEqual(cache.activeAlphaOffsets, oldOffsets, 're-composite must replace the offset table')

  // Slider drags afterwards only write into the NEW buffer; the retired one is untouched
  cache.setOpacity(0.9)
  assert.deepEqual(oldRgba, oldSnapshot, 'detached RGBA array must never be written again')
  const fresh = buildCatLiteRgbaComposite(MAPS, null, 2, 0.9, null)
  assert.deepEqual(cache.rgba, fresh.rgba)
  assertCacheGenerationConsistent(cache)

  // Model tissue-config change invalidates the previous generation too
  cache.compose({
    modelEntry: {
      probabilityTissues: [
        { name: 'gm', tint: [0, 255, 0] },
        { name: 'wm', tint: [0, 0, 255] },
        { name: 'csf', tint: [255, 0, 0] },
      ],
    },
    isolatedIndex: null,
    opacity: 1,
  })
  assert.deepEqual(voxel(cache.rgba, 7).slice(0, 3), [0, 255, 0], 'new GM tint applies at p=1')
  assert.deepEqual(cache.tissues[0].tint, [0, 255, 0])
  assertCacheGenerationConsistent(cache)

  // RAS-layout change re-orients the same generation
  cache.compose({ rasLayout: RAS_LAYOUT_2X2X2 })
  assert.equal(cache.isRasOrdered, true)
  assertCacheGenerationConsistent(cache)
})

test('PVE cache release drops buffer references and blocks further writes', () => {
  const cache = createPveOverlayCache()
  cache.compose({ maps: MAPS, opacity: 1 })
  const retiredRgba = cache.rgba
  const retiredSnapshot = Uint8Array.from(retiredRgba)

  cache.release()
  assert.equal(cache.released, true)
  assert.equal(cache.rgba, null)
  assert.equal(cache.activeAlphaOffsets, null)
  assert.equal(cache.activeBaseAlpha, null)
  assert.equal(cache.buildExportHdrOverrides({}), null)

  // A queued slider callback after viewer switch / volume reload is a safe no-op
  assert.equal(cache.setOpacity(0.4), false)
  assert.deepEqual(retiredRgba, retiredSnapshot, 'released buffer must not be written')

  // Composing without fresh inputs is an explicit error, not a silent stale reuse
  assert.throws(() => cache.compose(), /requires tissue maps/)

  // A new generation (new volume / new model run) starts cleanly
  cache.compose({ maps: MAPS, opacity: 1 })
  assert.equal(cache.released, false)
  assert.ok(cache.rgba !== retiredRgba)
  assertCacheGenerationConsistent(cache)
})

test('PVE overlay export header matches the current display buffer (native & RAS order)', async () => {
  const baseHdr = {
    littleEndian: true,
    dim_info: 0,
    dims: [3, 4, 5, 6, 1, 1, 1, 1],
    intent_p1: 0,
    intent_p2: 0,
    intent_p3: 0,
    intent_code: 0,
    datatypeCode: 2,
    numBitsPerVoxel: 8,
    slice_start: 0,
    pixDims: [-1, 1.5, 2.0, 3.0, 0, 0, 0, 0],
    vox_offset: 352,
    scl_slope: 1,
    scl_inter: 0,
    slice_end: 0,
    slice_code: 0,
    xyzt_units: 10,
    cal_max: 255,
    cal_min: 0,
    slice_duration: 0,
    toffset: 0,
    description: '',
    aux_file: '',
    qform_code: 1,
    sform_code: 1,
    quatern_b: 0,
    quatern_c: 0,
    quatern_d: 0,
    qoffset_x: 10,
    qoffset_y: -20,
    qoffset_z: 30,
    affine: [
      [-1.5, 0.1, 0, 10],
      [0, 0, 3.0, -20],
      [0.2, -2.0, 0, 30],
      [0, 0, 0, 1],
    ],
  }
  const base = nii2volume(baseHdr, new Uint8Array(4 * 5 * 6), 'aniso_oblique.nii')
  const n = 4 * 5 * 6
  const maps = [
    Uint8Array.from({ length: n }, (_, i) => (i * 7) % 256),
    Uint8Array.from({ length: n }, (_, i) => (i * 5) % 256),
    Uint8Array.from({ length: n }, (_, i) => (i * 3) % 256),
  ]

  // --- Native (non-RAS) buffer: no geometry overrides, DT_RGBA32 + unit scale ---
  const nativeCache = createPveOverlayCache()
  nativeCache.compose({ maps, opacity: 0.8 })
  const nativeOverrides = nativeCache.buildExportHdrOverrides(base)
  assert.equal(nativeOverrides.datatypeCode, 2304)
  assert.equal(nativeOverrides.numBitsPerVoxel, 32)
  assert.equal(nativeOverrides.scl_slope, 1)
  assert.equal(nativeOverrides.scl_inter, 0)
  assert.equal('dims' in nativeOverrides, false, 'native-order export keeps base dims')
  assert.equal('affine' in nativeOverrides, false, 'native-order export keeps base affine')

  // --- RAS-reordered buffer: header must follow with RAS dims + matRAS affine ---
  const rasLayout = {
    dimsRAS: [...base.dimsRAS],
    img2RASstart: [...base.img2RASstart],
    img2RASstep: [...base.img2RASstep],
  }
  const rasCache = createPveOverlayCache()
  rasCache.compose({ maps, opacity: 0.8, rasLayout })
  assert.equal(rasCache.isRasOrdered, true)
  const rasOverrides = rasCache.buildExportHdrOverrides(base)
  assert.deepEqual(rasOverrides.dims, [3, base.dimsRAS[1], base.dimsRAS[2], base.dimsRAS[3], 1, 1, 1, 1])
  assert.deepEqual(rasOverrides.affine.flat(), Array.from(base.matRAS))
  assert.equal(rasOverrides.qform_code, 0)
  assert.ok(rasOverrides.sform_code >= 1)

  // Round-trip the RAS export through a real NIfTI-1 serialization
  const serializedHdr = { ...base.hdr, ...rasOverrides }
  const buf = await writeVolume('pve_overlay.nii', serializedHdr, rasCache.rgba.buffer)
  const dv = new DataView(buf)
  assert.equal(dv.getInt16(70, true), 2304, 'exported datatype must be DT_RGBA32')
  assert.equal(dv.getInt16(72, true), 32, 'exported bitpix must be 32')
  assert.equal(dv.getFloat32(112, true), 1, 'exported scl_slope must be 1')
  assert.equal(dv.getFloat32(116, true), 0, 'exported scl_inter must be 0')
  assert.deepEqual(
    [dv.getInt16(42, true), dv.getInt16(44, true), dv.getInt16(46, true)],
    [base.dimsRAS[1], base.dimsRAS[2], base.dimsRAS[3]],
    'exported dims must be the RAS dims',
  )
  const writtenSform = Array.from({ length: 12 }, (_, i) => dv.getFloat32(280 + 4 * i, true))
  for (let i = 0; i < 12; i++) {
    assert.ok(Math.abs(writtenSform[i] - base.matRAS[i]) < 1e-4, `sform[${i}] must match matRAS`)
  }
  assert.equal(dv.getInt16(252, true), 0, 'qform must be cleared on RAS export')
  assert.ok(dv.getInt16(254, true) >= 1, 'sform_code must be positive on RAS export')
  assert.deepEqual(
    new Uint8Array(buf, 352, n * 4),
    rasCache.rgba,
    'exported pixels must be the exact current display buffer',
  )
})

test('PVE tissue-map export headers match map storage and survive a NIfTI round-trip', async () => {
  const n = 8
  const u8Map = Uint8Array.from({ length: n }, (_, i) => [0, 8, 64, 128, 200, 255, 7, 90][i])
  const f32Map = decodeTissueVolumeToFloat32({
    hdr: { scl_slope: 1 / 255, scl_inter: 0 },
    img: u8Map,
  })

  const templateHdr = {
    littleEndian: true,
    dim_info: 0,
    dims: [3, 2, 2, 2, 1, 1, 1, 1],
    intent_p1: 0,
    intent_p2: 0,
    intent_p3: 0,
    intent_code: 0,
    datatypeCode: 2,
    numBitsPerVoxel: 8,
    slice_start: 0,
    pixDims: [1, 1, 1, 1, 0, 0, 0, 0],
    vox_offset: 352,
    scl_slope: 1,
    scl_inter: 0,
    slice_end: 0,
    slice_code: 0,
    xyzt_units: 10,
    cal_max: 0,
    cal_min: 0,
    slice_duration: 0,
    toffset: 0,
    description: '',
    aux_file: '',
    qform_code: 0,
    sform_code: 1,
    quatern_b: 0,
    quatern_c: 0,
    quatern_d: 0,
    qoffset_x: 0,
    qoffset_y: 0,
    qoffset_z: 0,
    affine: [
      [1, 0, 0, 0],
      [0, 1, 0, 0],
      [0, 0, 1, 0],
      [0, 0, 0, 1],
    ],
  }

  // Zero-copy Uint8 maps export as DT_UINT8 with scl_slope = 1/255
  const u8Hdr = { ...templateHdr, ...buildTissueNativeHeaderOverrides(u8Map) }
  const u8Buf = await writeVolume('gm_native.nii', u8Hdr, u8Map.buffer)
  const u8Parsed = parseUncompressedNifti1(u8Buf)
  assert.equal(u8Parsed.hdr.datatypeCode, 2)
  assert.equal(u8Parsed.hdr.numBitsPerVoxel, 8)
  assert.ok(Math.abs(u8Parsed.hdr.scl_slope - 1 / 255) < 1e-6)
  assert.deepEqual(u8Parsed.img, u8Map, 'uint8 export must round-trip the exact bytes')

  // Float32 maps export as DT_FLOAT32 with unit scaling
  const f32Hdr = { ...templateHdr, ...buildTissueNativeHeaderOverrides(f32Map) }
  const f32Buf = await writeVolume('gm_native_f32.nii', f32Hdr, f32Map.buffer)
  const f32Parsed = parseUncompressedNifti1(f32Buf)
  assert.equal(f32Parsed.hdr.datatypeCode, 16)
  assert.equal(f32Parsed.hdr.numBitsPerVoxel, 32)
  assert.equal(f32Parsed.hdr.scl_slope, 1)
  for (let i = 0; i < n; i++) {
    assert.ok(Math.abs(f32Parsed.img[i] - f32Map[i]) < 1e-6, `float export mismatch at ${i}`)
  }
})
