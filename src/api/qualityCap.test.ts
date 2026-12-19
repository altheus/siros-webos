import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Session } from "../types";

const requests: Array<{ path: string; body?: Record<string, unknown> }> = [];
vi.mock("./silo", () => ({
  requestV2: vi.fn(async (_session: unknown, path: string, init?: { body?: string }) => {
    requests.push({ path, body: init?.body ? JSON.parse(init.body) : undefined });
    if (path === "/playback/capabilities") return { installation_id: "installation", features: [] };
    return { outcome: "playable", playback_plan: { plan_id: "plan", session_id: "session", plan_attempt_key: "key", selected_tracks: {}, available_qualities: [] } };
  })
}));
vi.mock("../platform/displayHdr", async importOriginal => ({ ...(await importOriginal<object>()), displayHdrReady: async () => undefined }));
vi.mock("../platform/dtsAudio", async importOriginal => ({ ...(await importOriginal<object>()), dtsAudioReady: async () => undefined }));

const { bandwidthCapField, pickedQualityCap, pickedQualityOf, preferredQualityPreference, replanPlaybackV3, savedBitrateCapKbps, setPreferredResolution, setSavedBitrateCap, startCapKbps, startPlaybackV3, startQuality } = await import("./playback");
type PlaybackPlan = import("./playback").PlaybackPlan;
type Quality = import("./playback").Quality;

const session = { serverUrl: "https://silo.test", profileId: "profile", accessToken: "a" } as Session;
// "4K Low, 10 Mbps" and "4K High, 60 Mbps", as in Android TV's own test (silo-android#1208).
const menu: Quality[] = [
  { label: "2160p-high", height: 2160, bitrate_kbps: 60_000, preserves_source: false },
  { label: "2160p-low", height: 2160, bitrate_kbps: 10_000, preserves_source: false }
];

describe("the cap a quality picked in the player sends (#330)", () => {
  it("sends a rung's own bitrate, not Maximum Bitrate", () => {
    expect(pickedQualityCap("2160p-low", menu, 2_000)).toBe(10_000);
    expect(pickedQualityCap("2160p-Low", menu, 2_000)).toBe(10_000);
    expect(pickedQualityCap("2160p-high", menu, null)).toBe(60_000);
  });

  it("sends Maximum Bitrate for Auto, and no cap when there is none", () => {
    expect(pickedQualityCap("auto", menu, 2_000)).toBe(2_000);
    expect(pickedQualityCap("Auto", menu, null)).toBeNull();
  });

  it("sends no cap for the source or a rung with no bitrate", () => {
    const unrated: Quality[] = [
      { label: "1080p-source", height: 1080, bitrate_kbps: 8_000, preserves_source: true },
      { label: "720p-medium", height: 720, preserves_source: false }
    ];
    expect(pickedQualityCap("1080p-source", unrated, 2_000)).toBeNull();
    expect(pickedQualityCap("720p-medium", unrated, 2_000)).toBeNull();
  });

  it("keeps the session's cap for a pick the menu doesn't list", () => {
    expect(pickedQualityCap("1080p-medium", menu, 2_000)).toBeUndefined();
  });
});

