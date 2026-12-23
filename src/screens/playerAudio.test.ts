import { describe, expect, it } from "vitest";
import { addedAudioStuck, isAudioOnly, nowPlayingByline, playsAddedAudio } from "./playerAudio";

describe("isAudioOnly (#253)", () => {
  it("is true for music and audiobook items", () => {
    expect(isAudioOnly("MusicAlbum", undefined)).toBe(true);
    expect(isAudioOnly("Audio", undefined)).toBe(true);
    expect(isAudioOnly("AudioBook", undefined)).toBe(true);
  });

  it("is true for a file with audio and no video", () => {
    expect(isAudioOnly("Movie", { codec_video: "", audio_tracks: [{ codec: "flac" }] })).toBe(true);
  });

  it("is false for video, and for a file not yet known", () => {
    expect(isAudioOnly("Movie", { codec_video: "hevc", audio_tracks: [{ codec: "eac3" }] })).toBe(false);
    expect(isAudioOnly("Episode", undefined)).toBe(false);
    expect(isAudioOnly(undefined, { audio_tracks: [] })).toBe(false);
  });
});

describe("nowPlayingByline", () => {
  it("prefers the audiobook's authors, then the year", () => {
    expect(nowPlayingByline({ AudiobookAuthorNames: "Ursula K. Le Guin", ProductionYear: 1969 })).toBe("Ursula K. Le Guin");
    expect(nowPlayingByline({ ProductionYear: 1977 })).toBe("1977");
    expect(nowPlayingByline({})).toBeUndefined();
  });
});

describe("direct play with DTS or TrueHD", () => {
  const plan = (delivery: string, audio_codec: string, video_codec = "hevc") => ({ delivery, source: { video_codec }, effective_recipe: { audio_codec } });

  it("is a video file sent as it is with one of the two", () => {
    expect(playsAddedAudio(plan("original_http", "dts"))).toBe(true);
    expect(playsAddedAudio(plan("original_http", "truehd"))).toBe(true);
    expect(playsAddedAudio(plan("original_http", "eac3"))).toBe(false);
    expect(playsAddedAudio(plan("server_remux_hls", "aac"))).toBe(false);
    expect(playsAddedAudio(plan("original_http", "dts", ""))).toBe(false);
  });

  it("is stuck when it never opened, or opened and never played", () => {
    expect(addedAudioStuck({ started: false, opening: true, paused: true })).toBe(true);
    expect(addedAudioStuck({ started: false, opening: false, paused: false })).toBe(true);
  });

  it("is not stuck once it played, or while a pause holds the first frame", () => {
    expect(addedAudioStuck({ started: true, opening: false, paused: false })).toBe(false);
    expect(addedAudioStuck({ started: false, opening: false, paused: true })).toBe(false);
  });
});
