import { describe, expect, it } from "vitest";
import type { FileVersion } from "../api/playback";
import { is4kFile, isImageSubtitleAt, lowerVersion } from "./lowerVersion";

const uhd: FileVersion = { file_id: 1, resolution: "2160p",
  audio_tracks: [{ index: 1, codec: "truehd", language: "eng" }, { index: 2, codec: "dts", language: "fre" }],
  subtitle_tracks: [{ index: 3, codec: "hdmv_pgs_subtitle", language: "eng" }, { index: 4, codec: "hdmv_pgs_subtitle", language: "eng", forced: true }] as FileVersion["subtitle_tracks"] };
const hd: FileVersion = { file_id: 2, resolution: "1080p",
  audio_tracks: [{ index: 1, codec: "ac3", language: "fr" }, { index: 2, codec: "dts", language: "en" }],
  subtitle_tracks: [{ index: 3, codec: "hdmv_pgs_subtitle", language: "en" }, { index: 4, codec: "subrip", language: "en" }] as FileVersion["subtitle_tracks"] };
const small: FileVersion = { file_id: 3, resolution: "720p" };
const cut: FileVersion = { file_id: 4, resolution: "1080p", edition_raw: "Extended", edition_key: "extended" };

describe("lowerVersion", () => {
  it("picks the best file up to 1080p", () => {
    expect(lowerVersion({ versions: [small, uhd, hd] }, uhd)?.version.file_id).toBe(2);
  });

  it("finds the audio and subtitles again by language, text before images", () => {
    expect(lowerVersion({ versions: [uhd, hd] }, uhd, 1, 0)).toMatchObject({ audioIndex: 2, subtitleIndex: 1 });
    expect(lowerVersion({ versions: [uhd, hd] }, uhd, 2, 1)).toMatchObject({ audioIndex: 1, subtitleIndex: -1 });
    expect(lowerVersion({ versions: [uhd, hd] }, uhd, undefined, -1)).toMatchObject({ audioIndex: undefined, subtitleIndex: -1 });
  });

  it("says when no 1080p file has the subtitles, and prefers one that does", () => {
    const bare: FileVersion = { file_id: 5, resolution: "1080p" };
    expect(lowerVersion({ versions: [uhd, bare] }, uhd, 1, 0)).toMatchObject({ version: { file_id: 5 }, subtitleIndex: -1, subtitleLost: true });
    expect(lowerVersion({ versions: [uhd, bare] }, uhd, 1, -1)?.subtitleLost).toBe(false);
    expect(lowerVersion({ versions: [uhd, bare, hd] }, uhd, 1, 0)).toMatchObject({ version: { file_id: 2 }, subtitleLost: false });
  });

  it("knows image subtitles by their index", () => {
    expect(isImageSubtitleAt(uhd, 0)).toBe(true);
    expect(isImageSubtitleAt(hd, 1)).toBe(false);
    expect(isImageSubtitleAt(uhd, -1)).toBe(false);
  });

  it("keeps to the same edition, and to 4K files", () => {
    expect(lowerVersion({ versions: [uhd, cut] }, uhd)).toBeNull();
    expect(lowerVersion({ versions: [uhd, hd] }, hd)).toBeNull();
    expect(is4kFile(hd)).toBe(false);
  });
});
