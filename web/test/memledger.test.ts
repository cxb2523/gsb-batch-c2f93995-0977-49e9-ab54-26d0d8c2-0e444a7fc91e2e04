// Headless tests for named GPU byte accounting (no WebGPU needed). The token stands in for a GPUBuffer: anything
// carrying a `size` works, which is exactly what the renderer passes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemLedger, type SizedToken } from '../src/memledger.ts';

function token(size: number): SizedToken { return { size }; }

test('allocation accumulates bytes and the by-name snapshot', () => {
  const L = new MemLedger();
  const hdr = token(256), knots = token(512);
  L.alloc('sec_hdr', hdr);
  L.alloc('sec_knots', knots);
  assert.equal(L.bytes(), 768);
  assert.deepEqual(L.bytesByName(), { sec_hdr: 256, sec_knots: 512 });
  assert.equal(L.isLive(hdr), true);
});

test('same-name allocations accumulate and individual frees subtract', () => {
  const L = new MemLedger();
  const a = token(100), b = token(200);
  L.alloc('sec_sn', a);
  L.alloc('sec_sn', b);
  assert.equal(L.bytes(), 300);
  assert.deepEqual(L.bytesByName(), { sec_sn: 300 });
  L.free(a);
  assert.equal(L.bytes(), 200);
  assert.deepEqual(L.bytesByName(), { sec_sn: 200 });
  L.free(b);
  assert.equal(L.bytes(), 0);
  assert.deepEqual(L.bytesByName(), {});              // name disappears once every buffer is gone
});

test('releasing a still-mapped section removes its buffers from totals and by-name stats', () => {
  // Regression for the resident-budget mis-accounting: release() while the section is still in the gpu/resident
  // maps must make gpuBytes() and the per-name stats stop counting the destroyed buffers.
  const L = new MemLedger();
  const hdr = token(64), knots = token(128), sn = token(256), snq = token(360);
  [hdr, knots, sn, snq].forEach((b, i) => L.alloc(['sec_hdr', 'sec_knots', 'sec_sn', 'sec_snq'][i], b));
  const sectionTotal = 64 + 128 + 256 + 360;
  assert.equal(L.bytes(), sectionTotal);

  const other = token(96);
  L.alloc('sec_hdr', other);                          // another section shares the name prefix
  const before = L.bytes();
  for (const b of [hdr, knots, sn, snq]) L.free(b);   // renderer.release(g)
  assert.equal(L.bytes(), before - sectionTotal);
  assert.equal(L.bytesByName()['sec_hdr'], 96);       // the surviving section's share remains
  assert.equal(L.bytesByName()['sec_knots'], undefined);
  assert.equal(L.bytesByName()['sec_sn'], undefined);
  assert.equal(L.bytesByName()['sec_snq'], undefined);
});

test('a double free never drives a name negative', () => {
  const L = new MemLedger();
  const b = token(128);
  L.alloc('q_data', b);
  L.free(b);
  L.free(b);                                          // e.g. a release path reached twice
  assert.equal(L.bytes(), 0);
  assert.deepEqual(L.bytesByName(), {});
});

test('the same token is counted only once', () => {
  const L = new MemLedger();
  const b = token(64);
  L.alloc('camU', b);
  L.alloc('camU', b);
  assert.equal(L.bytes(), 64);
  L.free(b);
  assert.equal(L.bytes(), 0);
});

test('peak watermark tracks the high-water mark of live bytes, not the allocation total', () => {
  const L = new MemLedger();
  const a = token(1000);
  L.alloc('world', a);
  assert.equal(L.peakWatermark(), 1000);
  const b = token(500);
  L.alloc('splat2d', b);
  assert.equal(L.peakWatermark(), 1500);
  L.free(a);
  assert.equal(L.peakWatermark(), 1500);              // freeing does not lower the peak
  assert.equal(L.bytes(), 500);
  const c = token(400);
  L.alloc('keys', c);
  assert.equal(L.peakWatermark(), 1500);              // 900 live is below the old peak
});

test('freeing and reallocating a name keeps the snapshot consistent', () => {
  const L = new MemLedger();
  const old = token(256);
  L.alloc('q_hdr', old);
  L.free(old);
  const fresh = token(384);
  L.alloc('q_hdr', fresh);
  assert.equal(L.bytes(), 384);
  assert.deepEqual(L.bytesByName(), { q_hdr: 384 });
});
