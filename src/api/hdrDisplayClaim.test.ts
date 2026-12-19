import { describe, expect, it } from "vitest";
import { hdrDisplayClaim } from "./playback";

describe("hdrDisplayClaim (#310)", () => {
  it("sends the TV's own answer without the override", () => {
    expect(hdrDisplayClaim(true, false, true, "exact")).toEqual({ hdr: true, evidence: "exact" });
    expect(hdrDisplayClaim(true, false, false, "unknown")).toEqual({ hdr: false, evidence: "unknown" });
  });

  it("claims HDR as an exact answer with Force HDR Passthrough on", () => {
    expect(hdrDisplayClaim(true, true, false, "unknown")).toEqual({ hdr: true, evidence: "exact" });
    expect(hdrDisplayClaim(true, true, false, "exact")).toEqual({ hdr: true, evidence: "exact" });
  });

  it("claims no HDR with HDR off, whatever the override says", () => {
    expect(hdrDisplayClaim(false, true, true, "exact")).toEqual({ hdr: false, evidence: "exact" });
    expect(hdrDisplayClaim(false, false, true, "unknown")).toEqual({ hdr: false, evidence: "unknown" });
  });
});
