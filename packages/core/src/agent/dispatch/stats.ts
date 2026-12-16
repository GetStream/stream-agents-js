/** How many of the latest hosted calls the p99 is read from, so a worker up for weeks holds no more. */
const TIMINGS_KEPT = 1_000;

/** How the hosted calls answered so far went, for the log. */
export class ToolCallStats {
  private handled = 0;
  private errors = 0;
  private totalMs = 0;
  /** The latest `TIMINGS_KEPT` durations, oldest overwritten first. */
  private readonly recentMs: number[] = [];
  private oldest = 0;
  /** `handled` when the last summary was written, so a quiet worker repeats nothing. */
  private summarized = 0;

  add(ms: number, failed: boolean): void {
    this.handled += 1;
    this.totalMs += ms;
    if (failed) {
      this.errors += 1;
    }
    if (this.recentMs.length < TIMINGS_KEPT) {
      this.recentMs.push(ms);
    } else {
      this.recentMs[this.oldest] = ms;
      this.oldest = (this.oldest + 1) % TIMINGS_KEPT;
    }
  }

  /** One line on every call so far, or undefined when none arrived since the last one. */
  summary(): string | undefined {
    if (this.handled === this.summarized) {
      return undefined;
    }
    this.summarized = this.handled;
    const sorted = [...this.recentMs].sort((a, b) => a - b);
    const p99 = sorted[Math.ceil(sorted.length * 0.99) - 1] ?? 0;
    // Rounded down, so a worker with one failure in a thousand never reads 100%.
    const success =
      Math.floor(((this.handled - this.errors) / this.handled) * 1000) / 10;
    return (
      `so far handled ${counted(this.handled, 'tool call')}: ` +
      `${duration(this.totalMs / this.handled)} average, ${duration(p99)} p99, ` +
      `${success}% success rate, ${counted(this.errors, 'error')}`
    );
  }
}

function counted(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

function duration(ms: number): string {
  if (ms >= 1000) {
    return `${(ms / 1000).toFixed(1)} s`;
  }
  return ms < 10 ? `${ms.toFixed(1)} ms` : `${Math.round(ms)} ms`;
}
