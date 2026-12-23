import { afterEach, describe, expect, it, vi } from "vitest";
import type { Session } from "../types";
import { getPersonFilmographyCounts, getPersonFilmographyPage } from "./silo";

const session: Session = { serverUrl: "https://silo.example.com", accessToken: "a", userId: "u", username: "", profileId: "p" };

function answer(bodyFor: (query: URLSearchParams) => unknown) {
  const queries: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (input: string) => {
    const url = new URL(input);
    queries.push(url.search.slice(1));
    return new Response(JSON.stringify(bodyFor(url.searchParams)), { status: 200, headers: { "Content-Type": "application/json" } });
  }));
  return queries;
}

afterEach(() => vi.unstubAllGlobals());

describe("a person's filmography (#457)", () => {
  it("asks the server for the sort and split, on every page, and keeps its order", async () => {
    const queries = answer(() => ({ items: [{ content_id: "b", title: "B", type: "movie" }, { content_id: "a", title: "A", type: "movie" }], page: { has_more: true, next_cursor: "c2" } }));
    const page = await getPersonFilmographyPage(session, "7", { sort: "newest" });
    await getPersonFilmographyPage(session, "7", { sort: "title", type: "series" }, page.nextCursor);
    expect(queries).toEqual([
      "source=person&person_id=7&sort=-release_date&limit=60",
      "source=person&person_id=7&sort=title&limit=60&type=series&cursor=c2"
    ]);
    expect(page.items.map(item => item.Id)).toEqual(["b", "a"]);
  });

  it("counts all titles, movies and series from the totals", async () => {
    answer(query => ({ items: [], total: query.get("type") === "movie" ? 70 : query.get("type") === "series" ? 5 : 76 }));
    expect(await getPersonFilmographyCounts(session, "7")).toEqual({ all: 76, movie: 70, series: 5 });
  });
});
