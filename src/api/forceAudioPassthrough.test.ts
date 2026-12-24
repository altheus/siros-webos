import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LOCAL_SETTINGS_STORAGE, localForceAudioPassthrough, setLocalForceAudioPassthrough } from "../core/playerSettings";
import type { Session } from "../types";

type Delivery = { enabled: boolean; containers: string[]; audio_decode_codecs: string[]; audio_passthrough_codecs: string[]; max_channels: number };
type Sent = { client_features: string[]; client_capabilities: { audio_evidence: string; codecs_audio: string[] }; client_playback_context: { output: object; deliveries: Record<"original_http" | "progressive" | "hls", Delivery> } };
const requests: Sent[] = [];
vi.mock("./silo", () => ({
  requestV2: vi.fn(async (_session: unknown, path: string, init?: { body?: string }) => {
    if (path === "/playback/capabilities") return { installation_id: "installation", features: [] };
    if (init?.body) requests.push(JSON.parse(init.body));
    return { outcome: "playable", playback_plan: { plan_id: "plan", session_id: "session", plan_attempt_key: "key", source: { video_codec: "hevc" }, selected_tracks: {}, available_qualities: [] } };
  })
}));
vi.mock("../platform/displayHdr", async importOriginal => ({ ...(await importOriginal<object>()), displayHdrReady: async () => undefined }));
// A C1 on webOS 6: the browser plays Dolby and refuses every DTS and TrueHD type.
vi.mock("../platform/capabilities", async importOriginal => ({
  ...(await importOriginal<object>()),
  mediaAudioTracksSupported: () => true,
  probeAudioFileCodecs: () => ["mp3", "flac"],
  probePlaybackCapabilities: () => ({ platform: "webOS", userAgent: "", codecs: { h264: true, hevc: true, aac: true, ac3: true, eac3: true }, mediaSource: true, eme: true })
}));

// The amplifier, as the TV last described it.
const amp = vi.hoisted(() => ({ trueHd: false }));
vi.mock("../platform/soundOutput", async importOriginal => ({
  ...(await importOriginal<object>()),
  soundOutputReady: async () => undefined,
  soundOutput: () => ({ dolby: [], trueHd: amp.trueHd, label: "", detail: "" })
}));

const { allowDirectPlay, claimedAudioLeftOut, elementAudioTrack, replanPlaybackV3, startPlaybackV3 } = await import("./playback");
const { dtsAudioDetail } = await import("../platform/dtsAudio");
type FileVersion = import("./playback").FileVersion;

const session = { serverUrl: "https://silo.test", profileId: "profile", accessToken: "a" } as Session;
const film = (codec: string, channels: number): FileVersion => ({ file_id: 1, container: "mkv", codec_video: "hevc", audio_tracks: [{ index: 0, codec, channels, default: true }] });

async function start(version: FileVersion) {
  await startPlaybackV3(session, { content_id: "c", title: "t", versions: [version] }, version, "auto");
  return requests[requests.length - 1];
}

/** The part of Silo's planner that decides these tracks (`deliverySupportsAudioClaimV3`, `audioEligibilityV3`, `hlsNativeAudioCodecV3`). */
function siloRoute(sent: Sent, codec: string, channels: number) {
  const { original_http, hls } = sent.client_playback_context.deliveries;
  const declared = sent.client_capabilities.codecs_audio.includes(codec);
  if (declared && original_http.enabled && original_http.audio_decode_codecs.includes(codec) && channels <= original_http.max_channels) return "original";
  return declared && ["aac", "ac3", "eac3", "mp3"].includes(codec) && hls.audio_decode_codecs.includes(codec) ? "hls copy" : "hls converted";
}

beforeEach(() => { amp.trueHd = false; requests.length = 0; localStorage.clear(); allowDirectPlay(true); });
afterEach(() => { localStorage.clear(); allowDirectPlay(true); });

// Silo's scanner stores ffprobe's codec_name: one name for all DTS and one for all TrueHD.
const DTS: [string, string, number][] = [["DTS", "dts", 6], ["DTS-ES", "dts", 7], ["DTS-HD MA 5.1", "dts", 6], ["DTS-HD MA 7.1", "dts", 8], ["DTS-HD HRA", "dts", 8], ["DTS:X", "dts", 8]];
const TRUEHD: [string, string, number][] = [["TrueHD 5.1", "truehd", 6], ["TrueHD Atmos", "truehd", 8]];
const DOLBY: [string, string, number][] = [["Dolby Digital Plus", "eac3", 6], ["Dolby Digital Plus Atmos", "eac3", 6], ["Dolby Digital", "ac3", 6]];

