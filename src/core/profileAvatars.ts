/**
 * Profile pictures (Android's ProfileAvatarSupport and AvatarCatalog). A profile's `avatar` is a
 * reference: `preset:farm-cow`, `upload:…` or an emoji. Its `avatar_url` is where the server
 * serves it, usually as a path on the server.
 */

export type AvatarPreset = { id: string; label: string };
export type AvatarCategory = { id: string; label: string; presets: AvatarPreset[] };

const FARM_ID = /^farm-[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Where any Silo server that has farm avatars serves one, or null for an ID that isn't one. */
export function farmAvatarPath(id: string): string | null {
  return FARM_ID.test(id) ? `/profile-avatars/${id}.png` : null;
}

export function presetRef(id: string): string {
  return `preset:${id}`;
}

function isImageRef(value: string) {
  return /^(preset:|upload:|https?:|data:image\/)/i.test(value) || value.includes("/") || /\.(png|jpe?g|webp|gif|avif|svg)(\?|$)/i.test(value);
}

/**
 * The picture to load for a profile, or "" for its emoji or initial. A preset comes from its own
 * path on the server; an upload only from the signed address the server sent with it. The
 * generated avatars Silo retired (`preset:dicebear:…`) have no picture any more.
 */
export function profileAvatarUrl(serverUrl: string, avatar?: string | null, avatarUrl?: string | null): string {
  const ref = avatar?.trim() ?? "";
  if (/^preset:/i.test(ref)) {
    const path = farmAvatarPath(ref.slice("preset:".length));
    return path ? onServer(serverUrl, path) : "";
  }
  const sent = avatarUrl?.trim() ?? "";
  if (sent) return onServer(serverUrl, sent);
  if (/^upload:/i.test(ref) || !isImageRef(ref)) return "";
  return onServer(serverUrl, ref);
}

/**
 * What the sign-in keeps to draw its profile's picture. A farm preset keeps its reference, so it
 * loads from its own path for as long as it is kept: newer servers send `avatar_url` as a signed
 * link that expires. Anything else keeps the address the server sent, else the avatar itself.
 */
export function savedProfileAvatar(avatar?: string | null, avatarUrl?: string | null): string | undefined {
  const ref = avatar?.trim() ?? "";
  if (/^preset:/i.test(ref) && farmAvatarPath(ref.slice("preset:".length))) return ref;
  return avatarUrl ?? avatar ?? undefined;
}

/** An address the server sent, which is usually a path on it. */
export function onServer(serverUrl: string, value: string) {
  if (/^(https?:|data:image\/)/i.test(value)) return value;
  return `${serverUrl.replace(/\/+$/, "")}/${value.replace(/^\/+/, "")}`;
}

/** What shows where there is no picture: an emoji avatar, else the name's first letter. */
export function profileAvatarText(avatar: string | null | undefined, name: string): string {
  const ref = avatar?.trim() ?? "";
  return ref && !isImageRef(ref) ? ref : (Array.from(name.trim())[0] ?? "?").toUpperCase();
}

/**
 * The catalog as the picker shows it, in the server's order. An entry with no label, an ID that
 * isn't a farm avatar's, or a repeat is left out, and so is a category left empty.
 */
export function pickerCategories(raw: unknown): AvatarCategory[] {
  const categories = (raw as { categories?: unknown } | null)?.categories;
  if (!Array.isArray(categories)) return [];
  const seen = new Set<string>();
  return categories.flatMap(category => {
    if (!category?.id || !category.label || !Array.isArray(category.presets)) return [];
    const presets: AvatarPreset[] = [];
    for (const preset of category.presets) {
      if (typeof preset?.id !== "string" || typeof preset.label !== "string" || !preset.label.trim()) continue;
      if (!farmAvatarPath(preset.id) || preset.url !== farmAvatarPath(preset.id) || seen.has(preset.id)) continue;
      seen.add(preset.id);
      presets.push({ id: preset.id, label: preset.label });
    }
    return presets.length ? [{ id: String(category.id), label: String(category.label), presets }] : [];
  });
}

const bundled = (id: string, label: string, names: string[]): AvatarCategory => ({
  id,
  label,
  presets: names.map(name => ({ id: `farm-${name.toLowerCase()}`, label: name }))
});

/** The first farm avatars, for a server that has them but whose catalog can't be read (Android's bundled list). */
export const BUNDLED_CATEGORIES: AvatarCategory[] = [
  bundled("animals", "Animals", ["Cow", "Hen", "Pig", "Sheep", "Horse", "Sheepdog", "Cat", "Duck", "Goat", "Donkey", "Rabbit", "Alpaca"]),
  bundled("farmers", "Farmers", ["Bea", "Otis", "June", "Kit", "Dev", "Rosa", "Max", "Malik", "Hana", "Samir", "Lou", "Amina", "Tala", "Luis", "Mei", "Arun"]),
  bundled("harvest", "Harvest", ["Corn", "Pumpkin", "Apple", "Carrot"]),
  bundled("buildings", "Buildings", ["Barn", "Silo", "Windmill", "Farmhouse"]),
  bundled("machines", "Machines", ["Tractor", "Harvester", "Pickup", "Loader"])
];

/** The category shown: the one opened, else the one holding the profile's avatar, else the first. */
export function shownCategory(categories: AvatarCategory[], browsedId: string | null, initialAvatar: string | null): AvatarCategory | undefined {
  return categories.find(category => category.id === browsedId)
    ?? categories.find(category => category.presets.some(preset => presetRef(preset.id) === initialAvatar))
    ?? categories[0];
}
