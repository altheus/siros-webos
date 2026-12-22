import { afterEach, describe, expect, it } from "vitest";
import { audiobooksShown, menuLibraries } from "./audiobooksShown";
import { LOCAL_SETTINGS_STORAGE } from "./playerSettings";

const libraries = [{ id: 1, name: "Films", type: "movies" }, { id: 2, name: "Books", type: "audiobooks" }, { id: 3, name: "More books", type: "Audio Book" }, { id: 4, name: "Songs", type: "audio" }];
afterEach(() => localStorage.clear());

describe("the Audiobooks switch (#400)", () => {
  it("shows audiobook libraries until it is switched off", () => {
    expect(audiobooksShown()).toBe(true);
    expect(menuLibraries(libraries)).toBe(libraries);
    localStorage.setItem(LOCAL_SETTINGS_STORAGE, JSON.stringify({ "nav.show_audiobooks": false }));
    expect(menuLibraries(libraries).map(library => library.id)).toEqual([1, 4]);
  });
});
