import { describe, expect, it } from "vitest";
import { decideCommand, fallbackAfterSeek, loopDecision, rateFor, referencePositionAt, RoomReloadBudget } from "./roomCatchup";
import { nextPingDelayMs, RoomClockEstimator } from "./roomClock";

describe("rateFor", () => {
  it("clamps between 1% and 4% in half-percent steps", () => {
    expect(rateFor(0)).toBe(1);
    expect(rateFor(Number.NaN)).toBe(1);
    expect(rateFor(0.1)).toBe(1.01);
    expect(rateFor(-0.1)).toBe(0.99);
    expect(rateFor(0.5)).toBe(1.02);
    expect(rateFor(10)).toBe(1.04);
    expect(rateFor(-10)).toBe(0.96);
  });
});

describe("referencePositionAt", () => {
  it("advances only while the room plays, from execute_at", () => {
    expect(referencePositionAt({ positionSeconds: 10, executeAtServerMs: 1_000, playing: true }, 3_500)).toBe(12.5);
    expect(referencePositionAt({ positionSeconds: 10, executeAtServerMs: 1_000, playing: true }, 500)).toBe(10);
    expect(referencePositionAt({ positionSeconds: 10, executeAtServerMs: 1_000, playing: false }, 9_000)).toBe(10);
  });
});

describe("decideCommand", () => {
  const play = { action: "play" as const, commandPlays: true, targetReachableInPlace: false };
  it("always seeks for a room seek", () => {
    expect(decideCommand({ ...play, action: "seek", driftSeconds: 0, memberPlaying: true })).toEqual({ kind: "seek" });
  });
  it("leaves a playing member inside the deadband alone and nudges beyond it", () => {
    expect(decideCommand({ ...play, driftSeconds: 0.3, memberPlaying: true }).kind).toBe("none");
    expect(decideCommand({ ...play, driftSeconds: 2, memberPlaying: true })).toEqual({ kind: "nudge", rate: 1.04 });
  });
  it("seeks or reloads a playing member far behind, sooner for the host", () => {
    expect(decideCommand({ ...play, driftSeconds: 6, memberPlaying: true }).kind).toBe("seek-or-reload");
    expect(decideCommand({ ...play, driftSeconds: 3, memberPlaying: true, host: true }).kind).toBe("seek-or-reload");
    expect(decideCommand({ ...play, driftSeconds: 3, memberPlaying: true }).kind).toBe("nudge");
  });
  it("seeks in place instead of nudging where the rate is ignored", () => {
    expect(decideCommand({ ...play, driftSeconds: 2, memberPlaying: true, rateCapable: false, targetReachableInPlace: true }).kind).toBe("seek");
    expect(decideCommand({ ...play, driftSeconds: 2, memberPlaying: true, rateCapable: false }).kind).toBe("seek-or-reload");
    expect(decideCommand({ ...play, driftSeconds: 0.8, memberPlaying: true, rateCapable: false }).kind).toBe("none");
  });
  it("seeks a member at rest only for a large or cheap gap", () => {
    const pause = { action: "pause" as const, commandPlays: false, memberPlaying: false };
    expect(decideCommand({ ...pause, driftSeconds: 3, targetReachableInPlace: false }).kind).toBe("none");
    expect(decideCommand({ ...pause, driftSeconds: 3, targetReachableInPlace: true }).kind).toBe("seek");
    expect(decideCommand({ ...pause, driftSeconds: 6, targetReachableInPlace: false }).kind).toBe("seek");
  });
});

describe("loopDecision", () => {
  it("starts beyond 0.4 s and keeps nudging down to 0.1 s", () => {
    expect(loopDecision(0.3, false).kind).toBe("none");
    expect(loopDecision(0.3, true).kind).toBe("nudge");
    expect(loopDecision(0.05, true).kind).toBe("none");
  });
  it("only seeks in place where the rate is ignored", () => {
    expect(loopDecision(2, false, false, false).kind).toBe("none");
    expect(loopDecision(2, false, false, true).kind).toBe("seek");
  });
});

