// Headless tests for the depth-sort reuse policy (no WebGPU needed).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SortReuseCache, cameraSignature, sameCamera, type SortCamera, type SortSource } from '../src/sortcache.ts';

const IDENTITY = () => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

function cam(over: Partial<SortCamera> = {}): SortCamera {
  return { view: IDENTITY(), fx: 100, fy: 110, cx: 50, cy: 60, width: 200, height: 120, ...over };
}

function src(writeVer = 1, pending: unknown = null): SortSource {
  return { writeVer, pending };
}

test('sortEvery=1 sorts every frame even when nothing changes', () => {
  const cache = new SortReuseCache(1);
  const g = src();
  const c = cam();
  for (let i = 0; i < 5; i++) assert.equal(cache.decide({ src: g, n: 100, cam: c }), false);
});

test('sortEvery=2 alternates sort / reuse on an unchanged render state', () => {
  const cache = new SortReuseCache(2);
  const g = src();
  const c = cam();
  assert.equal(cache.decide({ src: g, n: 100, cam: c }), false);   // first frame always sorts
  assert.equal(cache.decide({ src: g, n: 100, cam: c }), true);    // reuse
  assert.equal(cache.decide({ src: g, n: 100, cam: c }), false);   // cadence due: sort again
  assert.equal(cache.decide({ src: g, n: 100, cam: c }), true);
});

test('sortEvery=3 reuses exactly two frames between sorts', () => {
  const cache = new SortReuseCache(3);
  const g = src();
  const c = cam();
  const seq = Array.from({ length: 7 }, () => cache.decide({ src: g, n: 10, cam: c }));
  assert.deepEqual(seq, [false, true, true, false, true, true, false]);
});

test('switching the GPU source object forces a re-sort', () => {
  const cache = new SortReuseCache(2);
  const a = src(), b = src();
  const c = cam();
  assert.equal(cache.decide({ src: a, n: 100, cam: c }), false);
  assert.equal(cache.decide({ src: a, n: 100, cam: c }), true);
  assert.equal(cache.decide({ src: b, n: 100, cam: c }), false);   // different source, same n/cam
  assert.equal(cache.decide({ src: b, n: 100, cam: c }), true);
  assert.equal(cache.decide({ src: a, n: 100, cam: c }), false);   // back to a: its stale order is not current
});

test('a changed splat count forces a re-sort', () => {
  const cache = new SortReuseCache(2);
  const g = src();
  const c = cam();
  assert.equal(cache.decide({ src: g, n: 100, cam: c }), false);
  assert.equal(cache.decide({ src: g, n: 101, cam: c }), false);
  assert.equal(cache.decide({ src: g, n: 101, cam: c }), true);    // now stable again
});

test('a bumped write version (data rewritten) forces a re-sort', () => {
  const cache = new SortReuseCache(2);
  const g = src(1);
  const c = cam();
  assert.equal(cache.decide({ src: g, n: 100, cam: c }), false);
  g.writeVer = 2;                                                  // loop wrap / re-upload of the same section
  assert.equal(cache.decide({ src: g, n: 100, cam: c }), false);
  assert.equal(cache.decide({ src: g, n: 100, cam: c }), true);
});

test('any camera change (view or intrinsics or size) forces a re-sort', () => {
  const cache = new SortReuseCache(2);
  const g = src();
  const c = cam();
  assert.equal(cache.decide({ src: g, n: 100, cam: c }), false);

  const moved = cam();
  moved.view[14] = 0.25;                                           // translation column of the view matrix
  assert.equal(cache.decide({ src: g, n: 100, cam: moved }), false);
  assert.equal(cache.decide({ src: g, n: 100, cam: cam({ fx: 101 }) }), false);
  assert.equal(cache.decide({ src: g, n: 100, cam: cam({ fy: 99 }) }), false);
  assert.equal(cache.decide({ src: g, n: 100, cam: cam({ cx: 51 }) }), false);
  assert.equal(cache.decide({ src: g, n: 100, cam: cam({ cy: 49 }) }), false);
  assert.equal(cache.decide({ src: g, n: 100, cam: cam({ width: 199 }) }), false);
  assert.equal(cache.decide({ src: g, n: 100, cam: cam({ height: 121 }) }), false);

  assert.equal(cache.decide({ src: g, n: 100, cam: cam() }), false); // settled back; cadence restarts
  assert.equal(cache.decide({ src: g, n: 100, cam: cam() }), true);  // equal-valued new object still matches
});

