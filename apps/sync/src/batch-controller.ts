export type PressureSample = {
  cpuCores: number;
  databaseUnitsPerSecond: number;
  eventLoopLagMs: number;
  oldestQueueMs: number;
};
// Once several editors are actively sending visible poses, let them share a
// durable transaction. Only remember recent senders, never document data.
export class PoseBatch {
  private recent: { at: number; source: string }[] = [];
  private serviceMs: number[] = [];
  private target = 0;
  committed(elapsed: number) {
    this.serviceMs.push(elapsed);
    if (this.serviceMs.length > 6) this.serviceMs.shift();
  }
  observe(source: string, now: number) {
    this.recent.push({ at: now, source });
    while (this.recent.length > 8 || now - this.recent[0].at > 1000) this.recent.shift();
  }
  collect(firstEnqueued: number, now: number, conserve = false) {
    const active = this.recent.filter((event) => now - event.at <= 1000);
    const writers = new Set(active.map((event) => event.source)).size;
    if (active.length < 4 || writers < 2) return;
    // The deadline belongs to the first message. Dispatch sooner when all
    // expected senders have arrived or a non-preview edit joins the queue.
    let windowMs = 225;
    const spacing = (active[active.length - 1].at - active[0].at) / (active.length - 1);
    // A third writer can save a transaction under pressure. Only wait
    // longer for stable, alternating writers. Reserve time for service and
    // rendering before the earliest observed return of any of them.
    if (conserve && writers === 3 && this.serviceMs.length === 6 && spacing * 2 > windowMs) {
      const last = new Map<string, number>();
      const repeated = new Set<string>();
      let shortest = Infinity;
      for (const event of active) {
        const prior = last.get(event.source);
        if (prior !== undefined) {
          shortest = Math.min(shortest, event.at - prior);
          repeated.add(event.source);
        }
        last.set(event.source, event.at);
      }
      // Allow up to two frames of arrival jitter, but leave at least four
      // frames plus 1.5x the slowest recent save for delivery and drawing.
      const available = Math.min(365, shortest - 67 - 1.5 * Math.max(...this.serviceMs));
      if (repeated.size === writers && available >= spacing * 2)
        windowMs = Math.min(available, spacing * 2 + 33);
    }
    this.target = writers >= 3 && spacing * 2 <= windowMs ? 3 : 2;
    return Math.max(0, firstEnqueued + windowMs - now);
  }
  full(queued: number) {
    return queued >= this.target;
  }
}
// Hysteresis keeps the ordinary collection window stable. The separate
// multi-writer pose deadline above replaces this window, never adds to it.
export class BatchController {
  windowMs: number;
  private pressured = 0;
  private healthy = 0;
  constructor(
    readonly enabled: boolean,
    fixedMs: number,
    private normalMs = 100,
    readonly lowLatency = false,
    private cpuBudget = 0.08,
  ) {
    if (!Number.isFinite(cpuBudget) || cpuBudget <= 0 || cpuBudget > 16)
      throw new Error('CPU budget must be between zero and sixteen cores');
    if (
      !Number.isInteger(normalMs) ||
      (lowLatency ? normalMs < 0 || normalMs > 33 : normalMs < 75 || normalMs > 125)
    )
      throw new Error('Adaptive normal window must be between 75 and 125 ms');
    this.windowMs = enabled ? normalMs : fixedMs;
  }
  sample(value: PressureSample) {
    if (!this.enabled) return this.windowMs;
    const pressure =
      value.cpuCores > this.cpuBudget ||
      value.databaseUnitsPerSecond > 65 ||
      value.eventLoopLagMs > 50 ||
      value.oldestQueueMs > 500;
    if (pressure) {
      this.healthy = 0;
      if (++this.pressured >= 3) {
        this.windowMs = Math.min(250, Math.max(this.lowLatency ? 50 : 0, this.windowMs + 25));
        this.pressured = 0;
      }
    } else {
      this.pressured = 0;
      if (++this.healthy >= 15) {
        this.windowMs = Math.max(this.normalMs, this.windowMs - 25);
        this.healthy = 0;
      }
    }
    return this.windowMs;
  }
  deadline(
    firstEnqueued: number,
    now = performance.now(),
    hint?: { continuous: boolean; ending: boolean; messages: number },
  ) {
    const window =
      this.enabled && this.lowLatency && this.windowMs <= 33
        ? hint?.ending
          ? 0
          : hint?.continuous
            ? 16
            : (hint?.messages ?? 0) > 1
              ? 10
              : this.normalMs
        : this.windowMs;
    return Math.max(0, firstEnqueued + window - now);
  }
}
