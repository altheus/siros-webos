import { afterEach, describe, expect, it, vi } from "vitest";
import { attachSecondarySubtitle, attachSidecarSubtitle, loadSidecarWindow } from "../core/subtitleSidecar";
import type { Session } from "../types";
import { isOwnServer, mediaElementUrl, mediaHeaders } from "./credentials";
import type { PlaybackPlan, SubtitleInventory } from "./playback";

const session: Session = { serverUrl: "https://silo.example.com", accessToken: "acc", refreshToken: "ref", profileId: "p1", profileToken: "pin", userId: "u", username: "n" };
const account = { Authorization: "Bearer acc", "X-Profile-Id": "p1", "X-Profile-Token": "pin" };

afterEach(() => vi.unstubAllGlobals());

describe("isOwnServer", () => {
  it("accepts the server's origin however it is written", () => {
    expect(isOwnServer(session, "https://silo.example.com/api/v2/stream/1")).toBe(true);
    expect(isOwnServer(session, "https://SILO.example.com:443/x")).toBe(true);
    expect(isOwnServer({ serverUrl: "https://silo.example.com/silo/" }, "https://silo.example.com/stream/direct/t")).toBe(true);
  });

  it("refuses every other origin", () => {
    for (const url of [
      "https://node.example.com/stream/direct/t",
      "http://silo.example.com/x",
      "https://silo.example.com:8443/x",
      "https://silo.example.com.node.example.com/x",
      "https://silo.example.com@node.example.com/x",
      "//node.example.com/x",
      "data:text/plain,x"
    ]) expect(isOwnServer(session, url), url).toBe(false);
  });
});

describe("mediaHeaders", () => {
  it("sends the sign-in to the server", () => {
    expect(mediaHeaders(session, "https://silo.example.com/x")).toEqual(account);
  });

  it("sends another host only what the plan supplies", () => {
    expect(mediaHeaders(session, "https://node.example.com/x", { "X-Plan": "1" })).toEqual({ "X-Plan": "1" });
    expect(mediaHeaders(session, "https://node.example.com/x", undefined, account)).toEqual({});
  });
});

describe("mediaElementUrl", () => {
  it("adds the access token on the server", () => {
    expect(mediaElementUrl(session, "https://silo.example.com/api/v2/stream/1?a=b")).toBe("https://silo.example.com/api/v2/stream/1?a=b&token=acc");
  });

  it("leaves a delivery node's address as it is", () => {
    expect(mediaElementUrl(session, "https://node.example.com/stream/direct/t")).toBe("https://node.example.com/stream/direct/t");
  });
});

describe("subtitle sidecar requests", () => {
  const read = async (url: string) => {
    const fetch = vi.fn().mockResolvedValue({ ok: false });
    vi.stubGlobal("fetch", fetch);
    await loadSidecarWindow(session, { "X-Plan": "1" }, { url, source: "external" } as SubtitleInventory, 0, 10);
    return fetch.mock.calls[0][1].headers;
  };

  it("carry the sign-in only to the server", async () => {
    expect(await read("/stream/s/subtitles/0.vtt")).toEqual({ ...account, "X-Plan": "1" });
    expect(await read("https://node.example.com/stream/subtitles/t/0")).toEqual({ "X-Plan": "1" });
  });

  it("leave the sign-in off a plan's tracks on another host", async () => {
    const fetch = vi.fn().mockResolvedValue({ ok: false });
    vi.stubGlobal("fetch", fetch);
    const url = "https://node.example.com/stream/subtitles/t/0";
    const plan = {
      stream: { headers: { "X-Plan": "1" } },
      timeline: {},
      selected_tracks: { subtitle: { id: "a" } },
      subtitle: { artifact: { url }, inventory: [{ track_id: "b", delivery: "sidecar", url, codec: "srt" }] }
    } as unknown as PlaybackPlan;
    const video = {} as HTMLVideoElement;
    await attachSidecarSubtitle(video, plan, session, null);
    await attachSecondarySubtitle(video, plan, session, null, "b");
    expect(fetch.mock.calls.map(call => call[1].headers)).toEqual([{ "X-Plan": "1" }, { "X-Plan": "1" }]);
  });
});

/* The player's own requests can't run here, so hold these files to the one rule in credentials.ts. */
describe("files that request addresses the server gave", () => {
  const sources = import.meta.glob(["../screens/PlayerScreen.tsx", "../core/subtitleSidecar.ts", "../components/TopNav.tsx"], { query: "?raw", import: "default", eager: true }) as Record<string, string>;

  it("never build the sign-in headers or parameter themselves", () => {
    expect(Object.keys(sources)).toHaveLength(3);
    for (const [file, source] of Object.entries(sources)) expect(source, file).not.toMatch(/Authorization|X-Profile-Token|["']token["']/);
  });
});
