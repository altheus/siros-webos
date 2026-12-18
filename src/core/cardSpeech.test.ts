import { describe, expect, it } from "vitest";
import { cardSpeech, spokenCaption } from "./cardSpeech";

describe("cardSpeech (#257)", () => {
  it("says an episode code as words", () => {
    expect(spokenCaption("Dragons: Rescue Riders · S01E07")).toBe("Dragons: Rescue Riders, Season 1, Episode 7");
    expect(spokenCaption("S1·E2")).toBe("Season 1, Episode 2");
    expect(spokenCaption("S1:E1–E2")).toBe("Season 1, Episodes 1 to 2");
  });

  it("leaves other captions alone apart from the separators", () => {
    expect(spokenCaption("Movie · 2019")).toBe("Movie, 2019");
    expect(spokenCaption("Box Set · 3 films")).toBe("Box Set, 3 films");
    expect(spokenCaption("")).toBe("");
  });

  it("adds whether the title was watched, or how far", () => {
    expect(cardSpeech("Sick Day", "Dragons: Rescue Riders · S01E07", false, 42.4)).toBe("Sick Day, Dragons: Rescue Riders, Season 1, Episode 7, 42% watched");
    expect(cardSpeech("Heat", 1995, true, 100)).toBe("Heat, 1995, Watched");
    expect(cardSpeech("Heat", "", false, 0)).toBe("Heat");
  });
});
