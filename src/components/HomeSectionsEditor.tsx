import { useEffect, useRef, useState } from "react";
import { getHomeRails, getLibraries } from "../api/silo";
import { loadHomeLayout, saveHomeLayout, type HomeLayout } from "../api/homeLayout";
import { menuLibraries } from "../core/audiobooksShown";
import { cachedHomeRails } from "../core/homeRailsCache";
import { arrangeHomeRails, followedBy, isEmptyEdit, readHomeSectionLayout, retainedOrder, withEdit, writeHomeSectionLayout, type HomeRow, type HomeRowEdit } from "../core/homeSections";
import type { HomeRail, Session, SiloLibrary } from "../types";
import { SettingsGlyph } from "./icons";

function isBackKey(event: KeyboardEvent) {
  return ["Escape", "Backspace", "Back", "GoBack", "BrowserBack"].includes(event.key) || event.keyCode === 461 || event.keyCode === 10009;
}

const NO_EDIT: HomeRowEdit = { hidden: {} };
const LOAD_FAILED = "Silo couldn't load these rows. Try again when the server is reachable.";
const SAVE_FAILED = "Couldn't save the rows. They are shown as the server has them.";
const CHANGED_ELSEWHERE = "These rows were changed on another device. Check them and make your change again.";

type EditorRow = { id: string; title: string; visible: boolean; detail: string };
type EditorProps = { session: Session; onClose: () => void };
/** The pages down the left: Home (no `id`), then each library's Recommended page (#396). */
type Pages = { list: { id?: number; name: string }[]; selected?: number; onSelect: (id?: number) => void };

