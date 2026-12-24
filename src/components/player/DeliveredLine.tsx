import { isDirectPlay, type PlaybackPlan } from "../../api/playback";
import { audioHandling, convertedFrom, deliveredLine, deliveredParts, deliveryReasons } from "../../core/deliveredFormat";

/** "4K · Dolby Vision · Dolby 5.1" at the end of the title's line in the player's controls (#447). */
export function DeliveredLine({ plan }: { plan: PlaybackPlan | undefined }) {
  const line = deliveredLine(plan);
  return line ? <span className="player-delivered">{line}</span> : null;
}

/** A labelled line of Info's Now Playing column. Nothing without a value; a long one wraps, then is cut. */
export function InfoRow({ label, value, note, long }: { label: string; value: string; note?: string; long?: boolean }) {
  return value ? <div className="player-info-row"><span>{label}</span><div><strong className={long ? "is-long" : undefined}>{value}</strong>{note ? <small>{note}</small> : null}</div></div> : null;
}

/** Info: the picture and sound reaching the TV, and what the file had where Silo changed it. */
export function DeliveredRows({ plan, audioName }: { plan: PlaybackPlan | undefined; audioName: string }) {
  const { video, audio } = deliveredParts(plan);
  // A track titled "TrueHD Atmos 7.1" is named "English · Atmos", which the format after it says already.
  const name = /atmos/i.test(audio) ? audioName.replace(/ · Atmos$/i, "") : audioName;
  const sound = [name, audio].filter(Boolean).join(" · ");
  const from = convertedFrom(plan);
  const note = from ? `From: ${from}` : "";
  return <>
    <InfoRow label="Video" value={video} note={sound ? "" : note} />
    <InfoRow label="Audio" value={sound} note={note} />
  </>;
}

/** Info: how the title plays, in Stats' sentences (#447). */
export function PlaybackRow({ plan }: { plan: PlaybackPlan | undefined }) {
  return <InfoRow label="Playback" long value={deliveryReasons(plan).join(" ") || (isDirectPlay(plan) ? "Direct play" : "")} />;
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
