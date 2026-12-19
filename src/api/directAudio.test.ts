import { describe, expect, it, vi } from "vitest";
import { elementAudioTrack } from "./playback";

const dts = vi.hoisted(() => ({ on: false }));
vi.mock("../platform/dtsAudio", async importOriginal => ({ ...await importOriginal<object>(), dtsDirectPlay: () => dts.on }));

describe("elementAudioTrack (#265)", () => {
  const amaze = [{ codec: "truehd" }, { codec: "ac3" }, { codec: "eac3" }, { codec: "ac3" }];

  it("is the same track when the player lists every track", () => {
    expect(elementAudioTrack(amaze, 4, 2)).toBe(2);
  });

  it("skips tracks the TV can't decode when the player leaves them out", () => {
    // webOS 22 listed 3 tracks for this file: TrueHD was missing.
    expect(elementAudioTrack(amaze, 3, 1)).toBe(0);
    expect(elementAudioTrack(amaze, 3, 3)).toBe(2);
    expect(elementAudioTrack(amaze, 3, 0)).toBeNull();
  });

  it("gives up when the lists can't be matched", () => {
    expect(elementAudioTrack(amaze, 2, 1)).toBeNull();
    expect(elementAudioTrack(amaze, 4, 7)).toBeNull();
    expect(elementAudioTrack(amaze, 4, -1)).toBeNull();
  });

  it("counts DTS tracks as playable where DTS is claimed (#273)", () => {
    const file = [{ codec: "truehd" }, { codec: "dts" }, { codec: "ac3" }];
    dts.on = true;
    expect(elementAudioTrack(file, 2, 2)).toBe(1);
    dts.on = false;
    expect(elementAudioTrack(file, 1, 2)).toBe(0);
  });
});
