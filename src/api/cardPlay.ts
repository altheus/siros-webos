import { resolveNextUp, resumePosition, resumeSeason } from "../core/episodeNavigation";
import { titleStart, withTitleRead } from "../core/titlePlay";
import type { Session, SiloItem } from "../types";
import { getWatchDetail } from "./playback";
import { getCatalogItem, getEpisodes, getSeasons } from "./silo";

/**
 * The episode a series' Play starts, by the series page's rule (#474): its season (`resumeSeason`),
 * then the episode there (`resolveNextUp`). Null when it has none. Two reads, however many seasons.
 */
export async function nextUpEpisode(session: Session, series: SiloItem): Promise<SiloItem | null> {
  const season = resumeSeason(await getSeasons(session, series.Id, series.LibraryId));
  if (!season) return null;
  const episodes = await getEpisodes(session, series.Id, season.IndexNumber ?? season.ParentIndexNumber ?? 0, series.LibraryId);
  return resolveNextUp(episodes) ?? null;
}

/**
 * What Play in a card's menu starts (#439): the title and position the Play on its own page would.
 * Null when there is nothing to play. The /watch read is the one the player then uses.
 */
export async function resolveCardPlay(session: Session, item: SiloItem): Promise<{ item: SiloItem; startPosition: number | undefined } | null> {
  if (item.Type === "Series") {
    const episode = await nextUpEpisode(session, item);
    return episode && { item: episode, startPosition: resumePosition(episode) };
  }
  const [read, watch] = await Promise.all([
    // As on the page, a failed title read leaves what the card knows.
    getCatalogItem(session, item.Id, item.LibraryId).catch(() => null),
    getWatchDetail(session, item, { fresh: true })
  ]);
  if (!watch.versions.length) return null;
  const title = read ? withTitleRead(item, read) : item;
  return { item: title, startPosition: titleStart(title, watch).startPosition };
}
