import { useEffect, useRef } from "react";
import { serverRegistry } from "../core/serverRegistry";
import { TvButton } from "./TvButton";

/**
 * A question before something that can't be taken back (#441). It opens on the answer that changes
 * nothing, so a second OK is harmless, and takes Back before the screen does. The caller closes it
 * and returns focus to the control that opened it in `onCancel`.
 */
export function ConfirmDialog({ title, body, confirm, cancel: cancelLabel, onConfirm, onCancel }: {
  title: string;
  body: string;
  confirm: string;
  /** Names the safe answer where the question isn't about something that can't be taken back. */
  cancel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const cancel = useRef(onCancel);
  cancel.current = onCancel;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!["Escape", "Backspace", "Back", "GoBack", "BrowserBack"].includes(event.key) && event.keyCode !== 461 && event.keyCode !== 10009) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      cancel.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);
  return (
    <div className="details-more-scrim" data-modal="true" onClick={onCancel}>
      <div className="details-more settings-confirm" role="alertdialog" aria-label={title} onClick={event => event.stopPropagation()}>
        <h2>{title}</h2>
        <p>{body}</p>
        <div className="settings-confirm-actions">
          <TvButton className="secondary" autoFocus onClick={onCancel}>{cancelLabel ?? "Cancel"}</TvButton>
          <TvButton className={cancelLabel ? "secondary" : "destructive"} onClick={onConfirm}>{confirm}</TvButton>
        </div>
      </div>
    </div>
  );
}

/** Sign Out's question, for the account in use unless another is named (Settings lists them all). */
export function SignOutDialog({ username, serverName, onConfirm, onCancel }: {
  username?: string;
  serverName?: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const server = serverRegistry.active();
  // The account's own name: a session carries its profile's once one is chosen.
  const name = username ?? server?.accounts.find(account => account.id === server.activeAccountId)?.username;
  return (
    <ConfirmDialog
      title={`Sign out of ${name || "this account"}?`}
      body={`It is removed from this TV, with what the TV kept for its profiles. Its profiles and watch history stay on ${serverName ?? server?.name ?? "the server"}.`}
      confirm="Sign out"
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}
