import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Session, SiloItem } from "../types";

type Init = { method?: string; body?: string; headers?: Record<string, string> };
const answers = { settings: {} as Record<string, unknown>, watch: {} as Record<string, unknown>, source: "profile" };
const requestV2 = vi.fn(async (_session: Session, path: string, _init?: Init): Promise<unknown> => {
  if (path.startsWith("/settings/values/effective")) return { items: Object.entries(answers.settings).map(([key, value]) => ({ key, value, source: answers.source })) };
  if (path.startsWith("/watch/")) return { content_id: "e1", series_id: "s1", title: "Episode", versions: [version], ...answers.watch };
  return undefined;
});
vi.mock("./silo", () => ({ requestV2: (session: Session, path: string, init?: Init) => requestV2(session, path, init) }));

const { autoSubtitleIndex, clearSubtitleChoice, loadSubtitlePreferences, saveSubtitleChoice, saveSubtitlePreference, subtitlePreferencesReady } = await import("./subtitlePreference");
const { getWatchDetail } = await import("./playback");

const english = { codec: "subrip", language: "en", title: "English" };
const sdh = { codec: "subrip", language: "en", title: "English (SDH)", hearing_impaired: true };
const version = { file_id: 1, audio_tracks: [{ language: "en" }, { language: "ja" }], effective_audio_track_index: 0, subtitle_tracks: [english, sdh, { codec: "subrip", language: "fr" }] };
const item: SiloItem = { Id: "e1", Name: "Episode", Type: "Episode" };
let count = 0;
let session: Session;
const watch = () => getWatchDetail(session, item, { fresh: true });
const setting = (language: string | null, mode: string, forced = true) => { answers.settings = { "playback.subtitle_language": language, "playback.subtitle_mode": mode, "playback.show_forced_subtitles": forced }; };

beforeEach(() => {
  requestV2.mockClear();
  answers.settings = {};
  answers.watch = {};
  answers.source = "profile";
  session = { serverUrl: "https://silo.example.com", accessToken: "a", refreshToken: "r", userId: "u", username: "", profileId: `p${++count}` } as Session;
});

describe("what Auto's subtitle pick reads (#422)", () => {
  it("takes what /watch resolved for this TV, and asks for nothing else", async () => {
    answers.watch = { effective_subtitle_language: "fr", effective_subtitle_mode: "always" };
    expect(autoSubtitleIndex(session, await watch(), version)).toBe(2);
    expect(requestV2).toHaveBeenCalledTimes(1);
    expect(requestV2.mock.calls[0][2]?.headers?.["X-Silo-Device-Id"]).toBeTruthy();
  });

  it("falls back to the profile's settings, and picks a change up", async () => {
    const detail = await watch();
    expect(autoSubtitleIndex(session, detail, version)).toBeUndefined();
    setting("en", "auto");
    await loadSubtitlePreferences(session);
    expect(autoSubtitleIndex(session, detail, version)).toBe(-1);
    expect(autoSubtitleIndex(session, detail, version, 1)).toBe(0);
    setting("fr", "auto");
    await loadSubtitlePreferences(session);
    expect(autoSubtitleIndex(session, detail, version)).toBe(2);
  });

  it("tells None from a language nobody set, in /watch", async () => {
    setting("fr", "always");
    await loadSubtitlePreferences(session);
    answers.watch = { effective_subtitle_language: "", effective_subtitle_mode: "always" };
    expect(autoSubtitleIndex(session, await watch(), version)).toBe(-1);
    answers.watch = { effective_subtitle_mode: "always" };
    expect(autoSubtitleIndex(session, await watch(), version)).toBe(2);
    answers.watch = { effective_subtitle_language: "en", effective_subtitle_mode: "always" };
    expect(autoSubtitleIndex(session, await watch(), version)).toBe(0);
  });

  it("tells None from a language nobody set, in the settings", async () => {
    const detail = await watch();
    setting(null, "always");
    await loadSubtitlePreferences(session);
    expect(autoSubtitleIndex(session, detail, version)).toBe(-1);
    // Nobody set one: Always shows the best track there is, as on Android TV.
    answers.source = "default";
    await loadSubtitlePreferences(session);
    expect(autoSubtitleIndex(session, detail, version)).toBe(0);
    setting("fr", "always");
    await loadSubtitlePreferences(session);
    expect(autoSubtitleIndex(session, detail, version)).toBe(2);
  });

  it("keeps an older read's answer when a newer one fails, and never puts it over a newer one's", async () => {
    const detail = await watch();
    const answer = (language: string) => ({ items: [{ key: "playback.subtitle_language", value: language, source: "profile" }, { key: "playback.subtitle_mode", value: "always", source: "profile" }] });
    const later = () => { let resolve!: (value: unknown) => void; const promise = new Promise(done => { resolve = done; }); requestV2.mockImplementationOnce(() => promise); return resolve; };
    const first = later();
    const older = loadSubtitlePreferences(session);
    requestV2.mockImplementationOnce(async () => { throw new Error("503"); });
    await loadSubtitlePreferences(session);
    first(answer("fr"));
    await older;
    expect(autoSubtitleIndex(session, detail, version)).toBe(2);
    const slow = later();
    const stale = loadSubtitlePreferences(session);
    setting("en", "always");
    await loadSubtitlePreferences(session);
    slow(answer("fr"));
    await stale;
    expect(autoSubtitleIndex(session, detail, version)).toBe(0);
  });

  it("reads a borrowed profile's own settings", async () => {
    setting("en", "always");
    await loadSubtitlePreferences(session);
    const phone = { ...session, profileId: "phone", temporary: {} } as Session;
    expect(autoSubtitleIndex(phone, await watch(), version)).toBeUndefined();
    setting("fr", "always");
    await subtitlePreferencesReady(phone);
    expect(autoSubtitleIndex(phone, await watch(), version)).toBe(2);
    expect(autoSubtitleIndex(session, await watch(), version)).toBe(0);
  });

  it("never holds a start up for long, or fails it", async () => {
    vi.useFakeTimers();
    requestV2.mockImplementationOnce(() => new Promise(() => undefined));
    const ready = subtitlePreferencesReady(session);
    await vi.advanceTimersByTimeAsync(1000);
    await expect(ready).resolves.toBeUndefined();
    vi.useRealTimers();
    requestV2.mockImplementationOnce(async () => { throw new Error("422"); });
    await expect(subtitlePreferencesReady(session)).resolves.toBeUndefined();
  });

  it("starts with the track remembered for the series", async () => {
    answers.watch = { effective_subtitle_language: "en", effective_subtitle_mode: "always", effective_subtitle_track_signature: { source: "embedded", language: "en", codec: "subrip", label: "English (SDH)", forced: false, hearing_impaired: true } };
    expect(autoSubtitleIndex(session, await watch(), version)).toBe(1);
  });
});

