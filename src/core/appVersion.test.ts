import { describe, expect, it } from "vitest";
import { versionLabel } from "./appVersion";

describe("versionLabel", () => {
  it("shows the build number and commit after the version", () => {
    expect(versionLabel({ version: "1.3.0", build: "712", commit: "abc1234" })).toBe("1.3.0 (build 712, abc1234)");
  });

  it("says when it is a development build after that release", () => {
    expect(versionLabel({ version: "1.3.0", dev: true, build: "712", commit: "abc1234" })).toBe("1.3.0 (dev build 712, abc1234)");
    expect(versionLabel({ version: "0.0.0", dev: true, build: "", commit: "" })).toBe("0.0.0 (dev build)");
  });

  it("leaves out what a build without git doesn't have", () => {
    expect(versionLabel({ version: "1.3.0", build: "", commit: "" })).toBe("1.3.0");
    expect(versionLabel({ version: "1.3.0", commit: "abc1234+" })).toBe("1.3.0 (abc1234+)");
    expect(versionLabel({ version: "1.3.0", build: "712" })).toBe("1.3.0 (build 712)");
  });
});
