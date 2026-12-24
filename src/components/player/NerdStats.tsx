import { useEffect, useRef, useState, type RefObject } from "react";
import { fromDeliveryNode, isDirectPlay, type FileVersion, type PlaybackPlan } from "../../api/playback";
import { audioHandling, deliveredParts } from "../../core/deliveredFormat";
import { frameRateLabel } from "../../core/frameRate";
import { ArrivalRate, bitrateLabel, fileSizeLabel, StallCounter, stallsLabel } from "../../core/nerdStats";
import { refreshSoundOutput, soundOutput } from "../../platform/soundOutput";
import type { Session } from "../../types";

/** Where the buffer at the playhead ends, on the video's clock; null when nothing there is buffered. */
function bufferEnd(video: HTMLVideoElement): number | null {
  for (let i = 0; i < video.buffered.length; i += 1) {
    if (video.buffered.start(i) <= video.currentTime + 0.5 && video.buffered.end(i) >= video.currentTime) return video.buffered.end(i);
  }
  return null;
}

/**
 * The Stats button's panel: what is playing and how it is arriving, over the film while it plays. It takes
 * no focus and asks the server for nothing. Stalls are counted from the start of the title, open or not;
 * everything else is read once a second, and only while the panel shows.
 */
export function NerdStats({ shown, session, plan, file, videoRef }: { shown: boolean; session: Session; plan: PlaybackPlan | undefined; file: FileVersion | undefined; videoRef: RefObject<HTMLVideoElement | null> }) {
  const stalls = useRef(new StallCounter()).current;
  const arrival = useRef(new ArrivalRate()).current;
  const [live, setLive] = useState<{ ahead: number | null; kbps: number | null; stalls: string; dropped?: number; sound: string }>();
  const filmKbps = plan?.effective_recipe?.bitrate_kbps || plan?.source?.bitrate_kbps || (file?.file_size && file.duration ? file.file_size * 8 / file.duration / 1000 : undefined);

  useEffect(() => { stalls.restart(); arrival.restart(); }, [plan?.session_id, stalls, arrival]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const waiting = () => stalls.waiting(Date.now(), video.paused);
    const playing = () => stalls.playing(Date.now());
    const seeking = () => { stalls.seeking(Date.now()); arrival.restart(); };
    video.addEventListener("waiting", waiting);
    video.addEventListener("playing", playing);
    video.addEventListener("seeking", seeking);
    return () => {
      video.removeEventListener("waiting", waiting);
      video.removeEventListener("playing", playing);
      video.removeEventListener("seeking", seeking);
    };
  }, [videoRef, stalls, arrival]);

  useEffect(() => {
    if (!shown) return;
    arrival.restart();
    void refreshSoundOutput();
    const read = () => {
      const video = videoRef.current;
      if (!video) return;
      const now = Date.now();
      const end = bufferEnd(video);
      arrival.sample(now, end);
      const quality = video.getVideoPlaybackQuality?.();
      setLive({
        ahead: end == null ? null : Math.max(0, end - video.currentTime),
        kbps: arrival.kbps(filmKbps),
        stalls: stallsLabel(stalls.count, stalls.milliseconds(now)),
        // LG's own player keeps no frame counter: it stays at 0, which would read as "none dropped".
        dropped: quality && quality.totalVideoFrames > 0 ? quality.droppedVideoFrames : undefined,
        sound: soundOutput().label
      });
    };
    read();
    const timer = window.setInterval(read, 1000);
    return () => window.clearInterval(timer);
  }, [shown, filmKbps, videoRef, stalls, arrival]);

  if (!shown || !plan) return null;
  const { video, audio } = deliveredParts(plan);
  const { width, height } = plan.effective_recipe ?? {};
  const profile = plan.source?.dolby_vision_profile;
  const rows: Array<[string, string]> = [
    ["Picture", [width && height ? `${width} × ${height}` : "", video.replace(/^\S+ · /, ""), profile ? `Profile ${profile} file` : ""].filter(Boolean).join(" · ")],
    ["Video", [(plan.source?.video_codec || file?.codec_video)?.toUpperCase(), frameRateLabel(plan.effective_recipe?.frame_rate ?? plan.source?.frame_rate)].filter(Boolean).join(" · ")],
    ["Sound", [audio, audioHandling(plan)].filter(Boolean).join(" · ")],
    ["Output", live?.sound ?? ""],
    ["File", [plan.stream.container?.toUpperCase(), fileSizeLabel(file?.file_size), filmKbps ? `${bitrateLabel(filmKbps)} average` : ""].filter(Boolean).join(" · ")],
    ["From", [isDirectPlay(plan) ? "Direct play" : "Converted", fromDeliveryNode(session, plan) ? "delivery node" : "main server"].join(" · ")],
    ["Buffer", live?.ahead == null ? "Not reported" : `${live.ahead.toFixed(1)} s ahead`],
    ["Arriving", live?.kbps == null ? "Measuring…" : live.kbps > 0 ? `About ${bitrateLabel(live.kbps)}` : "Nothing new"],
    ["Stalls", live?.stalls ?? ""],
    ["Dropped", live?.dropped == null ? "" : `${live.dropped.toLocaleString()} frames`]
  ];
  return <dl className="nerd-stats" aria-hidden="true">
    {rows.filter(([, value]) => value).map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}
  </dl>;
}
