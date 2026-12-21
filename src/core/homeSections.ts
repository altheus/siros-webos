import type { HomeRail, Session } from "../types";

/**
 * Home's row order and hidden rows. They are the profile's, kept on the server (src/api/homeLayout.ts,
 * #324), so Home shows its rows as the server sends them. The copy on this TV is what Hopper used
 * before that: it is moved to the server once, and still used with a server that can't keep it.
 */
export type HomeSectionLayout = { order: string[]; hidden: string[] };

/** One Home row as the profile sees it, hidden rows included (`GET /profile/sections/settings`). */
export type HomeRow = { id: string; title: string; hidden: boolean; custom: boolean; customized: boolean; position: number };

/** A saved change to one row (`/profile/sections`). Members the editor doesn't know go back as they came. */
export type RowOverride = {
  id?: string;
  section_id?: string;
  position?: number | null;
  hidden?: boolean;
  removed?: boolean;
  [member: string]: unknown;
};

/** What the viewer changed since the last save: a whole new order, and rows hidden or shown. */
export type HomeRowEdit = { order?: string[]; hidden: Record<string, boolean> };

function layoutKey(session: Session) {
  return `silo-webos-home-sections.${session.serverUrl}.${session.profileId ?? ""}`;
}

export function readHomeSectionLayout(session: Session): HomeSectionLayout {
  try {
    const parsed = JSON.parse(localStorage.getItem(layoutKey(session)) ?? "null") as Partial<HomeSectionLayout> | null;
    return {
      order: Array.isArray(parsed?.order) ? parsed.order.filter((id): id is string => typeof id === "string") : [],
      hidden: Array.isArray(parsed?.hidden) ? parsed.hidden.filter((id): id is string => typeof id === "string") : []
    };
  } catch {
    return { order: [], hidden: [] };
  }
}

export function writeHomeSectionLayout(session: Session, layout: HomeSectionLayout) {
  localStorage.setItem(layoutKey(session), JSON.stringify(layout));
}

export function hasLocalHomeLayout(session: Session): boolean {
  return localStorage.getItem(layoutKey(session)) != null;
}

/** The server has the layout now: drop the copy on this TV. */
export function forgetLocalHomeLayout(session: Session) {
  localStorage.removeItem(layoutKey(session));
}

export function arrangeHomeRails(rails: HomeRail[], layout: HomeSectionLayout, includingHidden = false): HomeRail[] {
  const rank = new Map(layout.order.map((id, index) => [id, index]));
  const arranged = rails
    .filter(rail => rail.items.length > 0)
    .map((rail, index) => ({ rail, index }))
    .sort((left, right) => {
      const leftRank = rank.get(left.rail.id);
      const rightRank = rank.get(right.rail.id);
      if (leftRank != null && rightRank != null) return leftRank - rightRank;
      if (leftRank != null) return -1;
      if (rightRank != null) return 1;
      return left.index - right.index;
    })
    .map(entry => entry.rail);
  return includingHidden ? arranged : arranged.filter(rail => !layout.hidden.includes(rail.id));
}

export function retainedOrder(ids: string[], remembered: string[]) {
  const known = Array.from(new Set(ids));
  return [...known, ...Array.from(new Set(remembered)).filter(id => !known.includes(id))];
}

export const followedBy = (first: HomeRowEdit, next: HomeRowEdit): HomeRowEdit =>
  ({ order: next.order ?? first.order, hidden: { ...first.hidden, ...next.hidden } });

export const editedIds = (edit: HomeRowEdit): string[] => Array.from(new Set([...(edit.order ?? []), ...Object.keys(edit.hidden)]));

export const isEmptyEdit = (edit: HomeRowEdit) => editedIds(edit).length === 0;

/** The rows with the edit made. The editor shows this while the save is on its way. */
export function withEdit(rows: HomeRow[], edit: HomeRowEdit): HomeRow[] {
  const byId = new Map(rows.map(row => [row.id, row]));
  const ordered = edit.order ? edit.order.map((id, position) => ({ ...byId.get(id)!, position })) : rows;
  return ordered.map(row => row.id in edit.hidden ? { ...row, hidden: edit.hidden[row.id] } : row);
}

/**
 * The edit made on the rows the server has now, or null when they are no longer the ones the
 * viewer was arranging: a move sets every row's position, so a changed list needs a new choice.
 */
