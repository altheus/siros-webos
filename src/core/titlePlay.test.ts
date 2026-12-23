import { describe, expect, it } from "vitest";
import type { SiloItem } from "../types";
import { cardPlays, titleStart, withTitleRead } from "./titlePlay";

const item = (extra: Partial<SiloItem> = {}): SiloItem => ({ Id: "t", Name: "Title", Type: "Movie", RunTimeTicks: 7200 * 10_000_000, ...extra });
const watch = (position?: number, duration?: number) => ({ versions: [{ file_id: 1, duration }] as never, user_data: position == null ? undefined : { position_seconds: position } });
const at = (seconds: number) => ({ UserData: { PlaybackPositionTicks: seconds * 10_000_000 } });

describe("Play in a card's menu (#439)", () => {
  it("is offered for titles, not for what only opens", () => {
    for (const Type of ["Movie", "Series", "Episode", "AudioBook"]) expect(cardPlays(item({ Type }))).toBe(true);
    for (const Type of ["Season", "Collection", "BoxSet", "Person", "ebook", undefined]) expect(cardPlays(item({ Type }))).toBe(false);
    expect(cardPlays(item({ BoxSet: { id: "b", libraryId: "1", movieCount: 2, playedCount: 0 } }))).toBe(false);
    expect(cardPlays(item({ CollectionCard: { source: "user", itemCount: 1 } }))).toBe(false);
  });
});

describe("where a title's Play starts", () => {
  it("resumes from /watch before what the card knew", () => {
    expect(titleStart(item(at(100)), watch(900)).startPosition).toBe(900);
    expect(titleStart(item(at(100)), null).startPosition).toBe(100);
    expect(titleStart(item(at(100)), watch(0)).startPosition).toBe(0);
  });

  it("starts over near either end, and with no known length", () => {
    expect(titleStart(item(), watch(30)).startPosition).toBe(0);
    expect(titleStart(item(), watch(7196)).startPosition).toBe(0);
    expect(titleStart(item({ RunTimeTicks: undefined }), watch(900)).startPosition).toBe(0);
    expect(titleStart(item({ RunTimeTicks: undefined }), watch(900, 3600)).startPosition).toBe(900);
  });

  it("starts over once marked watched", () => {
    expect(titleStart(item(), watch(900), true)).toMatchObject({ position: 0, canResume: false, startPosition: 0 });
  });

  it("leaves an audiobook's first start to the player, and plays a finished one again", () => {
    const book = item({ Type: "AudioBook" });
    expect(titleStart(book, watch()).startPosition).toBeUndefined();
    expect(titleStart(book, watch(900)).startPosition).toBe(900);
    expect(titleStart({ ...book, UserData: { Played: true } }, watch())).toMatchObject({ finished: true, startPosition: 0 });
    expect(titleStart(book, watch(7199))).toMatchObject({ finished: true, startPosition: 0 });
  });
});

describe("withTitleRead", () => {
  it("keeps the card's fields and position where the read has none", () => {
    const card = item({ LibraryId: "4", ...at(100) });
    const read = { Id: "t", Name: "New name", Type: "Movie", LibraryId: undefined, UserData: undefined } as SiloItem;
    expect(withTitleRead(card, read)).toMatchObject({ Name: "New name", LibraryId: "4", UserData: at(100).UserData });
  });
});
