import type {
  ConferenceConfig,
  ConferencePage,
  PageBlock,
  PageButton,
  PageRun,
  PageSection,
} from "@elochair/schema";
import { isOutsideLink, localizeWithLang } from "@elochair/schema/pure";
import { type ReactNode, useId, useState } from "react";
import { Link } from "react-router";
import { type ConferenceDetail, type PublicPage, pageImageAddress } from "./api";
import {
  clockName,
  daysUntil,
  deadlineText,
  formatCoordinates,
  formatDate,
  formatDateRange,
  formatDateTime,
  isShortTheme,
  statedWhen,
  viewerTimeZone,
} from "./format";
import { startAddress, two } from "./formats";
import { FormatsView } from "./formatsView";
import { type Lang, type MessageKey, translate, useT } from "./i18n";
import { headlineParts } from "./invitation";
import { deadlineKey, modalityKey, roleKey } from "./labels";
import { type DatedLine, keyDates, numbered } from "./pageParts";
import {
  Echo,
  Eyebrow,
  Localized,
  LocalizedEcho,
  PageHeading,
  Pair,
  partnerLang,
  SectionHeading,
  Sheet,
  WrittenSectionHeading,
} from "./ui";

/*
 * A conference's own page (spec 06): its published sections, drawn by the app's own
 * components. Everything a chair wrote arrives as data and is put on the page as text: there
 * is no HTML to insert, no style to apply and no address to load a picture from. A link is an
 * https address or "mailto:" (the server took nothing else), and a picture is one the
 * conference added, read from the app's own route by its id.
 *
 * What the settings say is never typed on the page: the title, the theme, the days, the place,
 * the deadlines, the formats and the contact address are read from the configuration here.
 *
 * `preview` is the same page as the editor shows it (the draft, before it is published).
 */

type Texts = Record<string, string>;
type Ctx = {
  detail: ConferenceDetail;
  pictures: PublicPage["pictures"];
  moveTo: (id: string) => void;
};

/** The conference's own page: the hero on the band, the page's menu, then the sections. */
export function OwnPage({
  detail,
  page,
  pictures,
  moveTo,
  title,
}: {
  detail: ConferenceDetail;
  page: ConferencePage;
  pictures: PublicPage["pictures"];
  moveTo: (id: string) => void;
  /** What the browser's tab is called, where it is not the page itself (the preview). */
  title?: string;
}) {
  const ctx: Ctx = { detail, pictures, moveTo };
  const [first, ...rest] = page.sections;
  const hero = first?.kind === "hero" ? first : null;
  const body = hero ? rest : page.sections;
  const numbers = numbered(body);
  return (
    <article className="conference own-page">
      <PageHero
        ctx={ctx}
        hero={hero}
        title={title}
        menu={<PageMenu sections={page.sections} config={detail.config} />}
      />
      <Sheet wide>
        {body.map((section, i) => (
          <SectionView key={section.anchor} ctx={ctx} section={section} number={numbers[i]} />
        ))}
      </Sheet>
    </article>
  );
}

/** A text of the page in the reader's language, or the conference's main one, marked as such. */
function Written({ text, fallback }: { text: Texts; fallback: string }) {
  return <Localized text={text} fallback={fallback} />;
}

/** A short text with its echo under it: a button's words, a line of a card. */
function WrittenPair({ text, fallback }: { text: Texts; fallback: string }) {
  return (
    <span className="pair">
      <span className="pair-text">
        <Written text={text} fallback={fallback} />
      </span>
      <LocalizedEcho text={text} below />
    </span>
  );
}

/**
 * The page's menu: the sections the chairs named for it, as links to them. A row on a wide
 * screen; on a phone one button that opens the list.
 */
