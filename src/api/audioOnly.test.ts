import { describe, expect, it } from "vitest";
import { audioFileDirectPlay, isAudioOnlyFile, isAudioOnlyPlan } from "./playback";

describe("audio-only files (#280)", () => {
  it("is a file with audio and no video", () => {
    expect(isAudioOnlyFile({ audio_tracks: [{ codec: "mp3" }] })).toBe(true);
    expect(isAudioOnlyFile({ codec_video: "", audio_tracks: [{ codec: "flac" }] })).toBe(true);
    expect(isAudioOnlyFile({ codec_video: "hevc", audio_tracks: [{ codec: "eac3" }] })).toBe(false);
    expect(isAudioOnlyFile({ audio_tracks: [] })).toBe(false);
  });

  it("reads a plan's source, and treats a plan without one as video", () => {
    expect(isAudioOnlyPlan({ source: { bitrate_kbps: 128 } })).toBe(true);
    expect(isAudioOnlyPlan({ source: { video_codec: "h264" } })).toBe(false);
    expect(isAudioOnlyPlan({})).toBe(false);
  });

  it("offers the original for the audio formats the TV opens as files", () => {
    expect(audioFileDirectPlay(["mp3", "aac", "flac"])).toEqual({ codecs: ["mp3", "aac", "flac"], containers: ["mp3", "mp4", "m4a", "m4b", "mov", "aac", "flac"] });
    expect(audioFileDirectPlay(["vorbis", "opus"])).toEqual({ codecs: ["vorbis", "opus"], containers: ["ogg"] });
    expect(audioFileDirectPlay(["wma"])).toEqual({ codecs: [], containers: [] });
  });
});
