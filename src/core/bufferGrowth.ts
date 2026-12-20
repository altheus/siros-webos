/**
 * How fast media arrives when the TV's own player fetches it (#352): direct play and HLS through
 * `<video src>`. Hopper sees none of those requests, so there are no bytes to count. What it can
 * see is the buffer growing: media seconds that arrived since the plan was adopted, times the
 * plan's bitrate, over the time it took.
 *
 * It is rough (a stream's bitrate varies around the plan's figure), so it is only used as the
 * buffering controller's slow-link evidence before the first frame, the case hls.js covers with
 * its byte count. It is never sent to the server as `throughput_kbps` or headroom: once the buffer
 * is full the TV fetches at the playback rate, which hides spare capacity.
 */
export class BufferGrowthMeter {
  private since = 0;
  private arrivedSeconds = 0;
  /** The end of the buffered range at the playhead at the last sample; null after a jump. */
  private lastEnd: number | null = null;
  private fresh = true;

  constructor(private readonly clock: () => number) {
    this.since = clock();
  }

  /** A new plan: count from now. */
  restart() {
    this.since = this.clock();
    this.arrivedSeconds = 0;
    this.lastEnd = null;
    this.fresh = true;
  }

  /** A seek: the next range is new, and what it already holds did not arrive since the last sample. */
  jump() {
    this.lastEnd = null;
  }

  /**
   * One look at the buffer: the playhead and the end of the buffered range that holds it, or null
   * when nothing at the playhead is buffered.
   */
  sample(playhead: number, rangeEnd: number | null) {
    if (rangeEnd == null) return;
    if (this.lastEnd == null) {
      // The plan's first range all arrived since it was adopted; after a seek, nothing is counted.
      if (this.fresh) this.arrivedSeconds += Math.max(0, rangeEnd - playhead);
      this.fresh = false;
      this.lastEnd = rangeEnd;
      return;
    }
    const grew = rangeEnd - this.lastEnd;
    if (grew > 0) this.arrivedSeconds += grew;
    this.lastEnd = rangeEnd;
  }

  /** The estimated arrival rate in kbps, or null before any media arrived. */
  kbps(deliveredKbps: number | null): number | null {
    const elapsed = this.clock() - this.since;
    if (deliveredKbps == null || deliveredKbps <= 0 || this.arrivedSeconds <= 0 || elapsed <= 0) return null;
    return Math.round((this.arrivedSeconds * deliveredKbps * 1000) / elapsed);
  }
}
