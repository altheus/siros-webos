import { useEffect, useRef, useState } from "react";
import { JOIN_CODE_ALPHABET, JOIN_CODE_LENGTH, normalizeCode } from "../core/watchPartyLobby";

const KEYS_PER_ROW = 8;
const ROWS = Array.from({ length: Math.ceil(JOIN_CODE_ALPHABET.length / KEYS_PER_ROW) }, (_, row) =>
  JOIN_CODE_ALPHABET.slice(row * KEYS_PER_ROW, (row + 1) * KEYS_PER_ROW).split(""));

const isBack = (event: KeyboardEvent) =>
  ["Escape", "Back", "GoBack", "BrowserBack"].includes(event.key) || event.keyCode === 461 || event.keyCode === 10009;

/**
 * Join with a code (#329), as Android TV's TvJoinCodeDialog: one slot per character, a key
 * for every character a code can hold (no 0, 1, I or O), Delete, and Join party once the code
 * is whole. A keyboard types into it too. Back closes it unless a join is in flight.
 */
export function JoinCodeDialog({ busy, error, onJoin, onClose }: {
  busy: boolean;
  error?: string;
  onJoin: (code: string) => void;
  onClose: () => void;
}) {
  const [code, setCode] = useState("");
  const firstKey = useRef<HTMLButtonElement>(null);
  const joinRef = useRef<HTMLButtonElement>(null);
  const complete = normalizeCode(code);
  const state = useRef({ busy, code, complete, onClose, onJoin });
  state.current = { busy, code, complete, onClose, onJoin };

  useEffect(() => {
    const frame = requestAnimationFrame(() => firstKey.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const { busy: inFlight, code: typed } = state.current;
      if (isBack(event)) {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (!inFlight) state.current.onClose();
        return;
      }
      if (event.key === "Backspace") {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (inFlight) return;
        if (typed) setCode(typed.slice(0, -1));
        else state.current.onClose();
        return;
      }
      if (event.key.length === 1 && !event.ctrlKey && !event.metaKey) {
        const char = event.key.toUpperCase();
        if (!JOIN_CODE_ALPHABET.includes(char)) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        if (!inFlight && typed.length < JOIN_CODE_LENGTH) {
          const next = typed + char;
          setCode(next);
          if (next.length === JOIN_CODE_LENGTH) requestAnimationFrame(() => joinRef.current?.focus());
        }
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  const append = (char: string) => {
    if (busy || code.length >= JOIN_CODE_LENGTH) return;
    const next = code + char;
    setCode(next);
    // With the last character in, the next OK joins.
    if (next.length === JOIN_CODE_LENGTH) requestAnimationFrame(() => joinRef.current?.focus());
  };

  return (
    <div className="details-more-scrim party-join-scrim" data-modal="true">
      <div className="party-join" role="dialog" aria-label="Join a Watch Party">
        <div className="party-eyebrow">Join a Watch Party</div>
        <h2>Enter the party code</h2>
        <div className="party-join-slots" aria-label={code ? `Code ${code.split("").join(" ")}` : "No code yet"}>
          {Array.from({ length: JOIN_CODE_LENGTH }, (_, index) => (
            <span key={index} className={`party-join-slot ${index === code.length ? "next" : ""} ${index === 4 ? "gap" : ""}`}>{code[index] ?? ""}</span>
          ))}
        </div>
        <div className="party-join-keys">
          {ROWS.map((row, rowIndex) => (
            <div key={rowIndex} className="party-join-row">
              {row.map((char, index) => (
                <button key={char} ref={rowIndex === 0 && index === 0 ? firstKey : undefined} type="button" data-tv-focusable="true"
                  className="party-join-key" aria-disabled={busy} onClick={() => append(char)}>{char}</button>
              ))}
            </div>
          ))}
        </div>
        {error ? <div className="error party-join-error" role="alert">{error}</div> : null}
        <div className="party-join-actions">
          <button type="button" data-tv-focusable="true" className="tv-button secondary compact" aria-disabled={busy || !code}
            onClick={() => { if (!busy) setCode(current => current.slice(0, -1)); }}>Delete</button>
          <button ref={joinRef} type="button" data-tv-focusable="true" className="tv-button compact" aria-disabled={busy || !complete}
            onClick={() => { if (!busy && complete) onJoin(complete); }}>{busy ? "Joining…" : "Join party"}</button>
        </div>
      </div>
    </div>
  );
}
