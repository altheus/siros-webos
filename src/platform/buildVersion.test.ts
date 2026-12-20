import { describe, expect, it } from "vitest";
import { resolveBuildVersion } from "./buildVersion";

describe("resolveBuildVersion", () => {
  it("uses the release's version when the Release workflow gives one", () => {
    expect(resolveBuildVersion({ hopperVersion: "1.3.0", tags: ["v1.2.670"], packageVersion: "0.0.0" })).toEqual({ version: "1.3.0", dev: false });
  });

  it("refuses a release version that isn't MAJOR.MINOR.PATCH", () => {
    expect(() => resolveBuildVersion({ hopperVersion: "1.3", tags: [], packageVersion: "0.0.0" })).toThrow();
    expect(() => resolveBuildVersion({ hopperVersion: "v1.3.0", tags: [], packageVersion: "0.0.0" })).toThrow();
  });

  it("gives any other build the highest full release on its history, as a dev build", () => {
    const tags = ["v1.0.518", "v1.2.670", "v1.3.0", "v1.3.1-rc.1", "v1.10.0-rc.2", "v1.3.1", "nightly"];
    expect(resolveBuildVersion({ tags, packageVersion: "0.0.0" })).toEqual({ version: "1.3.1", dev: true });
    expect(resolveBuildVersion({ hopperVersion: "", tags: ["v1.2.670", "v1.10.0", "v1.9.0"], packageVersion: "0.0.0" })).toEqual({ version: "1.10.0", dev: true });
  });

  it("falls back to package.json's placeholder without tags", () => {
    expect(resolveBuildVersion({ tags: [], packageVersion: "0.0.0" })).toEqual({ version: "0.0.0", dev: true });
    expect(resolveBuildVersion({ tags: ["v1.3.0-rc.1"], packageVersion: "0.0.0" })).toEqual({ version: "0.0.0", dev: true });
  });
});