function PageMenu({ sections, config }: { sections: PageSection[]; config: ConferenceConfig }) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const id = useId();
  const named = sections.filter((s) => s.menu);
  if (named.length === 0) return null;
  return (
    <nav className="page-menu" aria-label={t("pageMenu")}>
      <button
        type="button"
        className="page-menu-toggle secondary"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((was) => !was)}
      >
        <span aria-hidden="true">☰</span> {t("pageMenu")}
      </button>
      <ul id={id} data-open={open}>
        {named.map((s) => (
          <li key={s.anchor}>
            <Link to={{ hash: `#${s.anchor}` }} onClick={() => setOpen(false)}>
              {s.menu && <Written text={s.menu} fallback={config.defaultLanguage} />}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/**
 * The top of the page, on the band. Everything in it but the buttons and one line is the
 * settings': which conference, where on Earth, its theme as the headline, its days, its place,
 * and when proposals are due, with the days left while the call is open.
 */
function PageHero({
  ctx,
  hero,
  menu,
  title: tab,
}: {
  ctx: Ctx;
  hero: Extract<PageSection, { kind: "hero" }> | null;
  menu: ReactNode;
  title?: string;
}) {
  const { lang, t } = useT();
  const { detail } = ctx;
  const c = detail.config;
  const fb = c.defaultLanguage;
  const partner = partnerLang(lang);
  const title = localizeWithLang(c.title, lang, fb).text;
  const theme = localizeWithLang(c.theme, lang, fb);
  const short = isShortTheme(theme.text);
  const { lead, rest } = headlineParts(theme.text);
  // For display only: the device clock never decides whether the call is open (spec 02 §1.3).
  const [now] = useState(() => Date.now());
  const days = daysUntil(c.deadlines.submissionsClose, now);
  const close = statedWhen(c.deadlines.submissionsClose, lang, c.timezone);
  return (
    <header className="hero page-hero" id={hero?.anchor}>
      {menu}
      <p className="hero-eyebrow">{t("heroEyebrow")}</p>
      <p className="hero-coords">
        <Written text={c.title} fallback={fb} />
        {c.coordinates && ` · ${formatCoordinates(c.coordinates)}`}
      </p>
      {/* The theme is the headline, as on the call; the conference is named in the line above
          it and in the document's title. */}
      <PageHeading
        title={tab ?? (theme.text === title ? title : `${title}: ${theme.text}`)}
        className={short ? "headline" : "headline long"}
      >
        <span lang={theme.lang.split("-")[0] === lang ? undefined : theme.lang}>
          {short ? (
            <>
              <span className="headline-lead">{lead}</span>
              {rest && " "}
              {rest && <span className="headline-rest">{rest}</span>}
            </>
          ) : (
            theme.text
          )}
        </span>
      </PageHeading>
      {c.theme[partner] && c.theme[partner] !== theme.text && (
        <p className="hero-echo">
          <LocalizedEcho text={c.theme} />
        </p>
      )}
      <div className="hero-facts">
        <div>
          <Eyebrow>
            {t("confFactDates")}
            <Echo text={translate(partner, "confFactDates")} lang={partner} />
          </Eyebrow>
          <p className="fact">{formatDateRange(c.dates.start, c.dates.end, lang)}</p>
          <p className="fact-sub">
            {hero?.note ? <Written text={hero.note} fallback={fb} /> : t(modalityKey(c.modality))}
          </p>
        </div>
        <div>
          <Eyebrow>
            {t("confFactVenue")}
            <Echo text={translate(partner, "confFactVenue")} lang={partner} />
          </Eyebrow>
          <p className="fact">{c.host}</p>
          <p className="fact-sub">
            <Written text={c.location} fallback={fb} />
          </p>
        </div>
        <div>
          <Eyebrow>{t(deadlineKey("submissionsClose"))}</Eyebrow>
          <p className="fact">{close.when}</p>
          <p className="fact-sub">{clockName(close, c.timezone, t)}</p>
          {detail.callState === "open" && (
            <p className="countdown">
              <span className="countdown-number">{days}</span>{" "}
              {new Intl.PluralRules(lang).select(days) === "one"
                ? t("confDaysOne")
                : t("confDaysOther")}
            </p>
          )}
        </div>
        {hero && hero.buttons.length > 0 && (
          <div className="actions">
            {hero.buttons.map((button, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: the buttons of a page have no ids, and their order is the page's
              <ButtonView key={i} ctx={ctx} button={button} />
            ))}
          </div>
        )}
      </div>
    </header>
  );
}

/**
 * A button of the page. One that starts a proposal leads to the right place for where the
 * call stands, which the server says: the Start page (with the format chosen, for a format's
 * button) while the call is open, and a plain line when it has yet to open or has closed.
 */
function ButtonView({ ctx, button }: { ctx: Ctx; button: PageButton }) {
  const { lang, t } = useT();
  const { detail } = ctx;
  const c = detail.config;
  const fb = c.defaultLanguage;
  const words = (k: MessageKey) =>
    button.label ? <WrittenPair text={button.label} fallback={fb} /> : <Pair k={k} />;
  if (button.to === "start" || button.to === "format") {
    if (detail.callState === "upcoming") {
      return (
        <p className="status-line">
          {t("confSubmitNotYet", {
            date: deadlineText(c.deadlines.submissionsOpen, lang, c.timezone, t),
          })}
        </p>
      );
    }
    if (detail.callState === "closed") {
      return (
        <p className="status-line">
          <Pair k="inviteWindowClosed" />
        </p>
      );
    }
    // A format the call no longer takes here chooses none: the Start page then asks.
    const format =
      button.to === "format" && c.submissionTypes.some((type) => type.key === button.format)
        ? button.format
        : null;
    return (
      <Link
        className="button"
        to={format ? startAddress(lang, detail.slug, format) : `/${lang}/c/${detail.slug}/submit`}
      >
        {words(format ? "formatStart" : "confSubmitCta")}
        <span aria-hidden="true">→</span>
      </Link>
    );
  }
  if (button.to === "section") {
    return (
      <Link className="button secondary" to={{ hash: `#${button.section}` }}>
        <WrittenPair text={button.label} fallback={fb} />
      </Link>
    );
  }
  return (
    <a className="button secondary" href={button.href} rel="noopener noreferrer">
      <WrittenPair text={button.label} fallback={fb} />
      <span aria-hidden="true">↗</span>
    </a>
  );
}

/** Words of one kind: plain, bold, italic, and a link or not. Text, never markup. */
function Run({ run }: { run: PageRun }) {
  let words: ReactNode = run.text;
  if (run.italic) words = <em>{words}</em>;
  if (run.bold) words = <strong>{words}</strong>;
  if (!run.href) return <>{words}</>;
  // A link that leaves the site says nothing of where its reader came from, and the page it
  // opens is given no way back into this one.
  return (
    <a href={run.href} rel={isOutsideLink(run.href) ? "noopener noreferrer" : undefined}>
      {words}
    </a>
  );
}

function Runs({ runs }: { runs: readonly PageRun[] }) {
  return (
    <>
      {runs.map((run, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: runs have no ids, and their order is the text's
        <Run key={i} run={run} />
      ))}
    </>
  );
}

/** What a reader is shown of a text written once per language, and in which language it is. */
function shown<T>(
  text: Record<string, T>,
  lang: string,
  fb: string,
): { value: T; lang: string } | null {
  const at = lang in text ? lang : fb in text ? fb : Object.keys(text)[0];
  return at === undefined ? null : { value: text[at] as T, lang: at };
}

/** A body of text: paragraphs and lists, in the reader's language or the main one. */
function Body({ body, fallback }: { body: Record<string, PageBlock[]>; fallback: string }) {
  const { lang } = useT();
  const text = shown(body, lang, fallback);
  if (!text) return null;
  return (
    <div className="prose" lang={text.lang === lang ? undefined : text.lang}>
      {text.value.map((block, i) => {
        if (block.type === "p") {
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: paragraphs have no ids, and their order is the text's
            <p key={i}>
              <Runs runs={block.runs} />
            </p>
          );
        }
        const List = block.type;
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: as above
          <List key={i}>
            {block.items.map((item, j) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: as above
              <li key={j}>
                <Runs runs={item} />
              </li>
            ))}
          </List>
        );
      })}
    </div>
  );
}