test('streaming sources (pending) are never reused until the upload drains', () => {
  const cache = new SortReuseCache(2);
  const g = src(1, []);                                            // pending queue present
  const c = cam();
  assert.equal(cache.decide({ src: g, n: 100, cam: c }), false);
  assert.equal(cache.decide({ src: g, n: 100, cam: c }), false);  // still streaming: no reuse
  g.pending = null;
  g.writeVer = 2;                                                  // pump() bumps the version when it drains
  assert.equal(cache.decide({ src: g, n: 100, cam: c }), false);
  assert.equal(cache.decide({ src: g, n: 100, cam: c }), true);   // fully resident: reuse is allowed again

  // pending reappearing on an otherwise identical, already-sorted source blocks reuse immediately
  g.pending = [];
  assert.equal(cache.decide({ src: g, n: 100, cam: c }), false);
});

test('frameEyes: one decision per immersive frame against the first eye; reuse preserves the sortEvery cadence', () => {
  // frameEyes consults the cache exactly once per immersive frame (against eye 0). When the head is stationary the
  // normal cadence applies, so stereo keeps the Quest sort savings; the second eye reuses the order via renderer
  // order flag 2 and never touches the cache.
  const cache = new SortReuseCache(2);
  const g = src();
  const left = cam();
  assert.equal(cache.decide({ src: g, n: 100, cam: left }), false);   // frame 1: eye 0 sorts (order 1), eye 1 reuses
  assert.equal(cache.decide({ src: g, n: 100, cam: left }), true);    // frame 2: stationary head -> reuse both eyes
  assert.equal(cache.decide({ src: g, n: 100, cam: left }), false);   // cadence due: fresh shared sort again

  // the head turns: the first eye's camera changes and the shared order is rebuilt immediately, mid-cadence
  const turned = cam();
  turned.view[14] = 0.4;
  assert.equal(cache.decide({ src: g, n: 100, cam: turned }), false);
});

test('invalidate() after release blocks reuse of that source only', () => {
  const cache = new SortReuseCache(3);
  const a = src(), b = src();
  const c = cam();
  cache.decide({ src: a, n: 10, cam: c });
  cache.decide({ src: b, n: 20, cam: c });
  assert.equal(cache.decide({ src: b, n: 20, cam: c }), true);
  cache.invalidate(a);                                             // a's buffers were released (not the cached one)
  assert.equal(cache.cachedSource, b);                             // b's cache survives
  assert.equal(cache.decide({ src: b, n: 20, cam: c }), true);    // b still has reuse budget left
  cache.invalidate(b);
  assert.equal(cache.cachedSource, null);
  assert.equal(cache.decide({ src: b, n: 20, cam: c }), false);   // nothing reusable after b's release
});

test('reset() clears every cached state', () => {
  const cache = new SortReuseCache(2);
  const g = src();
  const c = cam();
  cache.decide({ src: g, n: 5, cam: c });
  cache.reset();
  assert.equal(cache.cachedSource, null);
  assert.equal(cache.decide({ src: g, n: 5, cam: c }), false);
});

test('camera signature and equality cover all 16 view entries plus intrinsics and size', () => {
  const c = cam();
  assert.equal(cameraSignature(c).length, 22);
  assert.equal(sameCamera(cam(), cam()), true);
  for (let k = 0; k < 16; k++) {
    const v = cam();
    v.view[k] += 1;
    assert.equal(sameCamera(cam(), v), false, `view[${k}] must participate`);
  }
  assert.equal(sameCamera(cam(), cam({ fx: 1 })), false);
  assert.equal(sameCamera(cam(), cam({ fy: 1 })), false);
  assert.equal(sameCamera(cam(), cam({ cx: 1 })), false);
  assert.equal(sameCamera(cam(), cam({ cy: 1 })), false);
  assert.equal(sameCamera(cam(), cam({ width: 1 })), false);
  assert.equal(sameCamera(cam(), cam({ height: 1 })), false);
});
