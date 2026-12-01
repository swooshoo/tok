import { Link } from "react-router-dom";

import { api } from "../api/client";
import { useResource } from "../api/useResource";
import { ArrowRight, Crown } from "../components/icons";
import { ErrorState, Loading } from "../components/States";
import type { TournamentStatus } from "../types";

// Module-level so useResource gets a stable reference.
const loadTournament = (signal: AbortSignal) => api.tournament(signal);

const STATUS_TEXT: Record<TournamentStatus, string> = {
  upcoming: "Upcoming",
  live: "Live now",
  complete: "Complete",
};

const STATUS_CLASS: Record<TournamentStatus, string> = {
  upcoming: "pill pill--accent",
  live: "pill pill--live",
  complete: "pill pill--done",
};

/**
 * Renders the start as a date, plus a time when one is given.
 *
 * A bare `YYYY-MM-DD` is a calendar date with no timezone, so it is built as a
 * local date — `new Date('2027-01-09')` would be parsed as UTC midnight and
 * render as the previous day west of UTC. A full timestamp is a real instant
 * and is shown in the viewer's own timezone.
 */
function formatStart(value: string): string {
  const trimmed = value.trim();

  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (dateOnly) {
    const local = new Date(
      Number(dateOnly[1]),
      Number(dateOnly[2]) - 1,
      Number(dateOnly[3]),
    );
    return local.toLocaleDateString(undefined, {
      weekday: "long",
      month: "long",
      day: "numeric",
      year: "numeric",
    });
  }

  const instant = new Date(trimmed);
  if (Number.isNaN(instant.getTime())) return value;
  return instant.toLocaleString(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });
}

export function TournamentPage() {
  const { data, error, loading, reload } = useResource(loadTournament);

  if (loading) return <Loading what="the tournament" />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (!data) return null;

  return (
    <div className="shell">
      <section className="hero">
        <Crown size={44} className="hero__crown" />
        <h1 className="hero__title">{data.name}</h1>
        <div className="hero__rule">
          <Crown size={15} />
        </div>
        <p className="hero__tagline">{data.tagline}</p>
        <div className="hero__meta">
          <span className={STATUS_CLASS[data.status]}>
            <span className="pill__dot" />
            {STATUS_TEXT[data.status]}
          </span>
          <span className="pill">{data.season}</span>
          <span className="pill">{data.format}</span>
        </div>
      </section>

      <dl className="facts">
        {[
          {
            label: "Starts",
            value: data.startDate && formatStart(data.startDate),
          },
          { label: "Format", value: data.format },
          { label: "Where", value: data.location },
          { label: "At stake", value: data.prize },
        ]
          // Unset details are left out rather than shown as empty boxes.
          .filter((fact) => Boolean(fact.value))
          .map((fact) => (
            <div className="fact" key={fact.label}>
              <dt className="fact__label">{fact.label}</dt>
              <dd className="fact__value">{fact.value}</dd>
            </div>
          ))}
      </dl>

      <section className="section">
        <header className="section__head">
          <p className="eyebrow">Jump in</p>
          <h2 className="section__title">Where to go</h2>
        </header>
        <div className="links">
          {data.links.map((link) => (
            <LinkCard key={`${link.label}-${link.url}`} {...link} />
          ))}
        </div>
      </section>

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

function LinkCard({
  label,
  url,
  description,
}: {
  label: string;
  url: string;
  description: string;
}) {
  const body = (
    <>
      <span className="link-card__title">
        {label}
        <ArrowRight className="link-card__arrow" />
      </span>
      <span className="link-card__desc">{description}</span>
    </>
  );

  // Internal routes go through the router; anything else is a real link out.
  const isInternal = url.startsWith("/") && !url.startsWith("//");
  if (isInternal) {
    return (
      <Link to={url} className="link-card">
        {body}
      </Link>
    );
  }

  return (
    <a
      href={url}
      className="link-card"
      target="_blank"
      rel="noreferrer noopener"
    >
      {body}
    </a>
  );
}
