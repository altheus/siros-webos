import { describe, expect, it } from "vitest";
import { outgrownReading } from "./bandwidthProbe";

describe("outgrownReading (#317)", () => {
  const now = 10_000_000;
  const reading = { kbps: 8000, at: now - 600_000, targetKbps: 50_000 };

  it("is outgrown by 25% headroom after two clean minutes that began after the reading", () => {
    expect(outgrownReading(reading, 10_000, 120_000, now)).toBe(true);
  });
  it("needs the full 25%", () => {
    expect(outgrownReading(reading, 9_999, 120_000, now)).toBe(false);
  });
  it("ignores a clean play under two minutes", () => {
    expect(outgrownReading(reading, 20_000, 119_999, now)).toBe(false);
  });
  it("keeps a reading taken during the clean play", () => {
    expect(outgrownReading({ ...reading, at: now - 60_000 }, 20_000, 120_000, now)).toBe(false);
  });
  it("keeps a reading at or above the probe target", () => {
    expect(outgrownReading({ ...reading, targetKbps: 8000 }, 20_000, 120_000, now)).toBe(false);
  });
});
