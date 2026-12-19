import { describe, expect, it } from "vitest";
import { candidatesFor, compareVersions, nextCandidate, parseTag, previousRelease } from "./release-versions.mjs";

const release = (tag_name, extra = {}) => ({ tag_name, draft: false, prerelease: false, ...extra });

// The releases as they stood when 1.3.0 was the next release, in the order the API lists them
// (newest first), plus candidates of the old scheme that were never promoted.
const history = [
  release("v1.2.670"),
  release("v1.2.668", { prerelease: true }),
  release("v1.0.568"),
  release("v1.0.518"),
  release("v1.0.388")
];

describe("parseTag", () => {
  it("reads releases and candidates, old and new", () => {
    expect(parseTag("v1.3.0")).toEqual({ major: 1, minor: 3, patch: 0, rc: null });
    expect(parseTag("v1.3.0-rc.12")).toEqual({ major: 1, minor: 3, patch: 0, rc: 12 });
    expect(parseTag("v1.2.670")).toEqual({ major: 1, minor: 2, patch: 670, rc: null });
  });

  it("refuses anything else", () => {
    for (const tag of ["1.3.0", "v1.3", "v1.3.0-beta.1", "v1.3.0-rc", "nightly", ""]) expect(parseTag(tag)).toBeNull();
  });
});

describe("compareVersions", () => {
  it("compares by number, not as text", () => {
    expect(compareVersions("1.3.0", "1.2.670")).toBeGreaterThan(0);
    expect(compareVersions("v1.10.0", "v1.9.0")).toBeGreaterThan(0);
    expect(compareVersions("1.3.1", "1.3.0")).toBeGreaterThan(0);
    expect(compareVersions("1.3.0", "v1.3.0")).toBe(0);
  });

  it("puts a candidate before its release and after the one before", () => {
    expect(compareVersions("v1.3.0-rc.2", "v1.3.0")).toBeLessThan(0);
    expect(compareVersions("v1.3.0-rc.2", "v1.3.0-rc.10")).toBeLessThan(0);
    expect(compareVersions("v1.3.0-rc.1", "v1.2.670")).toBeGreaterThan(0);
  });
});

describe("previousRelease", () => {
  it("finds v1.2.670, the last release numbered by commit count, for 1.3.0", () => {
    expect(previousRelease(history, "1.3.0")?.tag_name).toBe("v1.2.670");
  });

  it("goes by version, not by the order the releases are listed in", () => {
    const shuffled = [release("v1.0.518"), release("v1.3.0"), release("v1.2.670"), release("v1.3.1")];
    expect(previousRelease(shuffled, "1.4.0")?.tag_name).toBe("v1.3.1");
    expect(previousRelease(shuffled, "1.3.1")?.tag_name).toBe("v1.3.0");
  });

  it("skips candidates, pre-releases, drafts and versions not below this one", () => {
    const releases = [
      release("v1.3.0-rc.2", { prerelease: true }),
      release("v1.3.0-rc.1"),
      release("v1.4.0", { draft: true }),
      release("v1.4.0"),
      ...history
    ];
    expect(previousRelease(releases, "1.3.0")?.tag_name).toBe("v1.2.670");
  });

  it("skips releases that aren't on the history being released", () => {
    const releases = [release("v1.3.1"), release("v1.3.0")];
    expect(previousRelease(releases, "1.4.0", tag => tag !== "v1.3.1")?.tag_name).toBe("v1.3.0");
  });

  it("is null when there is none", () => {
    expect(previousRelease([], "1.3.0")).toBeNull();
    expect(previousRelease([release("v1.3.0-rc.1", { prerelease: true })], "1.3.0")).toBeNull();
  });
});

describe("release candidate numbering", () => {
  it("starts at 1 for a version with no candidates", () => {
    expect(nextCandidate(history, "1.3.0")).toBe(1);
  });

  it("counts drafts, and only this version's candidates", () => {
    const releases = [
      release("v1.3.0-rc.2", { draft: true, prerelease: true }),
      release("v1.3.0-rc.1", { prerelease: true }),
      release("v1.3.1-rc.4", { prerelease: true }),
      release("v1.3.0"),
      ...history
    ];
    expect(nextCandidate(releases, "1.3.0")).toBe(3);
    expect(candidatesFor(releases, "1.3.0").map(r => r.tag_name)).toEqual(["v1.3.0-rc.1", "v1.3.0-rc.2"]);
    expect(nextCandidate(releases, "1.3.1")).toBe(5);
    expect(nextCandidate(releases, "1.4.0")).toBe(1);
  });

  it("numbers after the highest, by number, when one was deleted", () => {
    const releases = [release("v1.3.0-rc.10", { prerelease: true }), release("v1.3.0-rc.9", { prerelease: true }), release("v1.3.0-rc.1", { prerelease: true })];
    expect(nextCandidate(releases, "1.3.0")).toBe(11);
    expect(candidatesFor(releases, "1.3.0").map(r => r.tag_name)).toEqual(["v1.3.0-rc.1", "v1.3.0-rc.9", "v1.3.0-rc.10"]);
  });

  it("doesn't mistake 1.3.10's candidates for 1.3.1's", () => {
    expect(nextCandidate([release("v1.3.10-rc.3", { prerelease: true })], "1.3.1")).toBe(1);
  });
});
