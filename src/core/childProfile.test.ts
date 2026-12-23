import { describe, expect, it } from "vitest";
import { childFacts, childsApp, childTrailers, hiddenFromChild, posterSizeFor, withoutScores } from "./childProfile";

describe("a child's app (#450)", () => {
  it("is for a profile known to be a child's", () => {
    const session = { serverUrl: "", accessToken: "", userId: "u", username: "Mia", profileId: "kid" };
    expect(childsApp({ ...session, profileIsChild: true })).toBe(true);
    expect(childsApp({ ...session, profileIsChild: false })).toBe(false);
    expect(childsApp(session)).toBe(false);
    expect(childsApp(null)).toBe(false);
  });

  it("leaves out Calendar and Requests", () => {
    expect((["home", "forYou", "calendar", "requests", "search", "movies", "series", "history", "settings"] as const).filter(hiddenFromChild)).toEqual(["calendar", "requests"]);
  });

  it("says only how long a title is", () => {
    expect(childFacts({ Type: "Movie", RuntimeMinutes: 95 })).toEqual({ facts: ["1h 35m"], ratings: [], sources: [] });
    expect(childFacts({ Type: "Series", SeasonCount: 1 }).facts).toEqual(["1 Season"]);
    expect(childFacts({ Type: "Series", SeasonCount: 1 }, 3).facts).toEqual(["3 Seasons"]);
    expect(childFacts({ Type: "Episode" }).facts).toEqual([]);
  });

  it("offers only the trailers Silo plays", () => {
    const local = { key: "a", title: "A", kind: "local" as const, contentId: "x1" };
    expect(childTrailers([local, { key: "b", title: "B", kind: "youtube", youtubeKey: "yt" }])).toEqual([local]);
  });

  it("takes the external scores off posters, and nothing else", () => {
    expect(withoutScores({ ratingImdb: 7, ratingTmdb: 7, ratingRtCritic: 90, ratingRtAudience: 80, contentRating: "PG" })).toEqual({ contentRating: "PG" });
  });

  it("shows large covers until the profile picks a size", () => {
    expect(posterSizeFor(undefined, undefined, true)).toBe("large");
    expect(posterSizeFor({ poster_size: "standard" }, "default", true)).toBe("large");
    expect(posterSizeFor({ poster_size: "standard" }, "server", true)).toBe("large");
    expect(posterSizeFor({ poster_size: "standard" }, "profile_client", true)).toBe("standard");
    expect(posterSizeFor('{"poster_size":"compact"}', "profile", true)).toBe("compact");
    expect(posterSizeFor({ poster_size: "large" }, "default", false)).toBe("large");
    expect(posterSizeFor({ poster_size: "huge" }, "profile", false)).toBe("standard");
    expect(posterSizeFor(undefined, undefined, false)).toBe("standard");
  });
});
