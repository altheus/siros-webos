import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Session } from "../types";
import type { SoundbarCodec } from "../platform/soundOutput";

type Delivery = { enabled: boolean; audio_decode_codecs: string[]; audio_passthrough_codecs: string[] };
type Body = {
  client_features: string[];
  client_capabilities: { audio_evidence: string; codecs_audio: string[] };
  client_playback_context: { output: { audio_passthrough?: unknown }; deliveries: Record<string, Delivery> };
};
const requests: Array<{ path: string; raw: string; body: Body }> = [];
const server = { features: [] as string[], decision: undefined as string | undefined, hold: null as Promise<void> | null };
vi.mock("./silo", () => ({
  requestV2: vi.fn(async (_session: unknown, path: string, init?: { body?: string }) => {
    if (path === "/playback/capabilities") return { installation_id: "installation", features: server.features };
    requests.push({ path, raw: init?.body ?? "", body: JSON.parse(init?.body ?? "{}") });
    const features = server.features;
    const hold = server.hold;
    server.hold = null;
    await hold;
    return { outcome: "playable", server_features: features, playback_plan: { plan_id: "plan", session_id: "session", plan_attempt_key: "key", selected_tracks: {}, available_qualities: [] } };
  })
}));
vi.mock("../platform/displayHdr", async importOriginal => ({ ...(await importOriginal<object>()), displayHdrReady: async () => undefined }));
const tv = { dts: false, codecs: {} as Record<string, boolean>, output: [] as SoundbarCodec[], ready: async (): Promise<void> => undefined };
vi.mock("../platform/dtsAudio", async importOriginal => ({ ...(await importOriginal<object>()), dtsAudioReady: async () => undefined, dtsDirectPlay: () => tv.dts }));
vi.mock("../platform/capabilities", async importOriginal => ({ ...(await importOriginal<object>()), probePlaybackCapabilities: () => ({ codecs: tv.codecs }), probeAudioFileCodecs: () => ["flac", "aac"] }));
vi.mock("../platform/soundOutput", () => ({ soundOutput: () => ({ dolby: tv.output, label: "", detail: "" }), soundOutputReady: () => tv.ready() }));

const { allowDirectPlay, allowDolbyAudio, replanPlaybackV3, soundbarClaim, startAudioTrack, startPlaybackV3 } = await import("./playback");
type AudioTrack = import("./playback").AudioTrack;
type FileVersion = import("./playback").FileVersion;
type PlaybackPlan = import("./playback").PlaybackPlan;

const session = { serverUrl: "https://silo.test", profileId: "profile", accessToken: "a" } as Session;
const FEATURE = "surround_bitstream_conversion_v1";
const both: SoundbarCodec[] = [{ codec: "eac3", maxChannels: 8 }, { codec: "ac3", maxChannels: 6 }];

const dts: AudioTrack = { codec: "dts", channels: 6, layout: "5.1(side)" };
const ac3: AudioTrack = { codec: "ac3", channels: 6, layout: "5.1" };
const file = (audio_tracks: AudioTrack[], extra: Partial<FileVersion> = {}): FileVersion => ({ file_id: 7, codec_video: "h264", container: "mkv", audio_tracks, effective_audio_track_index: 0, ...extra });
const start = async (version: FileVersion, audioIndex?: number) => {
  await startPlaybackV3(session, { content_id: "c", title: "", versions: [version] }, version, "auto", audioIndex);
  return requests[requests.length - 1];
};
const planOf = (track: AudioTrack, index: number, extra: Partial<PlaybackPlan> = {}) => ({
  plan_id: "plan", session_id: "session", plan_attempt_key: "key", effective_media_file_id: 7, available_qualities: [],
  selected_tracks: { audio: { id: `file:7:audio:${index}`, index } }, source: { video_codec: "h264", audio_codec: track.codec, audio_channels: track.channels }, ...extra
}) as unknown as PlaybackPlan;
const replan = async (plan: PlaybackPlan, operation: Parameters<typeof replanPlaybackV3>[2], audio = plan.selected_tracks.audio) => {
  await replanPlaybackV3(session, { plan, playbackAttemptId: "a", planAttemptId: "p", attemptedKeys: [] }, operation, 10, "auto", { audio });
  return requests[requests.length - 1].body;
};

