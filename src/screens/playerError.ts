import { ApiError, errorReason, errorText, NetworkError } from "../api/errors";
import { PlaybackRefused } from "../api/playback";
import { summaryCode } from "../core/playbackSummary";

/** What failed, after Android's TvPlayerErrors. The reason follows when a request gave one. */
const WHAT = {
  play: "Playback failed.",
  decode: "This TV couldn't play this file.",
  seek: "Couldn't seek.",
  change: "Couldn't change playback."
} as const;

/** Words, not a code, a request path or a body: Silo's terminal messages are sentences. */
const isSentence = (text: string) => /\S\s\S/.test(text) && !/[{}<>_]|\/\w+\/|https?:/.test(text);

/**
 * The one place that says a player failure in plain words. `reason` is whatever was thrown, or
 * nothing when the TV's player or hls.js failed. A refusal shows Silo's own sentence, as Android TV
 * does, and never its reason code. The technical text goes to the log (`playerErrorCode`).
 */
export function playerErrorText(doing: keyof typeof WHAT, reason?: unknown): string {
  const what = WHAT[doing];
  if (reason instanceof ApiError || reason instanceof NetworkError) return errorText(reason, what);
  const words = errorReason(reason).trim();
  if (words && (!(reason instanceof PlaybackRefused) || isSentence(words))) return words;
  return doing === "decode" ? what : `${what} Please try again.`;
}

/** A failure as a short code for Report a Problem, which holds no titles, paths or server text (#269). */
export function playerErrorCode(reason: unknown): string {
  if (reason instanceof NetworkError) return "no answer";
  if (reason instanceof PlaybackRefused) return `refused (${summaryCode(reason.reason) ?? "no reason"})`;
  if (reason instanceof ApiError) return [`HTTP ${reason.status}`, summaryCode(reason.code)].filter(Boolean).join(" ");
  return reason instanceof Error ? reason.name : "unknown";
}
