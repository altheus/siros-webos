import { useEffect, useReducer, useRef, useState } from "react";
import { getPickPage } from "../api/pickForUs";
import { prewarmPlayback } from "../api/playback";
import { backdropUrl, getCatalogItem, mediaLogoUrl } from "../api/silo";
import { titlePlay, type TitlePlay } from "../api/titlePlay";
import { HeroFacts } from "../components/HeroFacts";
import { TvBackdrop, type TvBackdropHandle } from "../components/HomeHero";
import { PlayIcon } from "../components/icons";
import { LoadingState } from "../components/LoadingState";
import { TvButton } from "../components/TvButton";
import { advisoryAgeShown, advisoryBadge } from "../core/advisoryAge";
import { checkSpeedBeforePlay } from "../core/bandwidthProbe";
import { titleFacts } from "../core/heroMetadata";
import { homeRailsKey } from "../core/homeRailsCache";
import { endPickVisit, PICK_LENGTHS, pickVisit, type PickButton, type PickLength } from "../core/pickForUs";
import { subscribePlaybackSettled } from "../core/watchState";
import type { Session, SiloItem } from "../types";

const BACK_KEYS = ["Escape", "Backspace", "Back", "GoBack", "BrowserBack"];
const isBack = (event: KeyboardEvent) => BACK_KEYS.includes(event.key) || event.keyCode === 461 || event.keyCode === 10009;

/** Titles kept in hand behind the one on screen, so the next is there at once. */
const AHEAD = 4;
/** What Play would start is looked up once a title has stayed this long, not for each one passed over. */
const PREPARE_MS = 600;

type Props = {
  session: Session;
  /** Plays what the title's own Play would (`titlePlay`). */
  onPlay: (title: SiloItem, start: TitlePlay) => void;
  onOpen: (title: SiloItem) => void;
  onLeave: () => void;
};

/**
 * Pick Something for Us (#448): how long, what mood, then one title at a time, full screen, from
 * the server's Watch Tonight suggestions. Nothing plays by itself. Back steps through the
 * questions and then leaves; Back from a title's page or the player returns to the same title.
 */
