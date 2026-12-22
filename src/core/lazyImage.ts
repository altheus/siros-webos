/**
 * For images with loading="lazy" (#363). Chrome 87 (webOS 22) never lets go of a lazy image that is
 * taken off the page before it loads, and such an image keeps the page it was on: each visit to a
 * series kept the whole Home screen and series page in memory. Give this to the image as its `ref`;
 * once the image has left the page unloaded, it drops the request, and the TV can free it.
 */
export function releaseWhenRemoved(image: HTMLImageElement | null): (() => void) | undefined {
  if (!image) return undefined;
  // Later, because React also runs this while the image stays on the page (a new ref, StrictMode).
  return () => { window.setTimeout(() => { if (!image.isConnected && !image.complete) image.removeAttribute("src"); }); };
}
