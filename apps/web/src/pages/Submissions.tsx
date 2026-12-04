import type {
  ConferenceConfig,
  ContributionStatus,
  SubmissionIssue,
  SubmissionStatus,
} from "@elochair/schema";
import { localize } from "@elochair/schema/pure";
import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { api, type ConferenceDetail, type Me } from "../api";
import { useT } from "../i18n";
import { type IssueCode, issueLabelKey, statusKey } from "../labels";
import { chairsConference, ManageMenu } from "../manage";
import { nobodySignedIn, SignInHere } from "../signIn";
import {
  addressOf,
  filtersFromAddress,
  LIST_STATUSES,
  type ListFilters,
  listQuery,
} from "../submissionFilters";
import { Localized, PageHeading, SAME_VIEW } from "../ui";
import { useApi } from "../useApi";

/**
 * One proposal of the list. A chair is given most of them as a chair. Their own proposal (and
 * one they were invited to) comes as its people are given it, without the problems a chair is
 * shown: it is listed all the same, as theirs to read.
 */
type Row = {
  view: "chair" | "submitter" | "invitee";
  id: string;
  title: string;
  typeKey: string;
  status: SubmissionStatus;
  /** A test proposal (spec 04): never in the list, always in the group of its own, labelled. */
  test?: true;
  issueCodes?: SubmissionIssue["code"][];
  selfIdWarningCount?: number;
  contributors: {
    displayName: string | null;
    invitedName: string | null;
    status: ContributionStatus;
  }[];
};
type Page = {
  items: Row[];
  total: number;
  excludedCount: number | null;
  nextCursor: string | null;
};

const PAGE_SIZE = 100;

/** The "Showing X of Y" line; it takes focus when "Show more" brought nothing new to focus. */
const SHOWING_ID = "manage-showing";

/** The conference's test proposals, as the page shows them: the newest, and how many in all. */
type TestProposals = { items: Row[]; total: number };
const NO_TEST_PROPOSALS: TestProposals = { items: [], total: 0 };
/** The most proposals the list route gives in one answer. */
const MOST_AT_ONCE = 500;
/**
 * The most answers that are followed, whatever they say: ten thousand test proposals, which no
 * conference has. Past it the answer is not one that can be read to its end.
 */
const MOST_ANSWERS = 20;

/**
 * The test proposals of a conference that were sent in (spec 04, §1.4), newest first. They are
 * asked for apart from the list, with `test=true`, which the server heeds for a chair of the
 * conference in person and for nobody else: nothing here decides who is given one.
 *
 * The list route answers oldest first, a page at a time. The newest are what a chair looks for
 * (the one they have just sent in), so the answer is followed to its end before any is shown:
 * one request, unless a conference has more test proposals than the route gives at once.
 *
 * It ends whatever is answered. Each answer but the last must bring proposals and name a place
 * to go on from, as text, that was not asked before; and there are at most MOST_ANSWERS. An
 * answer that breaks this cannot be read to its end. What was read until then is the oldest
 * part, and the newest are what is missing, so none of it is shown as "the newest": the group
 * says that it could not be read.
 */
async function loadTestProposals(slug: string): Promise<TestProposals | "failed"> {
  const url = `/api/conferences/${slug}/submissions?test=true&limit=${MOST_AT_ONCE}`;
  /** Each proposal once, in the order it first came, whatever an answer repeats. */
  const all = new Map<string, Row>();
  const asked = new Set<string>();
  let cursor = "";
  for (let answers = 0; answers < MOST_ANSWERS; answers++) {
    asked.add(cursor);
    const r = await api<Page>(cursor ? `${url}&cursor=${encodeURIComponent(cursor)}` : url);
    if (!r.ok || !Array.isArray(r.data?.items)) return "failed";
    // To anyone but a chair of the conference the server answers with the real list, whatever
    // was asked. A proposal that is not marked is a real one: nothing is shown as a test then.
    if (!r.data.items.every((x) => x?.test === true)) return NO_TEST_PROPOSALS;
    for (const row of r.data.items) if (!all.has(row.id)) all.set(row.id, row);
    const next: unknown = r.data.nextCursor;
    if (next === null || next === undefined) {
      return { items: [...all.values()].reverse().slice(0, PAGE_SIZE), total: all.size };
    }
    const goesOn = typeof next === "string" && next !== "" && !asked.has(next);
    if (!goesOn || r.data.items.length === 0) return "failed";
    cursor = next;
  }
  return "failed";
}

