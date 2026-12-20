/**
 * Skips forward in a direct-played file (#351). On webOS 22 a seek in an MKV lands on the keyframe
 * before the target: 1 to 10 s short in a cartoon, and where keyframes are further apart than the
 * skip, a skip forward landed back where it started. The landing shows only once playback
 * restarts; until then the video reports the target.
 *
 * Landing a little short is kept: stepping on to the next keyframe overshot by as much. Only a
 * forward seek that moved less than half the way is stepped on, to half a skip past the target,
 * then a whole skip, then two, until it gets at least half the way.
 */
export const SEEK_LANDING_MAX_STEPS = 3;

/** `reported`: the time the video gave when the seek finished; webOS gives the target until it plays on. */
export type SeekStep = { from: number; target: number; attempt: number; reported?: number };

/** The next position to seek to after landing at `landed`, or null to stay. Times are the video's own. */
export function nextSeekStep(step: SeekStep, landed: number, duration: number): number | null {
  const skip = step.target - step.from;
  if (skip <= 0) return null;
  if (landed - step.from >= skip / 2) return null;
  if (step.attempt >= SEEK_LANDING_MAX_STEPS) return null;
  const end = Number.isFinite(duration) && duration > 0 ? duration - 1 : Number.POSITIVE_INFINITY;
  const next = Math.min(end, step.target + skip * 2 ** step.attempt / 2);
  return next > landed + 1 ? next : null;
}
