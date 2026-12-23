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

/**
 * The season a series opens on (#474), by the official TV apps' rule: one with an episode in
 * progress, else a partly watched one, else the first not watched through, else the first. Silo
 * lists Specials first; they come after the numbered seasons at every step, so a new show never
 * opens on them. It needs only the season list, which carries the counts. A season without
 * episodes has nothing to offer.
 */
export function resumeSeason(seasons: SiloItem[]): SiloItem | undefined {
  const specials = (season: SiloItem) => season.IsSpecials === true || season.IndexNumber === 0;
  const filled = seasons.filter(season => season.EpisodeCount !== 0);
  const byNumber = (filled.length ? filled : [...seasons]).sort((left, right) =>
    Number(specials(left)) - Number(specials(right)) || (left.IndexNumber ?? 0) - (right.IndexNumber ?? 0));
  const watched = (season: SiloItem) => season.SeasonProgress?.watched ?? 0;
  return byNumber.find(season => (season.SeasonProgress?.inProgress ?? 0) > 0)
    ?? byNumber.find(season => watched(season) > 0 && watched(season) < (season.EpisodeCount ?? 0))
    ?? byNumber.find(season => season.UserData?.Played !== true)
    ?? byNumber[0];
}

/** Whether the profile has watched, or is part way through, any of these episodes. */
export function seriesStarted(episodes: SiloItem[]) {
  return episodes.some(episode => isWatched(episode) || isInProgress(episode));
}

/** The episode Play starts in a season (see resumeSeason): the first in progress, else the first unwatched, else the first. */
export function resolveNextUp(episodes: SiloItem[]) {
  return episodes.find(isInProgress) ?? episodes.find(episode => !isWatched(episode)) ?? episodes[0];
}
