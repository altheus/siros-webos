/**
 * Original language for `playback.audio_language` (#321).
 *
 * `x-silo-original` (settings revision 9) asks Silo to play each title in the language it was made
 * in. From revision 35 an unset value means the same thing, and the manifest's `unset_label` reads
 * "Original language"; `x-silo-original`, the legacy `original` and Jellyfin's `OriginalLanguage`
 * stay accepted, and clients show a stored alias as the unset row. Before revision 35 an unset value
 * is "No preference" (the file's default track), so Original language is a choice of its own.
 *
 * Silo picks the track itself (`selected_tracks.audio` in the plan); Hopper never chooses a track by
 * language, so there is no English fallback to remove here.
 */
export const ORIGINAL_AUDIO_LANGUAGE = "x-silo-original";
export const ORIGINAL_LANGUAGE_LABEL = "Original language";
const UNSET_MEANS_ORIGINAL_REVISION = 35;

export function isOriginalLanguage(value: unknown): boolean {
  if (typeof value !== "string") return false;
  const lower = value.trim().toLowerCase();
  return lower === ORIGINAL_AUDIO_LANGUAGE || lower === "original" || lower === "originallanguage";
}

/** Whether the server reads an unset audio language as the title's original language. */
export function unsetMeansOriginal(revision: number | null | undefined) {
  return typeof revision === "number" && revision >= UNSET_MEANS_ORIGINAL_REVISION;
}

export type AudioLanguageContext = {
  /** The settings manifest revision. */
  revision: number | null | undefined;
  /** The manifest's `unset_label` for `playback.audio_language`, when it gives one. */
  unsetLabel?: string;
  /**
   * True when the picker writes a device override over the profile's choice. There a cleared value
   * inherits the profile's, so Original language has to be stored as `x-silo-original`.
   */
  deviceOverride: boolean;
};

export type AudioLanguageChoice = { label: string; value: string | null };

/** The rows that lead the Audio Language picker, before the languages themselves. */
export function audioLanguageLeadChoices(context: AudioLanguageContext): AudioLanguageChoice[] {
  if (unsetMeansOriginal(context.revision)) {
    return [{ label: context.unsetLabel?.trim() || ORIGINAL_LANGUAGE_LABEL, value: context.deviceOverride ? ORIGINAL_AUDIO_LANGUAGE : null }];
  }
  return [
    { label: context.unsetLabel?.trim() || "No preference", value: null },
    { label: ORIGINAL_LANGUAGE_LABEL, value: ORIGINAL_AUDIO_LANGUAGE }
  ];
}

/** The picker value a stored or effective setting matches, so the right row is ticked. */
export function audioLanguagePickerValue(stored: unknown, context: AudioLanguageContext): unknown {
  const unset = stored == null || stored === "";
  if (unsetMeansOriginal(context.revision) && (unset || isOriginalLanguage(stored))) return audioLanguageLeadChoices(context)[0].value;
  if (isOriginalLanguage(stored)) return ORIGINAL_AUDIO_LANGUAGE;
  return unset ? null : stored;
}

/** The label for a stored or effective value, or undefined when it names a language. */
export function audioLanguageSpecialLabel(stored: unknown, context: Omit<AudioLanguageContext, "deviceOverride">): string | undefined {
  const unset = stored == null || stored === "";
  if (isOriginalLanguage(stored)) return unsetMeansOriginal(context.revision) ? context.unsetLabel?.trim() || ORIGINAL_LANGUAGE_LABEL : ORIGINAL_LANGUAGE_LABEL;
  if (unset) return context.unsetLabel?.trim() || (unsetMeansOriginal(context.revision) ? ORIGINAL_LANGUAGE_LABEL : "No preference");
  return undefined;
}