/**
 * The test proposals for the page: asked for only when the person is one of the conference's
 * chairs (for anyone else there is nothing to ask), and null until the answer is there. The
 * rest of the page does not wait for it.
 */
function useTestProposals(slug: string, chairs: boolean): TestProposals | "failed" | null {
  const [got, setGot] = useState<{ slug: string; tests: TestProposals | "failed" } | null>(null);
  useEffect(() => {
    if (!chairs) return;
    let live = true;
    loadTestProposals(slug)
      // An answer of a shape nobody foresaw is one that could not be read, too.
      .catch(() => "failed" as const)
      .then((tests) => {
        if (live) setGot({ slug, tests });
      });
    return () => {
      live = false;
    };
  }, [slug, chairs]);
  if (!chairs) return NO_TEST_PROPOSALS;
  // An answer about another conference is no answer about this one.
  return got?.slug === slug ? got.tests : null;
}

/** The list for one filter, a page at a time ("Show more" follows the server's cursor). */
function useListing(slug: string, query: string) {
  const url = `/api/conferences/${slug}/submissions?${query}&limit=${PAGE_SIZE}`;
  const [listing, setListing] = useState<Page | null>(null);
  const [failed, setFailed] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  /**
   * "Show more" failed: the list so far stays, with a message by the button. "changed": the
   * server no longer knows where the list ended (400 at path "cursor").
   */
  const [moreFailed, setMoreFailed] = useState<"error" | "changed" | null>(null);
  /** Counts filter changes: a page that arrives for an earlier list is dropped. */
  const generation = useRef(0);
  /** Repeat taps on "Show more" while a page is on its way do nothing. */
  const moreInFlight = useRef(false);
  /**
   * After "Show more", the first new proposal takes focus so keyboard users continue there.
   * Set only when a page is added to the list being shown; cleared when the filter changes.
   */
  const focusAfterMore = useRef<string | null>(null);

  useEffect(() => {
    let live = true;
    generation.current += 1;
    moreInFlight.current = false;
    focusAfterMore.current = null;
    setListing(null);
    setFailed(false);
    setLoadingMore(false);
    setMoreFailed(null);
    api<Page>(url).then((r) => {
      if (!live) return;
      if (r.ok) setListing(r.data);
      else setFailed(true);
    });
    return () => {
      live = false;
    };
  }, [url]);

  useEffect(() => {
    if (!listing || !focusAfterMore.current) return;
    document.getElementById(focusAfterMore.current)?.focus();
    focusAfterMore.current = null;
  }, [listing]);

  async function more() {
    const cursor = listing?.nextCursor;
    if (!listing || !cursor || moreInFlight.current) return;
    const asked = generation.current;
    moreInFlight.current = true;
    setLoadingMore(true);
    setMoreFailed(null);
    const r = await api<Page>(`${url}&cursor=${encodeURIComponent(cursor)}`);
    // The filter changed while this page was on its way: it belongs to a list no longer shown.
    if (generation.current !== asked) return;
    moreInFlight.current = false;
    setLoadingMore(false);
    if (!r.ok) {
      setMoreFailed(
        r.status === 400 && r.issues.some((i) => i.path === "cursor") ? "changed" : "error",
      );
      return;
    }
    // A proposal is listed once, even if a page repeats one already shown.
    const listed = new Set(listing.items.map((x) => x.id));
    const added = r.data.items.filter((x) => !listed.has(x.id));
    // Focus goes to the first new proposal; with none, to the count if the button goes away.
    focusAfterMore.current = added[0]
      ? `row-${added[0].id}`
      : r.data.nextCursor
        ? null
        : SHOWING_ID;
    setListing((current) =>
      current
        ? {
            ...current,
            items: [...current.items, ...added],
            total: r.data.total,
            excludedCount: r.data.excludedCount,
            nextCursor: r.data.nextCursor,
          }
        : current,
    );
  }

  return { listing, failed, loadingMore, moreFailed, more };
}

/**
 * "Submissions": a conference's proposals, for the people who manage them (spec 03, §1.9).
 * The filters, the list, and the two exports of what the filters show. A chair is listed every
 * proposal; a track chair those of their tracks.
 *
 * Above them, for a chair of the conference, the test proposals that were sent in (spec 04):
 * a group of their own, there whenever there are any, with nothing to press. The filters, the
 * count, the paging and the exports are of real proposals only, and never wait for the group:
 * it is asked for by itself, and takes its place when its answer comes.
 *
 * Who may open it is asked of the server as "Manage conference" asks it (the overview): the
 * list itself answers anyone with what they may see, which for most people is nothing.
 */
