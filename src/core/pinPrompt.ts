/**
 * Asking for the children's PIN (#450) over whatever screen is up, the player included.
 * `components/HouseholdPin.tsx` draws the question; App.tsx and the phone remote ask it.
 */
export type PinRequest = {
  id: number;
  text: string;
  /** Offer "Forgot PIN?". Not for a phone's request, which can come up over a film. */
  canForget: boolean;
};

let current: (PinRequest & { settle: (passed: boolean) => void }) | null = null;
let counter = 0;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach(listener => listener());

/** True once the PIN is entered; false when it is dismissed. One question at a time: a second is refused. */
export function askHouseholdPin(text: string, { canForget = true } = {}): { answer: Promise<boolean>; withdraw: () => void } {
  if (current) return { answer: Promise.resolve(false), withdraw: () => undefined };
  const id = ++counter;
  const answer = new Promise<boolean>(settle => { current = { id, text, canForget, settle }; });
  changed();
  return { answer, withdraw: () => settlePinRequest(id, false) };
}

export function settlePinRequest(id: number, passed: boolean) {
  if (current?.id !== id) return;
  const { settle } = current;
  current = null;
  changed();
  settle(passed);
}

/** The TV was left (the Home key, the screensaver): nobody is there to answer. */
export function withdrawPinRequest() {
  if (current) settlePinRequest(current.id, false);
}

export function pinRequest(): PinRequest | null {
  return current;
}

export function subscribePinRequest(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

let forgotten: () => void = () => undefined;
/** App's way to sign-in for a forgotten PIN. */
export function onPinForgotten(handler: () => void) { forgotten = handler; }
export function pinForgotten() { forgotten(); }
