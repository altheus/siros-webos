import { useEffect, useState, useSyncExternalStore } from "react";
import { errorStatus, watchPartyUsable } from "../api/watchParty";
import { showAppNotice } from "../core/appNotice";
import { currentParty, hostParty, knownCapabilities, partyCapabilities, stageTitle, subscribeParty, watchPartyEnabled } from "../core/watchParty";
import { confirmedLobby, managedBySelf, partyErrorText } from "../core/watchPartyLobby";
import type { Session, SiloItem } from "../types";

/**
 * The Watch Party row in a title's More menu (#329), as Android TV's detail entry: not in a
 * party, "Watch Party" hosts one with this title staged; the host of a host-pick lobby gets
 * "Add to party", which stages it. `item` is the movie or episode to play (a series page passes
 * the episode Play would start). Nothing shows where hosting isn't possible, or for a guest
 * (suggesting comes with voting).
 */
export function WatchPartyMoreRow({ session, item, onOpenParty }: {
  session: Session;
  item: SiloItem | undefined;
  onOpenParty: () => void;
}) {
  const party = useSyncExternalStore(subscribeParty, currentParty);
  const [caps, setCaps] = useState(() => knownCapabilities(session));
  const [busy, setBusy] = useState(false);
  const enabled = watchPartyEnabled() && !!item && (item.Type === "Movie" || item.Type === "Episode");

  useEffect(() => {
    if (!enabled || caps) return;
    let alive = true;
    partyCapabilities(session).then(next => { if (alive) setCaps(next); }).catch(() => undefined);
    return () => { alive = false; };
  }, [enabled, session, caps]);

  if (!enabled || !item) return null;
  // Hidden once the server is known not to host; shown while unknown, as Android does.
  if (caps && !(watchPartyUsable(caps) && caps.stagedSelection)) return null;

  const room = party?.room;
  let mode: "host" | "stage" | null = null;
  if (!room) mode = "host";
  else if (managedBySelf(room) && confirmedLobby(room) && room.selectionMode === "host_pick") mode = "stage";
  if (!mode) return null;

  const selection = { contentId: item.Id, libraryId: item.LibraryId };
  const act = async () => {
    if (busy) return;
    setBusy(true);
    try {
      if (mode === "host") await hostParty(session, selection);
      else await stageTitle(selection);
      onOpenParty();
    } catch (cause) {
      const status = errorStatus(cause);
      // A room made before the title failed: the lobby says so and offers the rest.
      if (mode === "host" && currentParty()) {
        showAppNotice(`The party is ready, but ${item.Name ?? "this title"} couldn't be added.`);
        onOpenParty();
      } else {
        showAppNotice(partyErrorText(status, mode === "host" ? "Couldn't create the party. Try again." : `Couldn't add ${item.Name ?? "this title"}.`));
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <button type="button" data-tv-focusable="true" className="browse-panel-row" aria-disabled={busy} onClick={() => void act()}>
      <span className="browse-panel-row-copy">
        <span>{mode === "host" ? (busy ? "Starting your party…" : "Watch Party") : (busy ? "Adding…" : "Add to party")}</span>
        <small>{mode === "host" ? "Host a party with this title" : "Make this the party's next title"}</small>
      </span>
    </button>
  );
}
