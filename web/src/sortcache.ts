// Depth-sort reuse policy, kept free of any WebGPU type so it is unit-testable headless.
//
// With sortEvery > 1 the renderer skips the bitonic depth sort on most frames and reuses the previous key/value
// order. Reuse is only correct while everything the sorted depth keys depend on is unchanged:
//   - the GPU source object (a different section/.splq slot owns different geometry buffers),
//   - the splat count,
//   - the camera the depths were projected with (view matrix + intrinsics; the viewport size also feeds screen culling),
//   - the source's data contents (a write version bumped on every upload/pump/uploadQ rewrite).
// In addition, an order may never be reused while a section is still streaming (pending writes) or after its source
// has been released. Any mismatch forces a fresh sort.

/** The subset of the renderer Camera the depth order actually depends on (see PROJECT_WGSL). */
export interface SortCamera {
  view: Float32Array;     // 4x4 world->camera, column-major
  fx: number; fy: number; cx: number; cy: number;
  width: number; height: number;
}

/** A render state that can own a depth order. The real renderer passes its GpuSection/GpuQFrame objects directly,
 *  so cache identity is the GPU source object itself. */
export interface SortSource {
  /** bumped whenever data is (re)written into this source's GPU buffers */
  writeVer: number;
  /** true while section uploads are still in flight (pending queue not drained); absent/false once complete */
  pending?: unknown;
}

export interface SortRequest {
  src: SortSource;
  /** splats participating in the sort (GpuSection reads it from ps.n, GpuQFrame from n) */
  n: number;
  cam: SortCamera;
}

/** Exact camera signature: 16 view-matrix entries followed by fx, fy, cx, cy, width, height. */
export function cameraSignature(cam: SortCamera): number[] {
  const v = cam.view;
  return [
    v[0], v[1], v[2], v[3], v[4], v[5], v[6], v[7], v[8], v[9], v[10], v[11], v[12], v[13], v[14], v[15],
    cam.fx, cam.fy, cam.cx, cam.cy, cam.width, cam.height,
  ];
}

export function sameCamera(a: SortCamera, b: SortCamera): boolean {
  const sa = cameraSignature(a), sb = cameraSignature(b);
  for (let i = 0; i < sa.length; i++) if (sa[i] !== sb[i]) return false;
  return true;
}

export class SortReuseCache {
  sortEvery: number;
  private src: SortSource | null = null;
  private n = -1;
  private writeVer = 0;
  private cam: SortCamera | null = null;
  private age = 0;

  constructor(sortEvery = 1) {
    this.sortEvery = Math.max(1, sortEvery);
  }

  /**
   * Decide whether the pending frame may reuse the last depth order.
   * A fresh sort (false) is required when sortEvery === 1, the frame cadence is due, or any of source / splat count /
   * camera / source write version changed; streaming sources (pending) and the very first request always re-sort.
   */
  decide(req: SortRequest): boolean {
    const { src, n, cam } = req;
    // A section still streaming to the GPU has no finished, stable order to share.
    const canReuse = this.sortEvery > 1 && !src.pending;
    const same = canReuse
      && this.src === src
      && this.n === n
      && this.writeVer === src.writeVer
      && this.cam !== null
      && sameCamera(this.cam, cam);
    if (same && this.age < this.sortEvery - 1) {
      this.age++;
      return true;
    }
    this.src = src;
    this.n = n;
    this.writeVer = src.writeVer;
    this.cam = cam;
    this.age = 0;
    return false;
  }

  /** Drop any cached order for `src` (e.g. its buffers were released). Other sources keep their cache. */
  invalidate(src: SortSource): void {
    if (this.src === src) {
      this.src = null;
      this.cam = null;
      this.n = -1;
      this.age = 0;
    }
  }

  /** Forget every cached order (tests and hard resets). */
  reset(): void {
    this.src = null;
    this.cam = null;
    this.n = -1;
    this.writeVer = 0;
    this.age = 0;
  }

  get cachedSource(): SortSource | null { return this.src; }
}
