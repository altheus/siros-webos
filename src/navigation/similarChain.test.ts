import { describe, expect, it } from "vitest";
import { nextInChain, pageBehind, type ChainPage } from "./similarChain";

interface Page extends ChainPage<Page> { name: string; back?: Page }
const page = (id: string): Page => ({ name: "details", item: { Id: id } });

describe("More Like This chain (#177)", () => {
  it("opens the first pick on top of the title it came from", () => {
    expect(nextInChain(page("a"), page("b"))).toEqual({ ...page("b"), chainStart: page("a") });
  });

  it("replaces later picks, keeping where the chain started", () => {
    const b = nextInChain(page("a"), page("b"))!;
    const c = nextInChain(b, page("c"))!;
    const d = nextInChain(c, page("d"))!;
    expect(d.chainStart).toEqual(page("a"));
  });

  it("goes back to the starting title when it is picked again", () => {
    const b = nextInChain(page("a"), page("b"))!;
    expect(nextInChain(b, page("a"))).toEqual(page("a"));
  });

  it("does nothing for the title already showing", () => {
    const b = nextInChain(page("a"), page("b"))!;
    expect(nextInChain(b, page("b"))).toBeNull();
  });
});

describe("the page Back opens (#442)", () => {
  it("steps back through a film, a person and another film, then to the main screen", () => {
    const film = page("film");
    const person: Page = { ...page("person"), back: film };
    const other: Page = { ...page("other"), back: person };
    expect(pageBehind(other)).toBe(person);
    expect(pageBehind(person)).toBe(film);
    expect(pageBehind(film)).toBeUndefined();
  });

  it("returns from More Like This to the title it started from, which keeps the page behind it", () => {
    const person = page("person");
    const film: Page = { ...page("film"), back: person };
    const last = nextInChain<Page>(nextInChain<Page>(film, page("b"))!, page("c"))!;
    expect(pageBehind(last)).toEqual(film);
    expect(pageBehind(pageBehind(last)!)).toBe(person);
  });
});
