import { createContext, useRef, type ReactNode } from "react";

/**
 * The sleep timer, held above the player so it outlives the title it was set on (#534), as on tvOS.
 * `deadline` stays once it has passed, until something is played on purpose: a player that mounts
 * after it starts paused.
 */
export type SleepCarry = { deadline: number | null };

export const SleepCarryContext = createContext<SleepCarry | null>(null);

/**
 * Wraps the player. App draws it only while the player is on screen, so leaving the player, signing
 * out and changing profile drop the timer. `launch` is a phone's launch (#155): one made after the
 * timer ran out is a new request to play.
 */
export function SleepCarryScope({ launch, children }: { launch?: number; children: ReactNode }) {
  const carry = useRef<SleepCarry>({ deadline: null }).current;
  const seen = useRef(launch);
  if (launch !== seen.current) {
    seen.current = launch;
    if (launch && carry.deadline != null && carry.deadline <= Date.now()) carry.deadline = null;
  }
  return <SleepCarryContext.Provider value={carry}>{children}</SleepCarryContext.Provider>;
}
