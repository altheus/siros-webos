import { beforeEach, describe, expect, it, vi } from "vitest";
import type { HomeRail, Session, SiloItem } from "../types";
import { apiError } from "../api/errors";

const dismissHomeItem = vi.fn();
const showAppNotice = vi.fn();
const publishRailsChanged = vi.fn();
vi.mock("../api/silo", () => ({ dismissHomeItem }));
vi.mock("./appNotice", () => ({ showAppNotice }));
vi.mock("./watchState", () => ({ publishRailsChanged }));
const { droppedSeriesId, homeDismissal, isProgressRow, removeFromHome, withoutRemoved, withoutRemovedSince } = await import("./homeDismissal");
const { cachedHomeRails, storeHomeRails } = await import("./homeRailsCache");

const STAMP = "2026-10-18T01:02:03Z";
const card = (Id: string, Type: string, extra: Partial<SiloItem> = {}): SiloItem => ({ Id, Name: Id, Type, ...extra });
const a1 = card("ep-a1", "Episode", { SeriesId: "series-a", ProgressUpdatedAt: STAMP });
const b1 = card("ep-b1", "Episode", { SeriesId: "series-b", SeriesName: "Show B", ProgressUpdatedAt: STAMP });
const b2 = card("ep-b2", "Episode", { SeriesId: "series-b", SeriesName: "Show B" });
const c2 = card("ep-c2", "Episode", { SeriesId: "series-c" });
const book1 = card("book-1", "AudioBook", { SeriesId: "saga", ProgressUpdatedAt: STAMP });
const book2 = card("book-2", "AudioBook", { SeriesId: "saga", ProgressUpdatedAt: STAMP });
const movie = card("movie-1", "Movie", { ProgressUpdatedAt: STAMP });
const rail = (id: string, sectionType: string, items: SiloItem[]): HomeRail => ({ id, title: id, sectionType, items });
// Android's HomeDismissalSeriesDropTest, row for row.
const home = [
  rail("cw", "continue_watching", [a1, b2, book1, movie]),
  rail("ip", "in_progress", [b1, book2]),
  rail("nu", "next_up", [b2, c2]),
  rail("new", "recently_added", [card("series-b", "Series"), b2])
];
const ids = (rails: HomeRail[] | undefined) => Object.fromEntries((rails ?? []).map(row => [row.id, row.items.map(item => item.Id)]));

describe("which list a card is removed from (#440)", () => {
  it("keeps a card that was played again after the one dismissed", () => {
    const played = { ...movie, ProgressUpdatedAt: "2026-10-18T02:00:00Z" };
    const rows = [rail("cw", "continue_watching", [played])];
    expect(withoutRemoved(rows, [movie])).toBe(rows);
  });

  it("prefers its progress, then its series, as Android does", () => {
    expect(homeDismissal(b1)).toMatchObject({ surface: "continue_watching", anchor: STAMP });
    expect(homeDismissal(b2)).toMatchObject({ surface: "next_up", anchor: "series-b" });
    expect(homeDismissal(card("m", "Movie"))).toBeNull();
    expect(homeDismissal(card("e", "Episode", { SeriesId: " " }))).toBeNull();
  });

  it("drops the show with an episode, but a book alone", () => {
    expect(droppedSeriesId(b2)).toBe("series-b");
    expect(droppedSeriesId(card("series-b", "Series"))).toBe("series-b");
    expect(droppedSeriesId(book1)).toBeNull();
    expect(droppedSeriesId(movie)).toBeNull();
  });

  it("only offers it on rows made from what was played", () => {
    expect(home.map(isProgressRow)).toEqual([true, true, true, false]);
    expect(isProgressRow({ id: "x", title: "Continue Watching", items: [] })).toBe(false);
  });
});

describe("the rows without a removed card", () => {
  it("loses every card of the show from the progress rows only", () => {
    expect(ids(withoutRemoved(home, [b2]))).toEqual({ cw: ["ep-a1", "book-1", "movie-1"], ip: ["book-2"], nu: ["ep-c2"], new: ["series-b", "ep-b2"] });
  });

  it("loses a book alone, and a row left empty", () => {
    expect(ids(withoutRemoved(home, [book1]))).toEqual({ cw: ["ep-a1", "ep-b2", "movie-1"], ip: ["ep-b1", "book-2"], nu: ["ep-b2", "ep-c2"], new: ["series-b", "ep-b2"] });
    expect(ids(withoutRemoved(home, [b1, book2]))).not.toHaveProperty("ip");
  });

  it("is the same rows when there is nothing to remove", () => {
    expect(withoutRemoved(home, [])).toBe(home);
    expect(withoutRemoved(home, [card("other", "Movie")])).toBe(home);
  });
});

describe("removing a card", () => {
  let session: Session;
  let run = 0;
  beforeEach(() => {
    vi.resetAllMocks();
    session = { serverUrl: "https://silo.example.com", userId: `u${++run}`, profileId: "p" } as Session;
    storeHomeRails(session, home);
  });

  it("names the card's list and anchor, then takes it out of the cached rows", async () => {
    dismissHomeItem.mockResolvedValue(undefined);
    await removeFromHome(session, movie, "Continue Watching");
    expect(dismissHomeItem).toHaveBeenCalledWith(session, "continue_watching", "movie-1", STAMP);
    expect(ids(cachedHomeRails(session)).cw).toEqual(["ep-a1", "ep-b2", "book-1"]);
    expect(publishRailsChanged).toHaveBeenCalled();
  });

  it("keeps it out of a read that began before the server took it, not of a later one", async () => {
    dismissHomeItem.mockResolvedValue(undefined);
    const before = performance.now() - 1;
    await removeFromHome(session, movie, "Continue Watching");
    expect(ids(withoutRemovedSince(session, home, before)).cw).not.toContain("movie-1");
    // Played again since: the server lists it, and so do the rows.
    expect(withoutRemovedSince(session, home, performance.now() + 1)).toBe(home);
    expect(withoutRemovedSince({ ...session, profileId: "other" }, home, before)).toBe(home);
  });

  it("puts it back and says so when the server refuses", async () => {
    dismissHomeItem.mockRejectedValue(apiError("/home/dismissals/next_up/ep-b2", 503));
    await removeFromHome(session, b2, "Continue Watching");
    expect(cachedHomeRails(session)).toEqual(home);
    expect(withoutRemovedSince(session, home, 0)).toBe(home);
    expect(showAppNotice).toHaveBeenCalledWith("Couldn't remove Show B from Continue Watching. The server is having trouble. Try again in a moment.");
    expect(publishRailsChanged).not.toHaveBeenCalled();
    // And it can be tried again.
    dismissHomeItem.mockResolvedValue(undefined);
    await removeFromHome(session, b2, "Continue Watching");
    expect(dismissHomeItem).toHaveBeenCalledTimes(2);
  });

  it("sends nothing for a card neither list can hold", async () => {
    await removeFromHome(session, card("m", "Movie"), "Continue Watching");
    expect(dismissHomeItem).not.toHaveBeenCalled();
  });
});
