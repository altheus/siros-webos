/**
 * HLS through the TV's own player (#352). On webOS the `<video>` element plays an HLS playlist
 * itself, through the same media pipeline as direct play. Measured on webOS 22 (50UQ9000PSD), a
 * DTS film that Silo remuxes with its audio converted started in 4.4 to 5.0 s that way, against
 * 5.1 to 11.8 s through hls.js, which also froze the page for seconds while the TV got ready and
 * then started a little past the position asked for (`docs/PERFORMANCE.md`).
 *
 * hls.js stays as the fallback: a stream the TV's player fails on is started again through it
 * (`allowNativeHls(false)`, until the player next opens), and so is a plan whose subtitles are an
 * HLS rendition, which hls.js selects. The TV's player can't send headers: Silo's HLS URLs carry
 * their own signed token, in the path and on every segment line.
 */
let nativeHlsAllowed = true;

export function allowNativeHls(allowed: boolean) { nativeHlsAllowed = allowed; }

/** Whether to hand this HLS stream to the TV's own player rather than hls.js. */
export function tvPlaysHls(video: HTMLMediaElement, hasHlsSubtitleRendition: boolean): boolean {
  if (!nativeHlsAllowed || hasHlsSubtitleRendition) return false;
  if (!/Web0S|webOS/i.test(navigator.userAgent)) return false;
  return video.canPlayType("application/vnd.apple.mpegurl") !== "";
}
