import { useEffect, useLayoutEffect, useRef } from "react";
import { placeRailItem } from "../navigation/spatial";
import { serverImageUrl } from "../api/silo";
import type { RoomSnapshot, Suggestion, WatchPartyCapabilities } from "../api/watchParty";
import { suggestionFocusable, suggestionMenuRows, voteWinner } from "../core/watchPartyLobby";
import type { Session } from "../types";

const BACK_KEYS = ["Escape", "Backspace", "Back", "GoBack", "BrowserBack"];
const isBack = (event: KeyboardEvent) => BACK_KEYS.includes(event.key) || event.keyCode === 461 || event.keyCode === 10009;

/**
 * The vote room's ballot (#329), as Android TV's TvPartyBallot: a card per suggestion with its
 * vote count (the leader's badge inverts) and a check on this profile's own votes, then the
 * Suggest card. Select votes or takes the vote back; holding OK opens the card's menu (Start
 * this one, Remove suggestion). The row slides like every other row.
 */
export function PartyBallot({ session, room, suggestions, votesKnown, canVote, canSuggest, caps, onVote, onMenu, onSuggest }: {
  session: Session;
  room: RoomSnapshot;
  suggestions: Suggestion[];
  votesKnown: boolean;
  canVote: boolean;
  canSuggest: boolean;
  caps: WatchPartyCapabilities | undefined;
  onVote: (suggestion: Suggestion) => void;
  onMenu: (suggestion: Suggestion) => void;
  onSuggest: () => void;
}) {
  const leader = voteWinner(suggestions);
  const row = useKeepFocusedInView(suggestions);
  return (
    <div className="party-suggestions" ref={row}>
      {suggestions.length === 0 ? <p className="party-caption">Nothing suggested yet. Anyone can add a title.</p> : null}
      <div className="rail-track party-ballot" data-slide="true">
        <div className="rail-strip">
          {suggestions.map(suggestion => {
            const voted = votesKnown && suggestion.votedByMe;
            const count = suggestion.voteCount;
            const label = `${suggestion.title}, ${count} ${count === 1 ? "vote" : "votes"}${leader?.id === suggestion.id ? ", leading" : ""}${voted ? ", your vote" : ""}`;
            return (
              <SuggestionCard key={suggestion.id} session={session} suggestion={suggestion} label={label}
                focusable={suggestionFocusable(room, suggestion)} disabled={!canVote}
                hasMenu={suggestionMenuRows(room, suggestion, caps).length > 0}
                onSelect={() => { if (canVote) onVote(suggestion); }} onMenu={() => onMenu(suggestion)}
                badge={<span className={`party-vote-badge ${leader?.id === suggestion.id ? "leader" : ""}`}><b>{count}</b>{count === 1 ? "VOTE" : "VOTES"}</span>}
                mark={voted ? <span className="party-vote-mark" aria-hidden="true">✓</span> : null} />
            );
          })}
          {canSuggest ? (
            <div className="party-suggestion-wrap">
              <button type="button" data-tv-focusable="true" className="party-suggestion add" onClick={onSuggest} aria-label="Suggest a title">
                <span className="party-suggestion-poster"><span aria-hidden="true">+</span></span>
                <span className="party-suggestion-title">Suggest</span>
                <span className="party-caption">Anyone can add one</span>
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/**
 * Guests' suggestions in a host-pick lobby, as Android TV's TvPartyHostPickSuggestions. The host
 * still decides: Select queues a suggestion as the pick ("Up next"), and never starts it. A
 * guest's own card stays focusable so they can remove it; other guests' cards only show.
 */
export function PartySuggestionStrip({ session, room, suggestions, caps, canQueue, onQueue, onMenu }: {
  session: Session;
  room: RoomSnapshot;
  suggestions: Suggestion[];
  caps: WatchPartyCapabilities | undefined;
  canQueue: boolean;
  onQueue: (suggestion: Suggestion) => void;
  onMenu: (suggestion: Suggestion) => void;
}) {
  const manages = room.selfRole === "host" && room.selfCanManageRoom;
  const row = useKeepFocusedInView(suggestions);
  return (
    <div className="party-suggestions strip" ref={row}>
      <div className="party-suggestions-head">
        <span className="party-eyebrow">Suggestions · {suggestions.length}</span>
        <span className="party-caption">{manages ? "Queue one to put it up next." : "The host decides what plays."}</span>
      </div>
      <div className="rail-track party-ballot small" data-slide="true">
        <div className="rail-strip">
          {suggestions.map(suggestion => {
            const queued = suggestion.contentId === room.selectedContentId;
            return (
              <SuggestionCard key={suggestion.id} session={session} suggestion={suggestion}
                label={queued ? `${suggestion.title}, up next` : manages ? `Queue ${suggestion.title}` : suggestion.title}
                focusable={suggestionFocusable(room, suggestion)} disabled={manages && !queued && !canQueue}
                hasMenu={suggestionMenuRows(room, suggestion, caps).length > 0}
                onSelect={() => { if (manages && !queued) { if (canQueue) onQueue(suggestion); } else onMenu(suggestion); }}
                onMenu={() => onMenu(suggestion)}
                badge={queued ? <span className="party-vote-badge leader">UP NEXT</span> : null} />
            );
          })}
        </div>
      </div>
    </div>
  );
}

/**
 * Cards come, go and change places as votes move, which shifts the focused one inside its
 * sliding row; the row moves only on a key press. Put the focused card back in view after.
 */
function useKeepFocusedInView(suggestions: Suggestion[]) {
  const row = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const active = document.activeElement;
    if (active instanceof HTMLElement && row.current?.contains(active)) placeRailItem(active);
  }, [suggestions]);
  return row;
}

function SuggestionCard({ session, suggestion, label, focusable, disabled, hasMenu, onSelect, onMenu, badge, mark }: {
  session: Session;
  suggestion: Suggestion;
  label: string;
  focusable: boolean;
  disabled: boolean;
  hasMenu: boolean;
  onSelect: () => void;
  onMenu: () => void;
  badge: React.ReactNode;
  mark?: React.ReactNode;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  // Holding OK (spatial.ts's card menu press) opens the card's menu.
  useEffect(() => {
    const element = ref.current;
    if (!element || !hasMenu) return;
    const open = () => onMenu();
    element.addEventListener("silo:open-card-menu", open);
    return () => element.removeEventListener("silo:open-card-menu", open);
  }, [hasMenu, onMenu]);
  const poster = serverImageUrl(session, suggestion.posterUrl);
  return (
    <div className="party-suggestion-wrap">
      <button ref={ref} type="button" className="party-suggestion" data-suggestion-id={suggestion.id} aria-label={label} aria-disabled={disabled || undefined}
        data-tv-focusable={focusable ? "true" : undefined} data-menu-context={focusable && hasMenu ? "true" : undefined}
        tabIndex={focusable ? 0 : -1} onClick={() => { if (focusable) onSelect(); }}>
        <span className="party-suggestion-poster">
          {poster ? <img src={poster} alt="" /> : <span aria-hidden="true">{suggestion.title.slice(0, 1)}</span>}
          {badge ? <span className="party-suggestion-badge">{badge}</span> : null}
          {mark}
        </span>
        <span className="party-suggestion-title">{suggestion.title}</span>
        {suggestion.subtitle ? <span className="party-caption party-suggestion-subtitle">{suggestion.subtitle}</span> : null}
      </button>
    </div>
  );
}

/** A suggestion's menu: Start this one, Queue, Remove suggestion, Close. Back closes it. */
export function SuggestionMenu({ room, suggestion, caps, busy, onStart, onQueue, onRemove, onClose }: {
  room: RoomSnapshot;
  suggestion: Suggestion;
  caps: WatchPartyCapabilities | undefined;
  /** Another action is still running: the rows wait, and the menu stays open. */
  busy: boolean;
  onStart: () => void;
  onQueue: () => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const first = useRef<HTMLButtonElement>(null);
  const latest = useRef(onClose);
  latest.current = onClose;
  useEffect(() => {
    const frame = requestAnimationFrame(() => first.current?.focus());
    const onKey = (event: KeyboardEvent) => {
      if (!isBack(event)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      latest.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => { cancelAnimationFrame(frame); window.removeEventListener("keydown", onKey, true); };
  }, []);
  const rows = suggestionMenuRows(room, suggestion, caps);
  const action = { start: onStart, queue: onQueue, remove: onRemove };
  const words = { start: "Start this one", queue: "Queue", remove: "Remove suggestion" };
  return (
    <div className="details-more-scrim" data-modal="true" onClick={onClose}>
      <div className="details-more party-options" role="dialog" aria-label={suggestion.title} onClick={event => event.stopPropagation()}>
        <h2>{suggestion.title}</h2>
        {rows.map((row, index) => (
          <button key={row} ref={index === 0 ? first : undefined} type="button" data-tv-focusable="true"
            className={`browse-panel-row ${row === "remove" ? "destructive" : ""}`} aria-disabled={busy || undefined}
            onClick={() => { if (!busy) action[row](); }}><span>{words[row]}</span></button>
        ))}
        <button ref={rows.length ? undefined : first} type="button" data-tv-focusable="true" className="browse-panel-row" onClick={onClose}><span>Close</span></button>
      </div>
    </div>
  );
}
