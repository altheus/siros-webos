import { installSplitSourceBuffer } from "./splitSourceBuffer";

export type WebOsPlaybackCapabilities = {
  platform: "webOS";
  userAgent: string;
  codecs: Record<string, boolean>;
  mediaSource: boolean;
  eme: boolean;
};

const MIME_TESTS: Record<string, string> = {
  h264: 'video/mp4; codecs="avc1.640028"',
  hevc: 'video/mp4; codecs="hvc1.1.6.L120.90"',
  vp9: 'video/webm; codecs="vp09.00.51.08"',
  av1: 'video/mp4; codecs="av01.0.08M.08"',
  aac: 'audio/mp4; codecs="mp4a.40.2"',
  ac3: 'audio/mp4; codecs="ac-3"',
  eac3: 'audio/mp4; codecs="ec-3"',
  opus: 'audio/webm; codecs="opus"'
};

/**
 * Audio codecs as they appear next to video in one MP4 stream. Silo's HLS segments carry
 * audio and video together, and hls.js feeds them to a single MediaSource buffer, so the
 * codec has to be accepted in that combination and not only on its own.
 */
const MUXED_AUDIO: Record<string, string> = {
  aac: "mp4a.40.2",
  ac3: "ac-3",
  eac3: "ec-3",
  opus: "opus"
};

/** Audio files the TV's player opens on its own with `<video src>`, by Silo's codec name. */
const AUDIO_FILE_TESTS: Record<string, string> = {
  mp3: "audio/mpeg",
  aac: 'audio/mp4; codecs="mp4a.40.2"',
  flac: "audio/flac",
  vorbis: 'audio/ogg; codecs="vorbis"',
  opus: 'audio/ogg; codecs="opus"'
};

/**
 * Codecs of audio-only files (music, audiobooks) the TV plays as the original file. Unlike the
 * video probe these are not checked next to video: the file is opened by itself, not through
 * MediaSource.
 */
export function probeAudioFileCodecs(): string[] {
  const audio = document.createElement("audio");
  return Object.entries(AUDIO_FILE_TESTS).filter(([, mime]) => audio.canPlayType(mime) !== "").map(([name]) => name);
}

/**
 * Whether the TV's player lists a direct-played file's audio tracks (`HTMLMediaElement.audioTracks`)
 * so one can be chosen in place (#265). webOS 22 has it; Chrome on a desktop only behind a flag.
 */
export function mediaAudioTracksSupported(): boolean {
  return typeof HTMLMediaElement !== "undefined" && "audioTracks" in HTMLMediaElement.prototype;
}

export function probePlaybackCapabilities(): WebOsPlaybackCapabilities {
  const video = document.createElement("video");
  const codecs: Record<string, boolean> = {};
  const mediaSource = typeof MediaSource !== "undefined" && typeof MediaSource.isTypeSupported === "function";
  // webOS 22 (Chrome 87) plays AC-3 and E-AC-3 on their own but refuses them in a buffer
  // shared with video. This makes the shared buffer work by splitting it in two, so Dolby
  // audio can be claimed and Silo sends it untouched (see splitSourceBuffer.ts).
  installSplitSourceBuffer();

  for (const [name, mime] of Object.entries(MIME_TESTS)) {
    const result = video.canPlayType(mime);
    codecs[name] = result === "probably" || result === "maybe";
    // Only claim an audio codec that works next to video. Claiming one that does not makes
    // Silo send it as it is, and playback fails with bufferAddCodecError.
    const muxed = MUXED_AUDIO[name];
    if (codecs[name] && muxed && mediaSource) {
      codecs[name] = MediaSource.isTypeSupported(`video/mp4; codecs="avc1.640028,${muxed}"`);
    }
  }

  return {
    platform: "webOS",
    userAgent: navigator.userAgent,
    codecs,
    mediaSource: "MediaSource" in window,
    eme: "requestMediaKeySystemAccess" in navigator
  };
}
