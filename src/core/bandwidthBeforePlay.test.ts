import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Session } from "../types";
import type { SpeedTestControl } from "../api/playbackConnection";

/** The test's download: resolves when cut, or when `finish` is called. */
let finish: (() => void) | null = null;
const runSpeedTest = vi.fn((_session: Session, _manual: boolean, control: SpeedTestControl) => new Promise<{ kbps: number; saved: boolean }>(resolve => {
  control.started = performance.now();
  control.cut = () => { control.wasCut = true; resolve({ kbps: 400, saved: true }); };
  finish = () => resolve({ kbps: 30_000, saved: true });
}));

vi.mock("../api/playback", () => ({
  recoveryFeatureOn: () => true,
  bandwidthProbeSettings: async () => ({ automatic: true, maxAgeSeconds: null, targetKbps: null })
}));
vi.mock("../api/playbackConnection", () => ({
  runSpeedTest: (...args: unknown[]) => runSpeedTest(...(args as [Session, boolean, SpeedTestControl])),
  getPlaybackConnection: async () => ({ connection: "regular", learned_limit: null }),
  onConnectionRead: () => undefined
}));

const session = { serverUrl: "https://silo.test", profileId: "p" } as Session;
const KEY = "hopper-bandwidth-probe-v1";
const keep = (ageMs: number) => localStorage.setItem(KEY, JSON.stringify({ [session.serverUrl]: { kbps: 64_000, at: Date.now() - ageMs, lifetimeMs: 7 * 86_400_000 } }));

describe("the speed check before play (#352)", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    vi.setSystemTime(new Date("2026-12-20T10:00:00Z"));
    runSpeedTest.mockClear();
    finish = null;
    localStorage.clear();
  });
  afterEach(() => vi.useRealTimers());

  it("leaves a reading under 15 minutes old alone", async () => {
    const { checkSpeedBeforePlay } = await import("./bandwidthProbe");
    keep(14 * 60_000);
    checkSpeedBeforePlay(session);
    await vi.advanceTimersByTimeAsync(0);
    expect(runSpeedTest).not.toHaveBeenCalled();
  });

  it("tests again when the reading is older, and keeps the new one", async () => {
    const { checkSpeedBeforePlay, freshProbeKbps } = await import("./bandwidthProbe");
    keep(16 * 60_000);
    checkSpeedBeforePlay(session);
    await vi.advanceTimersByTimeAsync(0);
    expect(runSpeedTest).toHaveBeenCalledTimes(1);
    finish?.();
    await vi.advanceTimersByTimeAsync(0);
    expect(freshProbeKbps(session)).toBe(30_000);
  });

  it("never runs for a borrowed sign-in", async () => {
    const { checkSpeedBeforePlay } = await import("./bandwidthProbe");
    checkSpeedBeforePlay({ ...session, temporary: {} } as unknown as Session);
    await vi.advanceTimersByTimeAsync(0);
    expect(runSpeedTest).not.toHaveBeenCalled();
  });

  it("cuts a running test short at a start, once it has run 2 s, and keeps what it measured", async () => {
    const { checkSpeedBeforePlay, speedTestSettled, freshProbeKbps } = await import("./bandwidthProbe");
    checkSpeedBeforePlay(session);
    await vi.advanceTimersByTimeAsync(0);
    let settled = false;
    void speedTestSettled().then(() => { settled = true; });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1_100);
    expect(settled).toBe(true);
    expect(freshProbeKbps(session)).toBe(400);
  });

  it("does not hold a start when no test is running", async () => {
    const { speedTestSettled } = await import("./bandwidthProbe");
    let settled = false;
    void speedTestSettled().then(() => { settled = true; });
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toBe(true);
  });
});
