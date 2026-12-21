import { afterEach, describe, expect, it, vi } from "vitest";
import { isJellyfinAddress } from "./silo";

const answer = (status: number, body: string) => vi.stubGlobal("fetch", vi.fn(async () => new Response(body, { status })));
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe("an address of Silo's Jellyfin-compatible API (#328)", () => {
  it("is known by the problem its listener answers with", async () => {
    answer(404, JSON.stringify({ type: "https://siloserver.org/docs/api/v2/problems/jellyfin_compat_endpoint", status: 404 }));
    expect(await isJellyfinAddress("https://silo.example.com:8097/")).toBe(true);
    expect(fetch).toHaveBeenCalledWith("https://silo.example.com:8097/api/v2/system/info", expect.anything());
  });

  it("is not claimed for a Silo server, another 404 or no answer", async () => {
    answer(200, "{}");
    expect(await isJellyfinAddress("https://silo.example.com")).toBe(false);
    answer(404, "404 page not found\n");
    expect(await isJellyfinAddress("https://silo.example.com")).toBe(false);
    answer(404, JSON.stringify({ type: "https://siloserver.org/docs/api/v2/problems/not_found" }));
    expect(await isJellyfinAddress("https://silo.example.com")).toBe(false);
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    expect(await isJellyfinAddress("https://silo.example.com")).toBe(false);
  });

  it("gives up after three seconds", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn((_url: string, init: RequestInit) => new Promise((_resolve, reject) => init.signal!.addEventListener("abort", () => reject(new Error("aborted"))))));
    const check = isJellyfinAddress("https://silo.example.com");
    await vi.advanceTimersByTimeAsync(3_000);
    expect(await check).toBe(false);
  });
});
