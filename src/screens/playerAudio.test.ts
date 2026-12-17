import { describe, expect, it } from "vitest";
import { isAudioOnly, nowPlayingByline } from "./playerAudio";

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
