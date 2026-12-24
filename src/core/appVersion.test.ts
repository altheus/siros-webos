import { describe, expect, it } from "vitest";
import { shortVersion, versionLabel } from "./appVersion";

describe("versionLabel", () => {
  it("shows the build number and commit after the version", () => {
    expect(versionLabel({ version: "1.3.0", build: "712", commit: "abc1234" })).toBe("1.3.0 (build 712, abc1234)");
  });

  it("says when it is a beta", () => {
    expect(shortVersion({ version: "0.1.0", beta: true, build: "712" })).toBe("0.1.0 beta");
    expect(shortVersion({ version: "1.3.0", beta: false })).toBe("1.3.0");
    expect(versionLabel({ version: "0.1.0", beta: true, build: "712", commit: "abc1234" })).toBe("0.1.0 beta (build 712, abc1234)");
    expect(versionLabel({ version: "0.1.0", beta: true, build: "", commit: "" })).toBe("0.1.0 beta");
  });

  it("leaves out what a build without git doesn't have", () => {
    expect(versionLabel({ version: "1.3.0", build: "", commit: "" })).toBe("1.3.0");
    expect(versionLabel({ version: "1.3.0", commit: "abc1234+" })).toBe("1.3.0 (abc1234+)");
    expect(versionLabel({ version: "1.3.0", build: "712" })).toBe("1.3.0 (build 712)");
  });
});
