import { describe, expect, it } from "vitest";
import { BUNDLED_CATEGORIES, farmAvatarPath, pickerCategories, profileAvatarText, profileAvatarUrl, savedProfileAvatar, shownCategory } from "./profileAvatars";

const SERVER = "https://silo.example/";

describe("profileAvatarUrl", () => {
  it("loads a preset from its path on the server, whatever address came with it", () => {
    expect(profileAvatarUrl(SERVER, "preset:farm-cow", "/old.png")).toBe("https://silo.example/profile-avatars/farm-cow.png");
  });

  it("puts a server path on the server, keeping its signature", () => {
    expect(profileAvatarUrl(SERVER, "upload:profile-avatars/1/a", "/api/v2/artwork/a?exp=1&sig=b")).toBe("https://silo.example/api/v2/artwork/a?exp=1&sig=b");
    expect(profileAvatarUrl(SERVER, "upload:x", "https://cdn.example/a.webp")).toBe("https://cdn.example/a.webp");
  });

  it("has no picture for an upload without an address, a retired avatar or an emoji", () => {
    expect(profileAvatarUrl(SERVER, "upload:profile-avatars/1/a")).toBe("");
    expect(profileAvatarUrl(SERVER, "preset:dicebear:fun-emoji:cosmic-otter")).toBe("");
    expect(profileAvatarUrl(SERVER, "🦊")).toBe("");
    expect(profileAvatarUrl(SERVER, null)).toBe("");
  });
});

describe("savedProfileAvatar", () => {
  const signed = "/api/v2/profile-avatars/farm-cow.5d41402abc4b2a76b9719d911017c592.png?exp=1767225600&sig=abc";

  it("keeps a farm preset's reference, which loads from a path that doesn't expire", () => {
    const saved = savedProfileAvatar("preset:farm-cow", signed);
    expect(saved).toBe("preset:farm-cow");
    expect(profileAvatarUrl(SERVER, saved)).toBe("https://silo.example/profile-avatars/farm-cow.png");
  });

  it("keeps what the server sent for anything else", () => {
    expect(savedProfileAvatar("upload:a/b", "/api/v2/artwork/a?sig=b")).toBe("/api/v2/artwork/a?sig=b");
    expect(savedProfileAvatar("preset:dicebear:fun-emoji:x", "/old.png")).toBe("/old.png");
    expect(savedProfileAvatar("🦊")).toBe("🦊");
    expect(savedProfileAvatar(undefined)).toBeUndefined();
  });
});

describe("profileAvatarText", () => {
  it("shows an emoji, and an initial in place of a reference", () => {
    expect(profileAvatarText("🦊", "Will")).toBe("🦊");
    expect(profileAvatarText("preset:dicebear:fun-emoji:x", "will")).toBe("W");
    expect(profileAvatarText("upload:a/b", "")).toBe("?");
    expect(profileAvatarText(null, "🦊 Fox")).toBe("🦊");
  });
});

describe("pickerCategories", () => {
  const cow = { id: "farm-cow", label: "Cow", url: "/profile-avatars/farm-cow.png" };

  it("keeps the server's order and drops repeats, unknown IDs, foreign addresses and empty categories", () => {
    expect(pickerCategories({ categories: [
      { id: "b", label: "B", presets: [cow, { ...cow }, { id: "../x", label: "X", url: "/x" }, { id: "farm-hen", label: "Hen", url: "https://elsewhere/hen.png" }] },
      { id: "a", label: "A", presets: [cow] }
    ] })).toEqual([{ id: "b", label: "B", presets: [{ id: "farm-cow", label: "Cow" }] }]);
    expect(pickerCategories(null)).toEqual([]);
  });

  it("bundles only valid farm avatars", () => {
    const ids = BUNDLED_CATEGORIES.flatMap(category => category.presets.map(preset => preset.id));
    expect(ids).toHaveLength(40);
    expect(ids.every(id => farmAvatarPath(id))).toBe(true);
  });
});

describe("shownCategory", () => {
  it("prefers the one opened, then the profile's own, then the first", () => {
    expect(shownCategory(BUNDLED_CATEGORIES, "harvest", "preset:farm-barn")?.id).toBe("harvest");
    expect(shownCategory(BUNDLED_CATEGORIES, null, "preset:farm-barn")?.id).toBe("buildings");
    expect(shownCategory(BUNDLED_CATEGORIES, null, "upload:x")?.id).toBe("animals");
  });
});
