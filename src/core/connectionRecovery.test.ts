import { describe, expect, it } from "vitest";
import { headroomKbps, RecoveryWindow, unionMs } from "./connectionRecovery";

const seg = (first: number, ms: number, bytes = 1_000_000) => ({ bytes, first, last: first + ms });

describe("unionMs", () => {
  it("counts overlapping spans once", () => {
    expect(unionMs([{ first: 0, last: 100 }, { first: 50, last: 150 }, { first: 200, last: 250 }])).toBe(200);
  });
  it("counts a span inside another once", () => {
    expect(unionMs([{ first: 0, last: 100 }, { first: 10, last: 20 }])).toBe(100);
  });
});

describe("headroomKbps", () => {
  it("is 0.4 of bytes over the union, floored", () => {
    // 8 segments of 1,000,000 bytes, 100 ms each, back to back: 64,000,000 bits over 800 ms.
    const segments = Array.from({ length: 8 }, (_, i) => seg(i * 100, 100));
    expect(headroomKbps(segments)).toBe(Math.floor((0.4 * 8_000_000 * 8) / 800));
  });
  it("needs eight counted segments", () => {
    expect(headroomKbps(Array.from({ length: 7 }, (_, i) => seg(i * 100, 100)))).toBeNull();
  });
  it("leaves out small and instant segments", () => {
    const segments = [
      ...Array.from({ length: 7 }, (_, i) => seg(i * 100, 100)),
      seg(800, 100, 262_143),
      seg(900, 9)
    ];
    expect(headroomKbps(segments)).toBeNull();
  });
  it("counts a segment of exactly the minimums", () => {
    const segments = Array.from({ length: 8 }, (_, i) => seg(i * 20, 13, 262_144));
    expect(headroomKbps(segments)).toBe(Math.floor((0.4 * 262_144 * 8 * 8) / 104));
  });
  it("needs 100 ms of receiving time, overlaps counted once", () => {
    // Eight 20 ms segments all at once: 20 ms of union.
    expect(headroomKbps(Array.from({ length: 8 }, () => seg(0, 20)))).toBeNull();
  });
  it("clamps to 1,000,000", () => {
    const segments = Array.from({ length: 8 }, (_, i) => seg(i * 13, 13, 100_000_000));
    expect(headroomKbps(segments)).toBe(1_000_000);
  });
});

describe("RecoveryWindow", () => {
  function setup() {
    let now = 0;
    const window = new RecoveryWindow(() => now);
    return { window, advance: (ms: number) => { now += ms; }, at: () => now };
  }

  it("counts playing time and stops the clock while held", () => {
    const { window, advance } = setup();
    window.playing();
    advance(60_000);
    window.held();
    advance(5_000);
    window.playing();
    advance(70_000);
    expect(window.evidence().cleanPlayedMs).toBe(130_000);
  });

  it("starts over at a stall, a pause or an outage", () => {
    const { window, advance } = setup();
    window.playing();
    advance(200_000);
    window.interrupted();
    expect(window.evidence().cleanPlayedMs).toBe(0);
    advance(10_000);
    expect(window.evidence().cleanPlayedMs).toBe(0);
    window.playing();
    advance(30_000);
    expect(window.evidence().cleanPlayedMs).toBe(30_000);
  });

  it("keeps the window at the end of the media", () => {
    const { window, advance } = setup();
    window.playing();
    advance(150_000);
    window.held();
    advance(30_000);
    expect(window.evidence().cleanPlayedMs).toBe(150_000);
  });

  it("restarts the clock from now when a plan is adopted while playing", () => {
    const { window, advance } = setup();
    window.playing();
    advance(50_000);
    window.restart();
    advance(20_000);
    expect(window.evidence().cleanPlayedMs).toBe(20_000);
  });

  it("drops segments received before the window started", () => {
    const { window, advance, at } = setup();
    advance(1_000);
    for (let i = 0; i < 8; i++) window.segment(1_000_000, i * 100, i * 100 + 100);
    window.interrupted();
    expect(window.evidence().headroomKbps).toBeNull();
    for (let i = 0; i < 8; i++) window.segment(1_000_000, at() + i * 100, at() + i * 100 + 100);
    expect(window.evidence().headroomKbps).toBe(32_000);
  });
  it("reports how long ago the window started, holds included", () => {
    const { window, advance } = setup();
    window.playing();
    advance(10_000);
    window.held();
    advance(30_000);
    window.playing();
    advance(5_000);
    expect(window.evidence()).toMatchObject({ cleanPlayedMs: 15_000, windowMs: 45_000 });
  });
});
