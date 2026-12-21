import { getEffectiveSettings } from "../api/settings";
import type { Session } from "../types";

/**
 * The profile's Show Advisory Age (`catalog.show_advisory_age`, #334), Android's AdvisoryAgeStore:
 * a suggested viewer age next to the content rating on a title's page. Off until read, and on a
 * server without the key. Read on its own, because a read naming a key an older server doesn't know
 * is refused whole.
 */
let showAdvisoryAge = false;

export const ADVISORY_AGE_KEY = "catalog.show_advisory_age";

export function advisoryAgeShown() {
  return showAdvisoryAge;
}

export function setAdvisoryAgeShown(value: boolean) {
  showAdvisoryAge = value;
}

export async function hydrateAdvisoryAge(session: Session) {
  try {
    const entry = (await getEffectiveSettings(session, [ADVISORY_AGE_KEY])).get(ADVISORY_AGE_KEY);
    showAdvisoryAge = entry?.value === true;
  } catch {
    showAdvisoryAge = false;
  }
}

/** The badge, as Android and Apple write it: "Common Sense 13+", "MDBList 13+" or "13+". None without a positive age. */
export function advisoryBadge(age: number | null | undefined, source: string | null | undefined): string | undefined {
  if (age == null || age <= 0) return undefined;
  switch (source?.trim().toLowerCase()) {
    case "commonsense":
    case "common_sense":
    case "common sense":
    case "common sense media": return `Common Sense ${age}+`;
    case "mdblist": return `MDBList ${age}+`;
    default: return `${age}+`;
  }
}
