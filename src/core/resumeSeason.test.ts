import { describe, expect, it } from "vitest";
import type { SiloItem } from "../types";
import { resolveNextUp, resumeSeason, seriesStarted } from "./episodeNavigation";

type State = { played?: boolean; watched?: number; inProgress?: number };
const season = (number: number, state: State = {}, extra: Partial<SiloItem> = {}): SiloItem => ({
  Id: `season-${number}`, Name: "", Type: "Season", IndexNumber: number, IsSpecials: number === 0, EpisodeCount: 10,
  SeasonProgress: { watched: state.watched ?? 0, inProgress: state.inProgress ?? 0 }, UserData: { Played: state.played === true }, ...extra
});
const watched = { played: true, watched: 10 };
const opens = (...seasons: SiloItem[]) => resumeSeason(seasons)?.IndexNumber;

// Android's SeasonDisplayOrderTest, case for case.
describe("the season a series opens on (#474)", () => {
  it("is the first numbered season of a new show, whatever its Specials", () => {
    expect(opens(season(0), season(2), season(1))).toBe(1);
  });
  it("is the one with an episode in progress", () => {
    expect(opens(season(1), season(3, { inProgress: 1 }), season(2), season(0))).toBe(3);
  });
  it("else a partly watched one, even past a season never started", () => {
    expect(opens(season(1, watched), season(2, { watched: 4 }), season(3))).toBe(2);
    expect(opens(season(1), season(2, { watched: 4 }))).toBe(2);
  });
  it("else the next one not watched through", () => {
    expect(opens(season(1, watched), season(2), season(3))).toBe(2);
  });
  it("is unwatched Specials once every numbered season is watched", () => {
    expect(opens(season(0), season(1, watched), season(2, watched))).toBe(0);
  });
  it("is the first numbered season of a show watched through", () => {
    expect(opens(season(0, watched), season(1, watched), season(2, watched))).toBe(1);
  });
  it("is Specials with an episode in progress, unless a numbered season has one too", () => {
    expect(opens(season(0, { inProgress: 1 }), season(1), season(2))).toBe(0);
    expect(opens(season(0, { inProgress: 1 }), season(1), season(3, { inProgress: 1 }))).toBe(3);
  });
  it("prefers a partly watched numbered season to partly watched Specials", () => {
    expect(opens(season(0, { watched: 2 }), season(1, watched), season(2, { watched: 4 }))).toBe(2);
  });
  it("is Specials when there is nothing else", () => {
    expect(opens(season(0))).toBe(0);
  });
  it("counts Specials by the server's flag too, and passes over an empty season", () => {
    expect(opens(season(99, {}, { IsSpecials: true }), season(1))).toBe(1);
    expect(opens(season(1, {}, { EpisodeCount: 0 }), season(2))).toBe(2);
    expect(resumeSeason([])).toBeUndefined();
  });
});

describe("the episode Play starts in a season", () => {
  const episode = (number: number, UserData?: SiloItem["UserData"]): SiloItem => ({ Id: `e${number}`, Name: "", Type: "Episode", IndexNumber: number, RunTimeTicks: 1800 * 10_000_000, UserData });
  const seen = { Played: true };
  it("is the one in progress, else the first unwatched, else the first", () => {
    expect(resolveNextUp([episode(1, seen), episode(2), episode(3, { PlaybackPositionTicks: 600 * 10_000_000 })])?.Id).toBe("e3");
    expect(resolveNextUp([episode(1, seen), episode(2), episode(3)])?.Id).toBe("e2");
    expect(resolveNextUp([episode(1, seen), episode(2, seen)])?.Id).toBe("e1");
    expect(resolveNextUp([])).toBeUndefined();
  });
  it("knows a show nobody has started, which keeps its own facts", () => {
    expect(seriesStarted([episode(1), episode(2, { Played: false, PlaybackPositionTicks: 0, PlayedPercentage: 0 })])).toBe(false);
    expect(seriesStarted([])).toBe(false);
    expect(seriesStarted([episode(1), episode(2, seen)])).toBe(true);
    expect(seriesStarted([episode(1, { PlaybackPositionTicks: 600 * 10_000_000 })])).toBe(true);
  });
});
