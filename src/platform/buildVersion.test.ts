import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { resolveBuildVersion } from "./buildVersion";

describe("resolveBuildVersion", () => {
  it("takes the version from package.json, and calls anything below 1.0.0 a beta", () => {
    expect(resolveBuildVersion("0.1.0")).toEqual({ version: "0.1.0", beta: true });
    expect(resolveBuildVersion("0.12.3")).toEqual({ version: "0.12.3", beta: true });
    expect(resolveBuildVersion("1.0.0")).toEqual({ version: "1.0.0", beta: false });
    expect(resolveBuildVersion("10.0.0")).toEqual({ version: "10.0.0", beta: false });
  });

  it("refuses a version webOS wouldn't take", () => {
    for (const version of ["0.1", "v0.1.0", "0.1.0-beta.1", ""]) expect(() => resolveBuildVersion(version)).toThrow();
  });

  it("has a real version in package.json, the same as in its lock file", () => {
    const { version } = JSON.parse(readFileSync("package.json", "utf8"));
    const lock = JSON.parse(readFileSync("package-lock.json", "utf8"));
    expect(version).not.toBe("0.0.0");
    expect([lock.version, lock.packages[""].version]).toEqual([version, version]);
  });
});