describe("a reload of the same pick keeps its cap (#330)", () => {
  const picked = pickedQualityOf("2160p-low", 7, 10_000);

  it("carries the rung's cap to a start of the same file at the same rung", () => {
    expect(picked).toEqual({ fileId: 7, quality: "2160p-low", capKbps: 10_000 });
    expect(startCapKbps("2160p-low", 7, picked, 2_000)).toBe(10_000);
    // Silo sends file ids as strings.
    expect(startCapKbps("2160p-low", "7", picked, 2_000)).toBe(10_000);
  });

  it("keeps a pick that played uncapped uncapped", () => {
    expect(startCapKbps("1080p-source", 7, pickedQualityOf("1080p-source", 7, null), 2_000)).toBeNull();
  });

  it("takes Maximum Bitrate for another file, another quality, Auto or no pick", () => {
    expect(startCapKbps("2160p-low", 8, picked, 2_000)).toBe(2_000);
    expect(startCapKbps("1080p-high", 7, picked, 2_000)).toBe(2_000);
    expect(startCapKbps("auto", 7, picked, 2_000)).toBe(2_000);
    expect(startCapKbps("2160p-low", 7, null, 2_000)).toBe(2_000);
    expect(startCapKbps("2160p-low", 7, null, null)).toBeNull();
  });

  it("carries nothing for Auto or a plan with no file", () => {
    expect(pickedQualityOf("auto", 7, 2_000)).toBeNull();
    expect(pickedQualityOf("2160p-low", undefined, 10_000)).toBeNull();
  });
});

describe("bandwidth_cap_kbps in a request", () => {
  it("is left out for no limit and kept within Silo's bounds", () => {
    expect(bandwidthCapField(null)).toEqual({});
    expect(bandwidthCapField(undefined)).toEqual({});
    expect(bandwidthCapField(0)).toEqual({});
    expect(bandwidthCapField(10_000)).toEqual({ bandwidth_cap_kbps: 10_000 });
    expect(bandwidthCapField(1999.6)).toEqual({ bandwidth_cap_kbps: 2000 });
    expect(bandwidthCapField(50)).toEqual({ bandwidth_cap_kbps: 100 });
    expect(bandwidthCapField(5_000_000)).toEqual({ bandwidth_cap_kbps: 1_000_000 });
  });

  it("reads Maximum Bitrate as a positive number of kbps, else no limit", () => {
    expect(savedBitrateCapKbps(8000)).toBe(8000);
    expect(savedBitrateCapKbps(null)).toBeNull();
    expect(savedBitrateCapKbps(0)).toBeNull();
    expect(savedBitrateCapKbps("8000")).toBeNull();
  });
});

describe("starts and replans send the cap", () => {
  const detail = { content_id: "c", title: "t", versions: [] };
  const video = { file_id: 7, codec_video: "h264" };
  const music = { file_id: 9, codec_audio: "flac", audio_tracks: [{ index: 0, codec: "flac" }] };
  beforeEach(() => { requests.length = 0; });
  afterEach(() => setSavedBitrateCap(null));

  const sent = (path: string) => requests.filter(request => request.path === path).pop()?.body;

  it("starts a video at Maximum Bitrate, and a file with no video uncapped", async () => {
    setSavedBitrateCap(2_000);
    const started = await startPlaybackV3(session, detail, video, "auto");
    expect(sent("/playback/start")?.bandwidth_cap_kbps).toBe(2_000);
    expect(started.capKbps).toBe(2_000);
    await startPlaybackV3(session, detail, music, "auto");
    expect(sent("/playback/start")).not.toHaveProperty("bandwidth_cap_kbps");
  });

  it("starts with the cap it is given in place of Maximum Bitrate", async () => {
    setSavedBitrateCap(2_000);
    await startPlaybackV3(session, detail, video, "2160p-low", undefined, undefined, 0, undefined, "server", 10_000);
    expect(sent("/playback/start")?.bandwidth_cap_kbps).toBe(10_000);
  });

  it("sends the session's cap on every replan, and a pick's cap in its place", async () => {
    const plan = { plan_id: "p", session_id: "s", plan_attempt_key: "k", selected_tracks: {}, available_qualities: menu } as unknown as PlaybackPlan;
    const state = { plan, playbackAttemptId: "a", planAttemptId: "b", attemptedKeys: [], capKbps: 2_000 };
    await replanPlaybackV3(session, state, "track_change", 10, "auto", {});
    expect(sent("/playback/s/replan")?.bandwidth_cap_kbps).toBe(2_000);
    const picked = await replanPlaybackV3(session, state, "quality_change", 10, "2160p-low", {}, null, undefined, 10_000);
    expect(sent("/playback/s/replan")?.bandwidth_cap_kbps).toBe(10_000);
    expect(picked.capKbps).toBe(10_000);
    // A later replan of that session keeps the pick's cap.
    await replanPlaybackV3(session, { ...picked, attemptedKeys: [] }, "track_change", 20, "2160p-low", {});
    expect(sent("/playback/session/replan")?.bandwidth_cap_kbps).toBe(10_000);
    // No limit is left out, which Silo reads as none.
    await replanPlaybackV3(session, { ...state, capKbps: null }, "quality_change", 10, "auto", {});
    expect(sent("/playback/s/replan")).not.toHaveProperty("bandwidth_cap_kbps");
  });
});

