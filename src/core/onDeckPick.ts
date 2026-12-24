import type { SiloItem } from "../types";
import { resumePosition } from "./episodeNavigation";
import { applyResumeState, applyWatchedState } from "./watchState";

/**
 * A title picked from On Deck, on the Up Next card (#431). It is a start of its own, not the next
 * episode of what was playing: it returns to its own page (its series with it selected, or its own
 * details when `returnTo` is missing), resumes where it was left, and starts a new "Still watching?"
 * count. No choices are carried over, so its audio and subtitles are picked as for any other start.
 */
export function onDeckStart(pick: SiloItem) {
  const returnTo = pick.Type === "Episode" && pick.SeriesId
    ? { series: { Id: pick.SeriesId, Name: pick.SeriesName ?? "Series", Type: "Series", LibraryId: pick.LibraryId }, selectedEpisode: pick }
    : undefined;
  return { item: pick, resumeSaved: true, autoAdvanceCount: 0, returnTo };
}

/** A page behind the player: the app's route, as far as this needs it. */
type Page = { name: string; item?: SiloItem; back?: Page; chainStart?: unknown };

/**
 * What a pick made inside the player keeps of where Back led (#431, #446, #454), to lay over
 * `onDeckStart`. Another episode of the series still returns to the series page with it selected,
 * and the pages behind that page stay. The next film of a box set returns to the box set page it
 * was played from, or to its own page with the pages behind the first film's. An unrelated title
 * keeps nothing.
 */
export function onDeckReturn<P extends Page, C>(
  left: { item: SiloItem; back?: P; returnTo?: { series: SiloItem; chainStart?: C; back?: P } },
  pick: SiloItem
): { returnTo?: { series: SiloItem; selectedEpisode: SiloItem; chainStart?: C; back?: P }; back?: P } {
  const start = onDeckStart(pick);
  if (start.returnTo) {
    const seriesId = left.returnTo?.series.Id ?? (left.item.Type === "Episode" ? left.item.SeriesId : undefined);
    if (pick.SeriesId !== seriesId) return {};
    const returnTo: { series: SiloItem; selectedEpisode: SiloItem } = start.returnTo;
    if (!left.back) {
      return { returnTo: left.returnTo ? { ...returnTo, series: left.returnTo.series, chainStart: left.returnTo.chainStart, back: left.returnTo.back } : returnTo };
    }
    // The page of an episode of this series, or of the series, is what the series page replaces.
    let behind: Page | undefined = left.back;
    let chainStart: C | undefined;
    while (behind && (behind.name === "details" || behind.name === "series") && (behind.item?.Id === seriesId || behind.item?.SeriesId === seriesId)) {
      chainStart = behind.chainStart as C | undefined;
      behind = behind.back;
    }
    // Everything behind one of the app's pages is one of its pages too.
    return { returnTo: { ...returnTo, chainStart, back: behind as P | undefined } };
  }
  if (left.item.Type !== "Movie" || pick.Type !== "Movie" || !left.back) return {};
  const page: Page = left.back;
  if (page.name !== "details" || page.item?.Id !== left.item.Id) return { back: left.back };
  // The film the More Like This chain started from: its own page, not a second copy over it.
  if ((page.chainStart as Page | undefined)?.item?.Id === pick.Id) return { back: page.chainStart as P };
  // Not the first film's card or cast place: this is another film's page.
  return page.back || page.chainStart ? { back: { name: "details", item: pick, back: page.back, chainStart: page.chainStart } as Page as P } : {};
}

/**
 * Where a start with `resumeSaved` begins, in seconds, from the position /watch gives: the card may be
 * older than the last time the title was watched. The rules are those of the title's own Play button: the
 * start within the first 30 s or the last 5 s, except that an audiobook also resumes in its first 30 s.
 */
export function savedStart(item: SiloItem, position: number | undefined, fileDuration: number | undefined): number {
  const duration = (item.RunTimeTicks ?? 0) / 10_000_000 || (fileDuration ?? 0);
  if (item.Type === "AudioBook" && position != null && position <= 30) return position;
  return resumePosition({ ...item, RunTimeTicks: duration * 10_000_000, UserData: { PlaybackPositionTicks: (position ?? 0) * 10_000_000 } });
}

/** How the title that was playing shows after the pick, until the server answers: watched only if it had ended. */
export function leftForOnDeck(item: SiloItem, position: number, ended: boolean): SiloItem {
  return ended ? applyWatchedState(item, true) : applyResumeState(item, position);
}
