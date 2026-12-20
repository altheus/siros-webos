/**
 * Frame-rate readings for the player's Stats view and the playback summary (#252).
 *
 * Hopper can't set the TV's refresh rate: LG documents no API for it (no Luna service in the ACG
 * list, no `mediaOption` field), so whether a 23.976 fps title is shown at 24 Hz is up to the TV.
 * These readings put what Silo says about the title next to how fast the TV's player decodes it,
 * so a session on a TV can tell which path keeps the title's rate. The decode rate is not the
 * panel's refresh rate; the TV doesn't tell a web app that.
 */

const STANDARD_RATES: Array<[number, string]> = [[23.976, "23.976"], [24, "24"], [25, "25"], [29.97, "29.97"], [30, "30"], [48, "48"], [50, "50"], [59.94, "59.94"], [60, "60"]];

/** "23.976 fps" for a rate Silo reports (it sends 23.976023…), or undefined for anything that isn't a rate. */
export function frameRateLabel(fps: unknown): string | undefined {
  if (typeof fps !== "number" || !Number.isFinite(fps) || fps <= 0 || fps > 1000) return undefined;
  for (const [rate, label] of STANDARD_RATES) if (Math.abs(fps - rate) < 0.01) return `${label} fps`;
  return `${Number(fps.toFixed(3))} fps`;
}

/** One reading of the video element's decoded-frame counter. */
export type FrameSample = { frames: number; at: number; playing: boolean };

/**
 * The decode rate over an unbroken run of playback: from the first reading taken while playing
 * to the latest. A pause, a stall, a seek back or a counter that resets (a new plan, a restart)
 * starts the run again, so the rate isn't pulled down by time spent not playing.
 */
export type Cadence = { start: FrameSample | null; fps: number | null; seconds: number };

export const NO_CADENCE: Cadence = { start: null, fps: null, seconds: 0 };

export function nextCadence(previous: Cadence, sample: FrameSample): Cadence {
  if (!sample.playing || !Number.isFinite(sample.frames)) return NO_CADENCE;
  const start = previous.start;
  if (!start || sample.frames < start.frames) return { start: sample, fps: null, seconds: 0 };
  const seconds = (sample.at - start.at) / 1000;
  if (seconds < 3) return { start, fps: previous.fps, seconds };
  // The TV's own player (direct play, and HLS without hls.js) keeps no frame counter: it stays at 0
  // on webOS 22, which would read as decoding at 0 fps (#252). No count, no rate.
  if (sample.frames <= 0) return { start, fps: null, seconds };
  return { start, fps: (sample.frames - start.frames) / seconds, seconds };
}