/** The rows of Home and of each library's Recommended page, kept on the server for the profile (#324, #396). */
export function HomeSectionsEditor({ session, onClose }: EditorProps) {
  const [layout, setLayout] = useState<HomeLayout | null | undefined>(undefined);
  const [rows, setRows] = useState<HomeRow[]>([]);
  const [failed, setFailed] = useState(false);
  const [notice, setNotice] = useState("");
  const [waiting, setWaiting] = useState(false);
  const [libraries, setLibraries] = useState<SiloLibrary[]>([]);
  const [page, setPage] = useState<{ libraryId?: number }>({});
  // The rows as the server last had them, and what has been changed since: presses made while a
  // save is on its way go together in the next one.
  const confirmed = useRef<HomeRow[]>([]);
  const pending = useRef(NO_EDIT);
  const saving = useRef(false);
  /** Leaving the page (Done, or another page) once its last save has landed. */
  const leaving = useRef<(() => void) | null>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  useEffect(() => {
    let current = true;
    setLayout(undefined);
    setFailed(false);
    setNotice("");
    loadHomeLayout(session, page.libraryId).then(next => {
      if (!current) return;
      confirmed.current = next?.rows ?? [];
      setRows(confirmed.current);
      setLayout(next);
    }).catch(() => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [session, page]);

  useEffect(() => {
    let current = true;
    // Without the libraries the editor still arranges Home.
    getLibraries(session).then(next => { if (current) setLibraries(menuLibraries(next)); }).catch(() => undefined);
    return () => { current = false; };
  }, [session]);

  if (layout === null) return <LocalEditor session={session} onClose={onClose} />;

  async function saveAll(from: HomeLayout) {
    if (saving.current) return;
    saving.current = true;
    let problem = "";
    while (!isEmptyEdit(pending.current)) {
      const edit = pending.current;
      pending.current = NO_EDIT;
      try {
        const result = await saveHomeLayout(session, { ...from, rows: confirmed.current }, edit, page.libraryId);
        confirmed.current = result.rows;
        if (result.outcome === "saved") continue;
        problem = CHANGED_ELSEWHERE;
      } catch {
        problem = SAVE_FAILED;
        const now = await loadHomeLayout(session, page.libraryId).catch(() => null);
        if (now) confirmed.current = now.rows;
      }
      // Later presses were made on rows that never came to be.
      pending.current = NO_EDIT;
    }
    saving.current = false;
    if (!alive.current) return;
    setRows(confirmed.current);
    setWaiting(false);
    const leave = leaving.current;
    leaving.current = null;
    if (problem) setNotice(problem);
    else leave?.();
  }

  function leave(next: () => void) {
    if (!saving.current) { next(); return; }
    leaving.current = next;
    setWaiting(true);
  }

  function commit(edit: HomeRowEdit) {
    if (!layout) return;
    leaving.current = null;
    setWaiting(false);
    setNotice("");
    setRows(current => withEdit(current, edit));
    pending.current = followedBy(pending.current, edit);
    void saveAll(layout);
  }

  const library = libraries.find(entry => entry.id === page.libraryId);
  const cached = page.libraryId == null ? cachedHomeRails(session) : undefined;
  const detail = (row: HomeRow) => {
    if (row.hidden) return "Hidden";
    if (page.libraryId != null) return "Visible";
    const count = cached?.find(rail => rail.id === row.id)?.items.length;
    return count ? itemCount(count) : "Shown when it has something in it";
  };
  return (
    <EditorView
      // Moving starts off on each page.
      key={page.libraryId ?? "home"}
      pages={libraries.length ? {
        list: [{ name: "Home" }, ...libraries],
        selected: page.libraryId,
        // Choosing the open page again reads it again after a failure.
        onSelect: id => { if (id !== page.libraryId || failed) leave(() => setPage({ libraryId: id })); }
      } : undefined}
      heading={library?.name}
      rows={layout ? rows.map(row => ({ id: row.id, title: row.title, visible: !row.hidden, detail: detail(row) })) : null}
      message={failed ? LOAD_FAILED : layout ? "There are no rows to arrange here." : undefined}
      footer={waiting ? "Saving..." : notice || undefined}
      note="Saved to this profile, on all its devices."
      onMove={ids => commit({ order: ids, hidden: {} })}
      onToggle={id => { const row = rows.find(entry => entry.id === id); if (row) commit({ hidden: { [id]: !row.hidden } }); }}
      // A second press leaves without waiting; the save carries on.
      onClose={() => { if (waiting) onClose(); else leave(onClose); }}
    />
  );
}

const itemCount = (count: number) => `${count} item${count === 1 ? "" : "s"}`;

function LocalEditor({ session, onClose }: EditorProps) {
  const [rails, setRails] = useState<HomeRail[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [layout, setLayout] = useState(() => readHomeSectionLayout(session));

  useEffect(() => {
    let alive = true;
    getHomeRails(session).then(next => alive && setRails(next)).catch(() => alive && setFailed(true));
    return () => { alive = false; };
  }, [session]);

  const arranged = arrangeHomeRails(rails ?? [], layout, true);

  function commit(next: typeof layout) {
    setLayout(next);
    writeHomeSectionLayout(session, next);
  }

  return (
    <EditorView
      rows={rails && arranged.map(rail => ({ id: rail.id, title: rail.title, visible: !layout.hidden.includes(rail.id), detail: itemCount(rail.items.length) }))}
      message={failed ? LOAD_FAILED : rails ? "Home has no populated rows to arrange yet." : undefined}
      note="Saved on this TV: this server can't keep Home rows for a profile."
      onMove={ids => commit({ ...layout, order: retainedOrder(ids, layout.order) })}
      onToggle={id => commit({ ...layout, hidden: layout.hidden.includes(id) ? layout.hidden.filter(entry => entry !== id) : [...layout.hidden, id] })}
      onClose={onClose}
    />
  );
}

/** `rows` is null until they are read. `message` stands in for the rows when there are none. */
function EditorView({ pages, heading, rows, message, footer, note, onMove, onToggle, onClose }: {
  pages?: Pages;
  /** The library whose Recommended page this is; none for Home. */
  heading?: string;
  rows: EditorRow[] | null;
  message?: string;
  footer?: string;
  note?: string;
  onMove: (ids: string[]) => void;
  onToggle: (id: string) => void;
  onClose: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    requestAnimationFrame(() => rootRef.current?.querySelector<HTMLElement>("[data-page-selected='true'], [data-home-done]")?.focus());
    const onKey = (event: KeyboardEvent) => {
      if (!isBackKey(event)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      closeRef.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  const arranged = rows ?? [];

  function move(id: string, offset: number) {
    const ids = arranged.map(row => row.id);
    const index = ids.indexOf(id);
    const target = index + offset;
    if (index < 0 || target < 0 || target >= ids.length) return;
    [ids[index], ids[target]] = [ids[target], ids[index]];
    onMove(ids);
    const direction = target === 0 ? "down" : target === ids.length - 1 ? "up" : offset < 0 ? "up" : "down";
    requestAnimationFrame(() => requestAnimationFrame(() => rootRef.current?.querySelector<HTMLElement>(`[data-rail-id='${CSS.escape(id)}'] [data-move='${direction}']`)?.focus()));
  }

  return (
    <div className="home-sections-editor" data-modal="true" ref={rootRef}>
      {pages ? (
        <div className="home-sections-pages">
          {pages.list.map(entry => (
            <button key={entry.id ?? "home"} data-tv-focusable="true" data-page-selected={entry.id === pages.selected} aria-pressed={entry.id === pages.selected}
              className="home-sections-button home-sections-page" onClick={() => pages.onSelect(entry.id)}>
              <span>{entry.name}</span>{entry.id === pages.selected ? <b aria-hidden="true">✓</b> : null}
            </button>
          ))}
        </div>
      ) : null}
      <div className="home-sections-column">
        <h1>Home Sections</h1>
        <p className="home-sections-eyebrow">HOME SECTIONS</p>
        <div className="home-sections-card home-sections-head">
          <span className="home-sections-text">
            <strong>{heading ?? "Home"}</strong>
            <small>{editing ? "Move rows into your preferred order." : heading ? "Choose which rows appear in Recommended." : "Choose which rows appear on Home."}</small>
          </span>
          <button data-tv-focusable="true" className="home-sections-button" disabled={arranged.length < 2} onClick={() => setEditing(value => !value)}>{editing ? "Done Editing" : "Edit"}</button>
          <button data-tv-focusable="true" data-home-done className="home-sections-button" onClick={onClose}>Done</button>
        </div>
        {arranged.length === 0 ? <p className="home-sections-message">{message ?? "Loading Home sections..."}</p> : null}
        {arranged.length > 0 ? (
          <>
            <div className="home-sections-list">
              {arranged.map(({ id, title, visible, detail }, index) => {
                return (
                  <div className="home-sections-card home-sections-row" key={id} data-rail-id={id}>
                    <span className="home-sections-text" style={{ opacity: visible ? 1 : 0.42 }}>
                      <strong>{title}</strong>
                      <small>{detail}</small>
                    </span>
                    {editing ? (
                      <>
                        <button data-tv-focusable="true" data-move="up" aria-label={`Move ${title} earlier`} className="home-sections-button compact" disabled={index === 0} onClick={() => move(id, -1)}><SettingsGlyph name="up" className="home-sections-icon" /></button>
                        <button data-tv-focusable="true" data-move="down" aria-label={`Move ${title} later`} className="home-sections-button compact" disabled={index === arranged.length - 1} onClick={() => move(id, 1)}><SettingsGlyph name="down" className="home-sections-icon" /></button>
                      </>
                    ) : null}
                    <button data-tv-focusable="true" aria-label={`${visible ? "Hide" : "Show"} ${title}`} className="home-sections-button compact" onClick={() => onToggle(id)}><SettingsGlyph name={visible ? "eye" : "eyeoff"} className="home-sections-icon" /></button>
                  </div>
                );
              })}
            </div>
            <p className="home-sections-footer">{footer ?? `${editing ? "Use the arrow buttons to move rows." : "Open eye: visible. Closed eye: hidden."} ${note ?? ""}`}</p>
          </>
        ) : null}
      </div>
    </div>
  );
}
