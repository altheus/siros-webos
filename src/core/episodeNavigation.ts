import type { SiloItem } from "../types";

export function nextEpisodeAfter(episodes: SiloItem[], currentSeason: number, currentEpisode: number): SiloItem | null {
  return episodes
    .filter(episode => episode.ParentIndexNumber != null && episode.IndexNumber != null && (
      episode.ParentIndexNumber > currentSeason ||
      (episode.ParentIndexNumber === currentSeason && episode.IndexNumber > currentEpisode)
    ))
    .sort((left, right) => left.ParentIndexNumber! - right.ParentIndexNumber! || left.IndexNumber! - right.IndexNumber!)[0] ?? null;
}

export function firstEpisodeOfSeason(episodes: SiloItem[]): SiloItem | null {
  return episodes
    .filter(episode => episode.IndexNumber != null)
    .sort((left, right) => left.IndexNumber! - right.IndexNumber!)[0] ?? null;
}

/** Where a resume starts in seconds: 0 within the first 30 s or the last 5 s. */
export function resumePosition(episode?: SiloItem) {
  if (!episode) return 0;
  const position = (episode.UserData?.PlaybackPositionTicks ?? 0) / 10_000_000;
  const duration = (episode.RunTimeTicks ?? 0) / 10_000_000;
  return position > 30 && duration > 0 && position < duration - 5 ? position : 0;
}

export function isInProgress(episode: SiloItem) {
  return resumePosition(episode) > 0 || ((episode.UserData?.PlayedPercentage ?? 0) > 0 && episode.UserData?.Played !== true);
}

export function isWatched(episode: SiloItem) {
  return episode.UserData?.Played === true;
}

/** The episode a series' Play starts: the first in progress, else the first unwatched, else the first. */
export function resolveNextUp(episodes: SiloItem[]) {
  return episodes.find(isInProgress) ?? episodes.find(episode => !isWatched(episode)) ?? episodes[0];
}
