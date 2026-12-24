import { describe, expect, it } from "vitest";
import { ArrivalRate, audioFormat, audioSamples, bitrateLabel, colourFormat, dolbyVisionLayers, dynamicRange, fileSizeLabel, pictureSize, StallCounter, stallsLabel, videoFormat } from "./nerdStats";

describe("how fast the film arrives", () => {
  it("is the buffer's growth times the film's bitrate", () => {
    const rate = new ArrivalRate();
    rate.sample(0, 100);
    expect(rate.kbps(80_000)).toBeNull();
    rate.sample(10_000, 115);
    expect(rate.kbps(80_000)).toBe(120_000);
    expect(rate.kbps(undefined)).toBeNull();
  });
  it("reads 0 when nothing arrives, and starts over after a jump", () => {
    const rate = new ArrivalRate();
    rate.sample(0, 100); rate.sample(6_000, 100);
    expect(rate.kbps(80_000)).toBe(0);
    rate.sample(7_000, 40);
    expect(rate.kbps(80_000)).toBeNull();
  });
  it("forgets what is older than twenty seconds", () => {
    const rate = new ArrivalRate();
    rate.sample(0, 0); rate.sample(1_000, 100);
    for (let s = 2; s <= 40; s += 1) rate.sample(s * 1000, 100 + s);
    expect(rate.kbps(1000)).toBeCloseTo(1000, 0);
  });
});

describe("stalls", () => {
  it("leaves out the start, a seek and a pause", () => {
    const stalls = new StallCounter();
    stalls.waiting(0, false); stalls.playing(5_000);
    stalls.seeking(6_000); stalls.waiting(6_100, false); stalls.playing(8_000);
    stalls.waiting(9_000, true);
    expect(stallsLabel(stalls.count, stalls.milliseconds(9_000))).toBe("None");
  });
  it("counts each wait and how long it lasted, one still going too", () => {
    const stalls = new StallCounter();
    stalls.playing(0);
    stalls.waiting(1_000, false); stalls.waiting(1_200, false); stalls.playing(2_500);
    stalls.waiting(5_000, false);
    expect(stallsLabel(stalls.count, stalls.milliseconds(6_000))).toBe("2 · 2.5 s in all");
  });
});

it("writes sizes and rates as people do", () => {
  expect(bitrateLabel(82_400)).toBe("82.4 Mbps");
  expect(bitrateLabel(640)).toBe("640 kbps");
  expect(bitrateLabel(0)).toBe("");
  expect(fileSizeLabel(56_800_000_000)).toBe("56.8 GB");
  expect(fileSizeLabel(undefined)).toBe("");
});

describe("the file's exact formats", () => {
  const disc = {
    codec: "hevc", profile: "Main 10", level: 153, width: 3840, height: 2160, frame_rate: "23.976", bit_depth: 10, pixel_format: "yuv420p10le",
    color_range: "tv", color_primaries: "bt2020", color_space: "bt2020nc", color_transfer: "smpte2084",
    dv_profile: 7, dv_level: 6, dv_bl_compat_id: 6, dv_bl_present: true, dv_rpu_present: true, dv_el_present: true, dv_enhancement_layer: "unknown"
  };
  it("a 4K disc's picture", () => {
    expect(videoFormat(disc)).toBe("HEVC Main 10 · Level 5.1 · 10-bit 4:2:0");
    expect(pictureSize(disc.width, disc.height, disc.frame_rate)).toBe("3840 × 2160 · 23.976 fps");
    expect(colourFormat(disc)).toBe("BT.2020 · PQ (ST 2084) · BT.2020 NCL · Limited");
    expect(dynamicRange(disc)).toBe("Dolby Vision Profile 7.6 · Level 6");
    expect(dolbyVisionLayers(disc)).toBe("Base picture (HDR10) + enhancement layer + dynamic metadata (RPU)");
    expect(dolbyVisionLayers({ ...disc, dv_enhancement_layer: "FEL" })).toBe("Base picture (HDR10) + full enhancement layer (FEL) + dynamic metadata (RPU)");
    expect(dynamicRange({ ...disc, hdr10_plus: true })).toBe("Dolby Vision Profile 7.6 · Level 6 · HDR10+");
  });
  it("other ranges and codecs", () => {
    const web = { dv_profile: 5, dv_level: 6, dv_bl_compat_id: 0, dv_bl_present: true, dv_rpu_present: true };
    expect(dynamicRange(web)).toBe("Dolby Vision Profile 5 · Level 6");
    expect(dolbyVisionLayers(web)).toBe("Base picture + dynamic metadata (RPU)");
    expect(dolbyVisionLayers({ color_transfer: "smpte2084" })).toBe("");
    expect(dynamicRange({ color_transfer: "smpte2084" })).toBe("HDR10");
    expect(dynamicRange({ color_transfer: "smpte2084", hdr10_plus: true })).toBe("HDR10+");
    expect(dynamicRange({ color_transfer: "arib-std-b67" })).toBe("HLG");
    expect(dynamicRange({ color_transfer: "bt709" })).toBe("SDR");
    expect(videoFormat({ codec: "h264", profile: "High", level: 41, pixel_format: "yuv420p" })).toBe("H.264 High · Level 4.1 · 8-bit 4:2:0");
    expect(videoFormat({ codec: "av1", profile: "Main", level: 13, bit_depth: 10 })).toBe("AV1 Main · Level 5.1 · 10-bit");
  });
  it("the sound", () => {
    const atmos = { codec: "truehd", profile: "Dolby TrueHD + Dolby Atmos", layout: "7.1", channels: 8, bitrate: 3198, sample_rate: 48000, bit_depth: 24 };
    expect(audioFormat(atmos)).toBe("Dolby TrueHD + Dolby Atmos");
    expect(audioSamples(atmos)).toBe("7.1 · 48 kHz · 24-bit · 3,198 kbps");
    expect(audioFormat({ codec: "dts", profile: "DTS-HD MA" })).toBe("DTS-HD MA");
    expect(audioFormat({ codec: "aac", profile: "LC" })).toBe("AAC LC");
    expect(audioSamples({ layout: "5.1(side)", sample_rate: 44100 })).toBe("5.1 · 44.1 kHz");
  });
  it("says nothing where Silo says nothing, and keeps a name it doesn't know", () => {
    expect([videoFormat(undefined), pictureSize(undefined, undefined, undefined), colourFormat({ color_range: "unknown" }), dynamicRange({}), audioFormat(undefined), audioSamples(undefined)]).toEqual(["", "", "", "", "", ""]);
    expect(colourFormat({ color_primaries: "film" })).toBe("film");
  });
});
