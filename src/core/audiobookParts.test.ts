import { describe, expect, it } from "vitest";
import type { FileVersion } from "../api/playback";
import { bookLength, bookParts, partAt } from "./audiobookParts";

const part = (file_id: number | string, index: number, duration: number, group = "a"): FileVersion => ({ file_id: file_id as number, duration, presentation_kind: "multipart", presentation_group_key: group, presentation_part_index: index });

describe("bookParts (#285)", () => {
  it("places the parts end to end in part order", () => {
    const parts = bookParts([part(3, 2, 300), part(1, 0, 100), part(2, 1, 200)])!;
    expect(parts.map(entry => [entry.version.file_id, entry.start, entry.duration])).toEqual([[1, 0, 100], [2, 100, 200], [3, 300, 300]]);
    expect(bookLength(parts)).toBe(600);
  });

  it("is null for one file, or for files that aren't book parts", () => {
    expect(bookParts([part(1, 0, 100)])).toBeNull();
    expect(bookParts([{ file_id: 1, duration: 100 }, { file_id: 2, duration: 200 }])).toBeNull();
    expect(bookParts([{ ...part(1, 0, 100), presentation_kind: "audiobook_part" }, { ...part(2, 1, 100), presentation_kind: "audiobook_part" }])).not.toBeNull();
  });

  it("keeps to one variant when a part has several files", () => {
    const versions = [part(1, 0, 100, "mp3"), part(11, 0, 101, "m4b"), part(2, 1, 200, "mp3"), part(12, 1, 201, "m4b")];
    expect(bookParts(versions, "12")!.map(entry => entry.version.file_id)).toEqual([11, 12]);
    expect(bookParts(versions)!.map(entry => entry.version.file_id)).toEqual([1, 2]);
  });

  it("uses the chapters when a part has no duration, and drops a part with no length", () => {
    const noDuration: FileVersion = { ...part(2, 1, 0), duration: undefined, chapters: [{ index: 0, start_seconds: 0, end_seconds: 250 }] };
    const parts = bookParts([part(1, 0, 100), noDuration, { ...part(3, 2, 0), duration: undefined }, part(4, 3, 50)])!;
    expect(parts.map(entry => [entry.version.file_id, entry.start])).toEqual([[1, 0], [2, 100], [4, 350]]);
  });
});

describe("partAt", () => {
  const parts = bookParts([part(1, 0, 1132), part(2, 1, 865), part(3, 2, 777)])!;

  it("finds the part a book position falls in, and the time inside it", () => {
    expect(partAt(parts, 0)).toEqual({ index: 0, local: 0 });
    expect(partAt(parts, 1131)).toEqual({ index: 0, local: 1131 });
    expect(partAt(parts, 1132)).toEqual({ index: 1, local: 0 });
    expect(partAt(parts, 2000)).toEqual({ index: 2, local: 3 });
  });

  it("puts a position past the end at the end of the last part", () => {
    expect(partAt(parts, 99_999)).toEqual({ index: 2, local: 777 });
    expect(partAt(parts, -5)).toEqual({ index: 0, local: 0 });
  });
});