describe("a choice made on this TV", () => {
  it("counts over a /watch read before it was saved, and not over a later one", async () => {
    const before = await watch();
    await saveSubtitleChoice(session, "s1", sdh, 1);
    expect(autoSubtitleIndex(session, before, version)).toBe(1);
    await new Promise(resolve => setTimeout(resolve, 5));
    // Another device has chosen French since.
    answers.watch = { effective_subtitle_language: "fr", effective_subtitle_mode: "always" };
    expect(autoSubtitleIndex(session, await watch(), version)).toBe(2);
  });

  it("finds a track with no language tag by its signature, even where the language is None", async () => {
    const untagged = { codec: "subrip", title: "Signs" };
    const file = { ...version, subtitle_tracks: [english, untagged] };
    answers.watch = { effective_subtitle_language: "" };
    const detail = await watch();
    const saved = saveSubtitleChoice(session, "s1", untagged, 1);
    expect(autoSubtitleIndex(session, detail, file)).toBe(1);
    await saved;
    await new Promise(resolve => setTimeout(resolve, 5));
    answers.watch = { effective_subtitle_language: "", effective_subtitle_mode: "always", effective_subtitle_track_signature: { source: "embedded", codec: "subrip", label: "Signs", forced: false, hearing_impaired: false } };
    expect(autoSubtitleIndex(session, await watch(), file)).toBe(1);
  });

  it("goes when the server refuses it", async () => {
    answers.watch = { effective_subtitle_language: "fr", effective_subtitle_mode: "always" };
    const detail = await watch();
    requestV2.mockImplementationOnce(async () => { throw new Error("500"); });
    const saved = saveSubtitleChoice(session, "s1", undefined, -1);
    expect(autoSubtitleIndex(session, detail, version)).toBe(-1);
    await expect(saved).rejects.toThrow("500");
    expect(autoSubtitleIndex(session, detail, version)).toBe(2);
  });

  it("is deleted by Auto, which goes back to the profile's settings", async () => {
    setting("en", "always");
    await loadSubtitlePreferences(session);
    answers.watch = { effective_subtitle_mode: "off", effective_show_forced_subtitles: false };
    const detail = await watch();
    expect(autoSubtitleIndex(session, detail, version)).toBe(-1);
    await clearSubtitleChoice(session, "s1");
    expect(requestV2).toHaveBeenLastCalledWith(session, "/subtitle-prefs/s1", { method: "DELETE" });
    expect(autoSubtitleIndex(session, detail, version)).toBe(0);
  });

  it("never pins the forced setting on the series", async () => {
    await saveSubtitlePreference(session, "s1");
    expect(JSON.parse(requestV2.mock.calls[0][2]!.body!)).not.toHaveProperty("show_forced_subtitles");
  });
});
