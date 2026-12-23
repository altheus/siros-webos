import { describe, expect, it, vi } from "vitest";
import type { SiloItem } from "../types";
import { endPickVisit, fitsLength, MAX_EXCLUDED, pickVisit, PickVisit, STALE_MS, type PickReader } from "./pickForUs";

const movie = (id: string, minutes?: number, genres: string[] = ["Drama"]): SiloItem => ({ Id: id, Name: id, Type: "Movie", RuntimeMinutes: minutes, Genres: genres });
const series = (id: string, genres: string[] = ["Drama"]): SiloItem => ({ Id: id, Name: id, Type: "Series", RuntimeMinutes: 50, Genres: genres });
const many = (count: number, make: (index: number) => SiloItem) => Array.from({ length: count }, (_, index) => make(index));

/** The server's paging: the best titles left after the excluded ones, `size` at a time. */
function server(library: SiloItem[], size = 20, personal = true) {
  return vi.fn<PickReader>(async ({ genre, exclude }) => {
    const left = library.filter(item => !exclude.includes(item.Id) && (!genre || item.Genres?.includes(genre)));
    return { items: left.slice(0, size), more: left.length > size, personal };
  });
}

async function all(visit: PickVisit) {
  const shown: string[] = [];
  for (;;) {
    await visit.fill(1);
    const next = visit.take();
    if (!next) return shown;
    shown.push(next.item.Id);
  }
}

describe("how long", () => {
  it("limits movies by their runtime, and leaves out what has none", () => {
    expect(fitsLength(movie("a", 104), "short")).toBe(true);
    expect(fitsLength(movie("a", 105), "short")).toBe(false);
    expect(fitsLength(movie("a", 134), "medium")).toBe(true);
    expect(fitsLength(movie("a", 135), "medium")).toBe(false);
    expect(fitsLength(movie("a"), "medium")).toBe(false);
    expect(fitsLength(movie("a", 0), "medium")).toBe(false);
  });

  it("offers series only with any length", () => {
    expect(fitsLength(series("s"), "any")).toBe(true);
    expect(fitsLength(series("s"), "short")).toBe(false);
  });
});

describe("moods", () => {
  it("offers only genres of titles that fit, the most common first, by the server's names", async () => {
    const visit = new PickVisit("me", server([
      movie("a", 90, ["Comedy", "Romance"]), movie("b", 95, ["Comedy"]), movie("c", 180, ["War"]), movie("d", 90, ["Sci-Fi & Fantasy"])
    ]));
    await visit.start();
    expect(visit.moodsFor("short")).toEqual(["Comedy", "Romance"]);
    expect(visit.moodsFor("any")).toEqual(["Comedy", "Romance", "War"]);
  });

  it("offers eight at most", async () => {
    const genres = ["Action", "Adventure", "Animation", "Comedy", "Crime", "Drama", "Family", "Fantasy", "History", "Horror"];
    const visit = new PickVisit("me", server(genres.map((genre, index) => movie(`m${index}`, 90, [genre]))));
    await visit.start();
    expect(visit.moodsFor("any")).toHaveLength(8);
  });
});

