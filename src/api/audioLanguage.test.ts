import { describe, expect, it } from "vitest";
import { audioLanguageLeadChoices, audioLanguagePickerValue, audioLanguageSpecialLabel, isOriginalLanguage, ORIGINAL_AUDIO_LANGUAGE, unsetMeansOriginal } from "./audioLanguage";
import { currentAudioTrack } from "../screens/playerAudio";

const rev35 = { revision: 35, unsetLabel: "Original language" };
const rev34 = { revision: 34, unsetLabel: "No preference" };

describe("Original language for audio (#321)", () => {
  it("recognises x-silo-original and its aliases, in any case", () => {
    expect(isOriginalLanguage("x-silo-original")).toBe(true);
    expect(isOriginalLanguage("X-Silo-Original")).toBe(true);
    expect(isOriginalLanguage("original")).toBe(true);
    expect(isOriginalLanguage("OriginalLanguage")).toBe(true);
    expect(isOriginalLanguage("en")).toBe(false);
    expect(isOriginalLanguage(null)).toBe(false);
    expect(isOriginalLanguage("")).toBe(false);
  });

  it("reads unset as original from settings revision 35", () => {
    expect(unsetMeansOriginal(34)).toBe(false);
    expect(unsetMeansOriginal(35)).toBe(true);
    expect(unsetMeansOriginal(null)).toBe(false);
  });

  it("offers one Original language row from revision 35, labelled from the manifest", () => {
    expect(audioLanguageLeadChoices({ ...rev35, deviceOverride: false })).toEqual([{ label: "Original language", value: null }]);
    expect(audioLanguageLeadChoices({ revision: 35, unsetLabel: "Langue originale", deviceOverride: false })[0].label).toBe("Langue originale");
  });

  it("stores x-silo-original for a device override, where a cleared value would inherit the profile's", () => {
    expect(audioLanguageLeadChoices({ ...rev35, deviceOverride: true })).toEqual([{ label: "Original language", value: ORIGINAL_AUDIO_LANGUAGE }]);
  });

  it("offers No preference and Original language before revision 35", () => {
    expect(audioLanguageLeadChoices({ ...rev34, deviceOverride: true })).toEqual([
      { label: "No preference", value: null },
      { label: "Original language", value: ORIGINAL_AUDIO_LANGUAGE }
    ]);
    expect(audioLanguageLeadChoices({ revision: 20, deviceOverride: false })[0].label).toBe("No preference");
  });

  it("ticks the Original language row for a stored alias", () => {
    expect(audioLanguagePickerValue("x-silo-original", { ...rev35, deviceOverride: false })).toBeNull();
    expect(audioLanguagePickerValue("original", { ...rev35, deviceOverride: true })).toBe(ORIGINAL_AUDIO_LANGUAGE);
    expect(audioLanguagePickerValue(null, { ...rev35, deviceOverride: true })).toBe(ORIGINAL_AUDIO_LANGUAGE);
    expect(audioLanguagePickerValue("OriginalLanguage", { ...rev34, deviceOverride: false })).toBe(ORIGINAL_AUDIO_LANGUAGE);
    expect(audioLanguagePickerValue(null, { ...rev34, deviceOverride: false })).toBeNull();
    expect(audioLanguagePickerValue("ja", { ...rev35, deviceOverride: false })).toBe("ja");
  });

  it("labels a stored alias as Original language, never as a language", () => {
    expect(audioLanguageSpecialLabel("x-silo-original", rev35)).toBe("Original language");
    expect(audioLanguageSpecialLabel("x-silo-original", rev34)).toBe("Original language");
    expect(audioLanguageSpecialLabel(null, rev35)).toBe("Original language");
    expect(audioLanguageSpecialLabel(null, rev34)).toBe("No preference");
    expect(audioLanguageSpecialLabel(null, { revision: 35 })).toBe("Original language");
    expect(audioLanguageSpecialLabel("fr", rev35)).toBeUndefined();
  });
});

describe("currentAudioTrack (#321)", () => {
  const dubFirst = [
    { index: 0, language: "en", default: true },
    { index: 1, language: "ko" }
  ];

  it("follows Silo's choice over the default-flagged track and any language", () => {
    expect(currentAudioTrack(dubFirst, 1, 0)?.language).toBe("ko");
    expect(currentAudioTrack(dubFirst, undefined, 1)?.language).toBe("ko");
    expect(currentAudioTrack(dubFirst, Number.NaN, 1)?.language).toBe("ko");
  });

  it("falls back to the default-flagged track, then the first, never to English", () => {
    const tracks = [{ index: 0, language: "en" }, { index: 1, language: "ko", default: true }];
    expect(currentAudioTrack(tracks, undefined, undefined)?.language).toBe("ko");
    expect(currentAudioTrack([{ index: 0, language: "ko" }, { index: 1, language: "en" }], undefined, undefined)?.language).toBe("ko");
  });

  it("knows a track with no index by its place in the list", () => {
    expect(currentAudioTrack([{ index: undefined, language: "en" }, { index: undefined, language: "ko" }], 1, undefined)?.language).toBe("ko");
  });
});
