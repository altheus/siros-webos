import { useEffect, useRef, useState } from "react";
import { getCollectionPlacements, setCollectionMembership, type CollectionPlacement } from "../api/silo";
import type { Session } from "../types";

/**
 * The More menu's Add to Collection view (#303), as tvOS has it (`TVAddToCollectionMenu`): the
 * profile's own collections, ticked where they hold the title. OK adds or removes it and the view
 * stays open; Back (handled by the screen) returns to More Actions.
 */
export function AddToCollection({ session, contentId }: { session: Session; contentId: string }) {
  const [rows, setRows] = useState<CollectionPlacement[] | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  // Rows the server can't report membership for that this view has added the title to.
  const [added, setAdded] = useState<ReadonlySet<string>>(new Set());
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    setRows(undefined);
    setFailed(false);
    getCollectionPlacements(session, contentId)
      .then(result => { if (alive) setRows(result); })
      .catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [session, contentId]);

  // Focus the first row once there is one, or the view itself while it loads or has none.
  useEffect(() => {
    requestAnimationFrame(() => {
      const list = listRef.current;
      if (!list) return;
      const active = document.activeElement;
      // Keep focus on a row that already has it; otherwise move it off the view onto the first row.
      if (active !== list && list.contains(active)) return;
      const first = list.querySelector<HTMLElement>("[data-tv-focusable='true']");
      if (first) first.focus();
      else if (active !== list) list.focus();
    });
  }, [rows, failed]);

  async function toggle(row: CollectionPlacement) {
    if (busy) return;
    // Without membership from the server, a row only adds (tvOS does the same): it stays unknown,
    // so a second OK adds again rather than removing.
    const known = row.contains !== undefined;
    const next = row.contains !== true;
    setBusy(row.id);
    setError("");
    if (known) {
      setRows(current => current?.map(entry => entry.id === row.id ? { ...entry, contains: next, itemCount: entry.itemCount != null ? entry.itemCount + (next ? 1 : -1) : undefined } : entry));
    }
    try {
      await setCollectionMembership(session, row.id, contentId, next);
      if (!known) setAdded(current => new Set(current).add(row.id));
    } catch {
      if (known) setRows(current => current?.map(entry => entry.id === row.id ? row : entry));
      setError(next ? `Couldn't add this to ${row.name}.` : `Couldn't remove this from ${row.name}.`);
      // The change may have reached Silo with only the answer lost: show what the server has now.
      void getCollectionPlacements(session, contentId).then(result => { if (result) setRows(result); }).catch(() => undefined);
    } finally {
      setBusy(null);
    }
  }

  const status = failed ? "Couldn't load your collections."
    : rows === undefined ? "Loading…"
    : rows === null ? "Collections aren't available for this profile."
    : rows.length === 0 ? "You have no collections yet. Create one in the Silo app or on the web."
    : "";

  return (
    <div ref={listRef} className="add-to-collection" tabIndex={-1}>
      <h2>Add to Collection</h2>
      <p className="add-to-collection-note" role="status" hidden={!status}>{status}</p>
      {rows ? rows.map(row => {
        const ticked = row.contains === true || added.has(row.id);
        return (
          <button key={row.id} type="button" data-tv-focusable="true" className="browse-panel-row" aria-pressed={ticked} aria-busy={busy === row.id} onClick={() => void toggle(row)}>
            <span>{row.name}</span>
            <small>{ticked ? "✓" : row.itemCount != null ? `${row.itemCount} ${row.itemCount === 1 ? "title" : "titles"}` : ""}</small>
          </button>
        );
      }) : null}
      {error ? <p className="add-to-collection-note" role="alert">{error}</p> : null}
    </div>
  );
}
