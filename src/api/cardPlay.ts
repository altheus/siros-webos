import { resolveNextUp, resumePosition } from "../core/episodeNavigation";
import { titleStart, withTitleRead } from "../core/titlePlay";
import type { Session, SiloItem } from "../types";
import { getWatchDetail } from "./playback";
import { getCatalogItem, getEpisodes, getSeasons } from "./silo";

/**
 * The episode a series' Play starts (`resolveNextUp`), or null when it has none. Silo lists Specials
 * first; they come last here, as on Android TV, so they never start a show on their own.
 */
export async function nextUpEpisode(session: Session, series: SiloItem): Promise<SiloItem | null> {
  const seasons = await getSeasons(session, series.Id, series.LibraryId);
  const numbers = seasons.map(season => season.IndexNumber ?? season.ParentIndexNumber ?? 0);
  const ordered = [...numbers.filter(number => number > 0), ...numbers.filter(number => number <= 0)];
  const lists = await Promise.all(ordered.map(number => getEpisodes(session, series.Id, number, series.LibraryId)));
  return resolveNextUp(lists.flat()) ?? null;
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
