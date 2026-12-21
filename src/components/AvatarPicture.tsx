import { useState } from "react";

/** A profile's picture, or `text` (its emoji or initial) when it has none or it won't load. Key it by `url`. */
export function AvatarPicture({ url, text }: { url: string; text: string }) {
  const [failed, setFailed] = useState(false);
  return url && !failed ? <img src={url} alt="" onError={() => setFailed(true)} /> : <>{text}</>;
}
