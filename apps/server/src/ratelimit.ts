/**
 * Fixed-window counter, in memory. Enough for one server process.
 * Memory and CPU stay bounded under floods: expired entries are swept at most once per window,
 * and past `maxKeys` the oldest entries are evicted.
 */
export class RateLimiter {
  private readonly hits = new Map<string, { count: number; resetAt: number }>();
  private lastSweep = 0;

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly now: () => number = Date.now,
    private readonly maxKeys = 50_000,
  ) {}

  /** Records a hit; returns false when the key is over its limit for this window. */
  hit(key: string): boolean {
    return this.attempt(key) === "allowed";
  }

  /**
   * Records a hit and says how it went. "refused_first" marks the first refusal in a key's
   * window, so a refusal can be audited once per window: a flood of refused requests must not
   * become a flood of audit rows.
   */
  attempt(key: string): "allowed" | "refused_first" | "refused" {
    const t = this.now();
    if (t - this.lastSweep >= this.windowMs) {
      for (const [k, v] of this.hits) if (v.resetAt <= t) this.hits.delete(k);
      this.lastSweep = t;
    }
    const entry = this.hits.get(key);
    if (!entry || entry.resetAt <= t) {
      this.hits.delete(key);
      while (this.hits.size >= this.maxKeys) {
        const oldest = this.hits.keys().next().value;
        if (oldest === undefined) break;
        this.hits.delete(oldest);
      }
      this.hits.set(key, { count: 1, resetAt: t + this.windowMs });
      return this.limit >= 1 ? "allowed" : "refused_first";
    }
    entry.count++;
    if (entry.count <= this.limit) return "allowed";
    return entry.count === this.limit + 1 ? "refused_first" : "refused";
  }

  get size(): number {
    return this.hits.size;
  }
}

/**
 * A budget of units (bytes read, say) for each key in a fixed window, in memory. Unlike a
 * RateLimiter it is asked before the cost is known and charged afterwards: `check` says
 * whether the key may go on, which it may until what it has spent is over the limit, and
 * `spend` records what the work turned out to cost. So a key overshoots by one piece of work
 * at most. "refused_first" marks the first refusal in a key's window, as RateLimiter does.
 * Bounded like it: expired entries are swept once a window, and past `maxKeys` the oldest go.
 */
export class Budget {
  private readonly spent = new Map<
    string,
    { units: number; held: number; resetAt: number; refused: boolean }
  >();
  private lastSweep = 0;

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly now: () => number = Date.now,
    private readonly maxKeys = 50_000,
  ) {}

  private entry(key: string): { units: number; held: number; resetAt: number; refused: boolean } {
    const t = this.now();
    if (t - this.lastSweep >= this.windowMs) {
      for (const [k, v] of this.spent) if (v.resetAt <= t) this.spent.delete(k);
      this.lastSweep = t;
    }
    const found = this.spent.get(key);
    if (found && found.resetAt > t) return found;
    this.spent.delete(key);
    while (this.spent.size >= this.maxKeys) {
      const oldest = this.spent.keys().next().value;
      if (oldest === undefined) break;
      this.spent.delete(oldest);
    }
    const fresh = { units: 0, held: 0, resetAt: t + this.windowMs, refused: false };
    this.spent.set(key, fresh);
    return fresh;
  }

  check(key: string): "allowed" | "refused_first" | "refused" {
    const entry = this.entry(key);
    if (entry.units <= this.limit) return "allowed";
    if (entry.refused) return "refused";
    entry.refused = true;
    return "refused_first";
  }

  spend(key: string, units: number): void {
    this.entry(key).units += Math.max(0, units);
  }

  /**
   * Hold `units` for work that is about to start, where the work's cost is known only once it
   * is done and the limit must never be passed: the most it could cost is held, and the work
   * is let through only if what is spent, what is held for other work on its way and this
   * stay within the limit. `release` gives back what was held, whatever became of the work
   * (what it did cost is recorded by `spend`). So the limit holds for one piece of work and
   * for ten at once; the price is that the last piece before the limit may be refused
   * although it would have fitted.
   */
  reserve(key: string, units: number): "allowed" | "refused_first" | "refused" {
    const entry = this.entry(key);
    if (entry.units + entry.held + units <= this.limit) {
      entry.held += units;
      return "allowed";
    }
    if (entry.refused) return "refused";
    entry.refused = true;
    return "refused_first";
  }

  release(key: string, units: number): void {
    const entry = this.entry(key);
    entry.held = Math.max(0, entry.held - units);
  }

  /** What is held for this key's work on its way. */
  held(key: string): number {
    return this.entry(key).held;
  }

  /** What this key has spent in its window. */
  spentBy(key: string): number {
    return this.entry(key).units;
  }
}
