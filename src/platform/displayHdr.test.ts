import { describe, expect, it } from "vitest";
import { mediaQueryHdr, readHdrConfig } from "./displayHdr";
import { degradationCodes } from "../api/playback";

describe("readHdrConfig (#267)", () => {
  it("reads a boolean answer", () => {
    expect(readHdrConfig({ returnValue: true, configs: { "tv.model.supportHDR": true } }).value).toBe(true);
    expect(readHdrConfig({ returnValue: true, configs: { "tv.model.supportHDR": false } }).value).toBe(false);
  });

  it("reads an answer given as text or a number", () => {
    expect(readHdrConfig({ returnValue: true, configs: { "tv.model.supportHDR": "true" } }).value).toBe(true);
    expect(readHdrConfig({ returnValue: true, configs: { "tv.model.supportHDR": " FALSE " } }).value).toBe(false);
    expect(readHdrConfig({ returnValue: true, configs: { "tv.model.supportHDR": 1 } }).value).toBe(true);
  });

  it("gives no answer, with the reason, when the TV doesn't say", () => {
    expect(readHdrConfig(null)).toEqual({ value: null, detail: "no reply" });
    expect(readHdrConfig({ returnValue: false, errorCode: -1, errorText: "Denied" })).toEqual({ value: null, detail: "refused: -1 Denied" });
    expect(readHdrConfig({ returnValue: true, configs: {}, missingConfigs: ["tv.model.supportHDR"] }).detail).toContain("missing: tv.model.supportHDR");
    expect(readHdrConfig({ returnValue: true, configs: { "tv.model.supportHDR": "yes" } }).value).toBeNull();
  });
});

describe("mediaQueryHdr (#267)", () => {
  it("answers where the browser understands dynamic-range", () => {
    expect(mediaQueryHdr(query => query === "(dynamic-range: high)")).toBe(true);
    expect(mediaQueryHdr(query => query === "(dynamic-range: standard)")).toBe(false);
  });

  it("gives no answer where it doesn't (Chrome 87 matches neither)", () => {
    expect(mediaQueryHdr(() => false)).toBeNull();
    expect(mediaQueryHdr(() => { throw new Error("no matchMedia"); })).toBeNull();
  });
});

describe("degradationCodes", () => {
  it("reads the contract's objects and bare codes", () => {
    expect(degradationCodes({ degradation_warnings: [{ code: "quality_reduction_unavailable", message: "…" }, "dolby_vision_removed"] }))
      .toEqual(["quality_reduction_unavailable", "dolby_vision_removed"]);
    expect(degradationCodes(undefined)).toEqual([]);
  });
});
