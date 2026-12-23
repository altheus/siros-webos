import { useEffect, useMemo, useState } from "react";
import { getFavorites, getWatchlist, imageUrl } from "../api/silo";
import { MediaCard } from "../components/MediaCard";
import { SortDropdown } from "../components/SortDropdown";
import { forgetPlace, rememberedPlace, rememberPlace, type CardPlace } from "../core/returnPlace";
import { useGridEntryFocus } from "../navigation/entryFocus";
import type { OpenItem, Session, SiloItem } from "../types";
import { LoadingState } from "../components/LoadingState";
import { LoadError } from "../components/LoadError";

type PersonalSort = "added" | "title" | "movies" | "series";
type PersonalFilter = "all" | "movies" | "series" | "episodes" | "unwatched" | "in-progress" | "watched";

/** Where Back returns to: the card, and the sort and filter it was found under. */
type PersonalPlace = CardPlace & { sort: PersonalSort; filter: PersonalFilter };

function matchesFilter(item: SiloItem, filter: PersonalFilter) {
  const progress = item.UserData?.PlayedPercentage ?? 0;
  const inProgress = progress > 0 && progress < 100;
  if (filter === "movies") return item.Type === "Movie";
  if (filter === "series") return item.Type === "Series";
  if (filter === "episodes") return item.Type === "Episode";
  if (filter === "unwatched") return item.UserData?.Played !== true && !inProgress;
  if (filter === "in-progress") return inProgress;
  if (filter === "watched") return item.UserData?.Played === true || progress >= 100;
  return true;
}

export function PersonalScreen({
  session,
  kind,
  onOpen
}: {
  session: Session;
  kind: "favorites" | "watchlist";
  onOpen: OpenItem;
}) {
  const [returned] = useState(() => rememberedPlace<PersonalPlace>(session, kind));
  const [items, setItems] = useState<SiloItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  const [sort, setSort] = useState<PersonalSort>(returned?.sort ?? "added");
  const [filter, setFilter] = useState<PersonalFilter>(returned?.filter ?? "all");
  const [openDropdown, setOpenDropdown] = useState<"sort" | "filter" | null>(null);
  const title = kind === "favorites" ? "Favorites" : "Watchlist";
  const sortedItems = useMemo(() => {
    if (sort === "added") return items;
    return [...items].sort((left, right) => {
      if (sort === "title") return left.Name.localeCompare(right.Name);
      const preferred = sort === "movies" ? "Movie" : "Series";
      const leftRank = left.Type === preferred ? 0 : 1;
      const rightRank = right.Type === preferred ? 0 : 1;
      return leftRank - rightRank || left.Name.localeCompare(right.Name);
    });
  }, [items, sort]);
  const filteredItems = useMemo(
    () => sortedItems.filter(item => matchesFilter(item, filter)),
    [sortedItems, filter]
  );

  useEffect(() => {
    let alive = true;
    setLoading(true);
    (kind === "favorites" ? getFavorites(session) : getWatchlist(session))
      .then((next) => { if (alive) { setItems(next); setError(null); } })
      .catch((err) => { if (alive) setError(err); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [session, kind, attempt]);

  const cardIds = useMemo(() => filteredItems.map(item => item.Id), [filteredItems]);
  useGridEntryFocus(loading || Boolean(error), cardIds, returned, () => forgetPlace(kind));

  return (
    <main className="content-screen personal-screen">
      <div className="screen-title">
        <div className="eyebrow">Your Silo</div>
        <h1>{title}</h1>
      </div>
      <div className="browse-toolbar personal-toolbar" aria-label={`${title} controls`}>
        <SortDropdown
          id="personal-sort"
          label="Sort"
          value={sort}
          options={[
            { value: "added", label: "Date Added" },
            { value: "title", label: "Title A–Z" },
            { value: "movies", label: "Movies First" },
            { value: "series", label: "Series First" }
          ]}
          open={openDropdown === "sort"}
          onToggle={() => setOpenDropdown(current => current === "sort" ? null : "sort")}
          onSelect={value => { setSort(value); setOpenDropdown(null); }}
        />
        <SortDropdown
          id="personal-filter"
          label="Filter"
          value={filter}
          options={[
            { value: "all", label: "All items" },
            { value: "movies", label: "Movies" },
            { value: "series", label: "Series" },
            { value: "episodes", label: "Episodes" },
            { value: "unwatched", label: "Unwatched" },
            { value: "in-progress", label: "In progress" },
            { value: "watched", label: "Watched" }
          ]}
          open={openDropdown === "filter"}
          onToggle={() => setOpenDropdown(current => current === "filter" ? null : "filter")}
          onSelect={value => { setFilter(value); setOpenDropdown(null); }}
        />
      </div>
      {error ? (
        <LoadError title={`Couldn't load your ${title.toLowerCase()}`} cause={error} busy={loading} placesFocus onRetry={() => setAttempt(value => value + 1)} />
      ) : loading ? <LoadingState label="Loading" /> : items.length ? (
        <div className="library-grid">
          {filteredItems.map((item, index) => (
            <MediaCard key={item.Id} session={session} item={item} image={imageUrl(session, item)} onOpen={options => { rememberPlace<PersonalPlace>(session, kind, { id: item.Id, index, sort, filter }); onOpen(item, options); }} />
          ))}
        </div>
      ) : (
        <div className="empty-state">
          <span className="empty-state-mark" aria-hidden="true">{kind === "favorites" ? "♡" : "▢"}</span>
          <h2>No {title.toLowerCase()} yet</h2>
          <p>Save titles from their details page and they’ll be ready for you here.</p>
        </div>
      )}
      {!loading && !error && items.length > 0 && !filteredItems.length ? (
        <div className="empty-state compact-empty-state">
          <h2>No matching titles</h2>
          <p>Try a different filter to see more of your {title.toLowerCase()}.</p>
        </div>
      ) : null}
    </main>
  );
}
