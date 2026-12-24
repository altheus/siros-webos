import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LOCAL_SETTINGS_STORAGE, localDirectPlay, localDirectPlayOnly } from "../core/playerSettings";
import type { Session } from "../types";

const calls: Array<{ path: string; body: any }> = [];
let delivery = "original_http";
let terminal: { reason: string; message: string } | null = null;
let serverList: string[] = [];
/** Silo can only convert the file. */
let originalRefused = false;
let converted = "server_remux_hls";
let source: Record<string, unknown> = { video_codec: "hevc" };
vi.mock("./silo", () => ({
  requestV2: vi.fn(async (_session: unknown, path: string, init?: { body?: string }) => {
    if (path === "/playback/capabilities") return { installation_id: "installation", features: serverList };
    calls.push({ path, body: init?.body ? JSON.parse(init.body) : undefined });
    if (originalRefused) {
      const converts = calls[calls.length - 1].body?.client_playback_context?.deliveries.hls.enabled;
      if (!converts) return { outcome: "adaptation_unavailable", terminal: { reason: "container_unsupported", message: "No route." }, server_features: serverList };
      return { outcome: "playable", server_features: serverList, playback_plan: { plan_id: "plan", session_id: "session", plan_attempt_key: "key", delivery: converted, source, selected_tracks: {}, available_qualities: [] } };
    }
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

const { allowDirectPlay, fromDeliveryNode, NODE_REFUSED, PlaybackRefused, replanPlaybackV3, setSavedBitrateCap, startPlaybackV3, TRANSCODE_4K } = await import("./playback");
const { catalogAutoSubtitleCandidates } = await import("../core/autoSubtitle");
const session = { serverUrl: "https://silo.test", profileId: "profile", accessToken: "a" } as Session;
const film = { file_id: 1, container: "mkv", codec_video: "hevc", audio_tracks: [{ index: 0, codec: "eac3", channels: 6, default: true }] };
const start = (quality = "1080p", estimate: number | null = 20_000, cap?: number) => startPlaybackV3(session, { content_id: "c", title: "t", versions: [film] }, film, quality, undefined, undefined, 0, estimate, "server", cap);
const sent = () => calls[calls.length - 1].body;
const turnOn = () => localStorage.setItem(LOCAL_SETTINGS_STORAGE, JSON.stringify({ "player.direct_play_only": true }));
const offered = (body: any) => Object.entries(body.client_playback_context.deliveries).filter(([, value]: any) => value.enabled || value.supported_on_device).map(([name]) => name);

const reset = () => { calls.length = 0; delivery = "original_http"; terminal = null; originalRefused = false; converted = "server_remux_hls"; source = { video_codec: "hevc" }; serverList = []; localStorage.clear(); allowDirectPlay(true); setSavedBitrateCap(null); };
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
    const from = (url: string) => fromDeliveryNode({ stream: { url, protocol: "http_progressive" } });
    expect(from("https://node.test/stream/direct/x")).toBe(true);
    // A node behind the server's own host is still a node.
    expect(from("https://silo.test/node/stream/direct/x")).toBe(true);
    expect(from("/stream/direct/x")).toBe(false);
  });
});

describe("Direct Play on Preferred", () => {
  const prefer = () => localStorage.setItem(LOCAL_SETTINGS_STORAGE, JSON.stringify({ "player.direct_play": "prefer", "player.direct_play_only": true }));
  const starts = () => calls.filter(call => call.path === "/playback/start");

  it("replaces the old switch, which still means Only", () => {
    turnOn();
    expect(localDirectPlay()).toBe("only");
    prefer();
    expect(localDirectPlay()).toBe("prefer");
  });

  it("asks for the original alone first, with no limit that would convert it", async () => {
    prefer();
    serverList = ["buffering_quality_v1"];
    setSavedBitrateCap(8000);
    await start("original");
    await start("original");
    expect(starts()).toHaveLength(2);
    expect(offered(sent())).toEqual(["original_http"]);
    expect(sent()).toMatchObject({ quality_preference: "original", learned_limit: "ignore" });
    expect(sent()).not.toHaveProperty("bandwidth_estimate_kbps");
    expect(sent()).not.toHaveProperty("bandwidth_cap_kbps");
  });

  it("asks again for a converted stream when Silo can't send the original, still without a limit", async () => {
    prefer();
    setSavedBitrateCap(8000);
    originalRefused = true;
    const state = await start("original");
    expect(starts().map(call => offered(call.body))).toEqual([["original_http"], ["original_http", "hls"]]);
    expect(state.plan.delivery).toBe("server_remux_hls");
    expect(sent().quality_preference).toBe("original");
    expect(sent()).not.toHaveProperty("bandwidth_cap_kbps");
    expect(sent()).not.toHaveProperty("bandwidth_estimate_kbps");
  });

  it("goes to HLS once the TV couldn't play the file, and back to the original for the next title", async () => {
    prefer();
    allowDirectPlay(false);
    await start("original");
    expect(offered(sent())).toEqual(["hls"]);
    allowDirectPlay(true);
    await start("original");
    expect(offered(sent())).toEqual(["original_http"]);
  });

  it("gives Silo's own reason when a converted stream isn't possible either", async () => {
    prefer();
    terminal = { reason: "transcode_disabled", message: "Converting is off." };
    await expect(start("original")).rejects.toThrow("Converting is off.");
    expect(starts()).toHaveLength(2);
  });

  it("lets a change the viewer asks for convert the stream", async () => {
    prefer();
    const state = { ...await start("original"), attemptedKeys: [] };
    originalRefused = true;
    const next = await replanPlaybackV3(session, state, "track_change", 10, "original", {});
    expect(next.plan.delivery).toBe("server_remux_hls");
    allowDirectPlay(true);
    originalRefused = false;
    await replanPlaybackV3(session, state, "quality_change", 10, "720p", {}, null, undefined, 3000);
    expect(offered(sent())).toEqual(["original_http", "hls"]);
    expect(sent()).toMatchObject({ quality_preference: "720p", bandwidth_cap_kbps: 3000 });
  });

  it("leaves a failed delivery node to the player", async () => {
    prefer();
    const state = { ...await start("original"), attemptedKeys: [] };
    originalRefused = true;
    await expect(replanPlaybackV3(session, state, "failure_recovery", 10, "original", {}, null, { classification: NODE_REFUSED })).rejects.toBeInstanceOf(PlaybackRefused);
  });

  it("never plays a transcoded 4K picture, but takes one that is copied", async () => {
    prefer();
    originalRefused = true;
    source = { video_codec: "hevc", width: 3840, height: 1600 };
    await expect(start("original")).resolves.toMatchObject({ plan: { delivery: "server_remux_hls", effective_media_file_id: 1 } });
    allowDirectPlay(true);
    converted = "server_transcode_hls";
    await expect(start("original")).rejects.toMatchObject({ reason: TRANSCODE_4K });
    allowDirectPlay(true);
    source = { video_codec: "hevc", width: 1920, height: 1080 };
    await expect(start("original")).resolves.toMatchObject({ plan: { delivery: "server_transcode_hls" } });
  });

  it("burns image subtitles into a 1080p file, asking for the original first", async () => {
    prefer();
    originalRefused = true;
    converted = "server_transcode_hls";
    source = { video_codec: "h264", width: 1920, height: 1080 };
    const hd = { ...film, resolution: "1080p" };
    await expect(startPlaybackV3(session, { content_id: "c", title: "t", versions: [hd] }, hd, "original", undefined, 3, 0, null, "server")).resolves.toMatchObject({ plan: { delivery: "server_transcode_hls" } });
    const asked = starts().slice(-2).map(call => call.body);
    expect(asked.map(offered)).toEqual([["original_http"], ["original_http", "hls"]]);
    expect(asked.map(body => body.subtitle_track_index)).toEqual([3, 3]);
  });

  it("never picks an image subtitle by itself", () => {
    const tracks = [{ index: 0, language: "eng", codec: "hdmv_pgs_subtitle", forced: true }, { index: 1, language: "eng", codec: "subrip" }] as any;
    const unplayable = () => catalogAutoSubtitleCandidates(tracks).map(track => Boolean(track.unplayable));
    expect(unplayable()).toEqual([false, false]);
    prefer();
    expect(unplayable()).toEqual([true, false]);
  });
});