describe("the profile's Resolution is the start quality (#344)", () => {
  const detail = { content_id: "c", title: "t", versions: [] };
  const video = { file_id: 7, codec_video: "hevc" };
  const music = { file_id: 9, codec_audio: "flac", audio_tracks: [{ index: 0, codec: "flac" }] };
  beforeEach(() => { requests.length = 0; });
  afterEach(() => { setPreferredResolution(null); setSavedBitrateCap(null); });

  const sent = (path: string) => requests.filter(request => request.path === path).pop()?.body;

  it("maps the setting as Android TV's normalizeResolution does", () => {
    expect(preferredQualityPreference("1080p")).toBe("1080p");
    expect(preferredQualityPreference(" 720P ")).toBe("720p");
    expect(preferredQualityPreference("480p")).toBe("480p");
    expect(preferredQualityPreference("2160p")).toBe("2160p");
    expect(preferredQualityPreference("4k")).toBe("2160p");
    // The bitrate half of an old compound value is dropped, not guessed at.
    expect(preferredQualityPreference("1080p-high")).toBe("1080p");
    expect(preferredQualityPreference("4k-low")).toBe("2160p");
    for (const value of ["auto", "original", "source", "max", "", "8k", null, undefined, 1080]) {
      expect(preferredQualityPreference(value)).toBe("auto");
    }
  });

  it("starts a video at the profile's Resolution, with Maximum Bitrate beside it", async () => {
    setPreferredResolution("1080p");
    setSavedBitrateCap(8_000);
    expect(startQuality(video)).toBe("1080p");
    const started = await startPlaybackV3(session, detail, video);
    expect(sent("/playback/start")?.quality_preference).toBe("1080p");
    expect(sent("/playback/start")?.bandwidth_cap_kbps).toBe(8_000);
    expect(started.quality).toBe("1080p");
  });

  it("starts at auto with Resolution on Auto or Original", async () => {
    setPreferredResolution("original");
    await startPlaybackV3(session, detail, video);
    expect(sent("/playback/start")?.quality_preference).toBe("auto");
    setPreferredResolution("auto");
    await startPlaybackV3(session, detail, video);
    expect(sent("/playback/start")?.quality_preference).toBe("auto");
  });

  it("starts music and audiobooks at auto whatever the setting", async () => {
    setPreferredResolution("720p");
    expect(startQuality(music)).toBe("auto");
    await startPlaybackV3(session, detail, music);
    expect(sent("/playback/start")?.quality_preference).toBe("auto");
  });

  it("sends a quality the player names as it is, with the pick's cap", async () => {
    setPreferredResolution("1080p");
    setSavedBitrateCap(2_000);
    const picked = pickedQualityOf("2160p-low", 7, 10_000);
    await startPlaybackV3(session, detail, video, "2160p-low", undefined, undefined, 0, undefined, "server", startCapKbps("2160p-low", 7, picked));
    expect(sent("/playback/start")?.quality_preference).toBe("2160p-low");
    expect(sent("/playback/start")?.bandwidth_cap_kbps).toBe(10_000);
    await startPlaybackV3(session, detail, video, "auto");
    expect(sent("/playback/start")?.quality_preference).toBe("auto");
  });
});
