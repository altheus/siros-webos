import { afterEach, describe, expect, it, vi } from "vitest";
import { audioDelaySupported, setAudioDelay } from "./audioDelay";

describe("audioDelaySupported", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it("is off on webOS, where Web Audio gets none of a video's sound (#358)", () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (Web0S; Linux/SmartTV) Chrome/87.0.4280.88 Safari/537.36 WebAppManager");
    vi.stubGlobal("AudioContext", class {});
    expect(audioDelaySupported()).toBe(false);
  });

  it("is on in a browser with Web Audio", () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (Macintosh) Chrome/120.0 Safari/537.36");
    vi.stubGlobal("AudioContext", class {});
    expect(audioDelaySupported()).toBe(true);
  });

  it("builds no audio graph on webOS", () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (webOS; Linux/SmartTV) Chrome/79.0 Safari/537.36");
    const made = vi.fn();
    vi.stubGlobal("AudioContext", class { constructor() { made(); } });
    setAudioDelay(document.createElement("video"), 500);
    expect(made).not.toHaveBeenCalled();
  });
});