/** A section's heading: numbered and ruled, or the smaller one of a part of the section above. */
function Heading({
  section,
  number,
  fallback,
}: {
  section: { anchor: string; heading?: Texts; part?: true };
  number: string | undefined;
  fallback: string;
}) {
  if (!section.heading) return null;
  const id = `${section.anchor}_h`;
  if (section.part) {
    return (
      <h3 id={id} className="part-head">
        <Written text={section.heading} fallback={fallback} />
        <LocalizedEcho text={section.heading} />
      </h3>
    );
  }
  return (
    <WrittenSectionHeading id={id} text={section.heading} fallback={fallback} number={number} />
  );
}

/** A picture the conference added, from the app's own route, with the room it will take. */
function Picture({
  ctx,
  id,
  alt,
  small = false,
}: {
  ctx: Ctx;
  id: string;
  alt: string;
  small?: boolean;
}) {
  const size = ctx.pictures[id];
  return (
    <img
      src={pageImageAddress(ctx.detail.slug, id, small ? "small" : undefined)}
      alt={alt}
      width={size?.width}
      height={size?.height}
      loading="lazy"
      decoding="async"
    />
  );
}

/** "uninorte.edu.co": where a logo's link leads, as the page shows it under the logo. */
const hostOf = (href: string): string => {
  try {
    return new URL(href).hostname.replace(/^www\./, "");
  } catch {
    return href;
  }
};

