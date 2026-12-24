/**
 * Whether the TV's own player can play DTS audio in a file it opens directly (#273).
 *
 * Silo's passthrough route needs the sink layouts an Android audio HAL reports, which a web app
 * can't give, so Hopper can only claim DTS as something the TV decodes itself. It does that for
 * direct play only: the TV's MediaSource player (HLS) refuses DTS, and Silo reads each delivery's
 * own audio list, so HLS keeps converting it.
 *
 * Nothing yet shows whether the browser's answers match what the TV's player does. Each answer is
 * logged and goes in Report a Problem's summary, and a test build can claim DTS whatever the
 * answers are (VITE_DTS_DIRECT_PLAY=force) to compare the two on a TV.
 *
 * Force Audio Passthrough (Settings, off by default) claims DTS, or DTS and TrueHD, whatever the
 * browser says. A rooted C1 with DTS restored plays both in `<video src>` and answers "" for every
 * type, so nothing but the viewer can tell such a TV from one that would play them silently.
 * Silo has one name for every kind of DTS ("dts": core, ES, HD and DTS:X) and one for TrueHD, with
 * or without Atmos.
 */
import { localForceAudioPassthrough } from "../core/playerSettings";
import { noteAudioProbe } from "../core/playbackSummary";
import { soundOutput } from "./soundOutput";

/** The MIME types asked about. `dtsc` is core DTS, `dtsh`/`dtsl` DTS-HD, `dtse` DTS Express, `dtsx` DTS:X. */
export const DTS_TYPES: [label: string, mime: string][] = [
  ["dtsc", 'audio/mp4; codecs="dtsc"'],
  ["dtsh", 'audio/mp4; codecs="dtsh"'],
  ["dtsl", 'audio/mp4; codecs="dtsl"'],
  ["dtsx", 'audio/mp4; codecs="dtsx"'],
  ["vnd.dts", "audio/vnd.dts"],
  ["vnd.dts.hd", "audio/vnd.dts.hd"],
  ["mkv dts", 'video/x-matroska; codecs="hvc1, dts"']
];
/** Asked about for the record; only Force Audio Passthrough claims TrueHD. */
const TRUEHD_TYPE = 'audio/mp4; codecs="mlpa"';

const forced = import.meta.env.VITE_DTS_DIRECT_PLAY === "force";

let canPlay: Record<string, string> = {};
let fileDecode: boolean | null = null;
let fileDecodeDetail = "not asked";
let truehd = "";

/** True when any answer says the TV can play DTS: a non-empty canPlayType or a supported file decode. */
export function dtsSupported(answers: Record<string, string>, file: boolean | null) {
  return Object.values(answers).some(answer => answer === "probably" || answer === "maybe") || file === true;
}

/** Whether direct play claims DTS. */
export function dtsDirectPlay() {
  return forced || dtsSupported(canPlay, fileDecode) || localForceAudioPassthrough() !== "off";
}

/**
 * Whether direct play claims TrueHD: only where the viewer says the TV plays it. The TV can't decode
 * TrueHD itself, so Auto also needs an amplifier that takes it now; without one Silo converts the sound.
 */
export function trueHdDirectPlay() {
  const setting = localForceAudioPassthrough();
  return setting === "dts_truehd" || (setting === "auto" && soundOutput().trueHd);
}

/** One line for the summary and the log: each answer, then whether DTS and TrueHD are claimed. */
export function dtsAudioDetail() {
  const answers = DTS_TYPES.map(([label]) => `${label} ${canPlay[label] || "-"}`).join(", ");
  const claimed = !dtsDirectPlay() ? "no" : forced ? "yes (forced)" : dtsSupported(canPlay, fileDecode) ? "yes" : "yes (setting)";
  return `${answers}; file ${fileDecodeDetail}; truehd ${truehd || "-"}; claimed ${claimed}${trueHdDirectPlay() ? ", truehd yes (setting)" : localForceAudioPassthrough() === "auto" ? ", truehd no (output)" : ""}`;
}

type DecodingInfo = (config: unknown) => Promise<{ supported: boolean }>;

let probing: Promise<void> | null = null;

/** Asks the browser once, at launch; later calls share the first answer. Safe to call where nothing answers. */
export function probeDtsAudio(): Promise<void> {
  if (!probing) probing = runProbe();
  return probing;
}

let ready: Promise<void> | null = null;

/**
 * Waits for the probe, at most `timeoutMs`, so the first playback request knows whether DTS is
 * claimed. The wait is shared: a probe that never answers delays the first request only, not every
 * replay after it.
 */
export function dtsAudioReady(timeoutMs = 1000): Promise<void> {
  if (!ready) ready = Promise.race([probeDtsAudio(), new Promise<void>(resolve => window.setTimeout(resolve, timeoutMs))]);
  return ready;
}

async function runProbe(): Promise<void> {
  try {
    const video = document.createElement("video");
    canPlay = Object.fromEntries(DTS_TYPES.map(([label, mime]) => [label, video.canPlayType(mime)]));
    truehd = video.canPlayType(TRUEHD_TYPE);
  } catch {
    canPlay = {};
  }
  const capabilities = (navigator as Navigator & { mediaCapabilities?: { decodingInfo?: DecodingInfo } }).mediaCapabilities;
  if (capabilities && typeof capabilities.decodingInfo === "function") {
    try {
      const info = await capabilities.decodingInfo({
        type: "file",
        audio: { contentType: DTS_TYPES[0][1], channels: "6", bitrate: 1509000, samplerate: 48000 }
      });
      fileDecode = info.supported;
      fileDecodeDetail = info.supported ? "yes" : "no";
    } catch (error) {
      fileDecodeDetail = `error ${error instanceof Error ? error.name : "unknown"}`;
    }
  } else {
    fileDecodeDetail = "unavailable";
  }
  const detail = dtsAudioDetail();
  console.info("[Hopper] DTS audio", detail);
  noteAudioProbe(detail);
}