export function SubmissionsPage() {
  const { slug = "" } = useParams();
  const { t } = useT();
  const conf = useApi<ConferenceDetail>(`/api/conferences/${slug}`);
  const manages = useApi<unknown>(`/api/conferences/${slug}/overview`);
  const me = useApi<Me>("/api/me");
  // The filters are kept in the page's own address (submissionFilters.ts): a filtered list
  // can be reloaded, bookmarked and sent to a co-chair, and the browser's Back goes to the
  // list as it was filtered before.
  const [search, setSearch] = useSearchParams();
  const filters = useMemo(() => filtersFromAddress(search), [search]);
  const query = listQuery(filters);
  const { listing, failed, loadingMore, moreFailed, more } = useListing(slug, query);
  const tests = useTestProposals(slug, chairsConference(me?.ok ? me.data : null, slug));

  // Nobody is signed in: the sign-in form, whatever was answered about the conference (its
  // requests refuse a visitor and someone who does not chair it alike).
  if (me && nobodySignedIn(me)) {
    return <SignInHere title={t("submissionsTitle")} why={t("chairsNeedSignIn")} />;
  }
  if (!conf || !manages || !me) return <p role="status">{t("loading")}</p>;
  if (!conf.ok) return <PageHeading>{t("confNotFound")}</PageHeading>;
  if (!manages.ok) {
    return (
      <>
        <PageHeading>{t("submissionsTitle")}</PageHeading>
        <p role="alert">{t("manageNoAccess")}</p>
      </>
    );
  }
  const config = conf.data.config;
  return (
    <>
      <PageHeading title={t("submissionsTitle")}>{t("submissionsTitle")}</PageHeading>
      <p className="meta">
        <Localized text={config.title} fallback={config.defaultLanguage} />
      </p>
      <ManageMenu slug={slug} me={me.ok ? me.data : null} />
      {/*
       * While the test proposals are asked for there is nothing in their place, and the list
       * below is already in use: a chair's real work is not held up for them. Most
       * conferences have none, and for those the page then never moves; where there are
       * some and their answer comes after the page is drawn, the group pushes the filters
       * and the list down once. (A line that says "loading" here would come and go on every
       * visit, and move the page each time.)
       */}
      {tests && <TestProposalsGroup slug={slug} config={config} tests={tests} />}
      <Filters
        config={config}
        filters={filters}
        // The same page with another list: the focus stays on the button that was pressed.
        onApply={(next) => setSearch(addressOf(next), { state: SAME_VIEW })}
      />
      {/* What the filters show, as two files. Test proposals are in no export. */}
      <p className="actions">
        <a className="button" href={`/api/conferences/${slug}/submissions.csv?${query}`} download>
          {t("manageCsv")}
        </a>
        <a
          className="button secondary"
          href={`/api/conferences/${slug}/contributors.csv?${query}`}
          download
        >
          {t("manageContribCsv")}
        </a>
      </p>
      {failed ? (
        <p role="alert">{t("errorGeneric")}</p>
      ) : !listing ? (
        <p role="status">{t("loading")}</p>
      ) : (
        <>
          <p className="meta" role="status" id={SHOWING_ID} tabIndex={-1}>
            {t("manageShowing", { shown: listing.items.length, total: listing.total })}
            {listing.excludedCount ? ` · ${t("manageExcluded", { n: listing.excludedCount })}` : ""}
          </p>
          <ul className="cards">
            {listing.items.map((r) => (
              <ProposalCard key={r.id} row={r} config={config} heading="h2" />
            ))}
          </ul>
          {listing.nextCursor && (
            // aria-disabled while a page is on its way, so focus stays on the button.
            <button
              type="button"
              className="secondary"
              aria-disabled={loadingMore ? "true" : undefined}
              onClick={more}
            >
              {t("manageShowMore")}
            </button>
          )}
          <p className="status-line" role="status">
            {moreFailed === "changed"
              ? t("manageListChanged")
              : moreFailed
                ? t("errorGeneric")
                : ""}
          </p>
        </>
      )}
    </>
  );
}

/**
 * One proposal, as a card that leads to its page: its title, its format and status, its people
 * and what is wrong with it. A test proposal carries its label, wherever it is shown.
 */
