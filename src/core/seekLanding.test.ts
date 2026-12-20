import { describe, expect, it } from "vitest";
import { nextSeekStep } from "./seekLanding";

describe("nextSeekStep", () => {
  it("keeps a skip that landed a little short on a keyframe", () => {
    expect(nextSeekStep({ from: 50.6, target: 80.6, attempt: 0 }, 79.2, 640)).toBeNull();
    expect(nextSeekStep({ from: 150.4, target: 180.4, attempt: 0 }, 170.7, 640)).toBeNull();
  });
  it("steps on when a skip forward barely moved", () => {
    expect(nextSeekStep({ from: 177, target: 207, attempt: 0 }, 177, 640)).toBe(222);
    expect(nextSeekStep({ from: 177, target: 207, attempt: 1 }, 177, 640)).toBe(237);
    expect(nextSeekStep({ from: 177, target: 207, attempt: 2 }, 177, 640)).toBe(267);
  });
  it("stops after three steps", () => {
    expect(nextSeekStep({ from: 177, target: 207, attempt: 3 }, 177, 640)).toBeNull();
  });
  it("leaves skips back alone", () => {
    expect(nextSeekStep({ from: 200, target: 190, attempt: 0 }, 170, 640)).toBeNull();
  });
  it("never steps past the end", () => {
    expect(nextSeekStep({ from: 600, target: 630, attempt: 0 }, 600, 640)).toBe(639);
    expect(nextSeekStep({ from: 638.5, target: 639, attempt: 0 }, 638.5, 640)).toBeNull();
  });
});