function expectClaim(body: Body, source: string, codecs: string[]) {
  expect(body.client_capabilities.audio_evidence).toBe("exact");
  expect(body.client_capabilities.codecs_audio).toContain(source);
  expect(body.client_features).toContain("layout_aware_passthrough");
  const { original_http, hls } = body.client_playback_context.deliveries;
  expect(hls.audio_passthrough_codecs).toEqual(codecs);
  // No delivery ever says it plays the source codec, and none sends an empty list (which Silo reads as "unspecified").
  for (const delivery of [original_http, hls].filter(entry => entry.enabled)) {
    expect(delivery.audio_decode_codecs).not.toContain(source);
    expect(delivery.audio_decode_codecs).toContain("aac");
  }
}
function expectNoClaim(body: Body) {
  expect(body.client_capabilities.audio_evidence).toBe("declared");
  expect(body.client_features).not.toContain("layout_aware_passthrough");
  expect(body.client_playback_context.output).not.toHaveProperty("audio_passthrough");
  for (const delivery of Object.values(body.client_playback_context.deliveries)) expect(delivery.audio_passthrough_codecs).toEqual([]);
}

beforeEach(() => {
  requests.length = 0;
  server.features = [FEATURE];
  tv.dts = false;
  tv.codecs = { h264: true, hevc: true, aac: true, ac3: true, eac3: true, opus: true };
  tv.output = both;
  allowDolbyAudio(true);
  allowDirectPlay(true);
  server.hold = null;
  tv.ready = async () => undefined;
});

function gate() {
  let open = () => {};
  const closed = new Promise<void>(resolve => { open = resolve; });
  return { closed, open };
}

describe("a start with a soundbar that takes Dolby (#464)", () => {
  it("claims the soundbar's codecs for a DTS track, as checked on webOS 6", async () => {
    const { body } = await start(file([dts]));
    expectClaim(body, "dts", ["eac3", "ac3"]);
    expect(body.client_playback_context.output.audio_passthrough).toEqual({
      passthrough_codecs: ["eac3", "ac3"], spatializer_enabled: false, max_channels: 8,
      entries: [{ codec: "eac3", channel_counts: [2, 6], layouts: ["stereo", "5.1"] }, { codec: "ac3", channel_counts: [2, 6], layouts: ["stereo", "5.1"] }]
    });
    // The server may play a Dolby track of the same file: direct play has to take it as passthrough too.
    expect(body.client_playback_context.deliveries.original_http.audio_passthrough_codecs).toEqual(["eac3", "ac3"]);
  });

  it("covers every codec that is always converted", async () => {
    for (const codec of ["truehd", "flac", "alac", "pcm_s24le", "pcm_bluray", "DTS"]) {
      expectClaim((await start(file([{ codec, channels: 8 }]))).body, codec.toLowerCase(), ["eac3", "ac3"]);
    }
  });

  it("claims AC-3 alone when that is all the soundbar or the TV takes", async () => {
    tv.output = [both[1]];
    expectClaim((await start(file([dts]))).body, "dts", ["ac3"]);
    tv.output = both;
    tv.codecs.eac3 = false;
    expectClaim((await start(file([dts]))).body, "dts", ["ac3"]);
  });

  it("follows the track that will play", async () => {
    const version = file([ac3, dts]);
    expectNoClaim((await start(version)).body);
    expectClaim((await start(version, 1)).body, "dts", ["eac3", "ac3"]);
    expectClaim((await start(file([ac3, dts], { effective_audio_track_index: 1 }))).body, "dts", ["eac3", "ac3"]);
  });
});

describe("the request stays as it was, byte for byte (#464)", () => {
  const unchanged = async (version: FileVersion) => {
    const strip = (raw: string) => raw.replace(/webos:[0-9a-f-]+/g, "id");
    const withSoundbar = strip((await start(version)).raw);
    tv.output = [];
    expect(withSoundbar).toBe(strip((await start(version)).raw));
    expectNoClaim(requests[0].body);
  };

  it("for Dolby, AAC, MP3 and Opus tracks of any layout", async () => {
    for (const track of [ac3, { codec: "eac3", channels: 8, layout: "7.1" }, { codec: "eac3", channels: 6 }, { codec: "ac3", channels: 2, layout: "stereo" }, { codec: "aac", channels: 6 }, { codec: "mp3", channels: 2 }, { codec: "opus", channels: 6 }]) {
      requests.length = 0;
      tv.output = both;
      await unchanged(file([track]));
    }
  });

  it("for stereo, for unknown channels and for a file with no known track", async () => {
    for (const tracks of [[{ codec: "dts", channels: 2 }], [{ codec: "flac" }], [{ channels: 6 }], []]) {
      requests.length = 0;
      tv.output = both;
      await unchanged(file(tracks));
    }
  });

  it("for DTS that the TV direct plays", async () => {
    tv.dts = true;
    await unchanged(file([dts]));
  });

  it("for a file with no video", async () => {
    await unchanged(file([{ codec: "flac", channels: 6 }], { codec_video: "", container: "flac" }));
  });

  it("on a server without the conversion", async () => {
    server.features = [];
    const other = { ...session, serverUrl: "https://old.test" };
    const version = file([dts]);
    await startPlaybackV3(other, { content_id: "c", title: "", versions: [version] }, version, "auto");
    expectNoClaim(requests[0].body);
  });

  it("without an answer from the TV, without Dolby on the TV, and without AAC", async () => {
    tv.output = [];
    expectNoClaim((await start(file([dts]))).body);
    tv.output = both;
    tv.codecs = { h264: true, aac: true };
    expectNoClaim((await start(file([dts]))).body);
    tv.codecs = { h264: true, ac3: true, eac3: true };
    expectNoClaim((await start(file([dts]))).body);
  });
});

