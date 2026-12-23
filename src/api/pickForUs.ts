import type { PickPage } from "../core/pickForUs";
import type { Session } from "../types";
import { artworkWidthParams, catalogCard, requestV2 } from "./silo";
import { errorStatus } from "./watchParty";

const PATH = "/recommendations/watch-tonight/cards";
/** The server's largest page. */
const PAGE_SIZE = 20;

type CardPage = { items?: Record<string, unknown>[]; has_more?: boolean; paging_limited?: boolean; is_cold?: boolean };

/**
 * A page of Silo's Watch Tonight suggestions (`mode=discover`): titles near the profile's taste,
 * without the ones it has watched, rated, favorited or given up on. There is no cursor: the next
 * page is the same request with the titles already received in `exclude`. `genre` must be one of
 * the server's own names (PICK_GENRES), or it answers 422.
 */
export async function getPickPage(session: Session, query: { genre?: string; exclude: string[] }): Promise<PickPage> {
  const params = new URLSearchParams({ mode: "discover", limit: String(PAGE_SIZE) });
  if (query.genre) params.append("genres", query.genre);
  for (const id of query.exclude) params.append("exclude_ids", id);
  // The picture fills the screen; the title art is asked for at Home's size.
  for (const [name, value] of await artworkWidthParams(session, [["backdrop", 1920], ["logo", 880]])) params.append(name, value);
  const page = await requestV2<CardPage>(session, `${PATH}?${params}`);
  return {
    items: (page.items ?? []).map(catalogCard).filter(item => item.Id),
    // `paging_limited`: more are left, but the exclusion list has no room to ask for them.
    more: page.has_more === true && page.paging_limited !== true,
    // `is_cold`: a general list, not one made for this profile.
    personal: page.is_cold === false
  };
}

/**
 * Whether the server has these suggestions. The contract gives no capability flag for them, so
 * this asks for one: a server without the route refuses it. A failure that says nothing about the
 * route (no answer, a server error) is thrown, to be asked again.
 */
export async function hasPicks(session: Session): Promise<boolean> {
  try {
    await requestV2<CardPage>(session, `${PATH}?mode=discover&limit=1`);
    return true;
  } catch (error) {
    const status = errorStatus(error);
    if (status != null && status >= 400 && status < 500 && status !== 401 && status !== 408 && status !== 429) return false;
    throw error;
  }
}
