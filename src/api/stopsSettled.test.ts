import { describe, expect, it, vi } from "vitest";
import { stopsSettled, trackStop } from "./playback";

describe("stopsSettled (#255)", () => {
  it("answers at once when no stop is in flight", async () => {
    await expect(stopsSettled(10)).resolves.toBeUndefined();
  });

  it("waits for a stop to answer before a start goes out", async () => {
    let answer!: () => void;
    void trackStop(new Promise<void>(resolve => { answer = resolve; }));
    const order: string[] = [];
    const waiting = stopsSettled(10_000).then(() => order.push("start"));
    await Promise.resolve();
    order.push("stopped");
    answer();
    await waiting;
    expect(order).toEqual(["stopped", "start"]);
  });

  it("counts a refused stop as settled", async () => {
    void trackStop(Promise.reject(new Error("410")).catch(error => { throw error; })).catch(() => undefined);
    await expect(stopsSettled(10_000)).resolves.toBeUndefined();
  });

  it("stops waiting for a stop that never answers", async () => {
    vi.useFakeTimers();
    void trackStop(new Promise(() => undefined));
    const waiting = stopsSettled(3000);
    vi.advanceTimersByTime(3000);
    await expect(waiting).resolves.toBeUndefined();
    // Retired once its time is up: the next start doesn't wait for it again.
    let later = false;
    void stopsSettled(3000).then(() => { later = true; });
    await Promise.resolve();
    expect(later).toBe(true);
    vi.useRealTimers();
  });
});