describe("restarts and replans (#464)", () => {
  it("keep the claim for the same track", async () => {
    await start(file([dts]));
    for (const operation of ["track_change", "quality_change", "seek_reanchor"] as const) expectClaim(await replan(planOf(dts, 0), operation), "dts", ["eac3", "ac3"]);
  });

  it("follow a newly picked track", async () => {
    await start(file([ac3, dts]));
    expectClaim(await replan(planOf(ac3, 0), "track_change", { id: "file:7:audio:1", index: 1 }), "dts", ["eac3", "ac3"]);
    expectNoClaim(await replan(planOf(dts, 1), "track_change", { id: "file:7:audio:0", index: 0 }));
  });

  it("drop it when the sound output changed", async () => {
    await start(file([dts]));
    tv.output = [];
    expectNoClaim(await replan(planOf(dts, 0), "track_change"));
  });

  it("claim nothing for the rest of the title once a converted stream failed", async () => {
    const version = file([dts]);
    await start(version);
    expectNoClaim(await replan(planOf(dts, 0, { decision_reason: "surround_bitstream_conversion" }), "failure_recovery"));
    expectNoClaim(await replan(planOf(dts, 0), "track_change"));
    expectNoClaim((await start(version)).body);
    allowDolbyAudio(true);
    expectClaim((await start(version)).body, "dts", ["eac3", "ac3"]);
  });

  it("keep it after another stream failed", async () => {
    await start(file([dts]));
    expectClaim(await replan(planOf(dts, 0, { decision_reason: "hls_audio_adaptation" }), "failure_recovery"), "dts", ["eac3", "ac3"]);
  });

  it("ask for AAC only once Dolby is off, as before", async () => {
    allowDolbyAudio(false);
    const { body } = await start(file([dts]));
    expectNoClaim(body);
    expect(body.client_capabilities.codecs_audio).toEqual(["aac", "opus"]);
  });

  it("claim DTS once direct play of it is off", async () => {
    tv.dts = true;
    allowDirectPlay(false);
    const { body } = await start(file([dts]));
    expectClaim(body, "dts", ["eac3", "ac3"]);
    expect(body.client_playback_context.deliveries.original_http.enabled).toBe(false);
  });
});

describe("overlapping requests (#464)", () => {
  it("keeps the versions of the newest start when an older one finishes after it", async () => {
    const slow = gate();
    tv.ready = () => slow.closed;
    const older = start(file([ac3], { file_id: 8 }));
    await new Promise(resolve => setTimeout(resolve));
    tv.ready = async () => undefined;
    await start(file([ac3, dts]));
    slow.open();
    await older;
    // The second track of the file playing is only known from that file's versions.
    expectClaim(await replan(planOf(ac3, 0), "track_change", { id: "file:7:audio:1", index: 1 }), "dts", ["eac3", "ac3"]);
  });

  it("keeps a late decision's features with the server that sent it", async () => {
    const first = { ...session, serverUrl: "https://first.test" };
    const second = { ...session, serverUrl: "https://second.test" };
    const version = file([dts]);
    const detail = { content_id: "c", title: "", versions: [version] };
    const slow = gate();
    server.hold = slow.closed;
    const late = startPlaybackV3(first, detail, version, "auto");
    await vi.waitFor(() => expect(requests).toHaveLength(1));
    server.features = [];
    await startPlaybackV3(second, detail, version, "auto");
    slow.open();
    await late;
    await startPlaybackV3(second, detail, version, "auto");
    expectNoClaim(requests[requests.length - 1].body);
  });
});

describe("helpers (#464)", () => {
  it("never claims a codec direct play offers", () => {
    expect(soundbarClaim(dts, both, ["aac", "eac3"], ["aac", "dts"])).toBeNull();
    expect(soundbarClaim(dts, both, ["aac", "eac3"], ["aac"])).toEqual({ source: "dts", codecs: [both[0]] });
  });

  it("expects the file's default track when Silo names none", () => {
    expect(startAudioTrack({ audio_tracks: [ac3, { ...dts, default: true }] }, undefined)?.codec).toBe("dts");
    expect(startAudioTrack({ audio_tracks: [ac3, dts] }, undefined)?.codec).toBe("ac3");
    expect(startAudioTrack({ audio_tracks: [ac3, dts] }, 5)).toBeUndefined();
  });
});
