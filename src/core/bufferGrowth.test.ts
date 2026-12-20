import { describe, expect, it } from "vitest";
import { BufferGrowthMeter } from "./bufferGrowth";

function meterAt() {
  let now = 0;
  const meter = new BufferGrowthMeter(() => now);
  return { meter, advance: (ms: number) => { now += ms; } };
}

describe("BufferGrowthMeter", () => {
  it("has no estimate before media arrives", () => {
    const { meter, advance } = meterAt();
    advance(5_000);
    meter.sample(0, null);
    expect(meter.kbps(8_000)).toBeNull();
  });

  it("estimates a slow link from the buffer of a start", () => {
    // 9 s of an 8557 kbps stream in 60 s, as on a 512 kbps link.
    const { meter, advance } = meterAt();
    for (let s = 1; s <= 60; s++) {
      advance(1_000);
      meter.sample(0, (9 * s) / 60);
    }
    expect(meter.kbps(8_557)).toBe(1_284);
  });

  it("counts the plan's first range from the playhead", () => {
    const { meter, advance } = meterAt();
    advance(2_000);
    meter.sample(120, 124);
    expect(meter.kbps(1_000)).toBe(2_000);
  });

  it("counts nothing a seek lands in, only what arrives after", () => {
    const { meter, advance } = meterAt();
    advance(1_000);
    meter.sample(0, 1);
    meter.jump();
    meter.sample(300, 330);
    advance(1_000);
    meter.sample(300, 331);
    expect(meter.kbps(1_000)).toBe(1_000);
  });

  it("starts over for a new plan", () => {
    const { meter, advance } = meterAt();
    advance(1_000);
    meter.sample(0, 20);
    meter.restart();
    advance(1_000);
    meter.sample(0, 21);
    expect(meter.kbps(1_000)).toBe(21_000);
  });

  it("has no estimate without the plan's bitrate", () => {
    const { meter, advance } = meterAt();
    advance(1_000);
    meter.sample(0, 2);
    expect(meter.kbps(null)).toBeNull();
  });
});

describe("BufferGrowthMeter and a new plan's first seek", () => {
  it("counts the first range after a seek that came before any sample: a new plan's buffer all arrived after it was adopted", () => {
    // A resume: the range appears only at the start position, after the player seeks there.
    let now = 0;
    const meter = new BufferGrowthMeter(() => now);
    now = 4_000;
    meter.jump();
    meter.sample(3_000, 3_008);
    expect(meter.kbps(1_000)).toBe(2_000);
  });
});
