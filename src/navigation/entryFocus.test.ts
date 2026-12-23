import { afterEach, describe, expect, it } from "vitest";
import { focusFirstContentCard, focusReturnedCard, installSpatialNavigation } from "./spatial";

describe("a screen taking focus once it has loaded (#442)", () => {
  let uninstall = () => {};
  afterEach(() => { uninstall(); document.body.innerHTML = ""; });

  // jsdom lays nothing out: give each control an offsetParent.
  const shown = (element: Element) => Object.defineProperty(element, "offsetParent", { get: () => document.body });
  const frames = async () => { for (let i = 0; i < 4; i++) await new Promise(resolve => requestAnimationFrame(resolve)); };
  const focused = () => document.activeElement as HTMLElement;
  const tab = (id: string) => document.querySelector<HTMLElement>(`[data-nav-primary=${id}]`);

  /** A launch: focus waits on Home's tab while Home loads, then another section shows its cards. */
  const launchInto = async (section: string) => {
    document.body.innerHTML = `
      <header class="tv-nav">
        <button data-nav-primary="home" data-tv-focusable="true" aria-current="page"></button>
        <button data-nav-primary="forYou" data-tv-focusable="true"></button>
      </header>
      <main class="content-screen"><div class="library-grid"></div></main>`;
    document.querySelectorAll("button").forEach(shown);
    uninstall = installSpatialNavigation();
    await Promise.resolve();
    expect(focused().dataset.navPrimary).toBe("home");
    tab("home")!.removeAttribute("aria-current");
    tab(section)?.setAttribute("aria-current", "page");
    for (const id of ["a", "b", "c"]) {
      const card = document.createElement("button");
      card.className = "media-card";
      card.id = id;
      card.dataset.tvFocusable = "true";
      shown(card);
      document.querySelector(".library-grid")!.append(card);
    }
  };

  it("takes it from Home's tab at a launch into another section", async () => {
    await launchInto("forYou");
    focusFirstContentCard();
    await frames();
    expect(focused().id).toBe("a");
  });

  it("takes it in a section with no tab, for the card to return to", async () => {
    await launchInto("history");
    focusReturnedCard(2);
    expect(focused().id).toBe("c");
  });

  it("leaves it on a tab the viewer moved to", async () => {
    await launchInto("history");
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight" }));
    tab("forYou")!.focus();
    focusReturnedCard(2);
    focusFirstContentCard();
    await frames();
    expect(focused().dataset.navPrimary).toBe("forYou");
  });
});
