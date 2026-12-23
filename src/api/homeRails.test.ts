import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Session } from "../types";
import { getHomeRails } from "./silo";

const session = { serverUrl: "https://rails.example.com", accessToken: "a", refreshToken: "r", userId: "u", username: "", profileId: "p" } as Session;
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
const paths: string[] = [];
let releaseRow: () => void = () => undefined;

beforeEach(() => {
  paths.length = 0;
  const rowHeld = new Promise<void>(resolve => { releaseRow = resolve; });
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const path = url.split("/api/v2")[1];
    paths.push(path);
    if (path === "/home/layout") return json({ sections: [{ id: "cw", title: "Continue Watching", section_type: "continue_watching" }] });
    if (path === "/images/capabilities") return json({ state: "available", slot_width_params: { poster: "poster_width", backdrop: "backdrop_width" } });
    const card = path.includes("backdrop_width=300");
    if (!card) await rowHeld;
    return json({ items: [{ content_id: "m1", title: "Movie", type: "movie", backdrop_url: card ? "/small.webp" : "/large.webp" }] });
  }));
});
afterEach(() => { vi.unstubAllGlobals(); });

describe("getHomeRails", () => {
  it("asks for the card-sized copies of a wide row together with the row", async () => {
    const pending = getHomeRails(session);
    await vi.waitFor(() => expect(paths.filter(path => path.startsWith("/home/sections/cw/items"))).toHaveLength(2));
    releaseRow();
    const [row] = await pending;
    expect(row.items[0]).toMatchObject({ Id: "m1", BackdropUrl: "/large.webp", CardBackdropUrl: "/small.webp" });
  });
});
