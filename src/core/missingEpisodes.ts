/**
 * Whether a series' episode row shows missing episodes (#304): ones the season lists that aired
 * without a file. Off by default; upcoming episodes show either way. Kept on this TV, like the
 * other device-only choices. tvOS always shows them (see docs/DECISIONS.md).
 */
const STORAGE_KEY = "hopper-show-missing-episodes-v1";

export function showMissingEpisodes(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function setShowMissingEpisodes(show: boolean) {
  try { localStorage.setItem(STORAGE_KEY, show ? "1" : "0"); } catch { /* Storage blocked: the default stays. */ }
}
