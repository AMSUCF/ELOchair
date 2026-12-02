import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { api, type ConferenceDetail, type Me, type SendConfirmation } from "../api";
import { formatDateTime } from "../format";
import { useT } from "../i18n";
import { ManageMenu } from "../manage";
import { sessionChanged } from "../session";
import { nobodySignedIn, SignInHere } from "../signIn";
import { Localized, PageHeading, useHashTarget } from "../ui";
import { useApi } from "../useApi";
import { SendDecisions } from "./Decisions";

type TestPerson = {
  id: string;
  key: string;
  kind: "author" | "reviewer";
  /** A test reviewer's committee (its review pool); null for a test author. */
  committee: { key: string; name: Record<string, string> } | null;
  name: string;
  email: string;
};
type KeptMail = {
  id: string;
  to: string;
  toName: string | null;
  subject: string;
  text: string;
  at: string;
};
type Mail = { items: KeptMail[]; total: number; nextOffset: number | null };
type TestPeople = { people: TestPerson[]; counts: { proposals: number; mail: number }; mail: Mail };

/**
 * "Test users" (spec 04): the conference's built-in test people, for its chairs. From here a
 * chair views the conference as one of them ("View as"), sends the decisions recorded on
 * their proposals ("Send the test decisions": the real send's own step, for test proposals
 * only), reads the mail that was kept for them, and removes what they made ("Reset test
 * data").
 */
