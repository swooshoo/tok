import { useRef, useState, type CSSProperties, type PointerEvent } from "react";

import { api } from "../api/client";
import { useResource } from "../api/useResource";
import { ErrorState, Loading } from "../components/States";
import { useCrownNav } from "../nav";

// Module-level so useResource gets a stable reference.
const loadTournament = (signal: AbortSignal) => api.tournament(signal);

/**
 * Splits the name for the stacked display title: the first word, then the
 * rest ("Tournament" / "of Kings"). The name stays admin-editable.
 */
function titleLines(name: string): string[] {
  const trimmed = name.trim();
  const gap = trimmed.indexOf(" ");
  if (gap === -1) return [trimmed];
  return [trimmed.slice(0, gap), trimmed.slice(gap + 1)];
}

/**
 * Renders the start as one display line:
 * "SATURDAY JANUARY 9 2027 @ 9:00 AM PST".
 *
 * A bare `YYYY-MM-DD` is a calendar date with no timezone, so it is built as a
 * local date (`new Date('2027-01-09')` would parse as UTC midnight and show
 * the previous day west of UTC) and gets no time. A full timestamp is a real
 * instant, shown in the viewer's own timezone. English to match the page.
 */
function formatStart(value: string): string {
  const trimmed = value.trim();

  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  const date = dateOnly
    ? new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]))
    : new Date(trimmed);
  if (Number.isNaN(date.getTime())) return value.toUpperCase();

  const part = (options: Intl.DateTimeFormatOptions) => {
    const parts = new Intl.DateTimeFormat("en-US", options).formatToParts(date);
    return (type: Intl.DateTimeFormatPartTypes) =>
      parts.find((p) => p.type === type)?.value ?? "";
  };

  const d = part({ weekday: "long", month: "long", day: "numeric", year: "numeric" });
  const day = `${d("weekday")} ${d("month")} ${d("day")} ${d("year")}`;
  if (dateOnly) return day.toUpperCase();

  const t = part({ hour: "numeric", minute: "2-digit", timeZoneName: "short" });
  return `${day} @ ${t("hour")}:${t("minute")} ${t("dayPeriod")} ${t("timeZoneName")}`.toUpperCase();
}

