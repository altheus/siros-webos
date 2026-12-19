import { describe, expect, it } from "vitest";
import { MAX_REPORT_URL, reportProblemUrl } from "./reportProblem";
import { describeTv, webosName } from "../platform/tvInfo";

describe("reportProblemUrl", () => {
  it("fills in the version, build number, commit and TV", () => {
    const url = new URL(reportProblemUrl({ version: "1.3.0", build: "712", commit: "abc1234" }, "LG OLED55C24LA, webOS 22 (7.3.0)"));
    expect(url.origin + url.pathname).toBe("https://github.com/wjbeckett/hopper-webos/issues/new");
    expect(url.searchParams.get("template")).toBe("bug_report.yml");
    expect(url.searchParams.get("hopper")).toBe("1.3.0 (build 712, abc1234)");
    expect(url.searchParams.get("tv")).toBe("LG OLED55C24LA, webOS 22 (7.3.0)");
    expect(Array.from(url.searchParams.keys())).toEqual(["template", "hopper", "tv"]);
  });

  it("leaves out what isn't known", () => {
    const url = new URL(reportProblemUrl({ version: "1.0.412" }, ""));
    expect(url.searchParams.get("hopper")).toBe("1.0.412");
    expect(url.searchParams.has("tv")).toBe(false);
  });

  it("stays short enough for a QR code a phone reads across a room", () => {
    expect(reportProblemUrl({ version: "1.0.412", commit: "abc1234" }, "LG OLED65G4WLA, webOS 24 (9.2.0)").length).toBeLessThan(200);
  });
});

describe("reportProblemUrl with a playback summary (#269)", () => {
  it("puts the summary in the playback field", () => {
    const url = new URL(reportProblemUrl({ version: "1.0.570" }, "LG", ["TV HDR: answered true", "Plan 21:30 original_http/mkv"]));
    expect(url.searchParams.get("playback")).toBe("TV HDR: answered true\nPlan 21:30 original_http/mkv");
  });

  it("drops the oldest plans first to stay within the QR code's size", () => {
    const plans = Array.from({ length: 30 }, (_, i) => `Plan 21:${String(i).padStart(2, "0")} server_transcode_hls/hls; src mkv hevc 2160p DV8.1 40M; why dynamic_range_unsupported`);
    const url = reportProblemUrl({ version: "1.0.570" }, "LG", ["TV HDR: no reply", "Sent: unknown, hdr10 false", ...plans]);
    expect(url.length).toBeLessThanOrEqual(MAX_REPORT_URL);
    const kept = new URL(url).searchParams.get("playback")!.split("\n");
    expect(kept.slice(0, 2)).toEqual(["TV HDR: no reply", "Sent: unknown, hdr10 false"]);
    expect(kept[kept.length - 1]).toBe(plans[29]);
  });
});

describe("webosName", () => {
  it("names webOS 22 and later by year", () => {
    expect(webosName("7.3.0")).toBe("webOS 22 (7.3.0)");
    expect(webosName("9.2.0")).toBe("webOS 24 (9.2.0)");
  });

  it("keeps webOS 6's own number", () => {
    expect(webosName("6.3.0")).toBe("webOS 6.3.0");
  });

  it("gives nothing for a missing or odd value", () => {
    expect(webosName(undefined)).toBeUndefined();
    expect(webosName("unknown")).toBeUndefined();
  });

  it("describes the TV from what is known", () => {
    expect(describeTv({ model: "OLED55C24LA", webos: "webOS 22 (7.3.0)" })).toBe("LG OLED55C24LA, webOS 22 (7.3.0)");
    expect(describeTv({})).toBe("");
  });
});
