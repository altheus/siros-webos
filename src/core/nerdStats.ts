/**
 * The live figures of the player's stats panel (the Stats button). The TV's own player fetches a file
 * played directly, so no bytes can be counted here: how fast it arrives is read from the buffer growing,
 * in seconds of film, times the film's average bitrate. That makes it an estimate, and the panel says so.
 */
const WINDOW_MS = 20_000;
/** Shorter than this, one burst says more than the link does. */
const MIN_WINDOW_MS = 4_000;

/** How fast the film arrives, over the last twenty seconds. */
export class ArrivalRate {
  private samples: Array<{ at: number; end: number }> = [];

  /** After a jump the next range is new, and nothing in it arrived since the last look. */
  restart() { this.samples = []; }

  /** `end`: where the buffer at the playhead ends, in seconds of film; null when nothing there is buffered. */
  sample(at: number, end: number | null) {
    const last = this.samples[this.samples.length - 1];
    if (end == null || (last && end < last.end - 0.5)) { this.restart(); if (end == null) return; }
    this.samples.push({ at, end });
    while (this.samples.length > 2 && at - this.samples[0].at > WINDOW_MS) this.samples.shift();
  }

  /** In kbps, or null until there is enough to go on. */
  kbps(filmKbps: number | undefined): number | null {
    const first = this.samples[0];
    const last = this.samples[this.samples.length - 1];
    if (!filmKbps || filmKbps <= 0 || !first || last.at - first.at < MIN_WINDOW_MS) return null;
    return Math.max(0, last.end - first.end) * filmKbps * 1000 / (last.at - first.at);
  }
}

/** Times the picture stopped to wait for more film. A start, a seek and the viewer's own pause don't count. */
export class StallCounter {
  count = 0;
  private stoppedMs = 0;
  private since: number | null = null;
  /** True from a start or a seek until the picture moves again. */
  private expected = true;

  restart() { this.count = 0; this.stoppedMs = 0; this.since = null; this.expected = true; }
  seeking(at: number) { this.playing(at); this.expected = true; }
  waiting(at: number, paused: boolean) {
    if (this.expected || paused || this.since != null) return;
    this.count += 1;
    this.since = at;
  }
  playing(at: number) {
    if (this.since != null) this.stoppedMs += at - this.since;
    this.since = null;
    this.expected = false;
  }
  milliseconds(at: number) { return this.stoppedMs + (this.since == null ? 0 : at - this.since); }
}

/** "82.4 Mbps", "640 kbps". */
export function bitrateLabel(kbps: number | null | undefined): string {
  if (kbps == null || !Number.isFinite(kbps) || kbps <= 0) return "";
  return kbps >= 1000 ? `${(kbps / 1000).toFixed(1)} Mbps` : `${Math.round(kbps)} kbps`;
}

/** "56.8 GB", in the thousands disks and Silo count in. */
export function fileSizeLabel(bytes: number | undefined): string {
  if (!bytes || bytes <= 0) return "";
  return bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.round(bytes / 1e6)} MB`;
}

export function stallsLabel(count: number, ms: number): string {
  return count ? `${count} · ${(ms / 1000).toFixed(1)} s in all` : "None";
}
