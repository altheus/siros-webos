import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LOCAL_SETTINGS_STORAGE, localForceDvProfile7 } from "../core/playerSettings";
import type { Session } from "../types";

const requests: any[] = [];
vi.mock("./silo", () => ({
  requestV2: vi.fn(async (_session: unknown, path: string, init?: { body?: string }) => {
    if (path === "/playback/capabilities") return { installation_id: "installation", features: [] };
    if (init?.body) requests.push(JSON.parse(init.body));
    return { outcome: "playable", playback_plan: { plan_id: "plan", session_id: "session", plan_attempt_key: "key", source: { video_codec: "hevc" }, selected_tracks: {}, available_qualities: [] } };
  })
}));
vi.mock("../platform/displayHdr", async importOriginal => ({ ...(await importOriginal<object>()), displayHdrReady: async () => undefined }));
vi.mock("../platform/capabilities", async importOriginal => ({
  ...(await importOriginal<object>()),
  mediaAudioTracksSupported: () => true,
  probePlaybackCapabilities: () => ({ platform: "webOS", userAgent: "", codecs: { h264: true, hevc: true, aac: true, ac3: true, eac3: true }, mediaSource: true, eme: true })
}));

const { allowDirectPlay, playsProfile7, replanPlaybackV3, startPlaybackV3 } = await import("./playback");
const session = { serverUrl: "https://silo.test", profileId: "profile", accessToken: "a" } as Session;
const film = { file_id: 1, container: "mkv", codec_video: "hevc", audio_tracks: [{ index: 0, codec: "truehd", channels: 8, default: true }] };
const start = async () => { const state = await startPlaybackV3(session, { content_id: "c", title: "t", versions: [film] }, film, "auto"); return { state, sent: requests[requests.length - 1] }; };
const set = (values: object) => localStorage.setItem(LOCAL_SETTINGS_STORAGE, JSON.stringify(values));
const names = (sent: any) => sent.client_playback_context.deliveries.original_http.transformations.map((entry: { name: string }) => entry.name);
const FEATURE = "client_video_transformations_v1";

beforeEach(() => { requests.length = 0; localStorage.clear(); allowDirectPlay(true); });
afterEach(() => { localStorage.clear(); allowDirectPlay(true); });

describe("Force Profile 7 Passthrough", () => {
  it("is off by default, and needs Dolby Vision on", () => {
    expect(localForceDvProfile7()).toBe(false);
    set({ "player.force_dv_profile7": true });
    expect(localForceDvProfile7()).toBe(true);
    set({ "player.force_dv_profile7": true, "player.dolby_vision_enabled": false });
    expect(localForceDvProfile7()).toBe(false);
  });

  it("claims nothing while off", async () => {
    const { sent } = await start();
    expect(names(sent)).toEqual([]);
    expect(sent.client_features).not.toContain(FEATURE);
  });

  it("claims the conversions for direct play only, and changes nothing else", async () => {
    const { sent: off } = await start();
    set({ "player.force_dv_profile7": true });
    const { sent: on } = await start();
    expect(names(on)).toEqual(["client_dv7_to_dv81", "client_dv7_to_hdr10"]);
    expect(on.client_features).toEqual([...off.client_features, FEATURE]);
    expect(on.client_capabilities).toEqual(off.client_capabilities);
    expect(on.client_playback_context.output).toEqual(off.client_playback_context.output);
    expect(on.client_playback_context.deliveries.hls).toEqual(off.client_playback_context.deliveries.hls);
    expect(on.client_playback_context.deliveries.progressive).toEqual(off.client_playback_context.deliveries.progressive);
  });

  it("is sent with a replan too", async () => {
    set({ "player.force_dv_profile7": true });
    const { state } = await start();
    await replanPlaybackV3(session, { ...state, attemptedKeys: [] }, "track_change", 0, "auto", { audio: { id: "file:1:audio:0", index: 0 } });
    expect(names(requests[1])).toHaveLength(2);
    expect(requests[1].client_features).toContain(FEATURE);
  });

  it("claims nothing once direct play failed, so the title comes back over HLS", async () => {
    set({ "player.force_dv_profile7": true });
    allowDirectPlay(false);
    expect(names((await start()).sent)).toEqual([]);
  });

  it("knows a Profile 7 file played as it is", () => {
    const plan = (delivery: string, dolby_vision_profile?: number) => ({ delivery, source: { video_codec: "hevc", dolby_vision_profile } }) as never;
    expect(playsProfile7(plan("original_http", 7))).toBe(true);
    expect(playsProfile7(plan("original_http", 8))).toBe(false);
    expect(playsProfile7(plan("server_remux_hls", 7))).toBe(false);
  });
});
