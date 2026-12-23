import { beforeEach, describe, expect, it, vi } from "vitest";
import { forgetPlace, forgetPlaces, loadToPlace, placeIndex, rememberedPlace, rememberPlace } from "./returnPlace";
import type { Session } from "../types";

const session = (profileId: string, userId = "u") => ({ serverUrl: "https://silo.example.com", userId, profileId, accessToken: "", username: "" }) as Session;
const item = (n: number) => ({ Id: `t${n}` });

/** `total` titles in pages of `size`; the cursor is the next position. */
const pages = (total: number, size: number) => vi.fn(async (cursor?: string) => {
  const at = Number(cursor ?? 0);
  const end = Math.min(total, at + size);
  return { items: Array.from({ length: end - at }, (_, i) => item(at + i)), nextCursor: end < total ? String(end) : undefined };
});

describe("the place Back returns to (#442)", () => {
  beforeEach(forgetPlaces);

  it("is kept per screen until the viewer is back at it", () => {
    rememberPlace(session("a"), "favorites", { id: "t1", index: 1, sort: "title" });
    rememberPlace(session("a"), "history", { id: "t9", index: 9 });
    expect(rememberedPlace(session("a"), "favorites")).toEqual({ id: "t1", index: 1, sort: "title" });
    expect(rememberedPlace(session("a"), "favorites")).toBeDefined();
    forgetPlace("favorites");
    expect(rememberedPlace(session("a"), "favorites")).toBeUndefined();
    expect(rememberedPlace(session("a"), "history")).toBeDefined();
  });

  it("belongs to one profile of one account", () => {
    rememberPlace(session("a"), "favorites", { id: "t1", index: 1 });
    expect(rememberedPlace(session("b"), "favorites")).toBeUndefined();
    expect(rememberedPlace(session("a", "other"), "favorites")).toBeUndefined();
  });

  it("is dropped by a visit from the menu", () => {
    rememberPlace(session("a"), "favorites", { id: "t1", index: 1 });
    forgetPlaces();
    expect(rememberedPlace(session("a"), "favorites")).toBeUndefined();
  });

  it("follows the card, else takes its position", () => {
    expect(placeIndex(["x", "y", "z"], { id: "z", index: 0 })).toBe(2);
    expect(placeIndex(["x", "y", "z"], { id: "gone", index: 1 })).toBe(1);
    expect(placeIndex(["x", "y", "z"], { id: "gone", index: 3 })).toBe(2);
    expect(placeIndex([], { id: "gone", index: 3 })).toBe(-1);
  });
});

describe("loading a paged list as far as the place", () => {
  it("reads one page on a first visit, and when the card is on it", async () => {
    const load = pages(200, 40);
    expect((await loadToPlace(load, undefined)).items).toHaveLength(40);
    expect((await loadToPlace(load, { id: "t5", index: 5 })).nextCursor).toBe("40");
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("reads on to the card in the server's order", async () => {
    const page = await loadToPlace(pages(200, 40), { id: "t90", index: 90 });
    expect(page.items.map(entry => entry.Id)).toEqual(Array.from({ length: 120 }, (_, i) => `t${i}`));
    expect(page.nextCursor).toBe("120");
  });

  it("finds a card pushed down by newer ones", async () => {
    const page = await loadToPlace(pages(200, 40), { id: "t81", index: 79 });
    expect(page.items.some(entry => entry.Id === "t81")).toBe(true);
  });

  it("stops a page past the position when the card has gone", async () => {
    const load = pages(1000, 40);
    expect((await loadToPlace(load, { id: "gone", index: 50 })).items).toHaveLength(120);
    expect(load).toHaveBeenCalledTimes(3);
  });

  it("keeps what loaded, and the cursor, when a later page fails", async () => {
    const load = pages(200, 40);
    const failing = (cursor?: string) => cursor === "80" ? Promise.reject(new Error("offline")) : load(cursor);
    const page = await loadToPlace(failing, { id: "t150", index: 150 });
    expect(page.items).toHaveLength(80);
    expect(page.nextCursor).toBe("80");
    await expect(loadToPlace(() => Promise.reject(new Error("offline")), { id: "t1", index: 1 })).rejects.toThrow("offline");
  });

  it("ends at a repeated cursor and skips repeated titles", async () => {
    const page = await loadToPlace(async () => ({ items: [item(1), item(2)], nextCursor: "same" }), { id: "gone", index: 30 });
    expect(page).toEqual({ items: [item(1), item(2)], nextCursor: undefined });
  });

  it("stops when the screen has closed", async () => {
    const load = pages(1000, 40);
    await loadToPlace(load, { id: "t500", index: 500 }, () => false);
    expect(load).toHaveBeenCalledTimes(1);
  });
});