export function PickForUsScreen({ session, onPlay, onOpen, onLeave }: Props) {
  const [visit] = useState(() => pickVisit(homeRailsKey(session), query => getPickPage(session, query)));
  const [, redraw] = useReducer((count: number) => count + 1, 0);
  const [loading, setLoading] = useState(false);
  /** What Try Again does after a read that failed. */
  const [retry, setRetry] = useState<(() => void) | null>(null);
  const [notice, setNotice] = useState("");
  const [starting, setStarting] = useState(false);
  /** The title Play would resume, as its own page would say. */
  const [resumes, setResumes] = useState("");
  const [failedLogo, setFailedLogo] = useState("");
  const backdrop = useRef<TvBackdropHandle>(null);
  const shell = useRef<HTMLElement>(null);
  /** This title's artwork and the next one's, loading ahead; held so the browser keeps it. */
  const ahead = useRef<{ url: string; image: HTMLImageElement }[]>([]);
  const fetchedAhead = useRef(new Set<string>());
  const prepared = useRef<{ id: string; start: Promise<TitlePlay | null> } | null>(null);
  /** Goes up with every answer, title and Back, so a read for an earlier one changes nothing. */
  const run = useRef(0);

  const current = visit.step === "title" ? visit.current : undefined;
  const item = current?.item;
  const view = retry ? "error" : visit.step !== "title" ? (loading ? "loading" : visit.step) : item ? "title" : loading ? "loading" : "none";

  async function attempt(work: () => Promise<void>) {
    const token = ++run.current;
    setRetry(null);
    setLoading(true);
    try {
      await work();
    } catch (error) {
      if (token !== run.current) return;
      console.warn("[Hopper] pick for us", error);
      setRetry(() => () => void attempt(work));
    }
    if (token === run.current) setLoading(false);
  }

  function chooseLength(length: PickLength) {
    visit.answers = { ...visit.answers, length };
    void attempt(async () => {
      const token = run.current;
      visit.refreshIfStale();
      await visit.start();
      if (token !== run.current) return;
      visit.moods = visit.moodsFor(length);
      // No genres to offer (or no title of that length in hand yet): straight on to a title.
      if (visit.moods.length) { visit.step = "mood"; return; }
      await firstTitle(undefined);
    });
  }

  async function firstTitle(mood: string | undefined) {
    visit.answers = { ...visit.answers, mood };
    visit.current = undefined;
    visit.button = "play";
    visit.step = "title";
    await nextTitle();
  }

  async function nextTitle() {
    const token = run.current;
    visit.refreshIfStale();
    if (!visit.peek()) await visit.fill(1);
    if (token !== run.current) return;
    if (!visit.take()) visit.current = undefined;
    // Quietly: a read ahead that fails is tried again when its title is wanted.
    void visit.fill(AHEAD).then(loadAhead).catch(() => undefined);
    loadAhead();
  }

  function loadAhead() {
    const titles = [visit.current?.item, visit.peek()?.item].filter((title): title is SiloItem => title != null);
    ahead.current = titles.flatMap(title => [backdropUrl(session, title), mediaLogoUrl(session, title)]).filter(Boolean).map(url => {
      const kept = ahead.current.find(entry => entry.url === url);
      if (kept) return kept;
      const image = new Image();
      image.onload = () => { fetchedAhead.current.add(url); };
      image.src = url;
      return { url, image };
    });
  }

  function anotherOne() {
    if (loading || starting) return;
    visit.button = "next";
    setNotice("");
    void attempt(nextTitle);
  }

  function goBack() {
    // Something was under way: Back calls it off first, and stays on the question or title it started from.
    const calledOff = starting || visit.step === "length" && (loading || retry != null);
    run.current += 1;
    setLoading(false);
    setRetry(null);
    setNotice("");
    setStarting(false);
    if (calledOff) return;
    if (visit.step === "length") {
      endPickVisit();
      onLeave();
      return;
    }
    visit.step = visit.step === "title" && visit.moods.length ? "mood" : "length";
    visit.current = undefined;
    redraw();
  }

  const goBackRef = useRef(goBack);
  goBackRef.current = goBack;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // The connection-lost dialog and the allow-a-phone question take their own Back.
      if (!isBack(event) || document.querySelector('[data-modal="true"]')) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!event.repeat) goBackRef.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  // Entry: titles start loading behind the first question, and the ones for the moods after them.
  // Coming back to a title after a long time reads it again, because its artwork address has run out.
  useEffect(() => {
    prewarmPlayback(session);
    checkSpeedBeforePlay(session);
    const stale = visit.refreshIfStale();
    if (visit.step === "title" && !visit.current) {
      void attempt(nextTitle);
    } else if (visit.step === "title" && visit.current) {
      if (stale) {
        getCatalogItem(session, visit.current.item.Id)
          .then(fresh => { visit.updateCurrent(fresh); redraw(); })
          .catch(() => undefined);
      }
      void visit.fill(AHEAD).then(loadAhead).catch(() => undefined);
    } else {
      void visit.start().then(() => visit.fill(21, { length: "any" })).catch(() => undefined);
    }
    return () => { run.current += 1; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visit]);

  // The picture. The next title's is usually loaded already and crossfades; while one isn't, the
  // old picture leaves at once rather than staying behind another title's name.
  const picture = item && view === "title" ? backdropUrl(session, item) : "";
  useEffect(() => {
    const layer = backdrop.current;
    if (!layer) return;
    if (picture && !fetchedAhead.current.has(picture)) layer.hide();
    layer.show(picture);
  }, [picture]);

  function prepare(title: SiloItem) {
    if (prepared.current?.id !== title.Id) {
      const start = titlePlay(session, title);
      prepared.current = { id: title.Id, start };
      start.catch(() => { if (prepared.current?.start === start) prepared.current = null; });
    }
    return prepared.current!.start;
  }

  useEffect(() => {
    if (!item) return;
    const lookUp = () => { prepare(item).then(start => setResumes(start && start.position > 0 ? item.Id : "")).catch(() => undefined); };
    const timer = window.setTimeout(lookUp, PREPARE_MS);
    // Back from the player: its stop has landed, so the resume point is read again.
    const unsubscribe = subscribePlaybackSettled(ids => {
      if (!ids.includes(item.Id)) return;
      prepared.current = null;
      lookUp();
    });
    return () => { window.clearTimeout(timer); unsubscribe(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item?.Id]);

  async function play(title: SiloItem) {
    if (starting || loading) return;
    visit.button = "play";
    const token = ++run.current;
    setNotice("");
    setStarting(true);
    try {
      const start = await prepare(title);
      if (token !== run.current) return;
      if (start) { onPlay(title, start); return; }
      setNotice("There are no episodes to play yet.");
    } catch (error) {
      if (token !== run.current) return;
      console.warn("[Hopper] pick for us: play", error);
      setNotice("Couldn't start this one. Try again.");
    }
    setStarting(false);
  }

  function open(title: SiloItem) {
    visit.button = "more";
    onOpen(title);
  }

  // Each new view takes focus: a question on the last answer, a title on the button used last.
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      (shell.current?.querySelector<HTMLElement>("[data-pick-entry]") ?? shell.current?.querySelector<HTMLElement>("[data-tv-focusable='true']"))?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [view]);

  const lengthLabel = visit.answers.length === "any" ? "" : PICK_LENGTHS.find(length => length.id === visit.answers.length)?.label ?? "";
  const reason = current?.personal ? `Close to what ${session.username || "this profile"} likes` : "";
  const entry = (button: PickButton) => visit.button === button ? "" : undefined;
  const logo = item ? mediaLogoUrl(session, item) : "";
  const chips = item ? [item.ContentRating?.trim() ?? "", (advisoryAgeShown() && advisoryBadge(item.AdvisoryAge, item.AdvisorySource)) || ""].filter(Boolean) : [];

  return (
    <main className="pick-screen" data-view={view} ref={shell}>
      <TvBackdrop ref={backdrop} />
      {view === "loading" ? <LoadingState label="Finding something" /> : null}
      {view === "length" ? (
        <Question
          title="How long have you got?"
          hint="Any length includes series. The others are movies only."
          options={PICK_LENGTHS.map(length => ({ key: length.id, label: length.label }))}
          selected={visit.answers.length}
          onChoose={key => chooseLength(key as PickLength)}
        />
      ) : null}
      {view === "mood" ? (
        <Question
          title="What are you in the mood for?"
          options={[{ key: "", label: "Anything" }, ...visit.moods.map(mood => ({ key: mood, label: mood }))]}
          selected={visit.answers.mood && visit.moods.includes(visit.answers.mood) ? visit.answers.mood : ""}
          onChoose={key => void attempt(() => firstTitle(key || undefined))}
        />
      ) : null}
      {view === "error" ? (
        <div className="pick-message" role="alert">
          <h1>Couldn't find you anything</h1>
          <p>The server had a problem. Try again in a moment.</p>
          <div className="pick-actions">
            <TvButton onClick={() => retry?.()}>Try Again</TvButton>
            <TvButton className="secondary" onClick={goBack}>Go Back</TvButton>
          </div>
        </div>
      ) : null}
      {view === "none" ? (
        <NothingLeft shownSome={visit.shownAny()} narrowed={!!(visit.answers.mood || lengthLabel)} onChange={() => { visit.step = "length"; redraw(); }} onLeave={() => { endPickVisit(); onLeave(); }} />
      ) : null}
      {view === "title" && item ? (
        <>
          <div className="pick-title">
            <div className="pick-copy" key={item.Id}>
              <p className="pick-why">{[visit.answers.mood ?? "", lengthLabel, reason].filter(Boolean).join(" · ")}</p>
              {logo && failedLogo !== logo
                ? <h1 className="pick-heading"><img className="details-logo pick-logo" src={logo} alt={item.Name} onError={() => setFailedLogo(logo)} /></h1>
                : <h1 className="pick-heading">{item.Name}</h1>}
              <HeroFacts chips={chips} facts={titleFacts(item)} />
              {item.Overview ? <p className="pick-overview">{item.Overview}</p> : null}
            </div>
            <div className="pick-actions" data-nav-row="true">
              <TvButton data-pick-entry={entry("play")} aria-label={`${resumes === item.Id ? "Resume" : "Play"} ${item.Name}`} aria-disabled={starting} onClick={() => void play(item)}><PlayIcon /><span>{starting ? "Starting…" : resumes === item.Id ? "Resume" : "Play"}</span></TvButton>
              <TvButton className="secondary" data-pick-entry={entry("next")} aria-disabled={loading} onClick={anotherOne}>{loading ? "Finding another…" : "Another one"}</TvButton>
              <TvButton className="secondary" data-pick-entry={entry("more")} aria-label={`More about ${item.Name}`} onClick={() => open(item)}>More about it</TvButton>
            </div>
            <p className="pick-notice" role="status">{notice}</p>
          </div>
          {/* Focus stays on Another one while titles change, so a screen reader is told the new one here. */}
          <p className="pick-spoken" aria-live="polite">{[item.Name, ...titleFacts(item).facts].join(", ")}</p>
        </>
      ) : null}
    </main>
  );
}

function Question({ title, hint, options, selected, onChoose }: {
  title: string;
  hint?: string;
  options: { key: string; label: string }[];
  selected: string;
  onChoose: (key: string) => void;
}) {
  return (
    <section className="pick-question" aria-label={title}>
      <p className="pick-why">Pick something for us</p>
      <h1>{title}</h1>
      <div className="pick-options">
        {options.map(option => (
          <TvButton key={option.key} className="secondary" data-pick-entry={option.key === selected ? "" : undefined} aria-label={option.key === selected ? `${title} ${option.label}` : option.label} onClick={() => onChoose(option.key)}>
            {option.label}
          </TvButton>
        ))}
      </div>
      {hint ? <p className="pick-hint">{hint}</p> : null}
    </section>
  );
}

function NothingLeft({ shownSome, narrowed, onChange, onLeave }: { shownSome: boolean; narrowed: boolean; onChange: () => void; onLeave: () => void }) {
  return (
    <div className="pick-message">
      <h1>{shownSome ? "That's everything for now" : narrowed ? "Nothing fits those answers" : "Nothing to suggest yet"}</h1>
      <p>{shownSome
        ? narrowed ? "You've been through the suggestions that fit. Other answers may bring up more." : "You've been through the suggestions for this profile."
        : narrowed ? "Try a different length or mood." : "Suggestions appear as your library grows and this profile watches more."}</p>
      <div className="pick-actions">
        {narrowed ? <TvButton onClick={onChange}>Change Answers</TvButton> : null}
        <TvButton className={narrowed ? "secondary" : ""} onClick={onLeave}>Done</TvButton>
      </div>
    </div>
  );
}
