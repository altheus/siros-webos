import { useEffect, useRef, useState, type RefObject } from "react";
import { fromDeliveryNode, isDirectPlay, type AudioTrack, type FileVersion, type PlaybackPlan } from "../../api/playback";
import { audioHandling, deliveredParts, deliveryReasons } from "../../core/deliveredFormat";
import { ArrivalRate, audioFormat, audioSamples, bitrateLabel, colourFormat, dolbyVisionLayers, dynamicRange, fileSizeLabel, pictureSize, StallCounter, stallsLabel, videoFormat } from "../../core/nerdStats";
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
export function NerdStats({ shown, session, plan, file, audio, subtitles, videoRef }: { shown: boolean; session: Session; plan: PlaybackPlan | undefined; file: FileVersion | undefined; audio: AudioTrack | undefined; subtitles: string; videoRef: RefObject<HTMLVideoElement | null> }) {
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
  const direct = isDirectPlay(plan);
  const { video, audio: sentAudio } = deliveredParts(plan);
  const track = file?.video_tracks?.[0];
  const recipe = plan.effective_recipe;
  const source = plan.source;
  // Silo's reason, except where it only says that the file plays as it is, which Route already does.
  const reason = plan.decision_reason ?? "";
  const handling = reason === "client_dv7_to_dv81" ? "Plays as Dolby Vision Profile 8.1 · enhancement layer not used"
    : /^(validated_original_playback|client_managed_dynamic_range)$/.test(reason) ? "" : deliveryReasons(plan)[0] ?? "";
  // The file's own details, whichever way it is sent; what a conversion makes of it has a row of its own.
  const groups: Array<Array<[string, string]>> = [
    [
      ["Video", videoFormat(track, source?.video_codec || file?.codec_video)],
      ["Picture", pictureSize(track?.width ?? source?.width, track?.height ?? source?.height, track?.frame_rate ?? source?.frame_rate, track?.interlaced)],
      ["Range", dynamicRange(track) || video.replace(/^\S+ · /, "")],
      ["Layers", dolbyVisionLayers(track)],
      ["Colour", colourFormat(track)]
    ],
    [
      ["Audio", audioFormat(audio) || sentAudio],
      ["", audioSamples(audio)],
      ["Output", [audioHandling(plan), live?.sound].filter(Boolean).join(" · ")],
      ["Subtitles", subtitles]
    ],
    [
      ["File", [(file?.container || plan.stream.container)?.toUpperCase(), fileSizeLabel(file?.file_size), filmKbps ? `${bitrateLabel(filmKbps)} average` : ""].filter(Boolean).join(" · ")],
      ["Route", [direct ? "Direct play, file untouched" : "Converted by Silo", fromDeliveryNode(session, plan) ? "delivery node" : "main server"].join(" · ")],
      ["Sent", direct ? "" : [pictureSize(recipe?.width, recipe?.height, recipe?.frame_rate), video.replace(/^\S+ · /, ""), sentAudio, bitrateLabel(recipe?.bitrate_kbps)].filter(Boolean).join(" · ")],
      ["On the TV", handling]
    ],
    [
      ["Buffer", live?.ahead == null ? "Not reported" : `${live.ahead.toFixed(1)} s ahead`],
      ["Arriving", live?.kbps == null ? "Measuring…" : live.kbps > 0 ? `About ${bitrateLabel(live.kbps)}` : "Nothing new"],
      ["Stalls", live?.stalls ?? ""],
      ["Dropped", live?.dropped == null ? "" : `${live.dropped.toLocaleString()} frames`]
    ]
  ];
  return <dl className="nerd-stats" aria-hidden="true">
    {groups.map((rows, index) => <div key={index} className="nerd-stats-group">
      {rows.filter(([, value]) => value).map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}
    </div>)}
  </dl>;
}