describe("fallbackAfterSeek", () => {
  it("aims ahead by the shortfall, capped at the host band, and backs off when it keeps missing", () => {
    expect(fallbackAfterSeek(0, 1_000, 1.5)).toEqual({ leadSeconds: 1.5, intervalMs: 2_000 });
    expect(fallbackAfterSeek(1.5, 2_000, 1.5)).toEqual({ leadSeconds: 2, intervalMs: 4_000 });
    expect(fallbackAfterSeek(2, 16_000, 2)).toEqual({ leadSeconds: 2, intervalMs: 16_000 });
    expect(fallbackAfterSeek(1, 8_000, 0.2)).toEqual({ leadSeconds: 1.2, intervalMs: 1_000 });
  });
});

describe("RoomReloadBudget", () => {
  it("runs one reload at a time and spaces the next by its backoff", () => {
    const budget = new RoomReloadBudget();
    expect(budget.allowed(0)).toBe(true);
    expect(budget.begin(100, 0)).toBe(100);
    budget.noteLoading();
    expect(budget.allowed(1_000)).toBe(false);
    expect(budget.landed(100.5)).toBe(true);
    budget.land(3_000);
    expect(budget.allowed(12_999)).toBe(false);
    expect(budget.allowed(13_000)).toBe(true);
    // The next aims ahead by the 3 s the first took.
    expect(budget.begin(200, 13_000)).toBe(203);
    budget.abandon(13_500);
    // Second attempt: 20 s.
    expect(budget.allowed(33_499)).toBe(false);
    expect(budget.allowed(33_500)).toBe(true);
  });
  it("never aims past the end", () => {
    const budget = new RoomReloadBudget();
    budget.begin(10, 0);
    budget.noteLoading();
    budget.land(5_000);
    budget.settle();
    expect(budget.begin(98, 20_000, 100)).toBe(100);
  });
  it("treats a reload that never lands as over after 30 s", () => {
    const budget = new RoomReloadBudget();
    budget.begin(10, 0);
    expect(budget.stale(29_999)).toBe(false);
    expect(budget.stale(30_000)).toBe(true);
    budget.expire(30_000);
    expect(budget.allowed(30_000)).toBe(true);
  });
});

describe("RoomClockEstimator", () => {
  it("takes the offset of the shortest round trip", () => {
    const clock = new RoomClockEstimator();
    // Server 5 s ahead; 100 ms round trip.
    expect(clock.record(1_000, 6_050, 6_050, 1_100, 1_100)).toBe(true);
    expect(clock.estimate.offsetMs).toBe(5_000);
    expect(clock.estimate.rttMs).toBe(100);
    // A slower sample with a slightly different offset doesn't replace it.
    clock.record(2_000, 7_100, 7_100, 2_300, 2_300);
    expect(clock.estimate.offsetMs).toBe(5_000);
    // A faster one does.
    clock.record(3_000, 8_015, 8_015, 3_020, 3_020);
    expect(clock.estimate.offsetMs).toBe(5_005);
    expect(clock.sampleCount).toBe(3);
  });
  it("refuses impossible round trips", () => {
    const clock = new RoomClockEstimator();
    expect(clock.record(1_000, 2_000, 1_900, 1_100, 1_100)).toBe(false);
    expect(clock.record(1_000, 2_000, 2_000, 900, 900)).toBe(false);
    expect(clock.record(1_000, 2_000, 2_000, 7_000, 7_000)).toBe(false);
    expect(clock.estimate.offsetMs).toBeNull();
  });
  it("starts over when the clock steps", () => {
    const clock = new RoomClockEstimator();
    clock.record(1_000, 6_050, 6_050, 1_100, 1_100);
    clock.record(2_000, 2_050, 2_050, 2_100, 2_100);
    expect(clock.estimate.offsetMs).toBe(0);
    expect(clock.sampleCount).toBe(1);
  });
  it("starts over when the wall clock jumps against the monotonic clock", () => {
    const clock = new RoomClockEstimator();
    clock.record(1_000, 6_050, 6_050, 1_100, 1_100);
    expect(clock.checkContinuity(60_000, 1_200)).toBe(true);
    expect(clock.estimate.offsetMs).toBeNull();
  });
  it("pings every 2 s until four samples, then every 15 s", () => {
    expect(nextPingDelayMs(0)).toBe(2_000);
    expect(nextPingDelayMs(3)).toBe(2_000);
    expect(nextPingDelayMs(4)).toBe(15_000);
  });
});
