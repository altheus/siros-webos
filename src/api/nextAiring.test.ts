import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Session } from "../types";
import { getNextAiringDay } from "./nextAiring";

const session: Session = { serverUrl: "https://silo.example.com", accessToken: "a", userId: "u", username: "", profileId: "p" };
const episode = { SeriesId: "s1", ParentIndexNumber: 1, LibraryId: "4" };
let answers: Record<string, unknown>;
let asked: string[];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 23, 12) });
  asked = [];
  answers = {
    "/catalog/items/s1": { content_id: "s1", type: "series", title: "Show" },
    "/capabilities/unavailable-episodes": { state: "available", allowed: true },
    "/catalog/series/s1/seasons": { items: [{ content_id: "se1", season_number: 1 }, { content_id: "se2", season_number: 2 }, { content_id: "se0", season_number: 0 }] },
    "/catalog/items/se1/unavailable-episodes": { items: [{ content_id: "e4", air_date: "2026-12-10" }] },
    "/catalog/items/se2/unavailable-episodes": { items: [{ content_id: "e5", air_date: "2027-01-14" }] }
  };
  vi.stubGlobal("fetch", vi.fn(async (input: string) => {
    const url = new URL(input);
    const path = url.pathname.replace("/api/v2", "");
    asked.push(path + url.search);
    return path in answers ? new Response(JSON.stringify(answers[path]), { status: 200, headers: { "Content-Type": "application/json" } }) : new Response("{}", { status: 404 });
  }));
});

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("when the next episode airs, for the end card (#455)", () => {
  it("looks through the episode's season and those after it, in the title's library", async () => {
    expect(await getNextAiringDay(session, episode)).toBe("2027-01-14");
    expect(asked).toContain("/catalog/items/se1/unavailable-episodes?library_id=4");
    expect(asked.some(path => path.includes("se0"))).toBe(false);
  });

  it("asks no season when the server announces the next airing", async () => {
    answers["/catalog/items/s1"] = { content_id: "s1", type: "series", upcoming_event: { type: "episode", air_date: "2026-12-25", badges: [] } };
    expect(await getNextAiringDay(session, episode)).toBe("2026-12-25");
    expect(asked.some(path => path.includes("/seasons"))).toBe(false);
  });

  it("doesn't know on a server that lists no unavailable episodes, or for something that isn't an episode", async () => {
    delete answers["/capabilities/unavailable-episodes"];
    expect(await getNextAiringDay(session, episode)).toBeNull();
    asked = [];
    expect(await getNextAiringDay(session, {})).toBeNull();
    expect(asked).toEqual([]);
  });
});