function ProposalCard({
  row,
  config,
  heading: Heading,
}: {
  row: Row;
  config: ConferenceConfig;
  /** The level of the title: of the page in the list, of its group for a test proposal. */
  heading: "h2" | "h3";
}) {
  const { lang, t } = useT();
  const type = config.submissionTypes.find((x) => x.key === row.typeKey);
  return (
    <li className="card">
      <Heading>
        <Link id={`row-${row.id}`} to={`/${lang}/s/${row.id}`}>
          {row.title || t("editUntitled")}
        </Link>
      </Heading>
      <p className="meta">
        {row.test && (
          <>
            <span className="badge test-badge">{t("testLabel")}</span>{" "}
          </>
        )}
        {type ? localize(type.name, lang, config.defaultLanguage) : row.typeKey} ·{" "}
        {t(statusKey(row.status))}
      </p>
      <p className="meta">
        {row.contributors
          .filter((c) => c.status !== "declined")
          .map(
            (c) =>
              `${c.displayName ?? c.invitedName ?? "—"}${c.status === "invited" ? ` (${t("contrib_status_invited")})` : ""}`,
          )
          .join(", ")}
      </p>
      {((row.issueCodes?.length ?? 0) > 0 || (row.selfIdWarningCount ?? 0) > 0) && (
        <p className="notice">
          {t("manageIssues")}:{" "}
          {[
            ...(row.issueCodes ?? []),
            ...(row.selfIdWarningCount ? (["self_identification"] as const) : []),
          ]
            .map((code: IssueCode) => t(issueLabelKey(code)))
            .join(", ")}
        </p>
      )}
    </li>
  );
}

/**
 * The test proposals, in a group of their own above the list (spec 04, §1.4): a heading, what
 * they are in plain words, where they are removed, and each one under its label. It is told
 * apart by more than its colours: the heading, the line around it and the label say so too.
 * With no test proposal there is no group at all.
 */
function TestProposalsGroup({
  slug,
  config,
  tests,
}: {
  slug: string;
  config: ConferenceConfig;
  tests: TestProposals | "failed";
}) {
  const { lang, t } = useT();
  if (tests !== "failed" && tests.items.length === 0) return null;
  return (
    <section className="test-proposals" aria-labelledby="test-proposals">
      <h2 id="test-proposals">{t("submissionsTestTitle")}</h2>
      {tests === "failed" ? (
        <p role="alert">{t("errorGeneric")}</p>
      ) : (
        <>
          <p>{t("submissionsTestWhat")}</p>
          <p>
            <Link
              className="block-link"
              to={{ pathname: `/${lang}/c/${slug}/test-users`, hash: "#test-reset" }}
            >
              {t("submissionsTestReset")}
            </Link>
          </p>
          {tests.total > tests.items.length && (
            <p>{t("submissionsTestShowing", { shown: tests.items.length, total: tests.total })}</p>
          )}
          <ul className="cards">
            {tests.items.map((r) => (
              <ProposalCard key={r.id} row={r} config={config} heading="h3" />
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function Filters({
  config,
  filters,
  onApply,
}: {
  config: ConferenceConfig;
  /** The filters the list is shown under now, as the page's address has them. */
  filters: ListFilters;
  onApply: (filters: ListFilters) => void;
}) {
  const { lang, t } = useT();
  const [status, setStatus] = useState<string>(filters.status);
  const [type, setType] = useState(filters.type);
  const [q, setQ] = useState(filters.q);
  // The address changed without the form (Back, Forward, a link): the controls follow it.
  useEffect(() => {
    setStatus(filters.status);
    setType(filters.type);
    setQ(filters.q);
  }, [filters.status, filters.type, filters.q]);
  function apply(e: FormEvent) {
    e.preventDefault();
    onApply({
      status: LIST_STATUSES.find((s) => s === status) ?? "",
      type,
      q: q.trim(),
    });
  }
  return (
    <form onSubmit={apply} className="filters" aria-label={t("manageFilters")}>
      <label>
        {t("manageStatus")}
        <select value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">{t("manageAll")}</option>
          {LIST_STATUSES.map((s) => (
            <option key={s} value={s}>
              {t(statusKey(s))}
            </option>
          ))}
        </select>
      </label>
      <label>
        {t("manageType")}
        <select value={type} onChange={(e) => setType(e.target.value)}>
          <option value="">{t("manageAll")}</option>
          {config.submissionTypes.map((x) => (
            <option key={x.key} value={x.key}>
              {localize(x.name, lang, config.defaultLanguage)}
            </option>
          ))}
        </select>
      </label>
      <label>
        {t("manageSearch")}
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} />
      </label>
      <button type="submit">{t("manageApply")}</button>
    </form>
  );
}