export function applyEdit(current: HomeRow[], edited: HomeRow[], edit: HomeRowEdit): HomeRow[] | null {
  const now = new Map(current.map(row => [row.id, row]));
  const before = new Map(edited.map(row => [row.id, row]));
  if (editedIds(edit).some(id => !now.has(id) || now.get(id)!.custom !== before.get(id)?.custom)) return null;
  if (edit.order) {
    const same = (ids: string[]) => ids.length === current.length && ids.every((id, index) => id === current[index].id);
    if (edit.order.length !== current.length || (!same(edit.order) && !same(edited.map(row => row.id)))) return null;
  }
  return withEdit(current, edit);
}

export const editLanded = (rows: HomeRow[], edit: HomeRowEdit) =>
  Object.entries(edit.hidden).every(([id, hidden]) => rows.find(row => row.id === id)?.hidden === hidden)
  && (!edit.order || edit.order.join("\n") === rows.map(row => row.id).filter(id => edit.order!.includes(id)).join("\n"));

/** Admin rows are matched by section, rows the profile built by their override's own ID. */
const rowKey = (row: HomeRow) => row.custom ? `custom:${row.id}` : `admin:${row.id}`;
const overrideKey = (override: RowOverride) => override.section_id ? `admin:${override.section_id}` : override.id ? `custom:${override.id}` : null;

/** The server reads the last saved override of a row, so that is the one a row keeps. */
function savedByRow(saved: RowOverride[]) {
  const map = new Map<string, RowOverride>();
  for (const override of saved) {
    const key = overrideKey(override);
    if (key) map.set(key, override);
  }
  return map;
}

/** The rows and the overrides are two reads: false when a change came between them. */
export function readsAgree(rows: HomeRow[], saved: RowOverride[]): boolean {
  const byRow = savedByRow(saved);
  return rows.every(row => {
    const override = byRow.get(rowKey(row));
    if (!override) return !row.custom && !row.hidden;
    return !override.removed && Boolean(override.hidden) === row.hidden
      && (override.position == null || override.position === row.position);
  });
}

/**
 * The overrides to save for an edit (Android's buildHomeSectionOverrides). Hiding a row leaves its
 * position alone; only a move writes positions. A server that takes `listed_ids` (`scoped`) gets
 * just the edited rows; an older one replaces the whole page, so everything else goes back as it was.
 */
export function buildOverrides(rows: HomeRow[], saved: RowOverride[], edit: HomeRowEdit, scoped: boolean, newId: () => string): RowOverride[] {
  const byRow = savedByRow(saved);
  const targets = new Set(editedIds(edit));
  const kept = new Set<RowOverride>();
  const overrides: RowOverride[] = [];
  rows.forEach((row, position) => {
    if (!targets.has(row.id)) return;
    const existing = byRow.get(rowKey(row));
    if (existing) {
      kept.add(existing);
      overrides.push({ ...existing, id: existing.id || newId(), position: edit.order ? position : existing.position, hidden: row.hidden });
    } else if (!row.custom && (edit.order || row.hidden)) {
      overrides.push({ id: newId(), section_id: row.id, hidden: row.hidden, ...(edit.order ? { position } : {}) });
    }
  });
  return scoped ? overrides : [...saved.filter(override => !kept.has(override)), ...overrides];
}

/** This TV's old layout as an edit: rows it never ranked stay in the places the server gives them. */
export function localLayoutEdit(rows: HomeRow[], local: HomeSectionLayout): HomeRowEdit {
  const ids = rows.map(row => row.id);
  const ranked = Array.from(new Set(local.order)).filter(id => ids.includes(id));
  const next = ranked.slice();
  const order = ids.map(id => ranked.includes(id) ? next.shift()! : id);
  return {
    order: order.every((id, index) => id === ids[index]) ? undefined : order,
    hidden: Object.fromEntries(local.hidden.filter(id => ids.includes(id)).map(id => [id, true]))
  };
}

/** Rows already loaded, put in a layout just saved. A row with no setting of its own keeps its place. */
export function arrangeBySettings(rails: HomeRail[], rows: HomeRow[]): HomeRail[] {
  const hidden = new Set(rows.filter(row => row.hidden).map(row => row.id));
  const rank = new Map(rows.map((row, index) => [row.id, index]));
  const visible = rails.filter(rail => !hidden.has(rail.id));
  const sorted = visible.filter(rail => rank.has(rail.id)).sort((a, b) => rank.get(a.id)! - rank.get(b.id)!);
  return visible.map(rail => rank.has(rail.id) ? sorted.shift()! : rail);
}
