import { describe, expect, it } from "vitest";
import { anchorOf, combinedOverview, episodeCount, rangeEnd, rangeSuffix } from "./episodeRange";

const double = { Id: "e15", Name: "Of Course He's Dead (1)", IndexNumber: 15, IndexNumberEnd: 16, Overview: "Part one.", SpannedEpisodes: [{ Id: "e16", IndexNumber: 16, Name: "Of Course He's Dead (2)", Overview: "Part two." }] };
const single = { Id: "e14", Name: "Before", IndexNumber: 14, Overview: "Alone." };

describe("episode ranges (#261)", () => {
  it("labels a multi-episode row with its range", () => {
    expect(rangeEnd(double)).toBe(16);
    expect(rangeSuffix(double)).toBe("–E16");
    expect(rangeSuffix(double, 2)).toBe("–E16");
    expect(rangeSuffix({ IndexNumber: 2, IndexNumberEnd: 3 }, 2)).toBe("–E03");
    expect(episodeCount(double)).toBe(2);
  });

  it("leaves a single episode as it was", () => {
    expect(rangeEnd(single)).toBeUndefined();
    expect(rangeSuffix(single)).toBe("");
    expect(episodeCount(single)).toBeUndefined();
    expect(rangeSuffix({ IndexNumber: 5, IndexNumberEnd: 5 })).toBe("");
  });

  it("finds the row a folded episode plays in", () => {
    expect(anchorOf([single, double], "e16")?.Id).toBe("e15");
    expect(anchorOf([single, double], "e14")).toBeUndefined();
  });

  it("lists each episode's description only when they differ", () => {
    expect(combinedOverview(double)).toBe("E15 · Of Course He's Dead (1)\nPart one.\n\nE16 · Of Course He's Dead (2)\nPart two.");
    expect(combinedOverview({ ...double, SpannedEpisodes: [{ ...double.SpannedEpisodes[0], Overview: "Part one." }] })).toBeUndefined();
    expect(combinedOverview(single)).toBeUndefined();
  });
});
