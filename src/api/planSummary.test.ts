import { describe, expect, it } from "vitest";
import { planSummaryDiagnostics } from "./playback";
import type { BufferingPlanSummary } from "../core/bufferingQuality";

const summary: BufferingPlanSummary = { planId: "p1", adoptionId: "plan:1", playedMs: 61234.6, stallCount: 2, stallTotalMs: 3400.2, stallLongestMs: 2100, deliveredKbps: 24097, mode: "ask", action: "kept" };

describe("planSummaryDiagnostics (#317)", () => {
  it("sends whole numbers as strings, with the measured throughput", () => {
    expect(planSummaryDiagnostics(summary, 41250.4)).toEqual({
      played_ms: "61235", stall_count: "2", stall_total_ms: "3400", stall_longest_ms: "2100",
      delivered_kbps: "24097", buffering_mode: "ask", buffering_action: "kept", throughput_kbps: "41250"
    });
  });

  it("leaves out what wasn't measured, and caps throughput at the server's maximum", () => {
    const quiet = planSummaryDiagnostics({ ...summary, deliveredKbps: null }, null);
    expect(quiet).not.toHaveProperty("delivered_kbps");
    expect(quiet).not.toHaveProperty("throughput_kbps");
    expect(planSummaryDiagnostics(summary, 5_000_000).throughput_kbps).toBe("1000000");
  });

  it("adds recovery evidence only when given, and headroom only when measured", () => {
    expect(planSummaryDiagnostics(summary, null)).not.toHaveProperty("clean_played_ms");
    const both = planSummaryDiagnostics(summary, null, { cleanPlayedMs: 185000.4, headroomKbps: 52000, windowMs: 190000 });
    expect(both.clean_played_ms).toBe("185000");
    expect(both.headroom_kbps).toBe("52000");
    expect(planSummaryDiagnostics(summary, null, { cleanPlayedMs: 9000, headroomKbps: null, windowMs: 9000 })).not.toHaveProperty("headroom_kbps");
  });
});