describe("Force Audio Passthrough", () => {
  it("is off unless this TV stored one of its values", () => {
    expect(localForceAudioPassthrough()).toBe("off");
    localStorage.setItem(LOCAL_SETTINGS_STORAGE, JSON.stringify({ "player.force_audio_passthrough": true }));
    expect(localForceAudioPassthrough()).toBe("off");
    setLocalForceAudioPassthrough("dts_truehd");
    expect(localForceAudioPassthrough()).toBe("dts_truehd");
  });

  it.each([...DTS, ...TRUEHD])("off: %s is not claimed, and Silo converts it", async (_name, codec, channels) => {
    const sent = await start(film(codec, channels));
    expect(sent.client_capabilities.codecs_audio).toEqual(["aac", "ac3", "eac3"]);
    expect(sent.client_playback_context.deliveries.original_http.audio_decode_codecs).toEqual(["aac", "ac3", "eac3"]);
    expect(siloRoute(sent, codec, channels)).toBe("hls converted");
  });

  it.each(DTS)("DTS: %s goes out as the original file", async (_name, codec, channels) => {
    setLocalForceAudioPassthrough("dts");
    expect(siloRoute(await start(film(codec, channels)), codec, channels)).toBe("original");
  });

  it.each(TRUEHD)("DTS: %s is still converted", async (_name, codec, channels) => {
    setLocalForceAudioPassthrough("dts");
    const sent = await start(film(codec, channels));
    expect(sent.client_capabilities.codecs_audio).not.toContain("truehd");
    expect(siloRoute(sent, codec, channels)).toBe("hls converted");
  });

  it.each([...DTS, ...TRUEHD])("DTS + TrueHD: %s goes out as the original file", async (_name, codec, channels) => {
    setLocalForceAudioPassthrough("dts_truehd");
    const sent = await start(film(codec, channels));
    expect(sent.client_capabilities.codecs_audio).toEqual(["aac", "ac3", "eac3", "dts", "truehd"]);
    expect(siloRoute(sent, codec, channels)).toBe("original");
  });

  it.each(DTS)("Auto: %s goes out as the original file, whatever the amplifier takes", async (_name, codec, channels) => {
    setLocalForceAudioPassthrough("auto");
    for (const trueHd of [true, false]) {
      amp.trueHd = trueHd;
      expect(siloRoute(await start(film(codec, channels)), codec, channels)).toBe("original");
    }
  });

  it.each(TRUEHD)("Auto: %s goes out as the original file only while the amplifier takes it", async (_name, codec, channels) => {
    setLocalForceAudioPassthrough("auto");
    amp.trueHd = true;
    expect(siloRoute(await start(film(codec, channels)), codec, channels)).toBe("original");
    amp.trueHd = false;
    expect(siloRoute(await start(film(codec, channels)), codec, channels)).toBe("hls converted");
  });

  it("the amplifier's answer changes nothing on the other settings", async () => {
    amp.trueHd = true;
    for (const value of ["off", "dts"] as const) {
      setLocalForceAudioPassthrough(value);
      expect(siloRoute(await start(film("truehd", 8)), "truehd", 8)).toBe("hls converted");
    }
  });

  it.each(DOLBY)("%s goes out as the original file whatever the setting", async (_name, codec, channels) => {
    for (const value of ["off", "auto", "dts", "dts_truehd"] as const) {
      setLocalForceAudioPassthrough(value);
      expect(siloRoute(await start(film(codec, channels)), codec, channels)).toBe("original");
    }
  });

  it("changes nothing but the two direct-play lists: HLS claims stay the same", async () => {
    const off = await start(film("truehd", 8));
    setLocalForceAudioPassthrough("dts_truehd");
    const on = await start(film("truehd", 8));
    expect(on.client_playback_context.deliveries.hls).toEqual(off.client_playback_context.deliveries.hls);
    expect(on.client_playback_context.deliveries.hls.audio_decode_codecs).toEqual(["aac", "ac3", "eac3"]);
    expect(on.client_playback_context.deliveries.progressive).toEqual(off.client_playback_context.deliveries.progressive);
    expect(on.client_playback_context.output).toEqual(off.client_playback_context.output);
    // Decoded by the TV as far as Silo knows: no passthrough evidence is made up.
    expect(on.client_capabilities.audio_evidence).toBe("declared");
    expect(on.client_features).toEqual(off.client_features);
    expect(on.client_playback_context.deliveries.original_http).toEqual({ ...off.client_playback_context.deliveries.original_http, audio_decode_codecs: ["aac", "ac3", "eac3", "dts", "truehd"] });
  });

  it("claims neither once direct play failed, so the same title comes back converted", async () => {
    setLocalForceAudioPassthrough("dts_truehd");
    allowDirectPlay(false);
    const sent = await start(film("truehd", 8));
    expect(sent.client_capabilities.codecs_audio).toEqual(["aac", "ac3", "eac3"]);
    expect(sent.client_playback_context.deliveries.original_http.enabled).toBe(false);
    expect(siloRoute(sent, "truehd", 8)).toBe("hls converted");
  });

  it("is sent with a replan too, such as a track change", async () => {
    setLocalForceAudioPassthrough("dts_truehd");
    const started = await startPlaybackV3(session, { content_id: "c", title: "t", versions: [film("ac3", 6)] }, film("ac3", 6), "auto");
    await replanPlaybackV3(session, { ...started, attemptedKeys: [] }, "track_change", 0, "auto", { audio: { id: "file:1:audio:1", index: 1 } });
    expect(requests[1].client_playback_context.deliveries.original_http.audio_decode_codecs).toEqual(["aac", "ac3", "eac3", "dts", "truehd"]);
    expect(requests[1].client_playback_context.deliveries.hls.audio_decode_codecs).toEqual(["aac", "ac3", "eac3"]);
  });

  it("leaves music files' direct-play list alone", async () => {
    setLocalForceAudioPassthrough("dts_truehd");
    const sent = await start({ file_id: 2, container: "flac", codec_video: "", audio_tracks: [{ index: 0, codec: "flac", channels: 2 }] });
    expect(sent.client_playback_context.deliveries.original_http.audio_decode_codecs).toEqual(["mp3", "flac"]);
    expect(sent.client_playback_context.deliveries.progressive.audio_decode_codecs).toEqual(["aac", "ac3", "eac3"]);
  });

  it("says in the summary line what the setting claims", () => {
    expect(dtsAudioDetail()).toMatch(/claimed no$/);
    setLocalForceAudioPassthrough("dts");
    expect(dtsAudioDetail()).toMatch(/claimed yes \(setting\)$/);
    setLocalForceAudioPassthrough("dts_truehd");
    expect(dtsAudioDetail()).toMatch(/claimed yes \(setting\), truehd yes \(setting\)$/);
    setLocalForceAudioPassthrough("auto");
    expect(dtsAudioDetail()).toMatch(/claimed yes \(setting\), truehd no \(output\)$/);
    amp.trueHd = true;
    expect(dtsAudioDetail()).toMatch(/truehd yes \(setting\)$/);
  });
});

