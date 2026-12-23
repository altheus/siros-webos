import { resolveNextUp, resumePosition } from "../core/episodeNavigation";
import { titleResume } from "../core/titleResume";
import type { Session, SiloItem } from "../types";
import { getWatchDetail } from "./playback";
import { getEpisodes, getSeasons } from "./silo";

/** What a title's Play starts, and where. */
export type TitlePlay = { item: SiloItem; position: number };

/**
 * What Play on a movie's or series' own page would start, for a screen that offers Play without
 * opening that page: the movie at its resume point, or the series' next episode at its own.
 * Null for a series with no episodes.
 */
export async function titlePlay(session: Session, title: SiloItem): Promise<TitlePlay | null> {
  if (title.Type !== "Series") {
    const { position, canResume } = titleResume(title, await getWatchDetail(session, title, { fresh: true }));
    return { item: title, position: canResume ? position : 0 };
  }
  const seasons = await getSeasons(session, title.Id, title.LibraryId);
  const lists = await Promise.all(seasons.map(season => getEpisodes(session, title.Id, season.IndexNumber ?? season.ParentIndexNumber ?? 0, title.LibraryId)));
  const episode = resolveNextUp(lists.flat());
  return episode ? { item: episode, position: resumePosition(episode) } : null;
}
