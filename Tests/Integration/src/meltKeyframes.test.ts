import { afterEach, describe, expect, it, vi } from 'vitest'
import { MATERIALS, MeltSimulation } from '@meltgl/displacement-engine'
import type { SimulationOptions } from '@meltgl/displacement-engine'

/*
 * The snapshot/restore lifecycle lives behind WebGL resource objects, but the
 * keyframe bookkeeping, thinning alignment and configuration invalidation can
 * be exercised with a recording no-op WebGL2 context: shader/draw calls never
 * touch real pixels here, so these tests assert the state invariants that the
 * browser-level replay checks (see the manual WebGL2 harness) rely on.
 */

type AnyRecord = Record<string, any>

const WEBGL_CONSTANTS: Record<string, number> = {
  WebGL2RenderingContext: 1,
  DEPTH_TEST: 0x0b71,
  BLEND: 0x0be2,
  ONE: 1,
  ONE_MINUS_SRC_ALPHA: 0x0303,
  SRC_ALPHA: 0x0302,
  TEXTURE_2D: 0x0de1,
  TEXTURE0: 0x84c0,
  TEXTURE_MIN_FILTER: 0x2801,
  TEXTURE_MAG_FILTER: 0x2800,
  TEXTURE_WRAP_S: 0x2802,
  TEXTURE_WRAP_T: 0x2803,
  LINEAR: 0x2601,
  CLAMP_TO_EDGE: 0x812f,
  RGBA: 0x1908,
  RG: 0x8227,
  RED: 0x1903,
  RGBA8: 0x8058,
  RGBA16F: 0x881a,
  RG16F: 0x822d,
  R16F: 0x822d,
  HALF_FLOAT: 0x140b,
  UNSIGNED_BYTE: 0x1401,
  FLOAT: 0x1406,
  UNSIGNED_SHORT: 0x1403,
  UNSIGNED_INT: 0x1405,
  ARRAY_BUFFER: 0x8892,
  ELEMENT_ARRAY_BUFFER: 0x8893,
  STATIC_DRAW: 0x88e4,
  FRAMEBUFFER: 0x8d40,
  COLOR_ATTACHMENT0: 0x8ce0,
  COLOR_ATTACHMENT1: 0x8ce1,
  COLOR_BUFFER_BIT: 0x4000,
  FRAMEBUFFER_COMPLETE: 0x8cd5,
  VERTEX_SHADER: 0x8b31,
  FRAGMENT_SHADER: 0x8b30,
  COMPILE_STATUS: 0x8b81,
  LINK_STATUS: 0x8b82,
  ACTIVE_UNIFORMS: 0x8b86,
  INT: 0x1404,
  BOOL: 0x8b56,
  FLOAT_VEC2: 0x8b50,
  FLOAT_VEC3: 0x8b51,
  FLOAT_VEC4: 0x8b52,
  FLOAT_MAT3: 0x8b5b,
  FLOAT_MAT4: 0x8b5c,
  MAX_TEXTURE_SIZE: 0x0d33,
}

const createMockGL = (): WebGL2RenderingContext => {
  let handleId = 1
  const handle = (): AnyRecord => ({ __mockHandle: handleId += 1 })
  const noop = (): void => undefined
  const gl: AnyRecord = {
    ...WEBGL_CONSTANTS,
    createShader: handle,
    createProgram: handle,
    createTexture: handle,
    createFramebuffer: handle,
    createBuffer: handle,
    createVertexArray: handle,
    shaderSource: noop,
    compileShader: noop,
    getShaderParameter: () => true,
    getShaderInfoLog: () => 'mock shader log',
    deleteShader: noop,
    attachShader: noop,
    linkProgram: noop,
    getProgramParameter: (_program: unknown, pname: number) =>
      pname === WEBGL_CONSTANTS.ACTIVE_UNIFORMS ? 0 : true,
    getProgramInfoLog: () => 'mock program log',
    deleteProgram: noop,
    bindTexture: noop,
    texParameteri: noop,
    texStorage2D: noop,
    texSubImage2D: noop,
    texImage2D: noop,
    deleteTexture: noop,
    bindFramebuffer: noop,
    framebufferTexture2D: noop,
    checkFramebufferStatus: () => WEBGL_CONSTANTS.FRAMEBUFFER_COMPLETE,
    deleteFramebuffer: noop,
    bindBuffer: noop,
    bufferData: noop,
    deleteBuffer: noop,
    bindVertexArray: noop,
    enableVertexAttribArray: noop,
    vertexAttribPointer: noop,
    deleteVertexArray: noop,
    drawElements: noop,
    drawArrays: noop,
    useProgram: noop,
    activeTexture: noop,
    uniform1i: noop,
    uniform1f: noop,
    uniform2fv: noop,
    uniform3fv: noop,
    uniform4fv: noop,
    uniformMatrix3fv: noop,
    uniformMatrix4fv: noop,
    disable: noop,
    enable: noop,
    blendFunc: noop,
    clearColor: noop,
    clear: noop,
    viewport: noop,
    drawBuffers: noop,
    pixelStorei: noop,
    getExtension: () => ({}),
    getParameter: () => 4096,
    isContextLost: () => false,
  }
  return gl as unknown as WebGL2RenderingContext
}

