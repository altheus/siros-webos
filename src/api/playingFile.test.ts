import { describe, expect, it } from "vitest";
import { playingFileId, playingVersion } from "./playback";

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

describe("playingVersion (#277)", () => {
  const a = { file_id: 7, label: "A" };
  const b = { file_id: 42, label: "B" };

  it("is the version Silo plays when it is one of the title's versions", () => {
    expect(playingVersion([a, b], { effective_media_file_id: 42 }, a)).toBe(b);
    // Watch detail ids come as strings.
    const c = { file_id: "7" as unknown as number, label: "C" };
    const d = { file_id: "42" as unknown as number, label: "D" };
    expect(playingVersion([c, d], { effective_media_file_id: 42 }, c)).toBe(d);
    expect(playingVersion([c, d], { effective_media_file_id: "7" }, c)).toBe(c);
  });

  it("stays on the requested version otherwise", () => {
    expect(playingVersion([a, b], undefined, a)).toBe(a);
    expect(playingVersion([a, b], { effective_media_file_id: 7 }, a)).toBe(a);
    expect(playingVersion([a], { effective_media_file_id: 42 }, a)).toBe(a);
    expect(playingVersion(undefined, { effective_media_file_id: 42 }, a)).toBe(a);
    expect(playingVersion([a, b], { effective_media_file_id: 42 }, undefined)).toBe(b);
    expect(playingVersion(undefined, undefined, undefined)).toBeUndefined();
  });
});
