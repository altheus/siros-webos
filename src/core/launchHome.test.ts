import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HomeRail, Session } from "../types";

const getHomeRails = vi.fn<(session: Session) => Promise<HomeRail[]>>();
vi.mock("../api/silo", () => ({ getHomeRails: (session: Session) => getHomeRails(session) }));
const { loadHomeRails, startLaunchHome } = await import("./launchHome");

const session = (profileId?: string) => ({ serverUrl: "https://silo.example.com", accessToken: "a", userId: "u", username: "", profileId }) as Session;
const rows = (id: string): HomeRail[] => [{ id, title: id, items: [] }];

describe("launchHome (#424)", () => {
  beforeEach(() => { vi.useFakeTimers(); getHomeRails.mockReset(); });
  afterEach(() => { vi.useRealTimers(); });

  it("gives the launch's load to the first screen that asks, once", async () => {
    getHomeRails.mockResolvedValueOnce(rows("launch")).mockResolvedValueOnce(rows("later"));
    startLaunchHome(session("p"));
    expect(await loadHomeRails({ ...session("p") })).toEqual(rows("launch"));
    expect(getHomeRails).toHaveBeenCalledTimes(1);
    expect(await loadHomeRails(session("p"))).toEqual(rows("later"));
  });

  it("does not give one profile's rows to another", async () => {
    getHomeRails.mockResolvedValueOnce(rows("p")).mockResolvedValueOnce(rows("q"));
    startLaunchHome(session("p"));
    expect(await loadHomeRails(session("q"))).toEqual(rows("q"));
  });

  it("asks again when the launch's load failed, or is old", async () => {
    getHomeRails.mockRejectedValueOnce(new Error("no network")).mockResolvedValueOnce(rows("retry"));
    startLaunchHome(session("p"));
    expect(await loadHomeRails(session("p"))).toEqual(rows("retry"));

    getHomeRails.mockResolvedValueOnce(rows("old")).mockResolvedValueOnce(rows("new"));
    startLaunchHome(session("p"));
    vi.advanceTimersByTime(60_000);
    expect(await loadHomeRails(session("p"))).toEqual(rows("new"));
  });

  it("does nothing without a profile", () => {
    startLaunchHome(session());
    expect(getHomeRails).not.toHaveBeenCalled();
  });
});