const createSimulation = (overrides: Partial<SimulationOptions> = {}): MeltSimulation => {
  const sim = new MeltSimulation(createMockGL(), overrides, true)
  sim.resize(64, 64)
  sim.reset()
  return sim
}

const layersOf = (sim: MeltSimulation): AnyRecord[] =>
  (sim as unknown as { layers: AnyRecord[] }).layers

const keySteps = (layer: AnyRecord): number[] =>
  [...(layer.keyframes as Map<number, AnyRecord>).keys()].sort((a, b) => a - b)

describe('MeltSimulation keyframe snapshots', () => {
  const simulations: MeltSimulation[] = []

  afterEach(() => {
    while (simulations.length > 0) simulations.pop()?.dispose()
  })

  const track = (sim: MeltSimulation): MeltSimulation => {
    simulations.push(sim)
    return sim
  }

  it('captures the full per-layer state and keeps identical keys across layers after thinning', () => {
    const sim = track(
      createSimulation({
        layers: [{ material: 'wax' }, { material: 'honey' }],
        snapshotEvery: 1,
        maxKeyframes: 5,
        simulationScale: 0.25,
        substeps: 1,
        viscosityIterations: 2,
        pressureSolver: 'jacobi',
        pressureIterations: 4,
      }),
    )

    for (let step = 0; step < 40; step += 1) sim.step()

    const layers = layersOf(sim)
    expect(layers).toHaveLength(2)
    const steps0 = keySteps(layers[0]!)
    const steps1 = keySteps(layers[1]!)

    // The cap + thinning logic halving spacing (1 -> 2 -> 4 -> 8) leaves the
    // same surviving grid on every layer.
    expect(steps0).toEqual([8, 16, 24, 32, 40])
    expect(steps1).toEqual(steps0)
    expect(sim.keyframeCount).toBe(steps0.length)
    expect((sim as unknown as { keyframeSpacing: number }).keyframeSpacing).toBe(8)

    const simWidth = (sim as unknown as { simWidth: number }).simWidth
    expect(simWidth).toBe(16)
    for (const layer of layers) {
      for (const step of steps0) {
        const keyframe = layer.keyframes.get(step) as AnyRecord
        // Packed field A (velocity/phi/temperature) + reference coordinates.
        expect(keyframe.state.textures).toHaveLength(2)
        expect(keyframe.state.texture(0).width).toBe(simWidth)
        expect(keyframe.state.texture(1).width).toBe(simWidth)
        // Liquid volume integrals.
        expect(keyframe.volume.texture(0).width).toBe(1)
        expect(keyframe.volumeReference.texture(0).width).toBe(1)
      }
      const first = layer.keyframes.get(steps0[0]) as AnyRecord
      const second = layer.keyframes.get(steps0[1]) as AnyRecord
      expect(first.state).not.toBe(second.state)
    }

    // Per-layer keyframe records are distinct GPU resources.
    const kf0 = layers[0]!.keyframes.get(40) as AnyRecord
    const kf1 = layers[1]!.keyframes.get(40) as AnyRecord
    expect(kf0.state).not.toBe(kf1.state)
  })

  it('restores field A/B plus volume scalars and resets pressure on seek-back', () => {
    const sim = track(createSimulation({ snapshotEvery: 12, maxKeyframes: 48 }))
    for (let step = 0; step < 30; step += 1) sim.step()
    expect(keySteps(layersOf(sim)[0]!)).toEqual([12, 24])

    const blitter = (sim as unknown as { blitter: AnyRecord }).blitter
    const copySpy = vi.spyOn(blitter, 'copy')
    const clearSpy = vi.spyOn(sim as unknown as AnyRecord, 'clearTarget')
    copySpy.mockClear()
    clearSpy.mockClear()

    // time 0.3s with stepDuration 1/60 -> target step 18; nearest key is 12.
    const reached = sim.seek(0.3, Number.POSITIVE_INFINITY)
    expect(reached).toBe(true)
    expect(sim.elapsed).toBeCloseTo(18 / 60, 12)

    const layer = layersOf(sim)[0]!
    const keyframe = layer.keyframes.get(12) as AnyRecord

    const copyCalls = copySpy.mock.calls.map(([source, target]) => ({ source, target }))
    const restoreA = copyCalls.filter((call) => call.source === keyframe.state.texture(0))
    const restoreB = copyCalls.filter((call) => call.source === keyframe.state.texture(1))
    expect(restoreA).toHaveLength(1)
    expect(restoreB).toHaveLength(1)
    // The restore copies into the ping-pong's two render targets (the exact
    // write side is swapped afterwards, so compare against both live sides).
    expect([layer.a.read, layer.a.write]).toContain(restoreA[0]!.target)
    expect([layer.b.read, layer.b.write]).toContain(restoreB[0]!.target)
    expect(copyCalls).toContainEqual({ source: keyframe.volume.texture(0), target: layer.volume })
    expect(copyCalls).toContainEqual({
      source: keyframe.volumeReference.texture(0),
      target: layer.volumeReference,
    })

    // Every multigrid pressure ping-pong side is cleared after restore.
    const clearedTargets = clearSpy.mock.calls.map(([target]) => target)
    for (const level of layer.levels as AnyRecord[]) {
      expect(clearedTargets).toContain(level.pressure.read)
      expect(clearedTargets).toContain(level.pressure.write)
    }
  })

  it('falls back to reset and replays from zero when no keyframe is early enough', () => {
    const sim = track(createSimulation({ snapshotEvery: 12, maxKeyframes: 48 }))
    for (let step = 0; step < 30; step += 1) sim.step()
    expect(sim.keyframeCount).toBe(2)

    const resetSpy = vi.spyOn(sim, 'reset')
    // 0.01s -> target step 1, earlier than the first snapshot at step 12.
    const reached = sim.seek(0.01, Number.POSITIVE_INFINITY)
    expect(reached).toBe(true)
    expect(resetSpy).toHaveBeenCalledTimes(1)
    expect(sim.elapsed).toBeCloseTo(1 / 60, 12)
    // reset() dropped the stale history; the single replay step creates no key.
    expect(sim.keyframeCount).toBe(0)
    expect(keySteps(layersOf(sim)[0]!)).toEqual([])
  })

  it('clears all layer snapshots when the material changes and records anew', () => {
    const sim = track(
      createSimulation({
        layers: [{ material: 'wax' }, { material: 'honey' }],
        snapshotEvery: 1,
        maxKeyframes: 48,
      }),
    )
    for (let step = 0; step < 6; step += 1) sim.step()
    expect(layersOf(sim).every((layer) => keySteps(layer).length === 6)).toBe(true)

    sim.configure({ material: 'tar' })

    expect(sim.keyframeCount).toBe(0)
    const layers = layersOf(sim)
    expect(layers.every((layer) => layer.keyframes.size === 0)).toBe(true)
    expect(sim.settings.layers[0]?.material.viscosity).toBe(MATERIALS.tar.viscosity)
    expect(sim.settings.layers[1]?.material.viscosity).toBe(MATERIALS.honey.viscosity)
    expect(layers[0]!.layer.material.viscosity).toBe(MATERIALS.tar.viscosity)

    // Recording restarts from the current step counter using post-config keys.
    for (let step = 0; step < 3; step += 1) sim.step()
    expect(keySteps(layers[0]!)).toEqual([7, 8, 9])
    expect(keySteps(layers[1]!)).toEqual([7, 8, 9])

    // A backward seek inside the new history restores a post-material key.
    const reached = sim.seek(8 / 60, Number.POSITIVE_INFINITY)
    expect(reached).toBe(true)
    expect(sim.elapsed).toBeCloseTo(8 / 60, 12)
    expect(layers[0]!.keyframes.has(8)).toBe(true)
  })

  it('clears snapshots and rebuilds when structural options change', () => {
    const sim = track(createSimulation({ snapshotEvery: 1, maxKeyframes: 48 }))
    for (let step = 0; step < 10; step += 1) sim.step()
    expect(sim.keyframeCount).toBe(10)

    // Layer count change is structural: rebuild layers and reset the clock.
    sim.configure({ layers: [{ material: 'slime' }, { material: 'wax' }] })
    expect(sim.settings.layers).toHaveLength(2)
    expect(sim.keyframeCount).toBe(0)
    expect(sim.elapsed).toBe(0)
    expect(layersOf(sim).every((layer) => layer.keyframes.size === 0)).toBe(true)

    sim.configure({ snapshotEvery: 7 })
    expect(sim.settings.snapshotEvery).toBe(7)
    expect(sim.keyframeCount).toBe(0)
    expect(sim.elapsed).toBe(0)

    sim.configure({ stepDuration: 1 / 30 })
    expect(sim.settings.stepDuration).toBeCloseTo(1 / 30, 12)
    expect(sim.keyframeCount).toBe(0)

    sim.configure({ simulationScale: 0.5 })
    expect(sim.settings.simulationScale).toBe(0.5)
    expect(sim.keyframeCount).toBe(0)
  })

  it('limits catch-up steps per seek budget and reports when caught up', () => {
    const sim = track(createSimulation({ snapshotEvery: 12, maxKeyframes: 48 }))
    // Forward seek from 0 to step 100 with a small per-call budget.
    const first = sim.seek(100 / 60, 5)
    expect(first).toBe(false)
    expect(sim.elapsed).toBeCloseTo(5 / 60, 12)
    // Subsequent calls keep catching up with the same budget.
    let guard = 0
    let reached = false
    while (!reached && guard < 100) {
      reached = sim.seek(100 / 60, 5)
      guard += 1
    }
    expect(reached).toBe(true)
    expect(sim.elapsed).toBeCloseTo(100 / 60, 12)
    // Snapshots were recorded along the forward run at the 12-step grid.
    expect(keySteps(layersOf(sim)[0]!)).toEqual([12, 24, 36, 48, 60, 72, 84, 96])
  })
})
