import { describe, expect, it } from "vitest";
import { secondarySubtitleChoices } from "./subtitleSidecar";
import type { SubtitleInventory } from "../api/playback";

const track = (track_id: string, extra: Partial<SubtitleInventory> = {}): SubtitleInventory => ({
  track_id, combined_index: 0, source: "external", forced: false, default: false, hearing_impaired: false,
  delivery: "sidecar", url: `/api/v2/subtitles/${track_id}.vtt`, codec: "subrip", ...extra
});

describe("secondarySubtitleChoices (#302)", () => {
  const plan = (inventory: SubtitleInventory[], main?: string) => ({
    subtitle: { mode: "sidecar", inventory },
    selected_tracks: main ? { subtitle: { id: main } } : {}
  });

  it("offers text sidecars other than the main track", () => {
    const choices = secondarySubtitleChoices(plan([track("en"), track("fr"), track("de", { codec: "webvtt" })], "en"));
    expect(choices.map(choice => choice.track_id)).toEqual(["fr", "de"]);
  });

  it("leaves out image and ASS tracks, tracks without a sidecar URL and unplayable ones", () => {
    const choices = secondarySubtitleChoices(plan([
      track("pgs", { codec: "hdmv_pgs_subtitle" }),
      track("ass", { codec: "ass" }),
      track("embedded", { delivery: "embedded", url: undefined }),
      track("blank", { url: "  " }),
      track("broken", { unplayable: true }),
      track("ok")
    ]));
    expect(choices.map(choice => choice.track_id)).toEqual(["ok"]);
  });
});
