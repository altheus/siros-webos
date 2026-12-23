/**
 * Seek in place or ask Silo to reanchor: a port of Android's `PlaybackTimeline.decideSeek`
 * (android-shared `player/seek/PlaybackTimelineSeekPolicy.kt`). Times are source (movie) seconds;
 * the player's own clock is the source time less `timeline_offset_seconds`.
 *
 * A target inside a complete seek window, or inside the range the mounted stream can provably
 * serve, is a seek in place even when the plan says `can_seek_anywhere: false`. That range is the
 * file's own seekable range for direct play, and `mountedStreamRange` for an HLS stream (#425).
 * Before #351 every skip in a
 * direct-played file was a replan that opened the file again, which on webOS 22 then started from
 * the keyframe before the target, sometimes behind where the skip began.
 */
export type SeekTimeline = {
  timeline_offset_seconds: number;
  can_seek_anywhere: boolean;
  seek_window_start_seconds?: number | null;
  seek_window_end_seconds?: number | null;
  seek_restoration?: string | null;
};

export type SeekDecision =
  | { kind: "native"; playerSeconds: number }
  | { kind: "reanchor"; reason: "unknown_restoration" | "invalid_window" | "outside_window" | "unknown_window" | "invalid_mapping" };

const usable = (value: number | null | undefined) => value != null && (!Number.isFinite(value) || value < 0) ? "invalid" : value ?? null;

export function decideSeek(timeline: SeekTimeline, targetSeconds: number, mounted?: { start: number; end: number } | null): SeekDecision {
  if (timeline.seek_restoration !== "player_position" && timeline.seek_restoration !== "source_position") return { kind: "reanchor", reason: "unknown_restoration" };
  const start = usable(timeline.seek_window_start_seconds);
  const end = usable(timeline.seek_window_end_seconds);
  if (start === "invalid" || end === "invalid" || (start != null && end != null && start > end)) return { kind: "reanchor", reason: "invalid_window" };
  if ((start != null && targetSeconds < start) || (end != null && targetSeconds > end)) return { kind: "reanchor", reason: "outside_window" };
  const complete = start != null && end != null;
  if (!complete && !timeline.can_seek_anywhere && !(mounted && targetSeconds >= mounted.start && targetSeconds <= mounted.end)) return { kind: "reanchor", reason: "unknown_window" };
  const playerSeconds = targetSeconds - timeline.timeline_offset_seconds;
  if (!Number.isFinite(playerSeconds) || playerSeconds < 0) return { kind: "reanchor", reason: "invalid_mapping" };
  return { kind: "native", playerSeconds };
}

/** The source-time range a direct-played file can seek to, from the video's own seekable ranges. */
export function mountedFileRange(video: { seekable: TimeRanges; duration: number }, offsetSeconds: number) {
  const ranges = video.seekable;
  if (!ranges || ranges.length === 0) return null;
  const end = ranges.end(ranges.length - 1);
  if (!Number.isFinite(end) || end <= 0) return null;
  return { start: ranges.start(0) + offsetSeconds, end: end + offsetSeconds };
}

/** The least that must be buffered past a skip's target: right at the end the seek only waits for more. */
const BUFFERED_MARGIN_SECONDS = 1;
/** How far a target stays from the end of a growing playlist, where a player may take it for a live edge. */
const SEEKABLE_MARGIN_SECONDS = 10;

type Ranges = { length: number; start(index: number): number; end(index: number): number };

/**
 * The source-time range around `targetSeconds` that a mounted HLS stream can serve without a new one
 * (#425), or null when nothing proves it.
 *
 * A film Silo remuxes comes as FFmpeg's own growing playlist (EVENT, no end) unless the server could
 * plan its segments ahead. The plan then says `can_seek_anywhere: false` with a window that has a
 * start and no end, because the end is whatever has been produced so far. The playlist lists only
 * segments that exist, up to about 5 minutes ahead of the viewer by default. So, as on Android TV
 * (`mountedSeekableSourceRange`), what the player has read of it can be seeked to:
 * - `buffered`: the video is already there.
 * - `seekable`: the segments are listed. Only a finite end says so: a player that reads a playlist
 *   with no end as live or endless may give Infinity, which proves nothing.
 */
export function mountedStreamRange(video: { buffered: Ranges; seekable: Ranges }, offsetSeconds: number, targetSeconds: number): { start: number; end: number; source: "buffered" | "seekable" } | null {
  const local = targetSeconds - offsetSeconds;
  const find = (ranges: Ranges, margin: number) => {
    for (let i = 0; i < ranges.length; i += 1) {
      const start = ranges.start(i);
      const end = ranges.end(i) - margin;
      if (Number.isFinite(end) && local >= start && local <= end) return { start: start + offsetSeconds, end: end + offsetSeconds };
    }
    return null;
  };
  const buffered = find(video.buffered, BUFFERED_MARGIN_SECONDS);
  if (buffered) return { ...buffered, source: "buffered" };
  const seekable = find(video.seekable, SEEKABLE_MARGIN_SECONDS);
  return seekable && { ...seekable, source: "seekable" };
}
