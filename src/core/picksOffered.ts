import { useSyncExternalStore } from "react";
import { hasPicks } from "../api/pickForUs";
import type { Session } from "../types";
import { homeRailsKey } from "./homeRailsCache";

/** Whether the server can pick something (#448), per profile, for as long as the app runs. The menu shows the entry only on a yes. */
const answers = new Map<string, boolean>();
const asking = new Set<string>();
const listeners = new Set<() => void>();

/** Asks once. A failure that says nothing about the feature leaves it unknown, to be asked again. */
export async function checkPicksOffered(session: Session) {
  const key = homeRailsKey(session);
  if (!session.profileId || answers.has(key) || asking.has(key)) return;
  asking.add(key);
  try {
    answers.set(key, await hasPicks(session));
    listeners.forEach(listener => listener());
  } catch { /* Asked again when the menu opens. */ }
  finally { asking.delete(key); }
}

export function picksOffered(session: Session) {
  return answers.get(homeRailsKey(session)) === true;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function usePicksOffered(session: Session) {
  return useSyncExternalStore(subscribe, () => picksOffered(session));
}
