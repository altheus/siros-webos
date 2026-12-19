import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Session } from "../types";

// core/secureStore stand-in: secrets in a map, with the encrypted write able to fail.
const store = vi.hoisted(() => ({
  secrets: new Map<string, Record<string, string | undefined>>(),
  available: true,
  sealed: true
}));
vi.mock("./secureStore", () => ({
  secureStorageAvailable: () => store.available,
  storedSecurely: () => store.available && store.sealed,
  subscribeStorageHealth: () => () => undefined,
  secretsFor: (key: string) => store.secrets.get(key),
  setSecrets: (key: string, value: Record<string, string | undefined>) => { store.secrets.set(key, { ...value }); },
  clearSecrets: (key: string) => { store.secrets.delete(key); },
  secretsSettled: async () => store.available && store.sealed
}));

const { migrateSignIns, serverRegistry } = await import("./serverRegistry");

const URL_A = "https://silo.test";
const REGISTRY = "silo-webos-servers-v1";
const stored = () => JSON.parse(localStorage.getItem(REGISTRY) ?? "[]");
const session = (userId: string, refreshToken: string, extra: Partial<Session> = {}): Session =>
  ({ serverUrl: URL_A, accessToken: `access-${userId}`, refreshToken, userId, username: `name-${userId}`, ...extra });

/** A server as builds before #181 saved it: one session, tokens under the server URL. */
function savePreAccounts({ plainTokens = false } = {}) {
  const old = { serverUrl: URL_A, accessToken: "", userId: "u1", username: "sam", profileId: "p1", ...(plainTokens ? { refreshToken: "plain-refresh" } : {}) };
  localStorage.setItem(REGISTRY, JSON.stringify([{ id: "srv-1", name: "silo.test", url: URL_A, lastUsedAt: 1, session: old }]));
  localStorage.setItem("silo-webos-active-server-v1", "srv-1");
  if (!plainTokens) store.secrets.set(URL_A, { refreshToken: "old-refresh", profileToken: "pin" });
}

beforeEach(() => {
  localStorage.clear();
  store.secrets.clear();
  store.available = true;
  store.sealed = true;
});

describe("sign-ins saved before accounts (#181)", () => {
  it("read as one account, the same one on every read", () => {
    savePreAccounts();
    const first = serverRegistry.active()!;
    expect(first.accounts).toHaveLength(1);
    expect(first.session).toMatchObject({ userId: "u1", refreshToken: "old-refresh", profileToken: "pin", profileId: "p1" });
    expect(serverRegistry.active()!.accounts[0].id).toBe(first.accounts[0].id);
  });

  it("move to the account's key, and the old key goes once the new one is stored", async () => {
    savePreAccounts();
    await migrateSignIns();
    const entry = stored()[0];
    expect(entry.session).toBeUndefined();
    expect(entry.accounts).toHaveLength(1);
    expect(entry.activeAccountId).toBe(entry.accounts[0].id);
    expect(entry.accounts[0].session.refreshToken).toBeUndefined();
    expect(store.secrets.get(`${URL_A}#${entry.accounts[0].id}`)).toMatchObject({ refreshToken: "old-refresh", profileToken: "pin" });
    expect(store.secrets.has(URL_A)).toBe(false);
    expect(serverRegistry.active()!.session).toMatchObject({ refreshToken: "old-refresh", profileToken: "pin" });
  });

  it("keep the old key when the encrypted write fails", async () => {
    savePreAccounts();
    store.sealed = false;
    await migrateSignIns();
    expect(store.secrets.get(URL_A)).toMatchObject({ refreshToken: "old-refresh" });
    // Plain storage holds the tokens meanwhile, as before #181.
    expect(stored()[0].accounts[0].session.refreshToken).toBe("old-refresh");
    expect(serverRegistry.active()!.session?.refreshToken).toBe("old-refresh");
  });

  it("prefer plain tokens to an older sealed copy, after an encrypted write failed", async () => {
    savePreAccounts({ plainTokens: true });
    store.secrets.set(URL_A, { refreshToken: "stale-sealed" });
    expect(serverRegistry.active()!.session?.refreshToken).toBe("plain-refresh");
    await migrateSignIns();
    const account = stored()[0].accounts[0];
    expect(store.secrets.get(`${URL_A}#${account.id}`)?.refreshToken).toBe("plain-refresh");
  });

  it("move plain tokens into secure storage", async () => {
    savePreAccounts({ plainTokens: true });
    await migrateSignIns();
    const account = stored()[0].accounts[0];
    expect(account.session.refreshToken).toBeUndefined();
    expect(store.secrets.get(`${URL_A}#${account.id}`)?.refreshToken).toBe("plain-refresh");
  });

  it("stay plain, in the new shape, without secure storage", async () => {
    store.available = false;
    savePreAccounts({ plainTokens: true });
    await migrateSignIns();
    expect(stored()[0].accounts[0].session.refreshToken).toBe("plain-refresh");
    expect(serverRegistry.active()!.session?.refreshToken).toBe("plain-refresh");
  });

  it("are left alone once moved", async () => {
    serverRegistry.saveSession(session("u1", "r1"));
    const before = localStorage.getItem(REGISTRY);
    await migrateSignIns();
    expect(localStorage.getItem(REGISTRY)).toBe(before);
  });
});

