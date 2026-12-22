import type { SiloLibrary } from "../types";
import { readLocalSetting } from "./playerSettings";

export const SHOW_AUDIOBOOKS_KEY = "nav.show_audiobooks";

/**
 * Settings → General → Audiobooks (#400): whether audiobook libraries are in the top menu. Kept on
 * this TV, and on until it is switched off, as the settings contract has it since revision 37.
 */
export const audiobooksShown = () => readLocalSetting(SHOW_AUDIOBOOKS_KEY) !== false;

const isAudiobooks = (library: SiloLibrary) => /^audiobooks?$/.test(library.type.replace(/[\s_-]/g, "").toLowerCase());

/** The libraries the menus list. Titles in a hidden library can still be found by search and on Home. */
export function menuLibraries(libraries: SiloLibrary[], shown = audiobooksShown()): SiloLibrary[] {
  return shown ? libraries : libraries.filter(library => !isAudiobooks(library));
}
