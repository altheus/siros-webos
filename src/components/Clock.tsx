import { useEffect, useState } from "react";

function untilNextMinute(now: Date) {
  // Just after the minute turns, so the new minute is what gets drawn.
  return 60_000 - now.getSeconds() * 1000 - now.getMilliseconds() + 50;
}

/**
 * The time of day in the TV's own format (#298). Its own component, so the minute ticking over
 * re-renders only this.
 */
export function Clock({ className }: { className?: string }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setTimeout(() => setNow(new Date()), untilNextMinute(now));
    return () => window.clearTimeout(timer);
  }, [now]);
  return <div className={className} aria-hidden="true">{now.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</div>;
}