describe("the tracks the TV's player lists, with Force Audio Passthrough", () => {
  const disc = [{ codec: "truehd" }, { codec: "ac3" }, { codec: "dts" }, { codec: "ac3" }];

  it("counts TrueHD as listed only when it is claimed", () => {
    const file = [{ codec: "truehd" }, { codec: "ac3" }, { codec: "flac" }];
    expect(elementAudioTrack(file, 2, 1)).toBeNull();
    setLocalForceAudioPassthrough("dts_truehd");
    expect(elementAudioTrack(file, 2, 0)).toBe(0);
    expect(elementAudioTrack(file, 2, 1)).toBe(1);
  });

  it("notices a chosen DTS or TrueHD track the TV left out", () => {
    expect(claimedAudioLeftOut(disc, 2, 0)).toBe(true);
    expect(claimedAudioLeftOut(disc, 2, 2)).toBe(true);
    expect(claimedAudioLeftOut([{ codec: "truehd" }, { codec: "ac3" }], 1, 0)).toBe(true);
  });

  it("doesn't take a full list, a Dolby track, or no answer for that", () => {
    expect(claimedAudioLeftOut(disc, 4, 0)).toBe(false);
    expect(claimedAudioLeftOut(disc, 3, 0)).toBe(false);
    expect(claimedAudioLeftOut(disc, 2, 1)).toBe(false);
    expect(claimedAudioLeftOut(disc, 0, 0)).toBe(false);
    expect(claimedAudioLeftOut([{ codec: "dts" }], 1, 0)).toBe(false);
    expect(claimedAudioLeftOut(disc, 2, undefined)).toBe(false);
  });
});