export function TestUsersPage() {
  const { slug = "" } = useParams();
  const { lang, t } = useT();
  const navigate = useNavigate();
  const conf = useApi<ConferenceDetail>(`/api/conferences/${slug}`);
  const me = useApi<Me>("/api/me");
  const at = `/api/conferences/${slug}/test-people`;
  const [page, setPage] = useState<Awaited<ReturnType<typeof api<TestPeople>>> | null>(null);
  const [mail, setMail] = useState<Mail | null>(null);
  /** What "Send the test decisions" would send now, as the page last read it. */
  const [waiting, setWaiting] = useState<SendConfirmation | null>(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const statusRef = useRef<HTMLParagraphElement>(null);
  const questionRef = useRef<HTMLHeadingElement>(null);
  const resetRef = useRef<HTMLButtonElement>(null);
  /** What takes the focus once the confirmation has opened or closed. */
  const focusAfter = useRef<"question" | "status" | "button" | null>(null);

  const load = useCallback(async () => {
    const answer = await api<TestPeople>(at);
    setPage(answer);
    if (answer.ok) setMail(answer.data.mail);
  }, [at]);
  /** The page read again, with what waits to be sent: for the send's own step, and after it. */
  const reread = useCallback(async (): Promise<SendConfirmation | null> => {
    const [, decisions] = await Promise.all([load(), api<SendConfirmation>(`${at}/decisions`)]);
    // Where it could not be read, what was last read stays: the section does not vanish, with
    // what it has just said, for want of one answer.
    if (decisions.ok) setWaiting(decisions.data);
    return decisions.ok ? decisions.data : null;
  }, [at, load]);
  useEffect(() => {
    setPage(null);
    setMail(null);
    setWaiting(null);
    reread();
  }, [reread]);
  // A link from a test proposal's Decision section leads to the send ("#send-decisions").
  // Ready once everything the page waits for has arrived, which is when the section is drawn.
  useHashTarget(Boolean(conf?.ok && me && page?.ok && waiting));
  useEffect(() => {
    const to = focusAfter.current;
    if (!to) return;
    focusAfter.current = null;
    ({ question: questionRef, status: statusRef, button: resetRef })[to].current?.focus();
  });

  // Nobody is signed in: the sign-in form, as on the conference's other management pages.
  if (me && nobodySignedIn(me)) {
    return <SignInHere title={t("testUsersTitle")} why={t("chairsNeedSignIn")} />;
  }
  if (!conf || !page || !me) return <p role="status">{t("loading")}</p>;
  if (!conf.ok) return <PageHeading>{t("confNotFound")}</PageHeading>;
  if (!page.ok) {
    return (
      <>
        <PageHeading>{t("testUsersTitle")}</PageHeading>
        <p role="alert">{t(page.status === 403 ? "testUsersNoAccess" : "errorGeneric")}</p>
      </>
    );
  }
  const config = conf.data.config;
  const { people, counts } = page.data;

  /** "View as": this session is that test person from now on, in every tab of the browser. */
  async function viewAs(person: TestPerson) {
    if (busy) return;
    setBusy(true);
    setMessage("");
    const began = await api(`${at}/${person.id}/act`, { method: "POST", body: {} });
    setBusy(false);
    if (!began.ok) {
      focusAfter.current = "status";
      return setMessage(t("errorGeneric"));
    }
    // Who the browser is signed in as has changed: the frame and the other tabs are told.
    sessionChanged(person.email);
    // To where each begins: a test author at starting a proposal, which the call does not
    // hold back; a test reviewer at "My reviews", which is there whatever the phase.
    navigate(person.kind === "reviewer" ? `/${lang}/reviews` : `/${lang}/c/${slug}/submit`);
  }

  const authors = people.filter((p) => p.kind === "author");
  /** The test reviewers by committee, in the order the conference lists its committees. */
  const committees = config.reviewPools
    .map((pool) => ({
      pool,
      reviewers: people.filter((p) => p.kind === "reviewer" && p.committee?.key === pool.key),
    }))
    .filter((c) => c.reviewers.length > 0);
  const list = (them: TestPerson[], labelledBy: string) => (
    // biome-ignore lint/a11y/noRedundantRoles: Safari drops the role with the markers
    <ul className="test-people" role="list" aria-labelledby={labelledBy}>
      {them.map((person) => (
        <li key={person.id}>
          <span className="test-person">
            <strong>{person.name}</strong>
            <span className="meta">{person.email}</span>
          </span>
          <button
            type="button"
            aria-disabled={busy ? "true" : undefined}
            onClick={() => viewAs(person)}
          >
            {t("testViewAs", { name: person.name })}
          </button>
        </li>
      ))}
    </ul>
  );

  async function more() {
    if (!mail || mail.nextOffset === null || busy) return;
    setBusy(true);
    const next = await api<Mail>(`${at}/mail?offset=${mail.nextOffset}`);
    setBusy(false);
    if (next.ok) setMail({ ...next.data, items: [...mail.items, ...next.data.items] });
  }

  async function reset() {
    if (busy) return;
    setBusy(true);
    const gone = await api<{ proposals: number; mail: number }>(`${at}/reset`, {
      method: "POST",
      body: {},
    });
    setBusy(false);
    focusAfter.current = "status";
    setAsking(false);
    setMessage(gone.ok ? t("testResetDone", gone.data) : t("errorGeneric"));
    if (gone.ok) await reread();
  }

  const nothing = counts.proposals === 0 && counts.mail === 0;
  return (
    <div className="test-users">
      <PageHeading title={t("testUsersTitle")}>{t("testUsersTitle")}</PageHeading>
      <p className="meta">
        <Localized text={config.title} fallback={config.defaultLanguage} />
      </p>
      <ManageMenu slug={slug} me={me.ok ? me.data : null} />
      <p>{t("testUsersIntro")}</p>
      <p>{t("testUsersApart")}</p>
      <section aria-labelledby="test-steps">
        <h2 id="test-steps">{t("testStepsTitle")}</h2>
        <ol className="test-steps">
          <li>{t("testStep1")}</li>
          <li>{t("testStep2")}</li>
          <li>{t("testStep3")}</li>
        </ol>
      </section>

      <section aria-labelledby="test-authors">
        <h2 id="test-authors">{t("testAuthorsTitle")}</h2>
        {list(authors, "test-authors")}
        <p className="meta">{t("testAuthorsHint")}</p>
      </section>

      {committees.length > 0 && (
        <section aria-labelledby="test-reviewers">
          <h2 id="test-reviewers">{t("testReviewersTitle")}</h2>
          <p>{t("testReviewersIntro")}</p>
          {committees.map(({ pool, reviewers }) => (
            <div key={pool.key}>
              <h3 id={`test-reviewers-${pool.key}`}>
                <Localized text={pool.name} fallback={config.defaultLanguage} />
              </h3>
              {list(reviewers, `test-reviewers-${pool.key}`)}
            </div>
          ))}
        </section>
      )}

      {waiting && (
        <SendDecisions
          slug={slug}
          phase={conf.data.phase}
          config={config}
          waiting={waiting}
          onChanged={reread}
          test
        />
      )}

      <section aria-labelledby="test-mail">
        <h2 id="test-mail">{t("testMailTitle")}</h2>
        <p className="meta">{t("testMailIntro")}</p>
        {!mail || mail.items.length === 0 ? (
          <p>{t("testMailNone")}</p>
        ) : (
          <>
            {/* biome-ignore lint/a11y/noRedundantRoles: Safari drops the role with the markers */}
            <ul className="test-mail" role="list">
              {mail.items.map((m) => (
                <li key={m.id}>
                  <details>
                    <summary>
                      <strong>{m.subject}</strong>
                      <span className="meta">
                        {t("testMailTo", {
                          name: m.toName ?? m.to,
                          when: formatDateTime(m.at, lang, config.timezone),
                        })}
                      </span>
                    </summary>
                    {/* As it was written: its line breaks are kept. */}
                    <p className="test-mail-text">{m.text}</p>
                  </details>
                </li>
              ))}
            </ul>
            {mail.nextOffset !== null && (
              <button
                type="button"
                className="secondary"
                aria-disabled={busy ? "true" : undefined}
                onClick={more}
              >
                {t("testMailMore")}
              </button>
            )}
          </>
        )}
      </section>

      <section className="phase" aria-labelledby="test-reset">
        {/* "Submissions" leads here from its test proposals ("#test-reset"). */}
        <h2 id="test-reset" tabIndex={-1}>
          {t("testResetTitle")}
        </h2>
        <p>{t("testResetIntro")}</p>
        {asking ? (
          <div className="stack wide">
            <h3 tabIndex={-1} ref={questionRef}>
              {t("testResetAsk")}
            </h3>
            <p id="test-reset-what">{t("testResetWhat", counts)}</p>
            <p className="actions">
              <button
                type="button"
                aria-describedby="test-reset-what"
                aria-disabled={busy ? "true" : undefined}
                onClick={reset}
              >
                {t("testResetYes")}
              </button>
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  focusAfter.current = "button";
                  setAsking(false);
                }}
              >
                {t("phaseCancel")}
              </button>
            </p>
          </div>
        ) : (
          <p className="actions">
            <button
              type="button"
              className="secondary"
              ref={resetRef}
              onClick={() => {
                setMessage("");
                if (nothing) {
                  focusAfter.current = "status";
                  return setMessage(t("testResetNothing"));
                }
                focusAfter.current = "question";
                setAsking(true);
              }}
            >
              {t("testResetButton")}
            </button>
          </p>
        )}
        <p className="status-line" role="status" tabIndex={-1} ref={statusRef}>
          {message}
        </p>
      </section>
    </div>
  );
}
