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
