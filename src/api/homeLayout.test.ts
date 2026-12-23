import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RowOverride } from "../core/homeSections";
import type { Session } from "../types";
import { apiError } from "./errors";

/** A server's Home rows and the profile's overrides, answering as Silo does. */
const server = {
  admin: [] as string[],
  overrides: [] as RowOverride[],
  routes: true,
  scoped: true,
  puts: [] as Array<{ overrides: RowOverride[]; listed_ids?: string[] }>,
  paths: [] as string[],
  afterPut: undefined as undefined | (() => void),
  rows() {
    const rows = this.admin.map((id, index) => {
      const own = this.overrides.find(entry => entry.section_id === id);
      return { id, title: id, hidden: Boolean(own?.hidden), is_custom: false, customized: Boolean(own), position: own?.position ?? index };
    });
    return rows.sort((a, b) => a.position - b.position);
  }
};
vi.mock("./silo", () => ({
  requestV2: async (_session: Session, path: string, init?: RequestInit) => {
    server.paths.push(`${init?.method ?? "GET"} ${path}`);
    if (!server.routes) throw apiError(path, 404);
    if (path.startsWith("/profile/sections/flags")) return { scoped_override_replace: server.scoped };
    if (path.startsWith("/profile/sections/settings")) return { items: server.rows() };
    if (init?.method !== "PUT") return { items: server.overrides.map(entry => ({ ...entry, created_at: "2026-01-01T00:00:00Z", updated_at: null })) };
    const body = JSON.parse(String(init.body));
    server.puts.push(body);
    const listed = new Set<string>(body.listed_ids ?? server.overrides.map(entry => entry.section_id));
    server.overrides = [...server.overrides.filter(entry => !listed.has(entry.section_id!)), ...body.overrides];
    server.afterPut?.();
  }
}));

const { loadHomeLayout, saveHomeLayout } = await import("./homeLayout");
let count = 0;
let session: Session;
const localKey = () => `silo-webos-home-sections.${session.serverUrl}.p1`;
const ids = (rows: { id: string }[]) => rows.map(row => row.id);

beforeEach(() => {
  session = { serverUrl: `https://silo${count += 1}.example.com`, userId: "u", profileId: "p1" } as Session;
  Object.assign(server, { admin: ["a", "b", "c"], overrides: [], routes: true, scoped: true, puts: [], paths: [], afterPut: undefined });
});
afterEach(() => localStorage.clear());

describe("Home rows are the profile's, kept on the server (#324)", () => {
  it("saves a move as positions and a hide without one, naming only the rows changed", async () => {
    let layout = (await loadHomeLayout(session))!;
    const moved = await saveHomeLayout(session, layout, { order: ["b", "a", "c"], hidden: {} });
    expect(moved.outcome).toBe("saved");
    expect(ids(server.rows())).toEqual(["b", "a", "c"]);
    layout = { ...layout, rows: moved.rows };
    await saveHomeLayout(session, layout, { hidden: { c: true } });
    expect(server.puts[1].listed_ids).toEqual(["c"]);
    expect(server.puts[1].overrides).toMatchObject([{ section_id: "c", hidden: true, position: 2 }]);
    expect(server.puts[1].overrides[0]).not.toHaveProperty("created_at");
  });

  it("doesn't pin a row's position when it is only hidden", async () => {
    const layout = (await loadHomeLayout(session))!;
    await saveHomeLayout(session, layout, { hidden: { b: true } });
    expect(server.puts[0].overrides[0]).not.toHaveProperty("position");
  });

  it("sends the other overrides back to a server that replaces the whole page", async () => {
    server.scoped = false;
    server.overrides = [{ id: "1", section_id: "a", title: "Mine", hidden: false }];
    const layout = (await loadHomeLayout(session))!;
    await saveHomeLayout(session, layout, { hidden: { b: true } });
    expect(server.puts[0].listed_ids).toBeUndefined();
    expect(server.puts[0].overrides).toMatchObject([{ id: "1", title: "Mine" }, { section_id: "b", hidden: true }]);
  });

  it("doesn't overwrite an order changed on another device since", async () => {
    const layout = (await loadHomeLayout(session))!;
    server.overrides = [{ id: "1", section_id: "c", position: 0 }, { id: "2", section_id: "a", position: 1 }, { id: "3", section_id: "b", position: 2 }];
    const result = await saveHomeLayout(session, layout, { order: ["b", "a", "c"], hidden: {} });
    expect(result.outcome).toBe("changed-elsewhere");
    expect(ids(result.rows)).toEqual(["c", "a", "b"]);
    expect(server.puts).toHaveLength(0);
  });

  it("counts a save whose answer was lost, and reports one that failed", async () => {
    const layout = (await loadHomeLayout(session))!;
    server.afterPut = () => { throw new Error("network"); };
    expect((await saveHomeLayout(session, layout, { hidden: { a: true } })).outcome).toBe("saved");
    server.afterPut = () => { server.overrides = []; throw new Error("network"); };
    await expect(saveHomeLayout(session, { ...layout, rows: (await loadHomeLayout(session))!.rows }, { hidden: { b: true } })).rejects.toThrow("network");
  });
});

