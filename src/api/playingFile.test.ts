import { describe, expect, it } from "vitest";
import { playingFileId } from "./playback";

describe("playingFileId (#275)", () => {
  it("uses the file Silo is playing when it differs from the one asked for", () => {
    expect(playingFileId({ effective_media_file_id: 42 }, 7)).toBe(42);
    expect(playingFileId({ effective_media_file_id: "42" }, 7)).toBe(42);
  });

  it("falls back to the requested file without a usable answer", () => {
    expect(playingFileId(undefined, 7)).toBe(7);
    expect(playingFileId({}, 7)).toBe(7);
    expect(playingFileId({ effective_media_file_id: "" }, 7)).toBe(7);
    expect(playingFileId({ effective_media_file_id: 0 }, 7)).toBe(7);
    expect(playingFileId({ effective_media_file_id: "file-x" }, 7)).toBe(7);
    expect(playingFileId(undefined, undefined)).toBeUndefined();
  });
});
