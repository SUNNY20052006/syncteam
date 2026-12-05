export type PressureSample = {
  cpuCores: number;
  databaseUnitsPerSecond: number;
  eventLoopLagMs: number;
  oldestQueueMs: number;
};
// Hysteresis keeps a short healthy window stable. Queue age never extends a
// first-message deadline beyond the fixed 250ms collection ceiling.
export class BatchController {
  windowMs: number;
  private pressured = 0;
  private healthy = 0;
  constructor(
    readonly enabled: boolean,
    fixedMs: number,
    private normalMs = 100,
  ) {
    if (!Number.isInteger(normalMs) || normalMs < 75 || normalMs > 125)
      throw new Error('Adaptive normal window must be between 75 and 125 ms');
    this.windowMs = enabled ? normalMs : fixedMs;
  }
  sample(value: PressureSample) {
    if (!this.enabled) return this.windowMs;
    const pressure =
      value.cpuCores > 0.08 ||
      value.databaseUnitsPerSecond > 65 ||
      value.eventLoopLagMs > 50 ||
      value.oldestQueueMs > 500;
    if (pressure) {
      this.healthy = 0;
      if (++this.pressured >= 3) {
        this.windowMs = Math.min(250, this.windowMs + 25);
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
  deadline(firstEnqueued: number, now = performance.now()) {
    return Math.max(0, firstEnqueued + this.windowMs - now);
  }
}
