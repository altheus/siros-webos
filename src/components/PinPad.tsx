import { useEffect, useRef } from "react";

/** A PIN on every Silo client is 4 digits; the pads send it on the fourth. */
export const PIN_LENGTH = 4;

/** The digits entered and the keys, for a profile's PIN and the children's PIN. The remote's number keys work too. */
export function PinPad({ value, busy = false, onChange, onComplete }: {
  value: string;
  /** A PIN is being checked, or a wait is running: keys do nothing. */
  busy?: boolean;
  onChange: (value: string) => void;
  /** The fourth digit was entered. */
  onComplete: (pin: string) => void;
}) {
  const press = (digit: string) => {
    if (busy || value.length >= PIN_LENGTH) return;
    const next = value + digit;
    onChange(next);
    if (next.length === PIN_LENGTH) onComplete(next);
  };
  const latest = useRef(press);
  latest.current = press;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.repeat || !/^\d$/.test(event.key)) return;
      event.preventDefault();
      latest.current(event.key);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const digit = (label: string) => <button key={label} type="button" data-tv-focusable="true" onClick={() => press(label)}>{label}</button>;
  return (
    <>
      <div className="profile-pin-value" aria-live="polite" aria-label={`${value.length} of ${PIN_LENGTH} digits entered`}>{value ? "• ".repeat(value.length) : "Enter PIN"}</div>
      <div className="profile-pin-pad">
        {"123456789".split("").map(digit)}
        <button type="button" data-tv-focusable="true" onClick={() => { if (!busy) onChange(""); }}>Clear</button>
        {digit("0")}
        <button type="button" data-tv-focusable="true" aria-label="Delete last digit" onClick={() => { if (!busy) onChange(value.slice(0, -1)); }}>⌫</button>
      </div>
    </>
  );
}
