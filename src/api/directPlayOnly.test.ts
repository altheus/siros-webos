import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LOCAL_SETTINGS_STORAGE, localDirectPlayOnly } from "../core/playerSettings";
import type { Session } from "../types";

const calls: Array<{ path: string; body: any }> = [];
let delivery = "original_http";
let terminal: { reason: string; message: string } | null = null;
let serverList: string[] = [];
vi.mock("./silo", () => ({
  requestV2: vi.fn(async (_session: unknown, path: string, init?: { body?: string }) => {
    if (path === "/playback/capabilities") return { installation_id: "installation", features: serverList };
    calls.push({ path, body: init?.body ? JSON.parse(init.body) : undefined });
    if (terminal) return { outcome: "adaptation_unavailable", terminal, server_features: serverList };
    return { outcome: "playable", server_features: serverList, playback_plan: { plan_id: "plan", session_id: "session", plan_attempt_key: "key", delivery, source: { video_codec: "hevc" }, selected_tracks: {}, available_qualities: [] } };
  })
}));
vi.mock("../platform/displayHdr", async importOriginal => ({ ...(await importOriginal<object>()), displayHdrReady: async () => undefined }));
vi.mock("../platform/capabilities", async importOriginal => ({
  ...(await importOriginal<object>()),
  mediaAudioTracksSupported: () => true,
  probePlaybackCapabilities: () => ({ platform: "webOS", userAgent: "", codecs: { h264: true, hevc: true, aac: true, ac3: true, eac3: true }, mediaSource: true, eme: true })
}));

const { allowDirectPlay, fromDeliveryNode, NODE_REFUSED, PlaybackRefused, replanPlaybackV3, setSavedBitrateCap, startPlaybackV3 } = await import("./playback");
const session = { serverUrl: "https://silo.test", profileId: "profile", accessToken: "a" } as Session;
const film = { file_id: 1, container: "mkv", codec_video: "hevc", audio_tracks: [{ index: 0, codec: "eac3", channels: 6, default: true }] };
const start = (quality = "1080p", estimate: number | null = 20_000, cap?: number) => startPlaybackV3(session, { content_id: "c", title: "t", versions: [film] }, film, quality, undefined, undefined, 0, estimate, "server", cap);
const sent = () => calls[calls.length - 1].body;
const turnOn = () => localStorage.setItem(LOCAL_SETTINGS_STORAGE, JSON.stringify({ "player.direct_play_only": true }));
const offered = (body: any) => Object.entries(body.client_playback_context.deliveries).filter(([, value]: any) => value.enabled || value.supported_on_device).map(([name]) => name);

const reset = () => { calls.length = 0; delivery = "original_http"; terminal = null; serverList = []; localStorage.clear(); allowDirectPlay(true); setSavedBitrateCap(null); };
beforeEach(reset);
afterEach(reset);

describe("Direct Play Only", () => {
  it("is off by default and changes nothing while off", async () => {
    expect(localDirectPlayOnly()).toBe(false);
    await start("1080p", 20_000, 8000);
    expect(offered(sent())).toEqual(["original_http", "hls"]);
    expect(sent()).toMatchObject({ quality_preference: "1080p", bandwidth_estimate_kbps: 20_000, bandwidth_cap_kbps: 8000 });
  });

  it("offers only the original file, with no limit that would convert it", async () => {
    turnOn();
    setSavedBitrateCap(8000);
    const state = await start();
    expect(offered(sent())).toEqual(["original_http"]);
    expect(sent().client_capabilities.containers).not.toContain("hls");
    expect(sent().quality_preference).toBe("original");
    expect(sent()).not.toHaveProperty("bandwidth_estimate_kbps");
    expect(sent()).not.toHaveProperty("bandwidth_cap_kbps");
    expect(state.capKbps).toBeNull();
  });

  it("tells the server to ignore the limit it learned for this connection", async () => {
    turnOn();
    serverList = ["buffering_quality_v1"];
    await start();
    await start();
    expect(sent().learned_limit).toBe("ignore");
  });

  it("keeps offering the file after a failed direct play", async () => {
    turnOn();
    allowDirectPlay(false);
    await start();
    expect(offered(sent())).toEqual(["original_http"]);
  });

  it("does the same on a replan, whatever quality it asks for", async () => {
    turnOn();
    const state = await start();
    await replanPlaybackV3(session, { ...state, attemptedKeys: [], capKbps: 5000 }, "quality_change", 10, "720p", {}, { qualityPreference: "720p", bandwidthEstimateKbps: 3000 } as any, undefined, 3000);
    expect(calls[calls.length - 1].path).toMatch(/replan$/);
    expect(offered(sent())).toEqual(["original_http"]);
    expect(sent().quality_preference).toBe("original");
    expect(sent()).not.toHaveProperty("bandwidth_estimate_kbps");
    expect(sent()).not.toHaveProperty("bandwidth_cap_kbps");
  });

  it("refuses a converted stream and ends its session", async () => {
    turnOn();
    delivery = "server_remux_hls";
    await expect(start()).rejects.toBeInstanceOf(PlaybackRefused);
    expect(calls.map(call => call.path).slice(1).join()).toContain("session");
  });

  it("says why when the server has nothing to offer", async () => {
    turnOn();
    terminal = { reason: "audio_unsupported", message: "No audio route." };
    await expect(start()).rejects.toThrow("Direct Play Only is on, and this can't play as the original file (No audio route).");
  });

  it("asks the main server for the same file when a delivery node fails", async () => {
    turnOn();
    const state = await start();
    await replanPlaybackV3(session, { ...state, attemptedKeys: ["older"] }, "failure_recovery", 10, "auto", {}, null, { classification: NODE_REFUSED });
    expect(sent()).toMatchObject({ operation: "failure_recovery", failure: { classification: "sourceRefused" }, plan_attempt_key: "key", attempted_plan_keys: ["older"], attempt_count: 1 });
    expect(offered(sent())).toEqual(["original_http"]);
  });

  it("still rules out a plan that failed for another reason", async () => {
    const state = await start();
    await replanPlaybackV3(session, { ...state, attemptedKeys: [] }, "failure_recovery", 10, "auto", {}, null, { classification: "decoder_failure" });
    expect(sent().attempted_plan_keys).toEqual(["key"]);
  });

  it("knows a delivery node from the main server", () => {
    const from = (url: string) => fromDeliveryNode(session, { stream: { url, protocol: "http_progressive" } });
    expect(from("https://node.test/stream/direct/x")).toBe(true);
    expect(from("https://silo.test/stream/direct/x")).toBe(false);
    expect(from("/stream/direct/x")).toBe(false);
  });
});
