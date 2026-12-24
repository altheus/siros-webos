import { useEffect, useReducer, useRef, useState } from "react";
import { resolveCardPlay } from "../api/cardPlay";
import { errorText } from "../api/errors";
import { getPickPage } from "../api/pickForUs";
import { prewarmPlayback } from "../api/playback";
import { backdropUrl, getCatalogItem, mediaLogoUrl } from "../api/silo";
import { HeroFacts } from "../components/HeroFacts";
import { TvBackdrop, type TvBackdropHandle } from "../components/HomeHero";
import { PlayIcon } from "../components/icons";
import { LoadError } from "../components/LoadError";
import { LoadingState } from "../components/LoadingState";
import { TvButton } from "../components/TvButton";
import { advisoryAgeShown, advisoryBadge } from "../core/advisoryAge";
import { checkSpeedBeforePlay } from "../core/bandwidthProbe";
import { titleFacts } from "../core/heroMetadata";
import { childFacts, childsApp } from "../core/childProfile";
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

type TitlePlay = NonNullable<Awaited<ReturnType<typeof resolveCardPlay>>>;

type Props = {
  session: Session;
  /** Plays what the title's own Play would (`resolveCardPlay`). */
  onPlay: (start: TitlePlay) => void;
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
  /** The read that failed, and what Try Again does. Kept while that runs, so its button keeps focus. */
  const [failed, setFailed] = useState<{ cause: unknown; work: () => Promise<void> } | null>(null);
  const [notice, setNotice] = useState("");
  const [starting, setStarting] = useState(false);
  /** The titles Play would resume, as its own page would say. */
  const [resumes, setResumes] = useState<ReadonlySet<string>>(() => new Set());
  /** Previous reached the first title with focus on it: it stays, dimmed, until focus moves on. */
  const [previousHeld, setPreviousHeld] = useState(false);
  const [failedLogo, setFailedLogo] = useState("");
  const backdrop = useRef<TvBackdropHandle>(null);
  const shell = useRef<HTMLElement>(null);
  /** The artwork of this title and the ones either side, loading ahead; held so the browser keeps it. */
  const ahead = useRef<{ url: string; image: HTMLImageElement }[]>([]);
  const fetchedAhead = useRef(new Set<string>());
  const prepared = useRef<{ id: string; start: Promise<TitlePlay | null> } | null>(null);
  /** Goes up with every answer, title and Back, so a read for an earlier one changes nothing. */
  const run = useRef(0);

  const current = visit.step === "title" ? visit.current : undefined;
  const item = current?.item;
  const view = failed ? "error" : visit.step !== "title" ? (loading ? "loading" : visit.step) : item ? "title" : loading ? "loading" : "none";

  async function attempt(work: () => Promise<void>, again = false) {
    const token = ++run.current;
    if (!again) setFailed(null);
    setLoading(true);
    try {
      await work();
      if (token === run.current) setFailed(null);
    } catch (cause) {
      if (token !== run.current) return;
      setFailed({ cause, work });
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
    visit.putAway();
    visit.button = "play";
    visit.step = "title";
    await nextTitle();
  }

  async function nextTitle() {
    const token = run.current;
    visit.refreshIfStale();
    if (!visit.after) await visit.fill(1);
    if (token !== run.current) return;
    if (visit.take()) freshen();
    else visit.putAway();
    // Quietly: a read ahead that fails is tried again when its title is wanted.
    void visit.fill(AHEAD).then(loadAhead).catch(() => undefined);
    loadAhead();
  }

  /** A title read long ago is read again, because its artwork address has run out. */
  function freshen() {
    if (!visit.currentIsStale || !visit.current) return;
    getCatalogItem(session, visit.current.item.Id)
      .then(fresh => { visit.updateShown(fresh); redraw(); })
      .catch(() => undefined);
  }

  function loadAhead() {
    const titles = [visit.before?.item, visit.current?.item, visit.after?.item].filter((title): title is SiloItem => title != null);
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

  /** The title before, at once, even while another one is being found. */
  function previousOne() {
    if (starting || !visit.previous()) return;
    run.current += 1;
    visit.button = "previous";
    setLoading(false);
    setNotice("");
    setPreviousHeld(!visit.before);
    freshen();
    loadAhead();
    redraw();
  }

  function goBack() {
    // Something was under way: Back calls it off first, and stays on the question or title it started from.
    const calledOff = starting || visit.step === "length" && (loading || failed != null);
    run.current += 1;
    setLoading(false);
    setFailed(null);
    setNotice("");
    setStarting(false);
    if (calledOff) return;
    if (visit.step === "length") {
      endPickVisit();
      onLeave();
      return;
    }
    visit.step = visit.step === "title" && visit.moods.length ? "mood" : "length";
    visit.putAway();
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
  useEffect(() => {
    prewarmPlayback(session);
    checkSpeedBeforePlay(session);
    visit.refreshIfStale();
    if (visit.step === "title" && !visit.current) {
      void attempt(nextTitle);
    } else if (visit.step === "title" && visit.current) {
      freshen();
      loadAhead();
      void visit.fill(AHEAD).then(loadAhead).catch(() => undefined);
    } else {
      void visit.start().then(() => visit.fill(21, { length: "any" })).catch(() => undefined);
    }
    return () => { run.current += 1; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visit]);

  // The picture. The next title's is usually loaded already and crossfades; while one isn't, the
  // old picture leaves at once rather than staying behind another title's name.
  const pictured = useRef("");
  const picture = item && view === "title" ? backdropUrl(session, item) : "";
  useEffect(() => {
    const layer = backdrop.current;
    if (!layer) return;
    if (picture && pictured.current !== item?.Id && !fetchedAhead.current.has(picture)) layer.hide();
    pictured.current = item?.Id ?? "";
    layer.show(picture);
  }, [picture]);

  function prepare(title: SiloItem) {
    if (prepared.current?.id !== title.Id) {
      const start = resolveCardPlay(session, title);
      prepared.current = { id: title.Id, start };
      start.catch(() => { if (prepared.current?.start === start) prepared.current = null; });
    }
    return prepared.current!.start;
  }

  useEffect(() => {
    if (!item) return;
    const lookUp = () => { prepare(item).then(start => setResumes(known => {
      const next = new Set(known);
      if (start?.startPosition) next.add(item.Id); else next.delete(item.Id);
      return next;
    })).catch(() => undefined); };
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
      // The app was left meanwhile: nothing may start playing behind it.
      if (document.hidden) { setStarting(false); return; }
      if (start) { onPlay(start); return; }
      setNotice("There's nothing to play for this one yet.");
    } catch (cause) {
      if (token !== run.current) return;
      setNotice(errorText(cause, "Couldn't start this one."));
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

  // A title gone back to keeps the answers it was suggested for.
  const answers = current?.answers ?? visit.answers;
  const lengthLabel = answers.length === "any" ? "" : PICK_LENGTHS.find(length => length.id === answers.length)?.label ?? "";
  // On a child's profile, the certificate and the length only (#450).
  const facts = item ? childsApp(session) ? childFacts(item) : titleFacts(item, undefined, true) : null;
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
      {failed ? (
        <div className="pick-message">
          <LoadError title="Couldn't find you anything" cause={failed.cause} busy={loading} placesFocus onRetry={() => void attempt(failed.work, true)}>
            <TvButton className="secondary" onClick={goBack}>Go Back</TvButton>
          </LoadError>
        </div>
      ) : null}
      {view === "none" ? (
        <NothingLeft shownSome={visit.shownAny()} narrowed={!!(visit.answers.mood || lengthLabel)} onChange={() => { visit.step = "length"; redraw(); }} onPrevious={visit.before ? previousOne : undefined} onLeave={() => { endPickVisit(); onLeave(); }} />
      ) : null}
      {view === "title" && item ? (
        <>
          <div className="pick-title">
            <div className="pick-copy" key={item.Id}>
              <p className="pick-why">{[answers.mood ?? "", lengthLabel, reason].filter(Boolean).join(" · ")}</p>
              {logo && failedLogo !== logo
                ? <h1 className="pick-heading"><img className="details-logo pick-logo" src={logo} alt={item.Name} onError={() => setFailedLogo(logo)} /></h1>
                : <h1 className="pick-heading">{item.Name}</h1>}
              {facts ? <HeroFacts chips={chips} facts={facts} /> : null}
              {item.Overview ? <p className="pick-overview">{item.Overview}</p> : null}
            </div>
            <div className="pick-actions" data-nav-row="true">
              <TvButton data-pick-entry={entry("play")} aria-label={`${resumes.has(item.Id) ? "Resume" : "Play"} ${item.Name}`} aria-disabled={starting} onClick={() => void play(item)}><PlayIcon /><span>{starting ? "Starting…" : resumes.has(item.Id) ? "Resume" : "Play"}</span></TvButton>
              <TvButton className="secondary" data-pick-entry={entry("next")} aria-disabled={loading} onClick={anotherOne}>{loading ? "Finding another…" : "Another one"}</TvButton>
              <TvButton className="secondary" data-pick-entry={entry("more")} aria-label={`More about ${item.Name}`} onClick={() => open(item)}>More about it</TvButton>
              {visit.before || previousHeld ? (
                <TvButton className="secondary" data-pick-entry={entry("previous")} aria-disabled={!visit.before} onClick={previousOne} onBlur={() => setPreviousHeld(false)}>Previous</TvButton>
              ) : null}
            </div>
            <p className="pick-notice" role="status">{notice}</p>
          </div>
          {/* Focus stays on Another one while titles change, so a screen reader is told the new one here. */}
          <p className="pick-spoken" aria-live="polite">{[item.Name, ...(facts?.facts ?? [])].join(", ")}</p>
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

function NothingLeft({ shownSome, narrowed, onChange, onPrevious, onLeave }: { shownSome: boolean; narrowed: boolean; onChange: () => void; onPrevious?: () => void; onLeave: () => void }) {
  return (
    <div className="pick-message">
      <h1>{shownSome ? "That's everything for now" : narrowed ? "Nothing fits those answers" : "Nothing to suggest yet"}</h1>
      <p>{shownSome
        ? narrowed ? "You've been through the suggestions that fit. Other answers may bring up more." : "You've been through the suggestions for this profile."
        : narrowed ? "Try a different length or mood." : "Suggestions appear as your library grows and this profile watches more."}</p>
      <div className="pick-actions">
        {narrowed ? <TvButton onClick={onChange}>Change Answers</TvButton> : null}
        <TvButton className={narrowed ? "secondary" : ""} onClick={onLeave}>Done</TvButton>
        {onPrevious ? <TvButton className="secondary" onClick={onPrevious}>Previous</TvButton> : null}
      </div>
    </div>
  );
}