describe("a library's Recommended rows (#396)", () => {
  it("reads and saves that library's page, and leaves the TV's old Home layout alone", async () => {
    const local = JSON.stringify({ order: ["c", "b", "a"], hidden: [] });
    localStorage.setItem(localKey(), local);
    const layout = (await loadHomeLayout(session, 7))!;
    await saveHomeLayout(session, layout, { hidden: { b: true } }, 7);
    expect(server.paths.filter(path => !path.includes("flags")).every(path => path.endsWith("?scope=library&library_id=7"))).toBe(true);
    expect(server.paths.some(path => path.startsWith("PUT"))).toBe(true);
    expect(localStorage.getItem(localKey())).toBe(local);
  });

  it("doesn't take a missing library for a server that can't keep layouts", async () => {
    server.routes = false;
    await expect(loadHomeLayout(session, 7)).rejects.toMatchObject({ status: 404 });
    server.routes = true;
    expect(await loadHomeLayout(session)).not.toBeNull();
  });
});

describe("the layout a TV kept before", () => {
  it("moves to the server once, leaving rows it never ranked in place", async () => {
    server.admin = ["a", "new", "b", "c"];
    localStorage.setItem(localKey(), JSON.stringify({ order: ["c", "b", "a"], hidden: ["b", "gone"] }));
    const layout = (await loadHomeLayout(session))!;
    expect(ids(layout.rows)).toEqual(["c", "new", "b", "a"]);
    expect(layout.rows.filter(row => row.hidden).map(row => row.id)).toEqual(["b"]);
    expect(localStorage.getItem(localKey())).toBeNull();
    await loadHomeLayout(session);
    expect(server.puts).toHaveLength(1);
  });

  it("gives way to a layout the profile already has on the server", async () => {
    server.overrides = [{ id: "1", section_id: "c", hidden: true }];
    localStorage.setItem(localKey(), JSON.stringify({ order: ["c", "b", "a"], hidden: [] }));
    expect(ids((await loadHomeLayout(session))!.rows)).toEqual(["a", "b", "c"]);
    expect(server.puts).toHaveLength(0);
    expect(localStorage.getItem(localKey())).toBeNull();
  });

  it("stays on the TV when the server can't keep it, or the save fails", async () => {
    const local = JSON.stringify({ order: ["c", "b", "a"], hidden: [] });
    localStorage.setItem(localKey(), local);
    server.afterPut = () => { server.overrides = []; throw new Error("network"); };
    await expect(loadHomeLayout(session)).rejects.toThrow("network");
    expect(localStorage.getItem(localKey())).toBe(local);
    server.routes = false;
    expect(await loadHomeLayout(session)).toBeNull();
    expect(localStorage.getItem(localKey())).toBe(local);
  });
});
