import type { SiloLibrary } from "../types";

/**
 * Where a library the server has no recommendations page for (404) leads. An empty library has none, so
 * the tab on its own goes on to the next library of its type; one picked in the menu, or the last one
 * left, opens its titles instead.
 */
export function afterNoRecommendations(libraries: SiloLibrary[], openId: number, picked: boolean): SiloLibrary | null {
  if (picked) return null;
  return libraries[libraries.findIndex(library => library.id === openId) + 1] ?? null;
}
