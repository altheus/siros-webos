import { describe, expect, it } from "vitest";
import { decideSeek, mountedStreamRange } from "./seekPolicy";

const base = { timeline_offset_seconds: 0, can_seek_anywhere: false, seek_restoration: "player_position" };

describe("decideSeek", () => {
  it("seeks a direct-played file in place inside its seekable range", () => {
    expect(decideSeek(base, 207, { start: 0, end: 640 })).toEqual({ kind: "native", playerSeconds: 207 });
  });
  it("reanchors when nothing proves the target is seekable", () => {
    expect(decideSeek(base, 207)).toEqual({ kind: "reanchor", reason: "unknown_window" });
    expect(decideSeek(base, 700, { start: 0, end: 640 })).toEqual({ kind: "reanchor", reason: "unknown_window" });
  });
  it("trusts can_seek_anywhere without a window", () => {
    expect(decideSeek({ ...base, can_seek_anywhere: true, timeline_offset_seconds: 100 }, 130)).toEqual({ kind: "native", playerSeconds: 30 });
  });
  it("seeks in place inside a complete window even when can_seek_anywhere is false", () => {
    expect(decideSeek({ ...base, seek_window_start_seconds: 0, seek_window_end_seconds: 600 }, 300)).toEqual({ kind: "native", playerSeconds: 300 });
  });
  it("keeps known bounds even when can_seek_anywhere is true", () => {
    expect(decideSeek({ ...base, can_seek_anywhere: true, seek_window_start_seconds: 100, seek_window_end_seconds: 600 }, 50)).toEqual({ kind: "reanchor", reason: "outside_window" });
  });
  it("reanchors on an unknown restoration or an invalid window", () => {
    expect(decideSeek({ ...base, can_seek_anywhere: true, seek_restoration: "later" }, 10)).toEqual({ kind: "reanchor", reason: "unknown_restoration" });
    expect(decideSeek({ ...base, seek_window_start_seconds: 600, seek_window_end_seconds: 100 }, 300)).toEqual({ kind: "reanchor", reason: "invalid_window" });
  });
  it("reanchors a target before the mounted stream's origin", () => {
    expect(decideSeek({ ...base, can_seek_anywhere: true, timeline_offset_seconds: 120 }, 60)).toEqual({ kind: "reanchor", reason: "invalid_mapping" });
  });
});

describe("mountedStreamRange", () => {
  const ranges = (...list: [number, number][]) => ({ length: list.length, start: (i: number) => list[i][0], end: (i: number) => list[i][1] });
  // A resumed remux as Silo plans it: a window with a start and no end, and a clock from 0.
  const remux = { timeline_offset_seconds: 1000, can_seek_anywhere: false, seek_window_start_seconds: 1000, seek_restoration: "source_position" };

  it("seeks in place to what is buffered", () => {
    const mounted = mountedStreamRange({ buffered: ranges([0, 55]), seekable: ranges() }, 1000, 1050);
    expect(mounted).toEqual({ start: 1000, end: 1054, source: "buffered" });
    expect(decideSeek(remux, 1050, mounted)).toEqual({ kind: "native", playerSeconds: 50 });
  });
  it("finds the range that holds the target, not the last one", () => {
    expect(mountedStreamRange({ buffered: ranges([0, 20], [40, 60]), seekable: ranges() }, 0, 10)?.source).toBe("buffered");
    expect(mountedStreamRange({ buffered: ranges([0, 20], [40, 60]), seekable: ranges() }, 0, 30)).toBeNull();
  });
  it("seeks in place to listed segments, but not at the playlist's growing end", () => {
    expect(mountedStreamRange({ buffered: ranges([0, 25]), seekable: ranges([0, 300]) }, 1000, 1040)).toEqual({ start: 1000, end: 1290, source: "seekable" });
    expect(mountedStreamRange({ buffered: ranges([0, 25]), seekable: ranges([0, 45]) }, 1000, 1040)).toBeNull();
  });
  it("takes an endless or empty range as no proof", () => {
    expect(mountedStreamRange({ buffered: ranges([0, 13]), seekable: ranges([0, Number.POSITIVE_INFINITY]) }, 0, 40)).toBeNull();
    expect(mountedStreamRange({ buffered: ranges(), seekable: ranges([0, 0]) }, 0, 5)).toBeNull();
  });
  it("leaves a target before the stream's start to Silo", () => {
    const mounted = mountedStreamRange({ buffered: ranges([0, 55]), seekable: ranges([0, 300]) }, 1000, 995);
    expect(mounted).toBeNull();
    expect(decideSeek(remux, 995, mounted)).toEqual({ kind: "reanchor", reason: "outside_window" });
  });
});
