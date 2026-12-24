import { describe, expect, it } from "vitest";
import { ArrivalRate, bitrateLabel, fileSizeLabel, StallCounter, stallsLabel } from "./nerdStats";

describe("how fast the film arrives", () => {
  it("is the buffer's growth times the film's bitrate", () => {
    const rate = new ArrivalRate();
    rate.sample(0, 100);
    expect(rate.kbps(80_000)).toBeNull();
    rate.sample(10_000, 115);
    expect(rate.kbps(80_000)).toBe(120_000);
    expect(rate.kbps(undefined)).toBeNull();
  });
  it("reads 0 when nothing arrives, and starts over after a jump", () => {
    const rate = new ArrivalRate();
    rate.sample(0, 100); rate.sample(6_000, 100);
    expect(rate.kbps(80_000)).toBe(0);
    rate.sample(7_000, 40);
    expect(rate.kbps(80_000)).toBeNull();
  });
  it("forgets what is older than twenty seconds", () => {
    const rate = new ArrivalRate();
    rate.sample(0, 0); rate.sample(1_000, 100);
    for (let s = 2; s <= 40; s += 1) rate.sample(s * 1000, 100 + s);
    expect(rate.kbps(1000)).toBeCloseTo(1000, 0);
  });
});

describe("stalls", () => {
  it("leaves out the start, a seek and a pause", () => {
    const stalls = new StallCounter();
    stalls.waiting(0, false); stalls.playing(5_000);
    stalls.seeking(6_000); stalls.waiting(6_100, false); stalls.playing(8_000);
    stalls.waiting(9_000, true);
    expect(stallsLabel(stalls.count, stalls.milliseconds(9_000))).toBe("None");
  });
  it("counts each wait and how long it lasted, one still going too", () => {
    const stalls = new StallCounter();
    stalls.playing(0);
    stalls.waiting(1_000, false); stalls.waiting(1_200, false); stalls.playing(2_500);
    stalls.waiting(5_000, false);
    expect(stallsLabel(stalls.count, stalls.milliseconds(6_000))).toBe("2 · 2.5 s in all");
  });
});

it("writes sizes and rates as people do", () => {
  expect(bitrateLabel(82_400)).toBe("82.4 Mbps");
  expect(bitrateLabel(640)).toBe("640 kbps");
  expect(bitrateLabel(0)).toBe("");
  expect(fileSizeLabel(56_800_000_000)).toBe("56.8 GB");
  expect(fileSizeLabel(undefined)).toBe("");
});
