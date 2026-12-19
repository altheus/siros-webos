/**
 * Connection recovery evidence (#317, silo-server `docs/playback-api.md`, `connection_recovery_v1`):
 * how long a plan has played without trouble, and how fast its segments arrived over that time.
 * A plan summary carries both, and the server clears a first-strike learned limit (or raises a stale
 * speed-test reading) when they show the link now beats it by 25%.
 *
 * - The window starts over at the plan's adoption, a counted (network) stall, a pause, and the
 *   start of a transport outage. Nothing received before that counts.
 * - `clean_played_ms` is playing time in the window. The clock stops, without starting over, while
 *   the player waits for a seek, a new source or the TV's renderer, and when the media ends (the
 *   end is not a pause: the summary sent then keeps the window).
 * - `headroom_kbps` = floor(0.4 * bytes * 8 / union_ms) over completed segments of at least
 *   262144 bytes, each received over at least 10 ms, first byte to last. It needs at least 8 such
 *   segments whose receiving time together, overlaps counted once, is at least 100 ms. Clamped to
 *   100..1,000,000.
 */
export const RECOVERY_FEATURE = "connection_recovery_v1";
export const MIN_SEGMENT_BYTES = 262_144;
export const MIN_SEGMENT_MS = 10;
export const MIN_SEGMENTS = 8;
export const MIN_UNION_MS = 100;
const HEADROOM_SHARE = 0.4;

/**
 * `windowMs` is how long ago the window started, holds included. It is not sent: it dates the
 * window for the kept speed reading's check (core/bandwidthProbe).
 */
export type RecoveryEvidence = { cleanPlayedMs: number; headroomKbps: number | null; windowMs: number };
type Segment = { bytes: number; first: number; last: number };

/** The receiving time of these spans, overlaps counted once. */
export function unionMs(spans: Array<{ first: number; last: number }>): number {
  const sorted = [...spans].sort((a, b) => a.first - b.first);
  let total = 0;
  let start = Number.NEGATIVE_INFINITY;
  let end = Number.NEGATIVE_INFINITY;
  for (const span of sorted) {
    if (span.first > end) {
      if (end > start) total += end - start;
      start = span.first;
      end = span.last;
    } else if (span.last > end) {
      end = span.last;
    }
  }
  if (end > start) total += end - start;
  return total;
}

/** The headroom these segments show, or null when they are not enough evidence. */
export function headroomKbps(segments: Segment[]): number | null {
  const counted = segments.filter(segment => segment.bytes >= MIN_SEGMENT_BYTES && segment.last - segment.first >= MIN_SEGMENT_MS);
  if (counted.length < MIN_SEGMENTS) return null;
  const union = unionMs(counted);
  if (union < MIN_UNION_MS) return null;
  const bytes = counted.reduce((sum, segment) => sum + segment.bytes, 0);
  return Math.min(1_000_000, Math.max(100, Math.floor((HEADROOM_SHARE * bytes * 8) / union)));
}

export class RecoveryWindow {
  private windowStart = 0;
  private cleanMs = 0;
  private playingSince: number | null = null;
  private segments: Segment[] = [];

  constructor(private readonly clock: () => number) {
    this.windowStart = clock();
  }

  /** The window starts over: adoption, a counted stall, a pause, an outage. */
  restart() {
    const now = this.clock();
    this.windowStart = now;
    this.cleanMs = 0;
    this.segments = [];
    this.playingSince = this.playingSince == null ? null : now;
  }

  /** Playback is moving. */
  playing() {
    if (this.playingSince == null) this.playingSince = this.clock();
  }

  /** Playback stopped moving without starting the window over (seek, reload, renderer wait, end). */
  held() {
    if (this.playingSince == null) return;
    this.cleanMs += this.clock() - this.playingSince;
    this.playingSince = null;
  }

  /** A counted stall, a pause or an outage: the clock stops and the window starts over. */
  interrupted() {
    this.playingSince = null;
    this.restart();
  }

  /** A completed media segment, with the times its first and last bytes arrived. */
  segment(bytes: number, first: number, last: number) {
    if (first < this.windowStart) return;
    this.segments.push({ bytes, first, last });
    // Only the evidence matters: keep the list from growing through a long film.
    if (this.segments.length > 4096) this.segments.splice(0, this.segments.length - 4096);
  }

  evidence(): RecoveryEvidence {
    const running = this.playingSince == null ? 0 : this.clock() - this.playingSince;
    return { cleanPlayedMs: Math.max(0, Math.round(this.cleanMs + running)), headroomKbps: headroomKbps(this.segments), windowMs: Math.max(0, this.clock() - this.windowStart) };
  }
}
