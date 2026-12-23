import { useEffect, useRef } from "react";

/**
 * Shown from Play in a card's menu until the player opens (#439), while Hopper reads where to
 * start. It takes the remote, so the viewer can't wander off meanwhile; Back cancels.
 */
export function CardPlayStarting({ onCancel }: { onCancel: () => void }) {
  const cancel = useRef(onCancel);
  cancel.current = onCancel;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // A phone asking to be allowed is drawn over this and takes the keys.
      if (document.querySelector(".phone-approval-scrim")) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (["Escape", "Backspace", "Back", "GoBack", "BrowserBack"].includes(event.key) || event.keyCode === 461 || event.keyCode === 10009) cancel.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);
  return (
    <div className="card-play-starting" role="status" aria-busy="true" aria-label="Starting">
      <span className="loading-spinner" />
    </div>
  );
}