export function TournamentPage() {
  const { data, error, loading, reload } = useResource(loadTournament);
  const { revealed, reveal } = useCrownNav();

  if (loading) return <Loading what="the tournament" />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (!data) return null;

  // Details beyond the start time; unset ones are left out entirely.
  const facts = [
    { label: "Where", value: data.location },
    { label: "At stake", value: data.prize },
  ].filter((fact) => Boolean(fact.value));

  return (
    <div className="shell">
      <section className={`hero${revealed ? " is-crowned" : ""}`}>
        <h1 className="hero__title">
          {titleLines(data.name).map((line) => (
            <span key={line}>{line}</span>
          ))}
        </h1>

        <div className="hero__stage">
          <div className="hero__halo" aria-hidden />
          <CrownButton revealed={revealed} onReveal={reveal} />
          <div className="hero__pedestal" aria-hidden>
            <div className="hero__pedestal-top" />
            <div className="hero__pedestal-neck" />
            <div className="hero__pedestal-base" />
          </div>
        </div>

        <div className="hero__below">
          {revealed ? (
            <p className="hero__date">
              {data.startDate ? (
                <time dateTime={data.startDate}>{formatStart(data.startDate)}</time>
              ) : (
                "DATE TO BE ANNOUNCED"
              )}
            </p>
          ) : (
            <p className="hero__hint">
              <span className="hero__hint-mark" aria-hidden />
              <span>
                <span className="hero__hint-pointer">Click</span>
                <span className="hero__hint-touch">Tap</span> your crown
              </span>
            </p>
          )}
        </div>
      </section>

      {facts.length > 0 && (
        <dl className="facts">
          {facts.map((fact) => (
            <div className="fact" key={fact.label}>
              <dt className="fact__label">{fact.label}</dt>
              <dd className="fact__value">{fact.value}</dd>
            </div>
          ))}
        </dl>
      )}

      {data.about.length > 0 && (
        <section className="section" id="about">
          <header className="section__head">
            <p className="eyebrow">Information</p>
            <h2 className="section__title">About the tournament</h2>
          </header>
          <div className="prose">
            {data.about.map((paragraph, index) => (
              // Paragraph order is the identity here — there is no id to use.
              <p key={index}>{paragraph}</p>
            ))}
          </div>
        </section>
      )}

      {data.rules.length > 0 && (
        <section className="section" id="rules">
          <header className="section__head">
            <p className="eyebrow">The fine print</p>
            <h2 className="section__title">Rules</h2>
          </header>
          <ol className="rules">
            {data.rules.map((rule, index) => (
              <li key={index}>{rule}</li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}

const CONFETTI_COLORS = ["#fff4bd", "#f2d793", "#d9b45a", "#e3bf50", "#9a7c2e", "#ffffff"];
const CONFETTI_PIECES = 46;
const CONFETTI_MS = 1700;

interface ConfettiBurst {
  id: number;
  pieces: CSSProperties[];
}

/** One burst: pieces fly up and out from the crown, then fall away. */
function makeBurst(id: number): ConfettiBurst {
  const pieces = Array.from({ length: CONFETTI_PIECES }, () => {
    // Upward fan, from 20° to 160° above the horizontal.
    const angle = ((-20 - Math.random() * 140) * Math.PI) / 180;
    const speed = 150 + Math.random() * 170;
    const x1 = Math.cos(angle) * speed;
    const y1 = Math.sin(angle) * speed;
    const round = Math.random() < 0.3;
    const width = round ? 7 : 5 + Math.random() * 5;
    return {
      "--x1": `${x1}px`,
      "--y1": `${y1}px`,
      "--x2": `${x1 * 1.4}px`,
      "--y2": `${y1 + 240 + Math.random() * 140}px`,
      "--spin": `${(Math.random() < 0.5 ? -1 : 1) * (360 + Math.random() * 720)}deg`,
      "--delay": `${Math.random() * 90}ms`,
      width: `${width}px`,
      height: `${round ? 7 : 10 + Math.random() * 6}px`,
      borderRadius: round ? "50%" : "2px",
      background: CONFETTI_COLORS[Math.floor(Math.random() * CONFETTI_COLORS.length)],
    } as CSSProperties;
  });
  return { id, pieces };
}

/**
 * The crown on the pedestal. Hovering makes it hop once. The first click
 * leaps and unlocks the page for good; every click after that hops and throws
 * confetti.
 *
 * The hop runs on its own element, inside the one that floats idly, so the two
 * animations never fight over one `transform` and nothing snaps on hover.
 */
function CrownButton({
  revealed,
  onReveal,
}: {
  revealed: boolean;
  onReveal: () => void;
}) {
  const [hop, setHop] = useState<"hop" | "leap" | null>(null);
  const [bursts, setBursts] = useState<ConfettiBurst[]>([]);
  // Mirrors `hop` synchronously, so re-hovering mid-hop does not restart it.
  const hopping = useRef(false);
  const nextBurst = useRef(0);

  const play = (kind: "hop" | "leap", restart = false) => {
    if (hopping.current && !restart) return;
    hopping.current = true;
    // Clearing first restarts the keyframes when a click lands mid-hop.
    setHop(null);
    requestAnimationFrame(() => setHop(kind));
  };

  const celebrate = () => {
    play("hop", true);
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const burst = makeBurst(nextBurst.current++);
    setBursts((current) => [...current, burst]);
    window.setTimeout(() => {
      setBursts((current) => current.filter((b) => b.id !== burst.id));
    }, CONFETTI_MS + 200);
  };

  const onPointerEnter = (event: PointerEvent) => {
    // Touch has no hover: a tap fires pointerenter then click, so only the
    // click's animation should play.
    if (event.pointerType === "mouse") play("hop");
  };

  return (
    <button
      type="button"
      className={`hero__crown${revealed ? " is-crowned" : ""}`}
      aria-label={revealed ? "Your crown" : "Click your crown to reveal the tournament"}
      onPointerEnter={onPointerEnter}
      onClick={() => {
        if (revealed) {
          celebrate();
        } else {
          onReveal();
          play("leap", true);
        }
      }}
    >
      <span
        className={`hero__crown-hop${hop ? ` is-${hop}` : ""}`}
        onAnimationEnd={(event) => {
          // Only the hop's own keyframes end the hop, not ones bubbling up.
          if (event.target !== event.currentTarget) return;
          hopping.current = false;
          setHop(null);
        }}
      >
        <CrownArt />
      </span>
      {/* Stays on the pedestal and shrinks while the crown is in the air. */}
      <span className="hero__crown-shadow" aria-hidden />
      {bursts.map((burst) => (
        <span key={burst.id} className="confetti" aria-hidden>
          {burst.pieces.map((style, index) => (
            <span key={index} className="confetti__piece" style={style} />
          ))}
        </span>
      ))}
    </button>
  );
}

function CrownArt() {
  return (
    <svg className="hero__crown-svg" viewBox="0 0 280 210" aria-hidden focusable={false}>
      <defs>
        <linearGradient id="crownGold" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff1ac" />
          <stop offset=".24" stopColor="#d8ad43" />
          <stop offset=".55" stopColor="#f5d875" />
          <stop offset=".78" stopColor="#9d7422" />
          <stop offset="1" stopColor="#e9c358" />
        </linearGradient>
        <linearGradient id="crownSide" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#b98c30" />
          <stop offset="1" stopColor="#705019" />
        </linearGradient>
      </defs>
      <path
        d="M48 150 34 63l53 38 53-78 53 78 53-38-14 87z"
        fill="url(#crownGold)"
        stroke="#f8df83"
        strokeWidth="3"
        strokeLinejoin="round"
      />
      <path d="M48 150h184v34H48z" fill="url(#crownSide)" stroke="#f1cf69" strokeWidth="3" />
      <path d="M63 150h154v14H63z" fill="#f5d979" opacity=".9" />
      <path
        d="M76 150c6-31 19-42 34-50M204 150c-6-31-19-42-34-50"
        fill="none"
        stroke="#fff3b1"
        strokeWidth="4"
        opacity=".65"
      />
      <circle cx="140" cy="23" r="9" fill="#fff4bd" stroke="#d6ae4b" strokeWidth="4" />
      <circle cx="34" cy="63" r="7" fill="#fff4bd" stroke="#d6ae4b" strokeWidth="4" />
      <circle cx="246" cy="63" r="7" fill="#fff4bd" stroke="#d6ae4b" strokeWidth="4" />
      <circle cx="140" cy="126" r="19" fill="#251a09" stroke="#f6dc80" strokeWidth="5" />
      <path d="M140 114l5 10 11 2-8 8 2 11-10-5-10 5 2-11-8-8 11-2z" fill="#e3bf50" />
    </svg>
  );
}
