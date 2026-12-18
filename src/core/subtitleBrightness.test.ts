import { describe, expect, it } from "vitest";
import { DEFAULT_SUBTITLE_APPEARANCE } from "../api/settings";
import { brightnessChoices, dimmedRgba, isDefaultBrightness, parseSubtitleBrightness, rangeFromLabel, subtitleRangeForPlan } from "./subtitleBrightness";
import { subtitleCueCss } from "./subtitleStyle";

const KNOWN_ALL = { known: true, hdr: true, dolbyVision: true };

describe("parseSubtitleBrightness (#262)", () => {
  it("fills a sparse value with 100 for the missing ranges", () => {
    expect(parseSubtitleBrightness({ hdr: 70 })).toEqual({ sdr: 100, hdr: 70, dolbyVision: 100 });
    expect(parseSubtitleBrightness('{"dolbyVision":40}')).toEqual({ sdr: 100, hdr: 100, dolbyVision: 40 });
  });

  it("drops values the contract doesn't allow", () => {
    expect(parseSubtitleBrightness({ sdr: 9, hdr: 101, dolbyVision: 55.5 })).toEqual({ sdr: 100, hdr: 100, dolbyVision: 100 });
    expect(parseSubtitleBrightness("not json")).toEqual({ sdr: 100, hdr: 100, dolbyVision: 100 });
    expect(parseSubtitleBrightness(undefined)).toEqual({ sdr: 100, hdr: 100, dolbyVision: 100 });
  });

  it("knows the default", () => {
    expect(isDefaultBrightness(parseSubtitleBrightness(null))).toBe(true);
    expect(isDefaultBrightness({ sdr: 100, hdr: 90, dolbyVision: 100 })).toBe(false);
  });
});

describe("brightnessChoices", () => {
  it("lists 100 down to 10 in tens, keeping a value between steps", () => {
    expect(brightnessChoices(100)).toEqual([100, 90, 80, 70, 60, 50, 40, 30, 20, 10]);
    expect(brightnessChoices(45)).toContain(45);
    expect(brightnessChoices(45).indexOf(45)).toBe(6);
  });
});

describe("subtitleRangeForPlan", () => {
  it("reads the plan's claims first", () => {
    expect(subtitleRangeForPlan({ claims: { video: { dolby_vision: true } } }, KNOWN_ALL)).toBe("dolbyVision");
    expect(subtitleRangeForPlan({ claims: { video: { hdr10: true } } }, KNOWN_ALL)).toBe("hdr");
    expect(subtitleRangeForPlan({ claims: { video: { hlg: true } } }, KNOWN_ALL)).toBe("hdr");
  });

  it("then the delivered recipe, then the source when the file plays as it is", () => {
    expect(subtitleRangeForPlan({ claims: { video: {} }, effective_recipe: { dynamic_range: "hdr10" } }, KNOWN_ALL)).toBe("hdr");
    expect(subtitleRangeForPlan({ effective_recipe: { dynamic_range: "sdr" }, source: { dynamic_range: "hdr10" }, delivery: "original_http" }, KNOWN_ALL)).toBe("sdr");
    expect(subtitleRangeForPlan({ source: { dynamic_range: "dolby_vision" }, delivery: "original_http" }, KNOWN_ALL)).toBe("dolbyVision");
    // A converted stream's source range says nothing about the picture.
    expect(subtitleRangeForPlan({ source: { dynamic_range: "hdr10" }, delivery: "server_transcode_hls" }, KNOWN_ALL)).toBe("sdr");
    expect(subtitleRangeForPlan(undefined, KNOWN_ALL)).toBe("sdr");
  });

  it("is what the screen shows when the TV says what it can show", () => {
    const dv = { claims: { video: { dolby_vision: true } } };
    expect(subtitleRangeForPlan(dv, { known: true, hdr: true, dolbyVision: false })).toBe("hdr");
    expect(subtitleRangeForPlan(dv, { known: true, hdr: false, dolbyVision: false })).toBe("sdr");
    expect(subtitleRangeForPlan({ claims: { video: { hdr10: true } } }, { known: true, hdr: false, dolbyVision: false })).toBe("sdr");
    // No answer from the TV: the plan is trusted.
    expect(subtitleRangeForPlan(dv, { known: false, hdr: false, dolbyVision: false })).toBe("dolbyVision");
  });

  it("reads the spellings of a range", () => {
    expect(rangeFromLabel("HDR10+")).toBe("hdr");
    expect(rangeFromLabel("hdr10_plus")).toBe("hdr");
    expect(rangeFromLabel("HLG")).toBe("hdr");
    expect(rangeFromLabel("DoVi")).toBe("dolbyVision");
    expect(rangeFromLabel("Dolby Vision")).toBe("dolbyVision");
    expect(rangeFromLabel("")).toBe("sdr");
  });
});

describe("dimming", () => {
  it("scales red, green and blue and keeps the alpha", () => {
    expect(dimmedRgba("#ffffff", 40)).toBe("rgba(102,102,102,1)");
    expect(dimmedRgba("#ffff00", 40, 50)).toBe("rgba(102,102,0,0.5)");
    expect(dimmedRgba("#ffffff", 100)).toBe("rgba(255,255,255,1)");
  });

  it("dims the cue's text, outline and box", () => {
    const css = subtitleCueCss({ ...DEFAULT_SUBTITLE_APPEARANCE, backgroundStyle: "box", backgroundColor: "#ffffff", textOutline: true, textOutlineColor: "#ffffff" }, 40);
    expect(css).toContain("color: rgba(102,102,102,1)");
    expect(css).toContain("1px 1px 0 rgba(102,102,102,1)");
    expect(css).toContain("background-color: rgba(102,102,102,0.75)");
    expect(subtitleCueCss(DEFAULT_SUBTITLE_APPEARANCE)).toContain("color: rgba(255,255,255,1)");
  });
});
