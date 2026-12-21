import { useEffect, useRef, useState } from "react";
import { getHomeRails } from "../api/silo";
import { loadHomeLayout, saveHomeLayout, type HomeLayout } from "../api/homeLayout";
import { cachedHomeRails } from "../core/homeRailsCache";
import { arrangeHomeRails, followedBy, isEmptyEdit, readHomeSectionLayout, retainedOrder, withEdit, writeHomeSectionLayout, type HomeRow, type HomeRowEdit } from "../core/homeSections";
import type { HomeRail, Session } from "../types";
import { SettingsGlyph } from "./icons";

function isBackKey(event: KeyboardEvent) {
  return ["Escape", "Backspace", "Back", "GoBack", "BrowserBack"].includes(event.key) || event.keyCode === 461 || event.keyCode === 10009;
}

const NO_EDIT: HomeRowEdit = { hidden: {} };
const LOAD_FAILED = "Silo couldn't refresh the Home rows. Try again when the server is reachable.";
const SAVE_FAILED = "Couldn't save the Home rows. They are shown as the server has them.";
const CHANGED_ELSEWHERE = "The Home rows were changed on another device. Check them and make your change again.";

type EditorRow = { id: string; title: string; visible: boolean; detail: string };
type EditorProps = { session: Session; onClose: () => void };

/** The profile's Home rows, kept on the server (#324), or on this TV with a server that can't keep them. */
export function HomeSectionsEditor({ session, onClose }: EditorProps) {
  const [layout, setLayout] = useState<HomeLayout | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    loadHomeLayout(session).then(next => { if (alive) setLayout(next); }).catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [session]);

  if (layout) return <ServerEditor session={session} onClose={onClose} loaded={layout} />;
  if (layout === null) return <LocalEditor session={session} onClose={onClose} />;
  return <EditorView rows={null} message={failed ? LOAD_FAILED : undefined} onMove={() => undefined} onToggle={() => undefined} onClose={onClose} />;
}

function ServerEditor({ session, onClose, loaded }: EditorProps & { loaded: HomeLayout }) {
  const [rows, setRows] = useState(loaded.rows);
  const [notice, setNotice] = useState("");
  const [closing, setClosing] = useState(false);
  // The rows as the server last had them, and what has been changed since: presses made while a
  // save is on its way go together in the next one.
  const confirmed = useRef(loaded.rows);
  const pending = useRef(NO_EDIT);
  const saving = useRef(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  async function saveAll() {
    if (saving.current) return;
    saving.current = true;
    let problem = "";
    while (!isEmptyEdit(pending.current)) {
      const edit = pending.current;
      pending.current = NO_EDIT;
      try {
        const result = await saveHomeLayout(session, { ...loaded, rows: confirmed.current }, edit);
        confirmed.current = result.rows;
        if (result.outcome === "saved") continue;
        problem = CHANGED_ELSEWHERE;
      } catch {
        problem = SAVE_FAILED;
        const now = await loadHomeLayout(session).catch(() => null);
        if (now) confirmed.current = now.rows;
      }
      // Later presses were made on rows that never came to be.
      pending.current = NO_EDIT;
    }
    saving.current = false;
    if (!alive.current) return;
    setRows(confirmed.current);
    if (problem) { setNotice(problem); setClosing(false); }
    else if (closeWhenSaved.current) onClose();
  }

  const closeWhenSaved = useRef(false);
  function close() {
    // A second press leaves without waiting; the save carries on.
    if (!saving.current || closing) { onClose(); return; }
    closeWhenSaved.current = true;
    setClosing(true);
  }

  function commit(edit: HomeRowEdit) {
    closeWhenSaved.current = false;
    setClosing(false);
    setNotice("");
    setRows(current => withEdit(current, edit));
    pending.current = followedBy(pending.current, edit);
    void saveAll();
  }

  const cached = cachedHomeRails(session);
  const detail = (row: HomeRow) => {
    if (row.hidden) return "Hidden";
    const count = cached?.find(rail => rail.id === row.id)?.items.length;
    return count ? itemCount(count) : "Shown when it has something in it";
  };
  return (
    <EditorView
      rows={rows.map(row => ({ id: row.id, title: row.title, visible: !row.hidden, detail: detail(row) }))}
      message="This profile has no Home rows to arrange."
      footer={closing ? "Saving..." : notice || undefined}
      note="Saved to this profile, on all its devices."
      onMove={ids => commit({ order: ids, hidden: {} })}
      onToggle={id => { const row = rows.find(entry => entry.id === id); if (row) commit({ hidden: { [id]: !row.hidden } }); }}
      onClose={close}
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
function EditorView({ rows, message, footer, note, onMove, onToggle, onClose }: {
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
    requestAnimationFrame(() => rootRef.current?.querySelector<HTMLElement>("[data-home-done]")?.focus());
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
      <div className="home-sections-column">
        <h1>Home Sections</h1>
        <p className="home-sections-eyebrow">HOME SECTIONS</p>
        <div className="home-sections-card home-sections-head">
          <span className="home-sections-text">
            <strong>Home Sections</strong>
            <small>{editing ? "Move rows into your preferred order." : "Choose which rows appear on Home."}</small>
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
            <p className="home-sections-footer">{footer ?? `${editing ? "Use the arrow buttons to move rows." : "Open eye: visible on Home. Closed eye: hidden."} ${note ?? ""}`}</p>
          </>
        ) : null}
      </div>
    </div>
  );
}
