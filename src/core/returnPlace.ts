import { homeRailsKey } from "./homeRailsCache";
import type { Session } from "../types";

/**
 * Where the viewer was on a screen when they opened a title from it. The screen unmounts while the
 * title's page or the player is open; Back shows it again at that place. Recorded only when
 * something is opened, so a visit from the top menu starts at the top (Android's TvReturnTarget
 * on Calendar does the same). A person's page keeps its place on its route instead (App.tsx),
 * because the same person can be open at several levels of a Back chain.
 */
export type CardPlace = {
  /** The card that was opened. */
  id: string;
  /** Its position in the list, for when the card has gone. */
  index: number;
};

const places = new Map<string, { owner: string; place: unknown }>();

/** Keeps where the viewer is on `screen`, with whatever else the screen needs to show it again. */
export function rememberPlace<T>(session: Session, screen: string, place: T) {
  places.set(screen, { owner: homeRailsKey(session), place });
}

/** The place Back returns to on `screen`, if this profile left one. It stays until forgetPlace, so a load that failed can be tried again. */
export function rememberedPlace<T>(session: Session, screen: string): T | undefined {
  const saved = places.get(screen);
  return saved?.owner === homeRailsKey(session) ? saved.place as T : undefined;
}

/** The viewer is back at the place on `screen`. */
export function forgetPlace(screen: string) {
  places.delete(screen);
}

/** A screen chosen from the menus, or another profile: every screen starts at the top. */
export function forgetPlaces() {
  places.clear();
}

/** The card to return to in the list as it is now: the same one, else whatever took its position. -1 for an empty list. */
export function placeIndex(ids: string[], place: CardPlace): number {
  const at = ids.indexOf(place.id);
  return at >= 0 ? at : Math.min(Math.max(0, place.index), ids.length - 1);
}

/** How far past its old position a card is looked for before it counts as gone: titles added above it push it down. */
const LOOK_PAST = 40;

type Page<T> = { items: T[]; nextCursor?: string };

/**
 * The first page of a list, and for a return as many more as it takes to reach the card, in the
 * order the server sends them. A later page that fails ends the search: what has loaded is
 * returned with the cursor to go on from.
 */
export async function loadToPlace<T extends { Id: string }>(
  loadPage: (cursor?: string) => Promise<Page<T>>,
  place: CardPlace | undefined,
  alive: () => boolean = () => true
): Promise<Page<T>> {
  const first = await loadPage();
  if (!place) return first;
  const items = [...first.items];
  const known = new Set(items.map(item => item.Id));
  const used = new Set<string>();
  let cursor = first.nextCursor;
  while (cursor && alive() && !known.has(place.id) && items.length <= place.index + LOOK_PAST) {
    if (used.has(cursor)) { cursor = undefined; break; }
    used.add(cursor);
    let page: Page<T>;
    try { page = await loadPage(cursor); }
    catch { break; }
    for (const item of page.items) {
      if (known.has(item.Id)) continue;
      known.add(item.Id);
      items.push(item);
    }
    cursor = page.nextCursor;
  }
  return { items, nextCursor: cursor };
}
