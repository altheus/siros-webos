import { describe, expect, it } from "vitest";
import { afterNoRecommendations } from "./libraryTab";

const libraries = [3, 5, 15].map(id => ({ id, name: `Library ${id}`, type: "series" }));

describe("a library without a recommendations page", () => {
  it("sends the tab on to the next library", () => {
    expect(afterNoRecommendations(libraries, 3, false)?.id).toBe(5);
    expect(afterNoRecommendations(libraries, 5, false)?.id).toBe(15);
  });

  it("opens its own titles when it is the last one, or was picked in the menu", () => {
    expect(afterNoRecommendations(libraries, 15, false)).toBeNull();
    expect(afterNoRecommendations(libraries, 3, true)).toBeNull();
  });
});
