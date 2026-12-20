import { describe, expect, it } from "vitest";
import { decideSeek } from "./seekPolicy";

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
