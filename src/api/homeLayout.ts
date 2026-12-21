import {
  applyEdit, arrangeBySettings, buildOverrides, editedIds, editLanded, forgetLocalHomeLayout, hasLocalHomeLayout, isEmptyEdit,
  localLayoutEdit, readHomeSectionLayout, readsAgree, type HomeRow, type HomeRowEdit, type RowOverride
} from "../core/homeSections";
import { cachedHomeRails, homeRailsKey, storeHomeRails } from "../core/homeRailsCache";
import type { Session } from "../types";
import { requestV2 } from "./silo";

/**
 * The profile's Home layout on the server (#324), the one the web app and the other clients edit:
 * `/profile/sections/settings` lists the rows in the profile's order, hidden ones included, and
 * `/profile/sections` holds the profile's changes. Android's ProfileHomeLayoutRepository.
 */
export type HomeLayout = { rows: HomeRow[]; scoped: boolean };

type RawRow = { id?: string; title?: string; hidden?: boolean; is_custom?: boolean; customized?: boolean; position?: number };

const SCOPE = "?scope=home";
/** A server from before these routes: the TV keeps the layout itself. */
const isMissing = (cause: unknown) => cause instanceof Error && /^\S+: 404\b/.test(cause.message);

const readRows = async (session: Session): Promise<HomeRow[]> =>
  ((await requestV2<{ items?: RawRow[] }>(session, `/profile/sections/settings${SCOPE}`)).items ?? [])
    .filter(row => row.id)
    .map(row => ({
      id: String(row.id), title: row.title || "Silo", hidden: Boolean(row.hidden), custom: Boolean(row.is_custom),
      customized: Boolean(row.customized), position: row.position ?? 0
    }));

/** Saved overrides as the save takes them: it refuses the dates a read carries. */
const readOverrides = async (session: Session): Promise<RowOverride[]> =>
  ((await requestV2<{ items?: RowOverride[] }>(session, `/profile/sections${SCOPE}`)).items ?? [])
    .map(({ created_at: _created, updated_at: _updated, ...override }) => override);

const newId = () => crypto.randomUUID?.()
  ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, "0")).join("");

/** Saves and reads of one profile's layout run one at a time, so an editor opened again waits for the last save. */
const queues = new Map<string, Promise<unknown>>();
function inTurn<T>(session: Session, work: () => Promise<T>): Promise<T> {
  const key = homeRailsKey(session);
  const run = (queues.get(key) ?? Promise.resolve()).then(work, work);
  queues.set(key, run.catch(() => undefined));
  return run;
}

/** Home shows the new layout at once; its next refresh brings in the cards of a row shown again. */
function confirmed(session: Session, rows: HomeRow[]) {
  const cached = cachedHomeRails(session);
  if (cached) storeHomeRails(session, arrangeBySettings(cached, rows));
}

/** Servers that answered 404 this launch. */
const withoutLayouts = new Set<string>();

async function read(session: Session): Promise<HomeLayout | null> {
  if (withoutLayouts.has(session.serverUrl)) return null;
  try {
    const flags = await requestV2<{ scoped_override_replace?: boolean }>(session, "/profile/sections/flags");
    return { rows: await readRows(session), scoped: Boolean(flags.scoped_override_replace) };
  } catch (cause) {
    if (isMissing(cause)) { withoutLayouts.add(session.serverUrl); return null; }
    throw cause;
  }
}

type SaveResult = { rows: HomeRow[]; outcome: "saved" | "changed-elsewhere" | "already-configured" };

async function save(session: Session, layout: HomeLayout, edit: HomeRowEdit, importing = false): Promise<SaveResult> {
  // Another device may have saved since the editor read the layout.
  const [current, saved] = await Promise.all([readRows(session), readOverrides(session)]);
  if (importing && (saved.length || current.some(row => row.customized || row.custom || row.hidden))) return { rows: current, outcome: "already-configured" };
  const next = readsAgree(current, saved) ? applyEdit(current, layout.rows, edit) : null;
  if (!next) return { rows: current, outcome: "changed-elsewhere" };
  try {
    await requestV2<void>(session, `/profile/sections${SCOPE}`, {
      method: "PUT",
      body: JSON.stringify({
        overrides: buildOverrides(next, saved, edit, layout.scoped, newId),
        ...(layout.scoped ? { listed_ids: editedIds(edit) } : {})
      })
    });
  } catch (cause) {
    // The answer can be lost after the server saved.
    const now = await readRows(session).catch(() => null);
    if (!now || !editLanded(now, edit)) throw cause;
    return { rows: now, outcome: "saved" };
  }
  // The server lists a profile's own rows after others at the same position, so a hide can move one.
  const rows = next.some(row => row.custom) ? await readRows(session).catch(() => next) : next;
  return { rows, outcome: "saved" };
}

/** Moves the layout this TV kept before #324 to the server, once. A profile already arranged there keeps that. */
async function moveLocalLayout(session: Session, layout: HomeLayout): Promise<HomeLayout> {
  if (session.temporary || !session.profileId || !hasLocalHomeLayout(session)) return layout;
  const edit = localLayoutEdit(layout.rows, readHomeSectionLayout(session));
  if (isEmptyEdit(edit)) { forgetLocalHomeLayout(session); return layout; }
  const result = await save(session, layout, edit, true);
  // Changed between the two reads: tried again at the next one.
  if (result.outcome === "changed-elsewhere") return { ...layout, rows: result.rows };
  forgetLocalHomeLayout(session);
  confirmed(session, result.rows);
  return { ...layout, rows: result.rows };
}

/** The profile's Home rows, or null for a server that can't keep them. */
export function loadHomeLayout(session: Session): Promise<HomeLayout | null> {
  return inTurn(session, async () => {
    const layout = await read(session);
    return layout && moveLocalLayout(session, layout);
  });
}

/** Saves an edit made on `layout`. Throws when nothing was saved. */
export function saveHomeLayout(session: Session, layout: HomeLayout, edit: HomeRowEdit): Promise<SaveResult> {
  return inTurn(session, async () => {
    const result = await save(session, layout, edit);
    confirmed(session, result.rows);
    return result;
  });
}
