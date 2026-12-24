import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useTvLogo } from "./HomeHero";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let seen: { logo: string; name: boolean };
let asked: string[];
let settle: Array<{ done: () => void; fail: () => void }>;
const Probe = ({ url }: { url: string }) => { seen = useTvLogo(url); return null; };
const show = (url: string) => act(async () => { root.render(createElement(Probe, { url })); });
const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

beforeEach(() => {
  vi.useFakeTimers();
  asked = [];
  settle = [];
  vi.stubGlobal("Image", class {
    set src(url: string) { asked.push(url); }
    decode() { return new Promise<void>((done, fail) => { settle.push({ done, fail: () => fail(new Error("broken")) }); }); }
  });
  root = createRoot(document.createElement("div"));
});
afterEach(async () => { await act(async () => root.unmount()); vi.unstubAllGlobals(); vi.useRealTimers(); });

it("loads nothing for a title that focus only passes", async () => {
  await show("/passed.png");
  await pass(150);
  await show("/rested.png");
  await pass(250);
  expect(asked).toEqual(["/rested.png"]);
});

it("shows the logo once it is decoded, and at once the next time", async () => {
  await show("/a.png");
  await pass(250);
  expect(seen).toEqual({ logo: "", name: false });
  await act(async () => { settle[0].done(); });
  expect(seen).toEqual({ logo: "/a.png", name: false });
  await show("");
  expect(seen).toEqual({ logo: "", name: true });
  await show("/a.png");
  expect(seen).toEqual({ logo: "/a.png", name: false });
  expect(asked).toHaveLength(1);
});

it("shows the name when the logo is slow, until it comes, or can't be loaded", async () => {
  await show("/slow.png");
  await pass(750);
  expect(seen).toEqual({ logo: "", name: true });
  await act(async () => { settle[0].done(); });
  expect(seen).toEqual({ logo: "/slow.png", name: false });
  await show("/broken.png");
  await pass(250);
  await act(async () => { settle[1].fail(); });
  expect(seen).toEqual({ logo: "", name: true });
});
