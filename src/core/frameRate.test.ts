import { describe, expect, it } from "vitest";
import { frameRateLabel, nextCadence, NO_CADENCE } from "./frameRate";

describe("frameRateLabel (#252)", () => {
  it("names the standard rates Silo reports with long decimals", () => {
    expect(frameRateLabel(23.976023976)).toBe("23.976 fps");
    expect(frameRateLabel(24)).toBe("24 fps");
    expect(frameRateLabel(25)).toBe("25 fps");
    expect(frameRateLabel(29.97002997)).toBe("29.97 fps");
    expect(frameRateLabel(59.94005994)).toBe("59.94 fps");
  });

  it("gives other rates to three places and refuses what isn't a rate", () => {
    expect(frameRateLabel(12.5)).toBe("12.5 fps");
    expect(frameRateLabel(0)).toBeUndefined();
    expect(frameRateLabel(undefined)).toBeUndefined();
    expect(frameRateLabel(Number.NaN)).toBeUndefined();
    expect(frameRateLabel("24")).toBeUndefined();
  });
});

describe("nextCadence (#252)", () => {
  it("measures from the first playing reading", () => {
    let cadence = nextCadence(NO_CADENCE, { frames: 100, at: 0, playing: true });
    expect(cadence.fps).toBeNull();
    cadence = nextCadence(cadence, { frames: 124, at: 1000, playing: true });
    expect(cadence.fps).toBeNull();
    cadence = nextCadence(cadence, { frames: 100 + 23.976 * 20, at: 20_000, playing: true });
    expect(cadence.fps).toBeCloseTo(23.976, 3);
    expect(cadence.seconds).toBe(20);
  });

  it("starts again after a pause or when the counter resets", () => {
    let cadence = nextCadence(NO_CADENCE, { frames: 0, at: 0, playing: true });
    cadence = nextCadence(cadence, { frames: 250, at: 10_000, playing: true });
    expect(cadence.fps).toBe(25);
    cadence = nextCadence(cadence, { frames: 250, at: 15_000, playing: false });
    expect(cadence).toEqual(NO_CADENCE);
    cadence = nextCadence(cadence, { frames: 260, at: 16_000, playing: true });
    expect(cadence.start?.frames).toBe(260);
    cadence = nextCadence(cadence, { frames: 5, at: 17_000, playing: true });
    expect(cadence.start?.frames).toBe(5);
    expect(cadence.fps).toBeNull();
  });

  it("gives no rate when the counter never moves, as on the TV's own player", () => {
    let cadence = nextCadence(NO_CADENCE, { frames: 0, at: 0, playing: true });
    cadence = nextCadence(cadence, { frames: 0, at: 20_000, playing: true });
    expect(cadence.fps).toBeNull();
  });
});
