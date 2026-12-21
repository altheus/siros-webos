/**
 * The Watch Party room's estimate of server time (#329), ported from Android's `RoomClock.kt`.
 *
 * NTP-style offsets from the room socket's ping and pong. The estimate is the offset of the
 * sample with the shortest round trip among the last 8 within ten minutes, because queueing only
 * ever lengthens a round trip; among equal round trips the newest wins. Round trips a hair below
 * zero are millisecond truncation and count as 0; clearly negative or implausibly long ones are
 * refused. A new sample that can't agree with the best one means a clock stepped, and the older
 * samples go. So does a step in the wall clock against the monotonic clock (`performance.now()`).
 *
 * Pings follow the server's schedule (`docs/architecture/watch-party-synchronization.md`): on
 * connect, every 2 s until 4 samples, then every 15 s.
 */

export type RoomClockEstimate = {
  /** Server wall clock minus local wall clock, or null before a usable sample. */
  offsetMs: number | null;
  rttMs: number | null;
  /** Changes whenever the estimate is reset. */
  generation: number;
};

type Sample = { offsetMs: number; rttMs: number; monotonicMs: number };

export const PING_WARMUP_MS = 2_000;
export const PING_STEADY_MS = 15_000;
export const PING_WARMUP_SAMPLES = 4;

export class RoomClockEstimator {
  private samples: Sample[] = [];
  private wallMinusMonotonicMs: number | null = null;
  private generation = 0;
  estimate: RoomClockEstimate = { offsetMs: null, rttMs: null, generation: 0 };

  constructor(
    private readonly maxSamples = 8,
    private readonly maxRttMs = 5_000,
    private readonly sampleLifetimeMs = 10 * 60_000,
    private readonly discontinuityToleranceMs = 1_000,
    private readonly truncationToleranceMs = 2,
    private readonly stepToleranceMs = 50
  ) {}

  /** Samples kept since the last reset, for the ping schedule. */
  get sampleCount(): number {
    return this.samples.length;
  }

  /** Records one sample; `clientReceivedMs` and `monotonicNowMs` are read when the pong arrived. True when it was taken. */
  record(clientSentMs: number, serverReceivedMs: number, serverSentMs: number, clientReceivedMs: number, monotonicNowMs: number): boolean {
    if (![clientSentMs, serverReceivedMs, serverSentMs, clientReceivedMs].every(Number.isFinite)) return false;
    this.checkContinuity(clientReceivedMs, monotonicNowMs);
    const serverHoldMs = serverSentMs - serverReceivedMs;
    const measuredRttMs = (clientReceivedMs - clientSentMs) - serverHoldMs;
    if (serverHoldMs < 0 || measuredRttMs < -this.truncationToleranceMs || measuredRttMs > this.maxRttMs) return false;
    const rttMs = Math.max(0, measuredRttMs);
    const offsetMs = Math.round(((serverReceivedMs - clientSentMs) + (serverSentMs - clientReceivedMs)) / 2);
    const best = this.best();
    if (best && Math.abs(offsetMs - best.offsetMs) * 2 > rttMs + best.rttMs + 2 * this.stepToleranceMs) {
      // Both can't be right: the older samples describe a clock that no longer exists.
      this.samples = [];
      this.generation += 1;
    }
    this.samples.push({ offsetMs, rttMs, monotonicMs: monotonicNowMs });
    while (this.samples.length > this.maxSamples) this.samples.shift();
    this.samples = this.samples.filter(sample => monotonicNowMs - sample.monotonicMs <= this.sampleLifetimeMs);
    this.publish();
    return true;
  }

  /** True (and the estimate reset) when the wall clock moved against the monotonic clock since the last check. */
  checkContinuity(wallNowMs: number, monotonicNowMs: number): boolean {
    const skew = wallNowMs - monotonicNowMs;
    const previous = this.wallMinusMonotonicMs;
    this.wallMinusMonotonicMs = skew;
    if (previous == null || Math.abs(skew - previous) <= this.discontinuityToleranceMs) return false;
    this.reset();
    this.wallMinusMonotonicMs = skew;
    return true;
  }

  reset() {
    this.samples = [];
    this.wallMinusMonotonicMs = null;
    this.generation += 1;
    this.publish();
  }

  private best(): Sample | undefined {
    let best: Sample | undefined;
    // Newest first, so the newest of equal round trips wins.
    for (let i = this.samples.length - 1; i >= 0; i -= 1) {
      if (!best || this.samples[i].rttMs < best.rttMs) best = this.samples[i];
    }
    return best;
  }

  private publish() {
    const best = this.best();
    this.estimate = { offsetMs: best?.offsetMs ?? null, rttMs: best?.rttMs ?? null, generation: this.generation };
  }
}

/** How long until the next ping, given the samples kept so far. */
export function nextPingDelayMs(samples: number): number {
  return samples < PING_WARMUP_SAMPLES ? PING_WARMUP_MS : PING_STEADY_MS;
}
