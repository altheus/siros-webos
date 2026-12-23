import { describe, expect, it } from "vitest";
import type { SiloItem } from "../types";
import { leftForOnDeck, onDeckStart, savedStart } from "./onDeckPick";

const TICKS = 10_000_000;
const playing: SiloItem = { Id: "a9", Name: "Last", Type: "Episode", SeriesId: "a", SeriesName: "Series A", RunTimeTicks: 1800 * TICKS };
const episode: SiloItem = { Id: "b3", Name: "Third", Type: "Episode", SeriesId: "b", SeriesName: "Series B", ParentIndexNumber: 1, IndexNumber: 3, LibraryId: "7", RunTimeTicks: 1800 * TICKS };
const film: SiloItem = { Id: "f", Name: "Film", Type: "Movie", RunTimeTicks: 6000 * TICKS };

describe("a title picked from On Deck (#431)", () => {
  it("returns to the episode's own series, in its library, with it selected", () => {
    expect(onDeckStart(episode).returnTo).toEqual({ series: { Id: "b", Name: "Series B", Type: "Series", LibraryId: "7" }, selectedEpisode: episode });
  });

  it("returns to a film's own page, not to a series", () => {
    expect(onDeckStart(film)).toMatchObject({ item: film, returnTo: undefined });
  });

  it("resumes, with a new Still watching? count", () => {
    expect(onDeckStart(episode)).toMatchObject({ resumeSaved: true, autoAdvanceCount: 0 });
    expect(onDeckStart(episode)).not.toHaveProperty("startPosition");
    expect(onDeckStart(episode)).not.toHaveProperty("choices");
  });

  it("starts where the title's own Play button would", () => {
    expect(savedStart(film, 2400, undefined)).toBe(2400);
    expect(savedStart(film, 20, undefined)).toBe(0);
    expect(savedStart(film, 5997, undefined)).toBe(0);
    expect(savedStart(film, undefined, undefined)).toBe(0);
  });

  it("uses the saved position, not the card's, and the file's length when the card has none", () => {
    const card = { ...film, RunTimeTicks: undefined, UserData: { PlaybackPositionTicks: 100 * TICKS } };
    expect(savedStart(card, 2400, 6000)).toBe(2400);
  });

  it("resumes an audiobook in its first seconds, and starts a finished one over", () => {
    const book: SiloItem = { Id: "k", Name: "Book", Type: "AudioBook", RunTimeTicks: 6000 * TICKS };
    expect(savedStart(book, 12, undefined)).toBe(12);
    expect(savedStart(book, 5999, undefined)).toBe(0);
  });

  it("marks the title that was playing watched only when it had ended", () => {
    expect(leftForOnDeck(playing, 1770, false).UserData).toMatchObject({ Played: false, PlaybackPositionTicks: 1770 * TICKS });
    expect(leftForOnDeck(playing, 1800, true).UserData).toMatchObject({ Played: true, PlaybackPositionTicks: 0 });
  });
});
