import type { PlaybackPlan } from "../../api/playback";
import { audioHandling, deliveredLine, deliveryReasons } from "../../core/deliveredFormat";

/** "4K · Dolby Vision · Dolby 5.1" at the end of the title's line in the player's controls (#447). */
export function DeliveredLine({ plan }: { plan: PlaybackPlan | undefined }) {
  const line = deliveredLine(plan);
  return line ? <span className="player-delivered">{line}</span> : null;
}

/** Stats: why the title plays this way, in sentences. */
export function DeliveryReasons({ plan }: { plan: PlaybackPlan | undefined }) {
  const reasons = deliveryReasons(plan);
  return reasons.length ? <div className="player-delivery-why">{reasons.map(reason => <p key={reason}>{reason}</p>)}</div> : null;
}

/** Stats: whether the sound reaches the TV as it is in the file. */
export function AudioHandlingRow({ plan }: { plan: PlaybackPlan | undefined }) {
  const handling = audioHandling(plan);
  return handling ? <div className="player-hud-readonly"><span>Sound</span><strong>{handling}</strong></div> : null;
}
