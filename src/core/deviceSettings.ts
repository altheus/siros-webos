import { isClientLocal, type SettingDefinition } from "../api/settings";

/** Playback switches this TV keeps, with what each is before anyone changes it. */
export const DEVICE_DEFAULTS: Record<string, unknown> = {
  "player.hdr_enabled": true,
  "player.dolby_vision_enabled": true,
  "player.dv_profile7_hdr10_fallback": false,
  "player.force_hdr_passthrough": false,
  "player.force_dv_profile7": false,
  "player.true_black_bars": false
};

/**
 * Adds the values this TV keeps to the ones read from the server. A switch the server doesn't define
 * is always taken from the TV, so it can't show Off while playback uses it as On. One the server does
 * define but that wasn't in the read (`readKeys`) is left for a read of its own.
 */
export function addDeviceValues(resolved: Map<string, unknown>, definitions: SettingDefinition[], local: Record<string, unknown>, readKeys: string[]) {
  const onServer = new Set<string>();
  for (const definition of definitions) {
    if (!isClientLocal(definition)) { onServer.add(definition.key); continue; }
    if (!readKeys.includes(definition.key) && !(definition.key in DEVICE_DEFAULTS)) continue;
    resolved.set(definition.key, definition.key in local ? local[definition.key] : definition.default_value);
  }
  for (const [key, fallback] of Object.entries(DEVICE_DEFAULTS)) {
    if (resolved.get(key) != null || (onServer.has(key) && !readKeys.includes(key))) continue;
    resolved.set(key, key in local && !onServer.has(key) ? local[key] : fallback);
  }
}
