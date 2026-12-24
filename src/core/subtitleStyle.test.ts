import { describe, expect, it } from "vitest";
import { DEFAULT_SUBTITLE_APPEARANCE } from "../api/settings";
import { subtitleCueCss } from "./subtitleStyle";

const container = (position: "bottom" | "lower-third" | "top") => {
  const css = subtitleCueCss({ ...DEFAULT_SUBTITLE_APPEARANCE, position });
  return /::-webkit-media-text-track-container \{([^}]*)\}/.exec(css)![1];
};

describe("subtitle position", () => {
  it.each([["bottom", "0"], ["lower-third", "-15vh"], ["top", "-80vh"]] as const)("%s moves the cue box", (position, top) => {
    const declarations = new Map(container(position).split(";").map(entry => entry.split(":").map(part => part.trim())).filter(entry => entry.length === 2) as Array<[string, string]>);
    expect(declarations.get("position")).toBe("relative");
    expect(declarations.get("top")).toBe(top);
  });

  // webOS 6 is Chrome 79 and webOS 22 Chrome 87; the individual transform properties came in 104 (#482).
  it("uses nothing newer than the oldest TVs understand", () => {
    expect(subtitleCueCss({ ...DEFAULT_SUBTITLE_APPEARANCE, position: "top" })).not.toMatch(/(^|[;{]\s*)(translate|rotate|scale|inset)\s*:/m);
  });
});
