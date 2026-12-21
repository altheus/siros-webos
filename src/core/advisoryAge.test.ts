import { describe, expect, it } from "vitest";
import { advisoryBadge } from "./advisoryAge";

describe("advisoryBadge", () => {
  it("names the source as Android does", () => {
    expect(advisoryBadge(13, "commonsense")).toBe("Common Sense 13+");
    expect(advisoryBadge(10, " MDBList ")).toBe("MDBList 10+");
    expect(advisoryBadge(7, undefined)).toBe("7+");
    expect(advisoryBadge(7, "other")).toBe("7+");
  });

  it("shows nothing without a positive age", () => {
    expect(advisoryBadge(0, "commonsense")).toBeUndefined();
    expect(advisoryBadge(undefined, "mdblist")).toBeUndefined();
  });
});
