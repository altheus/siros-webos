import { afterEach, describe, expect, it, vi } from "vitest";
import { allowNativeHls, tvPlaysHls } from "./nativeHls";

const video = (answer: string) => ({ canPlayType: () => answer }) as unknown as HTMLMediaElement;

describe("tvPlaysHls", () => {
  afterEach(() => { vi.unstubAllGlobals(); allowNativeHls(true); });
  const onTv = () => vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0 (Web0S; Linux/SmartTV) Chrome/87.0.4280.88" });

  it("uses the TV's player on webOS when it plays HLS", () => {
    onTv();
    expect(tvPlaysHls(video("maybe"), false)).toBe(true);
  });
  it("keeps hls.js where the TV's player can't, for HLS subtitle renditions, and after a failure", () => {
    onTv();
    expect(tvPlaysHls(video(""), false)).toBe(false);
    expect(tvPlaysHls(video("maybe"), true)).toBe(false);
    allowNativeHls(false);
    expect(tvPlaysHls(video("maybe"), false)).toBe(false);
  });
  it("keeps hls.js off webOS", () => {
    vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0 (Macintosh) Chrome/140.0" });
    expect(tvPlaysHls(video("maybe"), false)).toBe(false);
  });
});
