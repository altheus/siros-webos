import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Session } from "../types";
import { forgetAccountData } from "./accountData";
import { MAX_RECENT_SEARCHES, forgetRecentSearches, recentSearches, rememberSearch, removeRecentSearch } from "./recentSearches";

const URL_A = "https://silo.test";
const session = (profileId: string | undefined, userId = "u1", serverUrl = URL_A): Session => ({ serverUrl, accessToken: "a", userId, username: userId, profileId });
const adult = session("p1");
const child = session("p2");

beforeEach(() => localStorage.clear());

describe("recent searches (#456)", () => {
  it("lists the newest first, once each, whatever the case or spaces", () => {
    rememberSearch(adult, "harbor");
    rememberSearch(adult, "kite");
    expect(rememberSearch(adult, "  Harbor ")).toEqual(["Harbor", "kite"]);
    expect(rememberSearch(adult, "   ")).toEqual(["Harbor", "kite"]);
  });

  it("keeps a short list", () => {
    for (let index = 0; index < MAX_RECENT_SEARCHES + 3; index++) rememberSearch(adult, `search ${index}`);
    expect(recentSearches(adult)).toHaveLength(MAX_RECENT_SEARCHES);
    expect(recentSearches(adult)[0]).toBe(`search ${MAX_RECENT_SEARCHES + 2}`);
  });

  it("replaces what a pause in the same typing added, and nothing else", () => {
    rememberSearch(adult, "har");
    expect(rememberSearch(adult, "harbor", "har")).toEqual(["harbor"]);
    expect(rememberSearch(adult, "kite", "harbor")).toEqual(["kite", "harbor"]);
    // An older search the new one happens to extend stays.
    expect(rememberSearch(adult, "kites")).toEqual(["kites", "kite", "harbor"]);
  });

  it("removes one", () => {
    rememberSearch(adult, "harbor");
    rememberSearch(adult, "kite");
    expect(removeRecentSearch(adult, "harbor")).toEqual(["kite"]);
    expect(removeRecentSearch(adult, "kite")).toEqual([]);
    expect(localStorage.length).toBe(0);
  });

  it("never shows one profile's list to another, on any account or server", () => {
    rememberSearch(adult, "harbor");
    expect(recentSearches(child)).toEqual([]);
    expect(recentSearches(session("p1", "u2"))).toEqual([]);
    expect(recentSearches(session("p1", "u1", "https://other.test"))).toEqual([]);
    expect(recentSearches(session(undefined))).toEqual([]);
    rememberSearch(session(undefined), "nobody");
    expect(localStorage.length).toBe(1);
  });

  it("clears one profile's list alone", () => {
    rememberSearch(adult, "harbor");
    rememberSearch(child, "kite");
    forgetRecentSearches(URL_A, "u1", "p2");
    expect(recentSearches(child)).toEqual([]);
    expect(recentSearches(adult)).toEqual(["harbor"]);
  });

  it("goes at sign-out for every profile of the account, even when they couldn't be listed", () => {
    const otherAccount = session("p1", "u12");
    rememberSearch(adult, "harbor");
    rememberSearch(child, "kite");
    rememberSearch(otherAccount, "lantern");
    forgetAccountData(URL_A, "u1", []);
    expect(recentSearches(adult)).toEqual([]);
    expect(recentSearches(child)).toEqual([]);
    expect(recentSearches(otherAccount)).toEqual(["lantern"]);
  });

  it("reads damaged or blocked storage as no searches", () => {
    rememberSearch(adult, "harbor");
    const key = localStorage.key(0)!;
    localStorage.setItem(key, "{");
    expect(recentSearches(adult)).toEqual([]);
    localStorage.setItem(key, JSON.stringify(["kite", 4, null, " "]));
    expect(recentSearches(adult)).toEqual(["kite"]);
    const blocked = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
    expect(recentSearches(adult)).toEqual([]);
    blocked.mockRestore();
  });
});
