import type { Session, SiloItem } from "../types";
import { airingSeasons, nextAiringDay } from "../core/nextAiring";
import { getCatalogItem, getSeasons, getUnavailableEpisodes, getUnavailableEpisodesCapability } from "./silo";

/**
 * The day the episode after `episode` airs, for a series with nothing later in the library (#455):
 * the series' `upcoming_event` where the server sends one, else its seasons' dated episodes without
 * files. Silo fills `upcoming_event` on For You's rows today, not on item detail, so the second is
 * what answers. Null when neither knows.
 */
export async function getNextAiringDay(session: Session, episode: Pick<SiloItem, "SeriesId" | "ParentIndexNumber" | "LibraryId">): Promise<string | null> {
  if (!episode.SeriesId) return null;
  const { SeriesId: seriesId, LibraryId: libraryId } = episode;
  const [series, listed] = await Promise.all([getCatalogItem(session, seriesId, libraryId), getUnavailableEpisodesCapability(session).catch(() => false)]);
  const known = nextAiringDay(series, []);
  if (known || !listed) return known;
  for (const season of airingSeasons(await getSeasons(session, seriesId, libraryId), episode.ParentIndexNumber ?? 0)) {
    const day = nextAiringDay(series, await getUnavailableEpisodes(session, season.Id, seriesId, libraryId));
    if (day) return day;
  }
  return null;
}
