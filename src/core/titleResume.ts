import type { SiloItem } from "../types";

type WatchPosition = { user_data?: { position_seconds?: number } | null; versions: { duration?: number }[] };

/**
 * Where a title's own Play starts, in seconds, and whether it is a resume: past the first 30 s and
 * not in the last 5. `/watch` has the position the player goes by, so it is preferred to whatever
 * the card or catalog item carried. `cleared`: just marked watched here, so it starts over.
 */
export function titleResume(item: Pick<SiloItem, "UserData" | "RunTimeTicks">, watch: WatchPosition | null, cleared = false) {
  const position = cleared
    ? 0
    : watch?.user_data?.position_seconds ?? (item.UserData?.PlaybackPositionTicks ?? 0) / 10_000_000;
  const duration = (item.RunTimeTicks ?? 0) / 10_000_000
    || (watch?.versions.find(version => version.duration)?.duration ?? 0);
  return { position, duration, canResume: position > 30 && duration > 0 && position < duration - 5 };
}
