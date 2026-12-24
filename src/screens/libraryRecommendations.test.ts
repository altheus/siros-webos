import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiError } from "../api/errors";
import type { HomeRail, Session, SiloLibrary } from "../types";

const getLibrariesRails = vi.fn();
vi.mock("../api/silo", async importOriginal => ({ ...(await importOriginal<object>()), getLibrariesRails }));
vi.mock("../components/FeaturedRailsScreen", () => ({
  FeaturedRailsScreen: ({ rails, error, errorTitle }: { rails: HomeRail[]; error: unknown; errorTitle: string }) =>
    createElement("p", null, error ? errorTitle : rails.map(rail => rail.title).join())
}));
const { LibraryRecommendationsScreen } = await import("./LibraryRecommendationsScreen");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const session = { serverUrl: "https://silo.test", profileId: "p", accessToken: "a" } as Session;
const libraries: SiloLibrary[] = [{ id: 3, name: "Anime", type: "series" }];
let root: Root;
let host: HTMLElement;

async function open(answer: Promise<HomeRail[]>) {
  const onNoRecommendations = vi.fn();
  getLibrariesRails.mockReturnValue(answer);
  await act(async () => { root.render(createElement(LibraryRecommendationsScreen, { session, title: "Anime", libraries, onOpen: () => undefined, onNoRecommendations })); });
  return onNoRecommendations;
}

beforeEach(() => { host = document.body.appendChild(document.createElement("div")); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

describe("a library's recommendations", () => {
  it("opens the library's titles when the server has no such page", async () => {
    const onNoRecommendations = await open(Promise.reject(apiError("/library/3/layout", 404)));
    expect(onNoRecommendations).toHaveBeenCalledTimes(1);
    expect(host.textContent).not.toContain("Couldn't load");
  });

  it("still says so when the server is in trouble", async () => {
    const onNoRecommendations = await open(Promise.reject(apiError("/library/3/layout", 503)));
    expect(onNoRecommendations).not.toHaveBeenCalled();
    expect(host.textContent).toBe("Couldn't load Anime");
  });

  it("shows the rows it gets", async () => {
    const onNoRecommendations = await open(Promise.resolve([{ id: "r", title: "Recently Added", items: [] } as unknown as HomeRail]));
    expect(onNoRecommendations).not.toHaveBeenCalled();
    expect(host.textContent).toBe("Recently Added");
  });
});
