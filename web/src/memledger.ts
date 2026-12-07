// Named byte accounting for GPU buffer allocations, without any WebGPU dependency so it is unit-testable headless.
//
// The renderer keeps one entry per allocation name (e.g. 'sec_hdr'). Allocations of the same name accumulate; frees
// subtract. Each token is tracked individually so a double free cannot drive an entry negative and names whose
// buffers are all gone disappear from the by-name map instead of lingering as stale zero entries.

export interface SizedToken {
  size: number;
}

export class MemLedger {
  private byName = new Map<string, number>();
  private live = new WeakMap<SizedToken, { name: string; size: number }>();
  private total = 0;
  private peak = 0;

  /** Account a new allocation. Returns its size for chaining. */
  alloc(name: string, token: SizedToken): number {
    if (this.live.has(token)) return token.size;            // already counted: never double-count
    this.live.set(token, { name, size: token.size });
    this.byName.set(name, (this.byName.get(name) ?? 0) + token.size);
    this.total += token.size;
    this.peak = Math.max(this.peak, this.total);
    return token.size;
  }

  /** Remove one allocation; safe to call repeatedly (the token is only charged once). */
  free(token: SizedToken): number {
    const rec = this.live.get(token);
    if (!rec) return 0;
    this.live.delete(token);
    const left = (this.byName.get(rec.name) ?? 0) - rec.size;
    if (left <= 0) this.byName.delete(rec.name);
    else this.byName.set(rec.name, left);
    this.total -= rec.size;
    return rec.size;
  }

  /** Bytes still live across every tracked buffer. */
  bytes(): number { return this.total; }

  /** High-water mark of live buffer bytes seen so far. */
  peakWatermark(): number { return this.peak; }

  /** Snapshot of live bytes keyed by allocation name; freed names are absent. */
  bytesByName(): Record<string, number> { return Object.fromEntries(this.byName); }

  /** Test/diagnostic hook. */
  isLive(token: SizedToken): boolean { return this.live.has(token); }
}
