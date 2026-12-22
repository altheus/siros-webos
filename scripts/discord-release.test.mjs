import { describe, expect, it } from "vitest";
import { DISCORD_LIMIT, discordMessage, noteSections } from "./discord-release.mjs";

const url = "https://github.com/wjbeckett/hopper-webos/releases/tag/v1.3.0";

const notes = `<!-- candidate -->
> This is a test build.
<!-- /candidate -->

## Highlights

<!-- Before publishing: keep the two or three that matter most. -->

- DTS sound plays untouched. (#274; #273)
- Two subtitle tracks at once. (#319)

## New and improved

- DTS audio plays directly. (#274; #273)
- Up Next can be turned off. (#318; #316)
- Secondary subtitles. (#319; #302)

## Fixed

- The Maximum Bitrate setting works. (#342; #330)

<details><summary>Behind the scenes</summary>

- Speed budget script (#345; #254)

</details>

## Install

Sideload it.
`;

describe("noteSections", () => {
  it("reads the lists by heading, without PR numbers, comments, the banner or Behind the scenes", () => {
    const sections = noteSections(notes);
    expect(sections.get("Highlights")).toEqual(["DTS sound plays untouched.", "Two subtitle tracks at once."]);
    expect(sections.get("Fixed")).toEqual(["The Maximum Bitrate setting works."]);
    expect([...sections.values()].flat().join(" ")).not.toContain("Speed budget");
    expect(sections.get("Install")).toEqual([]);
  });

  it("copes with notes saved with CRLF line endings", () => {
    expect(noteSections(notes.replace(/\n/g, "\r\n")).get("Highlights")).toHaveLength(2);
  });
});

describe("discordMessage", () => {
  it("leads with Highlights and counts the rest", () => {
    const { content } = discordMessage({ name: "Hopper 1.3.0", url, body: notes });
    expect(content).toBe(
      [
        "## Hopper 1.3.0 is out",
        "### Highlights\n- DTS sound plays untouched.\n- Two subtitle tracks at once.",
        "In all, 3 improvements and 1 fix.",
        `Full release notes and download: <${url}>`
      ].join("\n\n")
    );
  });

  it("lists New and improved and Fixed when there are no Highlights", () => {
    const { content } = discordMessage({ name: "Hopper 1.3.1", url, body: "## Fixed\n\n- A fix. (#1)\n" });
    expect(content).toContain("### Fixed\n- A fix.");
    expect(content).not.toContain("In all");
  });

  it("puts Breaking changes first", () => {
    const { content } = discordMessage({ name: "Hopper 2.0.0", url, body: "## Breaking changes\n\n- webOS 6 is no longer supported.\n\n## Highlights\n\n- Something big.\n" });
    expect(content.indexOf("Breaking")).toBeLessThan(content.indexOf("Highlights"));
  });

  it("pings only the Release Pings role", () => {
    const message = discordMessage({ name: "Hopper 1.3.0", url, body: notes, roleId: "123" });
    expect(message.content.split("\n\n")[1]).toBe("<@&123>");
    expect(message.allowed_mentions).toEqual({ parse: [], roles: ["123"] });
    expect(discordMessage({ name: "Hopper 1.3.0", url, body: notes }).allowed_mentions).toEqual({ parse: [], roles: [] });
  });

  it("stays within Discord's limit and says how many were left out", () => {
    const many = Array.from({ length: 80 }, (_, i) => `- Change number ${i} with a fairly long description of what it does for viewers. (#${i})`).join("\n");
    const { content } = discordMessage({ name: "Hopper 1.4.0", url, body: `## New and improved\n\n${many}\n\n## Fixed\n\n${many}\n`, roleId: "123" });
    expect(content.length).toBeLessThanOrEqual(DISCORD_LIMIT);
    expect(content).toMatch(/…and \d+ more/);
    expect(content.endsWith(`<${url}>`)).toBe(true);
  });
});