function SectionView({
  ctx,
  section,
  number,
}: {
  ctx: Ctx;
  section: PageSection;
  number: string | undefined;
}) {
  const { lang, t } = useT();
  const c = ctx.detail.config;
  const fb = c.defaultLanguage;
  const headed = "heading" in section && section.heading ? `${section.anchor}_h` : undefined;
  // A section is where its anchor leads: it takes the focus when a link names it, though it
  // is no tab stop, and shows no focus ring (base.css).
  const frame = (children: ReactNode, className: string) => (
    <section id={section.anchor} tabIndex={-1} aria-labelledby={headed} className={className}>
      {children}
    </section>
  );
  switch (section.kind) {
    case "hero":
      // The top of the page is drawn on the band (PageHero); a page has one, first.
      return null;
    case "text":
      return frame(
        <>
          <Heading section={section} number={number} fallback={fb} />
          {section.label && (
            <Eyebrow>
              <Written text={section.label} fallback={fb} />
              <LocalizedEcho text={section.label} />
            </Eyebrow>
          )}
          <Body body={section.body} fallback={fb} />
        </>,
        "page-text",
      );
    case "list": {
      const List = section.numbered ? "ol" : "ul";
      const items = (
        <List className={section.numbered ? "page-list numbered" : "page-list"}>
          {section.items.map((item, i) => {
            const text = shown(item, lang, fb);
            return (
              // biome-ignore lint/suspicious/noArrayIndexKey: items have no ids, and their order is the list's
              <li key={i} lang={text && text.lang !== lang ? text.lang : undefined}>
                {section.numbered && (
                  <span className="page-list-number" aria-hidden="true">
                    {two(i + 1)}
                  </span>
                )}
                <span>{text && <Runs runs={text.value} />}</span>
              </li>
            );
          })}
        </List>
      );
      if (section.folded && section.heading) {
        return (
          <section id={section.anchor} tabIndex={-1} className="page-folded">
            <details>
              <summary>
                <Written text={section.heading} fallback={fb} />
                <LocalizedEcho text={section.heading} /> ({section.items.length})
              </summary>
              {items}
            </details>
          </section>
        );
      }
      return frame(
        <>
          <Heading section={section} number={number} fallback={fb} />
          {items}
        </>,
        "page-listed",
      );
    }
    case "picture": {
      const alt = localizeWithLang(section.image.alt, lang, fb).text;
      return frame(
        <>
          <Heading section={section} number={number} fallback={fb} />
          <div className={section.body ? "page-picture with-text" : "page-picture"}>
            <figure>
              <Picture ctx={ctx} id={section.image.id} alt={alt} />
              {section.caption && (
                <figcaption>
                  <Written text={section.caption} fallback={fb} />
                </figcaption>
              )}
            </figure>
            {section.body && <Body body={section.body} fallback={fb} />}
          </div>
        </>,
        "page-pictured",
      );
    }
    case "logos":
      return frame(
        <>
          <Heading section={section} number={number} fallback={fb} />
          <ul className="page-logos">
            {section.items.map((logo) => (
              <li key={`${logo.image}-${logo.name}`}>
                {logo.href ? (
                  <a href={logo.href} rel="noopener noreferrer">
                    <Picture ctx={ctx} id={logo.image} alt={logo.name} />
                    <span className="page-logo-host">
                      {hostOf(logo.href)} <span aria-hidden="true">↗</span>
                    </span>
                  </a>
                ) : (
                  <Picture ctx={ctx} id={logo.image} alt={logo.name} />
                )}
              </li>
            ))}
          </ul>
        </>,
        "page-logo-row",
      );
    case "cards":
      return frame(
        <>
          <Heading section={section} number={number} fallback={fb} />
          <div className="page-cards">
            {section.cards.map((card, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: cards have no ids, and their order is the page's
              <div key={i} className="card page-card">
                {card.label && (
                  <Eyebrow>
                    <Written text={card.label} fallback={fb} />
                  </Eyebrow>
                )}
                <h3>
                  <Written text={card.title} fallback={fb} />
                  <LocalizedEcho text={card.title} />
                </h3>
                {card.lines.length > 0 && (
                  <ul>
                    {card.lines.map((line, j) => (
                      // biome-ignore lint/suspicious/noArrayIndexKey: as above
                      <li key={j}>
                        <span>
                          <Written text={line.text} fallback={fb} />
                        </span>
                        {line.amount && <span className="page-amount">{line.amount}</span>}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        </>,
        "page-carded",
      );
    case "people":
      return frame(
        <>
          <Heading section={section} number={number} fallback={fb} />
          <ul className="page-people">
            {section.people.map((person) => (
              <li key={person.name} className="card page-person">
                {/* The name stands beside the picture and says who it shows. */}
                {person.image && <Picture ctx={ctx} id={person.image} alt="" small />}
                <div>
                  <p className="page-person-name">{person.name}</p>
                  {person.role && (
                    <p className="meta">
                      <Written text={person.role} fallback={fb} />
                    </p>
                  )}
                  {person.links.length > 0 && (
                    <p className="page-person-links">
                      {person.links.map((link) => (
                        <a key={link.href} href={link.href} rel="noopener noreferrer">
                          {link.label}
                          <span className="visually-hidden"> ({person.name})</span>
                        </a>
                      ))}
                    </p>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </>,
        "page-peopled",
      );
    case "button":
      return (
        <div id={section.anchor} tabIndex={-1} className="actions page-button">
          <ButtonView ctx={ctx} button={section.button} />
        </div>
      );
    case "formats":
      return (
        <div id={section.anchor} tabIndex={-1} className="page-formats">
          <FormatsView
            detail={ctx.detail}
            number={number ?? ""}
            moveTo={ctx.moveTo}
            heading={section.heading}
            lead={<FormatsLead config={c} />}
            ownPage
          />
        </div>
      );
    case "dates":
      return (
        <section
          id={section.anchor}
          tabIndex={-1}
          aria-labelledby="deadlines"
          className="page-dates"
        >
          {section.heading ? (
            <WrittenSectionHeading
              id="deadlines"
              text={section.heading}
              fallback={fb}
              number={number}
            />
          ) : (
            <SectionHeading id="deadlines" k="confDeadlines" number={number} />
          )}
          <KeyDates config={c} extra={section.extra} />
        </section>
      );
    case "contact":
      return (
        <p id={section.anchor} tabIndex={-1} className="meta contact">
          {t("confContact", { email: c.contactEmail })}
        </p>
      );
  }
}

/**
 * What stands over the formats, from the settings and never typed: when every proposal is due,
 * as the call states it, and how often one person may be in the programme in a counted role
 * (the presenter cap), where the conference has such a rule.
 */
function FormatsLead({ config: c }: { config: ConferenceConfig }) {
  const { lang, t } = useT();
  const cap = c.rules.presenterCap;
  const roles = (language: Lang) =>
    new Intl.ListFormat(language, { style: "long", type: "conjunction" }).format(
      (cap?.countedRoles ?? []).map((role) => translate(language, roleKey(role)).toLowerCase()),
    );
  return (
    <div className="page-formats-lead">
      <p>
        <strong>
          {t("pageDeadlineAll", {
            date: deadlineText(c.deadlines.submissionsClose, lang, c.timezone, t),
          })}
        </strong>
      </p>
      {cap && (
        <p>
          {new Intl.PluralRules(lang).select(cap.max) === "one"
            ? t("pageCapOne", { roles: roles(lang) })
            : t("pageCapOther", { n: cap.max, roles: roles(lang) })}
        </p>
      )}
    </div>
  );
}

/**
 * The key dates as a timeline: the four deadlines of the settings, each as the call states it
 * and then on the visitor's own clock, the conference's days, and the dates the chairs added,
 * each in its place by its day.
 */
function KeyDates({
  config: c,
  extra,
}: {
  config: ConferenceConfig;
  extra: Extract<PageSection, { kind: "dates" }>["extra"];
}) {
  const { lang, t } = useT();
  const mine = viewerTimeZone();
  const fb = c.defaultLanguage;
  return (
    <ol className="timeline">
      {keyDates(c, extra).map((line: DatedLine) => {
        if (line.kind === "deadline") {
          const stated = statedWhen(c.deadlines[line.key], lang, c.timezone);
          const ours = formatDateTime(c.deadlines[line.key], lang, mine);
          return (
            <li key={line.key} className={line.key === "submissionsClose" ? "key" : undefined}>
              <Eyebrow>{t(deadlineKey(line.key))}</Eyebrow>
              <p className="when">{stated.when}</p>
              <p className="tz">
                {stated.clock === "conference"
                  ? t("confConferenceTime", { tz: c.timezone })
                  : clockName(stated, c.timezone, t)}
              </p>
              {ours !== stated.when && (
                <>
                  <p>{ours}</p>
                  <p className="tz">{t("confYourTime", { tz: mine })}</p>
                </>
              )}
            </li>
          );
        }
        if (line.kind === "conference") {
          return (
            <li key="conference" className="key">
              <Eyebrow>{t("confDates")}</Eyebrow>
              <p className="when">{formatDateRange(c.dates.start, c.dates.end, lang)}</p>
              <p className="tz">
                <Written text={c.location} fallback={fb} />
              </p>
            </li>
          );
        }
        return (
          <li key={`${line.date.on}-${line.index}`}>
            <Eyebrow>
              <Written text={line.date.label} fallback={fb} />
            </Eyebrow>
            <p className="when">
              {line.date.shown ? (
                <Written text={line.date.shown} fallback={fb} />
              ) : (
                formatDate(line.date.on, lang)
              )}
            </p>
          </li>
        );
      })}
    </ol>
  );
}
