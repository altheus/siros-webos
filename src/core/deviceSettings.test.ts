import { describe, expect, it } from "vitest";
import type { SettingDefinition } from "../api/settings";
import { addDeviceValues } from "./deviceSettings";

const KEY = "player.force_dv_profile7";
const define = (key: string, scope: string, default_value: unknown = false) => ({ key, allowed_scopes: [scope], default_value } as unknown as SettingDefinition);
const fill = (definitions: SettingDefinition[], local: Record<string, unknown>, read: Array<[string, unknown]> = [], readKeys: string[] = []) => {
  const resolved = new Map<string, unknown>(read);
  addDeviceValues(resolved, definitions, local, readKeys);
  return resolved;
};

describe("addDeviceValues", () => {
  it.each([KEY, "player.force_hdr_passthrough", "player.true_black_bars"])("shows %s as the TV has it when the server doesn't define it", key => {
    expect(fill([], { [key]: true }).get(key)).toBe(true);
    expect(fill([], {}).get(key)).toBe(false);
  });

  it("takes a switch the server says belongs to the TV from the TV", () => {
    expect(fill([define(KEY, "client_local")], { [KEY]: true }).get(KEY)).toBe(true);
    expect(fill([define(KEY, "client_local", true)], {}).get(KEY)).toBe(true);
  });

  it("leaves a switch the server keeps for its own read", () => {
    expect(fill([define(KEY, "profile_device")], { [KEY]: true }).has(KEY)).toBe(false);
  });

  it("keeps the server's value, or the default, for one that was read", () => {
    const hdr = "player.hdr_enabled";
    expect(fill([define(hdr, "profile_device")], { [hdr]: true }, [[hdr, false]], [hdr]).get(hdr)).toBe(false);
    expect(fill([define(hdr, "profile_device")], { [hdr]: false }, [[hdr, null]], [hdr]).get(hdr)).toBe(true);
  });
});
