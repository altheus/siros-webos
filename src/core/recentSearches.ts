import type { Session } from "../types";

/**
 * A profile's recent searches (#456), newest first, kept on this TV only. The key holds the account
 * as well as the profile, so signing out clears every profile's list even when the server can't
 * be asked which profiles the account has (core/accountData).
 */
const PREFIX = "hopper-recent-searches-v1";

/** As many as fit on the screen under the search field. */
export const MAX_RECENT_SEARCHES = 8;

/** How long results stay up with nothing typed before the search counts without one being opened. */
export const SEARCH_SETTLED_MS = 5000;

const accountPrefix = (serverUrl: string, userId: string) => `${PREFIX}|${serverUrl}|${userId}|`;
const keyFor = (session: Session) => session.profileId ? accountPrefix(session.serverUrl, session.userId) + session.profileId : null;
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export function recentSearches(session: Session): string[] {
  const key = keyFor(session);
  if (!key) return [];
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(saved) ? saved.filter((query): query is string => typeof query === "string" && Boolean(query.trim())).slice(0, MAX_RECENT_SEARCHES) : [];
  } catch {
    return [];
  }
}

function save(session: Session, queries: string[]) {
  const key = keyFor(session);
  if (!key) return [];
  try {
    if (queries.length) localStorage.setItem(key, JSON.stringify(queries));
    else localStorage.removeItem(key);
  } catch {
    // Storage blocked or full: the list just doesn't grow.
  }
  return recentSearches(session);
}

/**
 * Puts a search first in the list. `unfinished` is what a pause in the same typing already added:
 * it goes when this search carries on from it, so "har" doesn't stay beside "harbor".
 */
export function rememberSearch(session: Session, query: string, unfinished?: string): string[] {
  const text = query.trim();
  if (!text) return recentSearches(session);
  const carriedOn = unfinished && text.toLowerCase().startsWith(unfinished.toLowerCase()) ? unfinished : undefined;
  const others = recentSearches(session).filter(saved => !same(saved, text) && !(carriedOn && same(saved, carriedOn)));
  return save(session, [text, ...others].slice(0, MAX_RECENT_SEARCHES));
}

export function removeRecentSearch(session: Session, query: string): string[] {
  return save(session, recentSearches(session).filter(saved => !same(saved, query)));
}

/** Clears an account's lists: every profile's, or one profile's (it was deleted, or it chose Clear All). */
export function forgetRecentSearches(serverUrl: string, userId: string, profileId?: string) {
  const prefix = accountPrefix(serverUrl, userId);
  try {
    if (profileId) { localStorage.removeItem(prefix + profileId); return; }
    const keys: string[] = [];
    for (let index = 0; index < localStorage.length; index++) keys.push(localStorage.key(index) ?? "");
    for (const key of keys) if (key.startsWith(prefix)) localStorage.removeItem(key);
  } catch {
    // Storage blocked: nothing was kept.
  }
}