describe("accounts on one server", () => {
  it("signing in again as the same user refreshes that account", () => {
    serverRegistry.saveSession(session("u1", "r1"));
    serverRegistry.saveSession(session("u1", "r2"));
    const entry = serverRegistry.active()!;
    expect(entry.accounts).toHaveLength(1);
    expect(entry.session?.refreshToken).toBe("r2");
  });

  it("a profile choice keeps the account's name; a new sign-in updates it", () => {
    serverRegistry.saveSession(session("u1", "r1", { username: "sam" }), { fromSignIn: true });
    serverRegistry.saveSession(session("u1", "r1", { username: "Kids" }));
    expect(serverRegistry.active()!.accounts[0].username).toBe("sam");
    serverRegistry.saveSession(session("u1", "r2", { username: "samuel" }), { fromSignIn: true });
    expect(serverRegistry.active()!.accounts[0].username).toBe("samuel");
  });

  it("another user is a second account, and becomes the active one", () => {
    serverRegistry.saveSession(session("u1", "r1"));
    serverRegistry.saveSession(session("u2", "r2"));
    const entry = serverRegistry.active()!;
    expect(entry.accounts.map(account => account.userId)).toEqual(["u1", "u2"]);
    expect(entry.session?.userId).toBe("u2");
    expect(serverRegistry.sessionFor(URL_A, "u1")?.refreshToken).toBe("r1");
    expect(serverRegistry.all()).toHaveLength(1);
  });

  it("a token refresh saves to its own account without switching to it", () => {
    serverRegistry.saveSession(session("u1", "r1"));
    serverRegistry.saveSession(session("u2", "r2"));
    serverRegistry.saveSession(session("u1", "r1b"), { activate: false });
    expect(serverRegistry.active()!.session?.userId).toBe("u2");
    expect(serverRegistry.sessionFor(URL_A, "u1")?.refreshToken).toBe("r1b");
    // A refresh for a user no longer saved adds nothing.
    serverRegistry.saveSession(session("u3", "r3"), { activate: false });
    expect(serverRegistry.active()!.accounts).toHaveLength(2);
  });

  it("a refused sign-in keeps its account, and leaves the others signed in", () => {
    serverRegistry.saveSession(session("u1", "r1"));
    serverRegistry.saveSession(session("u2", "r2"));
    serverRegistry.clearSession(URL_A, "u1");
    const entry = serverRegistry.active()!;
    expect(entry.accounts.map(account => [account.userId, Boolean(account.session)])).toEqual([["u1", false], ["u2", true]]);
    expect(entry.session?.userId).toBe("u2");
  });

  it("signing out removes the account and its tokens, and keeps the server", () => {
    serverRegistry.saveSession(session("u1", "r1"));
    serverRegistry.saveSession(session("u2", "r2"));
    const removed = serverRegistry.active()!.accounts[1];
    serverRegistry.removeAccount(URL_A, "u2");
    const entry = serverRegistry.active()!;
    expect(entry.accounts.map(account => account.userId)).toEqual(["u1"]);
    expect(entry.session).toBeUndefined();
    expect(store.secrets.has(`${URL_A}#${removed.id}`)).toBe(false);
    serverRegistry.activateAccount(entry.id, entry.accounts[0].id);
    expect(serverRegistry.active()!.session?.userId).toBe("u1");
  });

  it("removing the server forgets every account, including a pre-#181 key", () => {
    savePreAccounts();
    serverRegistry.saveSession(session("u2", "r2"));
    const entry = serverRegistry.active()!;
    serverRegistry.remove(entry.id);
    expect(serverRegistry.all()).toEqual([]);
    expect(serverRegistry.active()).toBeNull();
    expect(store.secrets.size).toBe(0);
  });
});