describe("one title at a time", () => {
  it("keeps the server's order and reads on until there are no more", async () => {
    const library = many(45, index => movie(`m${index}`, 90));
    const read = server(library);
    expect(await all(new PickVisit("me", read))).toEqual(library.map(item => item.Id));
    expect(read).toHaveBeenCalledTimes(3);
  });

  it("reads past pages where nothing fits", async () => {
    const visit = new PickVisit("me", server([...many(45, index => movie(`long${index}`, 170)), movie("short", 88)]));
    visit.answers = { length: "short" };
    expect(await all(visit)).toEqual(["short"]);
  });

  it("starts a mood with the titles in hand, then asks the server for that genre", async () => {
    const read = server([movie("a", 90, ["Drama"]), movie("b", 90, ["Comedy"]), ...many(30, index => movie(`d${index}`, 90)), movie("z", 90, ["Comedy"])]);
    const visit = new PickVisit("me", read);
    await visit.start();
    visit.answers = { length: "any", mood: "Comedy" };
    expect(visit.take()?.item.Id).toBe("b");
    await visit.fill(1);
    expect(visit.take()?.item.Id).toBe("z");
    expect(read).toHaveBeenLastCalledWith({ genre: "Comedy", exclude: ["b"] });
  });

  it("never shows a title twice, whatever the answers become", async () => {
    const visit = new PickVisit("me", server(many(30, index => movie(`m${index}`, 90, index % 2 ? ["Comedy"] : ["Drama"]))));
    await visit.fill(1);
    const first = visit.take()!.item.Id;
    visit.answers = { length: "short", mood: "Drama" };
    const drama = await all(visit);
    visit.answers = { length: "any" };
    const shown = [first, ...drama, ...await all(visit)];
    expect(new Set(shown).size).toBe(shown.length);
    expect(shown).toHaveLength(30);
  });

  it("leaves out anything that isn't a movie or series", async () => {
    const visit = new PickVisit("me", server([{ Id: "book", Name: "book", Type: "AudioBook" }, series("s")]));
    expect(await all(visit)).toEqual(["s"]);
  });

  it("says whether running out follows some titles or none", async () => {
    const visit = new PickVisit("me", server([movie("a", 170)]));
    visit.answers = { length: "short" };
    expect(await all(visit)).toEqual([]);
    expect(visit.shownAny()).toBe(false);
    visit.answers = { length: "any" };
    expect(await all(visit)).toEqual(["a"]);
    expect(visit.shownAny()).toBe(true);
  });

  it("stops asking when a page brings nothing new", async () => {
    const read = vi.fn<PickReader>(async () => ({ items: [movie("a", 90)], more: true, personal: true }));
    expect(await all(new PickVisit("me", read))).toEqual(["a"]);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("keeps the excluded titles under the limit", async () => {
    const read = server(many(400, index => movie(`m${index}`, 90)));
    expect(await all(new PickVisit("me", read))).toHaveLength(MAX_EXCLUDED);
    expect(Math.max(...read.mock.calls.map(([query]) => query.exclude.length))).toBeLessThan(MAX_EXCLUDED);
  });

  it("shares a read already under way, and can be tried again after one fails", async () => {
    let fail = true;
    const good = server([movie("a", 90)]);
    const read = vi.fn<PickReader>(async query => { if (fail) throw new Error("500"); return good(query); });
    const visit = new PickVisit("me", read);
    const both = await Promise.allSettled([visit.fill(1), visit.fill(1)]);
    expect(both.map(result => result.status)).toEqual(["rejected", "rejected"]);
    expect(read).toHaveBeenCalledTimes(1);
    fail = false;
    expect(await all(visit)).toEqual(["a"]);
  });

  it("knows a title chosen for the profile from a general list", async () => {
    const visit = new PickVisit("me", server([movie("a", 90)], 20, false));
    await visit.fill(1);
    expect(visit.take()?.personal).toBe(false);
  });
});

describe("a visit", () => {
  it("reads unseen titles again after a while, and still never repeats one", async () => {
    let now = 0;
    const read = server([movie("a", 90), movie("b", 90)]);
    const visit = new PickVisit("me", read, () => now);
    await visit.fill(1);
    visit.take();
    now = STALE_MS - 1;
    expect(visit.refreshIfStale()).toBe(false);
    now = STALE_MS;
    expect(visit.refreshIfStale()).toBe(true);
    expect(visit.peek()).toBeUndefined();
    expect(await all(visit)).toEqual(["b"]);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("takes new artwork for the title on screen only", async () => {
    const visit = new PickVisit("me", server([movie("a", 90)]));
    await visit.fill(1);
    visit.take();
    visit.updateShown({ ...movie("b"), BackdropUrl: "/other" });
    expect(visit.current?.item.BackdropUrl).toBeUndefined();
    visit.updateShown({ ...movie("a"), BackdropUrl: "/new" });
    expect(visit.current?.item).toMatchObject({ BackdropUrl: "/new", RuntimeMinutes: 90 });
  });

  it("goes back through its titles and forward again before a new one", async () => {
    const visit = new PickVisit("me", server(many(4, index => movie(`m${index}`, 90))));
    await visit.fill(3);
    expect(visit.previous()).toBe(false);
    expect([visit.take(), visit.take(), visit.take()].map(entry => entry?.item.Id)).toEqual(["m0", "m1", "m2"]);
    expect(visit.previous()).toBe(true);
    expect(visit.previous()).toBe(true);
    expect(visit.current?.item.Id).toBe("m0");
    expect(visit.previous()).toBe(false);
    expect(visit.after?.item.Id).toBe("m1");
    expect([visit.take(), visit.take(), visit.take(), visit.take()].map(entry => entry?.item.Id)).toEqual(["m1", "m2", "m3", undefined]);
    visit.putAway();
    expect(visit.current).toBeUndefined();
    visit.previous();
    expect(visit.current?.item.Id).toBe("m3");
  });

  it("starts new answers with a new title, and goes back to the earlier ones with the answers they were for", async () => {
    const visit = new PickVisit("me", server([movie("d1"), movie("d2"), movie("c", 90, ["Comedy"])]));
    await visit.fill(3);
    visit.take();
    visit.take();
    visit.previous();
    visit.putAway();
    visit.answers = { length: "any", mood: "Comedy" };
    expect(visit.take()?.item.Id).toBe("c");
    visit.previous();
    expect(visit.current?.item.Id).toBe("d2");
    expect(visit.current?.answers).toEqual({ length: "any" });
  });

  it("knows when a title it returns to needs new artwork", async () => {
    let now = 0;
    const visit = new PickVisit("me", server([movie("a", 90)]), () => now);
    await visit.fill(1);
    visit.take();
    expect(visit.currentIsStale).toBe(false);
    now = STALE_MS;
    expect(visit.currentIsStale).toBe(true);
    visit.updateShown(movie("a"));
    expect(visit.currentIsStale).toBe(false);
  });

  it("is kept for the profile that started it, until it ends", () => {
    const read = server([]);
    const visit = pickVisit("me", read);
    expect(pickVisit("me", read)).toBe(visit);
    expect(pickVisit("someone else", read)).not.toBe(visit);
    const next = pickVisit("me", read);
    endPickVisit();
    expect(pickVisit("me", read)).not.toBe(next);
  });
});
