import { noteTvHdr } from "../core/playbackSummary";
import { lunaAvailable, lunaCall, type LunaReply } from "./luna";

/**
 * Whether the screen can show HDR, for the playback request's `hdr` claims.
 *
 * Chrome 87 (webOS 22) has no `(dynamic-range: high)` media query; it matches neither "high"
 * nor "standard" there, so on its own it reported every LG TV as SDR and Silo converted HDR
 * titles to SDR. The TV's config service answers instead (`tv.model.supportHDR`, the key LG's
 * own `webOS.deviceInfo` reads for `hdr10`).
 *
 * Silo counts the HDR claims only when the evidence is "exact" (`nativeOutputHDRV3`), so a TV
 * whose answer is lost is treated as SDR and every HDR or Dolby Vision title is tone-mapped
 * (#267). The question is asked at start-up through `lunaCall`, which holds the bridge until the
 * reply or a timeout, and asked once more if nothing came back; the first playback request waits
 * briefly for it (`displayHdrReady`). Every answer is logged for Settings → Support & About.
 */
const CONFIG_URI = "luna://com.webos.service.config/getConfigs";
const CONFIG_KEY = "tv.model.supportHDR";

let configSaysHdr: boolean | null = null;
let detail = "not asked";
let probe: Promise<void> | null = null;

/** Reads the config service's reply: the answer, or null with what was wrong with it. */
export function readHdrConfig(reply: LunaReply | null): { value: boolean | null; detail: string } {
  if (!reply) return { value: null, detail: "no reply" };
  if (reply.returnValue === false) {
    return { value: null, detail: `refused: ${String(reply.errorCode ?? "")} ${String(reply.errorText ?? "")}`.trim() };
  }
  const configs = reply.configs && typeof reply.configs === "object" ? reply.configs as Record<string, unknown> : null;
  if (!configs || !(CONFIG_KEY in configs)) {
    const missing = Array.isArray(reply.missingConfigs) ? ` (missing: ${reply.missingConfigs.join(", ")})` : "";
    return { value: null, detail: `no ${CONFIG_KEY} in the reply${missing}` };
  }
  const raw = configs[CONFIG_KEY];
  if (typeof raw === "boolean") return { value: raw, detail: `answered ${raw}` };
  if (typeof raw === "string" && /^(true|false)$/i.test(raw.trim())) {
    const value = raw.trim().toLowerCase() === "true";
    return { value, detail: `answered "${raw}"` };
  }
  if (raw === 1 || raw === 0) return { value: raw === 1, detail: `answered ${raw}` };
  return { value: null, detail: `unexpected value ${JSON.stringify(raw)?.slice(0, 80)}` };
}

/** Asks the TV, once per launch (twice if the first ask gets no reply). Does nothing in a desktop browser. */
export function probeDisplayHdr(): Promise<void> {
  if (probe) return probe;
  if (!lunaAvailable()) {
    detail = "no Luna bridge";
    noteTvHdr(displayHdrDetail());
    probe = Promise.resolve();
    return probe;
  }
  probe = (async () => {
    for (let attempt = 1; attempt <= 2; attempt++) {
      const started = Date.now();
      const reply = await lunaCall(CONFIG_URI, { configNames: [CONFIG_KEY] }, 3000);
      const read = readHdrConfig(reply);
      if (read.value != null) configSaysHdr = read.value;
      detail = read.detail;
      noteTvHdr(displayHdrDetail() + (attempt > 1 ? ` (ask ${attempt})` : ""));
      console.info("[Hopper] display HDR", { attempt, answer: read.value, detail: read.detail, ms: Date.now() - started });
      // Only a lost reply is worth asking again; a refusal or an odd value will be the same.
      if (reply) break;
    }
  })();
  return probe;
}

/** Resolves once the TV has answered, or after `timeoutMs`, whichever is first. */
export function displayHdrReady(timeoutMs = 1500): Promise<void> {
  return Promise.race([probeDisplayHdr(), new Promise<void>(resolve => window.setTimeout(resolve, timeoutMs))]);
}

/**
 * The browser's own answer: true or false where it understands `(dynamic-range: …)`, null where
 * it doesn't (Chrome 87 on webOS 22 matches neither value). webOS 26 refuses the config service to
 * an app that declares `requiredACG`, and LG lists no permission group for it, so on newer TVs
 * this is the answer (#267: an LG G4 on webOS 26 matched "high").
 */
export function mediaQueryHdr(match: (query: string) => boolean = defaultMatch): boolean | null {
  try {
    if (match("(dynamic-range: high)")) return true;
    if (match("(dynamic-range: standard)")) return false;
  } catch { /* no matchMedia */ }
  return null;
}

function defaultMatch(query: string) {
  return typeof matchMedia === "function" && matchMedia(query).matches;
}

/**
 * "exact" once the TV or the browser has answered, as Android sends for a successful display
 * probe. Silo refuses HDR output on "unknown", so without it the answers would change nothing.
 */
export function displayHdrEvidence(): "exact" | "unknown" {
  return configSaysHdr != null || mediaQueryHdr() != null ? "exact" : "unknown";
}

export function displaySupportsHdr(): boolean {
  return configSaysHdr ?? mediaQueryHdr() ?? false;
}

/** What the TV and the browser said, for the playback log. */
export function displayHdrDetail(): string {
  const query = mediaQueryHdr();
  return `${detail}; media query ${query == null ? "not understood" : query ? "high" : "standard"}`;
}
