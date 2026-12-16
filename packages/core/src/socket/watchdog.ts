/**
 * How many of the router's healthcheck intervals may pass with nothing read before a socket is
 * taken for dead: two would drop one that a busy event loop or a slow hop held up for a moment,
 * and three is as long as the router's spec gives.
 */
export const HEALTHCHECKS_MISSED = 2.5;

/**
 * @internal The healthcheck intervals a router is taken at its word for. Outside them a router is wrong,
 * and its word would drop every socket the moment it opens, or never notice a dead one.
 */
export const HEALTHCHECK_INTERVAL_MS = Object.freeze({
  min: 1_000,
  max: 5 * 60_000,
});

/**
 * @internal Notices a socket that went quiet. Once the router named its healthcheck interval,
 * `silent` is called when nothing was `heard` for `HEALTHCHECKS_MISSED` of them. Until then, as on
 * a router that sends no healthcheck, it never fires: one from before healthchecks would have its
 * healthy, quiet sockets dropped every half minute.
 *
 * One timer, moved on only when it fires: a socket reads several frames a second on a call, and
 * each of them only notes the time.
 */
/** How late a check may fire and still be taken at its word, rather than for this side stalling. */
const STALL_MS = 1_000;

export class Watchdog {
  private last = Date.now();
  private interval: number | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** When the timer was meant to fire. */
  private due = 0;
  /** Set while a check that fired late lets what arrived meanwhile be read before it decides. */
  private settling = false;

  constructor(private readonly silent: (silentForMs: number) => void) {}

  /** Something arrived. `intervalMs` is the healthcheck interval, when the router named it. */
  heard(intervalMs?: number): void {
    this.last = Date.now();
    if (intervalMs === undefined || !(intervalMs > 0)) {
      return;
    }
    if (intervalMs !== this.interval) {
      this.interval = intervalMs;
      this.schedule();
    }
  }

  /**
   * Whether nothing arrived for a whole interval, so the socket may be gone though it has not
   * been taken for dead yet. False until the router named its interval.
   */
  quiet(): boolean {
    return (
      this.interval !== undefined && Date.now() - this.last > this.interval
    );
  }

  /** Stops watching for good. */
  stop(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.interval = undefined;
  }

  private get limit(): number {
    return (this.interval ?? 0) * HEALTHCHECKS_MISSED;
  }

  private schedule(): void {
    clearTimeout(this.timer);
    if (this.interval === undefined) {
      return;
    }
    this.due = this.last + this.limit;
    this.timer = setTimeout(this.check, Math.max(0, this.due - Date.now()));
    (this.timer as { unref?: () => void }).unref?.();
  }

  private readonly check = (): void => {
    this.timer = undefined;
    if (this.interval === undefined) {
      return;
    }
    const now = Date.now();
    // Fired late: this side was held up (a busy event loop, a laptop asleep, a tab the browser
    // froze), and what arrived meanwhile has not been read yet, since Node runs a late timer before
    // the socket's waiting reads. They get their turn first, and it decides after them.
    const slack = Math.min(STALL_MS, this.interval / 4);
    if (!this.settling && now - this.due > slack) {
      this.settling = true;
      this.timer = setTimeout(this.check, slack);
      (this.timer as { unref?: () => void }).unref?.();
      return;
    }
    this.settling = false;
    const quiet = now - this.last;
    if (quiet >= this.limit) {
      this.interval = undefined;
      this.silent(quiet);
      return;
    }
    this.schedule();
  };
}
