import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Session } from "../types";

const requestV2 = vi.fn(async (_session: Session, _path: string): Promise<unknown> => ({}));
const getWatchDetail = vi.fn();
const getSeasons = vi.fn();
const getEpisodes = vi.fn();
vi.mock("./silo", () => ({
  requestV2: (session: Session, path: string) => requestV2(session, path),
  catalogCard: (raw: { content_id: string }) => ({ Id: raw.content_id }),
  artworkWidthParams: async () => [["backdrop_width", "1920"]],
  getSeasons: (...args: unknown[]) => getSeasons(...args),
  getEpisodes: (...args: unknown[]) => getEpisodes(...args)
}));
vi.mock("./playback", () => ({ getWatchDetail: (...args: unknown[]) => getWatchDetail(...args) }));

const { getPickPage, hasPicks } = await import("./pickForUs");
const { titlePlay } = await import("./titlePlay");
const session = { serverUrl: "https://silo.example.com", accessToken: "a", refreshToken: "r", userId: "u", username: "", profileId: "p" } as Session;

beforeEach(() => { requestV2.mockReset(); });

describe("the suggestions request", () => {
  it("repeats exclude_ids and names the genre, as the contract asks", async () => {
    requestV2.mockResolvedValue({ items: [{ content_id: "movie:c" }], has_more: true, paging_limited: false, is_cold: false });
    const page = await getPickPage(session, { genre: "Science Fiction", exclude: ["movie:a", "movie:b"] });
    const url = new URL(requestV2.mock.calls[0][1], "https://x");
    expect(url.pathname).toBe("/recommendations/watch-tonight/cards");
    expect(url.searchParams.get("mode")).toBe("discover");
    expect(url.searchParams.getAll("genres")).toEqual(["Science Fiction"]);
    expect(url.searchParams.getAll("exclude_ids")).toEqual(["movie:a", "movie:b"]);
    expect(url.searchParams.get("backdrop_width")).toBe("1920");
    expect(page).toEqual({ items: [{ Id: "movie:c" }], more: true, personal: true });
  });

  it("stops where the exclusion list is full, and calls a general list what it is", async () => {
    requestV2.mockResolvedValue({ items: [], has_more: true, paging_limited: true, is_cold: true });
    expect(await getPickPage(session, { exclude: [] })).toEqual({ items: [], more: false, personal: false });
  });
});

describe("whether the server has them", () => {
  it("is no on a refusal, and unknown when the server is in trouble", async () => {
    requestV2.mockResolvedValue({ items: [] });
    expect(await hasPicks(session)).toBe(true);
    requestV2.mockRejectedValue(new Error("/recommendations/watch-tonight/cards?mode=discover&limit=1: 404 Not Found: {}"));
    expect(await hasPicks(session)).toBe(false);
    for (const message of ["/x: 503 Service Unavailable", "/x: 429 Too Many Requests", "AUTH_EXPIRED", "Can't reach the server."]) {
      requestV2.mockRejectedValue(new Error(message));
      await expect(hasPicks(session)).rejects.toThrow();
    }
  });
});

describe("what Play starts", () => {
  const film = { Id: "m", Name: "M", Type: "Movie", RunTimeTicks: 6000 * 10_000_000 };

  it("is the movie, at the resume point /watch has", async () => {
    getWatchDetail.mockResolvedValue({ user_data: { position_seconds: 900 }, versions: [] });
    expect(await titlePlay(session, film)).toEqual({ item: film, position: 900 });
    getWatchDetail.mockResolvedValue({ user_data: { position_seconds: 12 }, versions: [] });
    expect(await titlePlay(session, film)).toEqual({ item: film, position: 0 });
    getWatchDetail.mockResolvedValue({ user_data: null, versions: [] });
    expect(await titlePlay(session, film)).toEqual({ item: film, position: 0 });
  });

  it("is a series' next episode, or nothing when it has none", async () => {
    const show = { Id: "s", Name: "S", Type: "Series" };
    const episode = (id: string, played: boolean) => ({ Id: id, Name: id, Type: "Episode", UserData: { Played: played } });
    getSeasons.mockResolvedValue([{ IndexNumber: 1 }, { IndexNumber: 2 }]);
    getEpisodes.mockImplementation(async (_session, _id, season) => season === 1 ? [episode("e1", true)] : [episode("e2", false), episode("e3", false)]);
    expect(await titlePlay(session, show)).toMatchObject({ item: { Id: "e2" }, position: 0 });
    getEpisodes.mockResolvedValue([]);
    expect(await titlePlay(session, show)).toBeNull();
  });
});
