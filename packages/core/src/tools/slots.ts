/** Places for calls to run in, handed to the calls waiting for one in the order they came. */
export class Slots {
  private size: number;
  private taken = 0;
  private readonly waiting: (() => void)[] = [];

  constructor(size: number) {
    this.size = size;
  }

  /** Takes a place, waiting for one unless `stopped` rejects first, which leaves the queue. */
  async take(stopped: Promise<never>): Promise<void> {
    if (this.taken < this.size && this.waiting.length === 0) {
      this.taken += 1;
      return;
    }
    let grant = (): void => undefined;
    const granted = new Promise<void>((resolve) => {
      grant = resolve;
    });
    this.waiting.push(grant);
    try {
      await Promise.race([granted, stopped]);
    } catch (reason) {
      const at = this.waiting.indexOf(grant);
      if (at >= 0) {
        this.waiting.splice(at, 1);
      } else {
        // Handed a place just as it stopped waiting, so it passes the place on.
        this.give();
      }
      throw reason;
    }
  }

  /** Gives a place back, to the call that has waited longest. */
  give(): void {
    this.taken -= 1;
    this.handOut();
  }

  /** Makes it `size` places. Calls holding more than that keep them until they give them back. */
  resize(size: number): void {
    this.size = size;
    this.handOut();
  }

  private handOut(): void {
    while (this.taken < this.size && this.waiting.length > 0) {
      this.taken += 1;
      this.waiting.shift()!();
    }
  }
}
