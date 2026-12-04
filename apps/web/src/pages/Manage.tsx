import type { ConferencePhase } from "@elochair/schema";
import { nextPhase, previousPhase, removeStrayInvisible } from "@elochair/schema/pure";
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "react-router";
import { type ApiResult, api, type ConferenceDetail, type Me } from "../api";
import { type MessageKey, useT } from "../i18n";
import { phaseDoesKey, phaseKey } from "../labels";
import { chairsConference, ManageMenu } from "../manage";
import { nobodySignedIn, SignInHere } from "../signIn";
import { Localized, PageHeading } from "../ui";
import { useApi } from "../useApi";

type Overview = {
  total: number;
  draftCount: number;
  incomplete: number;
  withPendingInvitations: number;
  withSelfIdWarnings: number;
  withoutAvailableChair: number;
  byStatus: Record<string, number>;
  byType: Record<string, number>;
};
/**
 * The conference, which a phase move reads again. Unlike useApi, what is on the page stays there
 * until the new answer arrives, so that the phase control keeps its place and the focus it has.
 */
function useConference(slug: string) {
  const url = `/api/conferences/${slug}`;
  const [conf, setConf] = useState<ApiResult<ConferenceDetail> | null>(null);
  /** The conference this page is on now: an answer about another one is dropped. */
  const shown = useRef(url);

  useEffect(() => {
    shown.current = url;
    setConf(null);
    api<ConferenceDetail>(url).then((r) => {
      if (shown.current === url) setConf(r);
    });
  }, [url]);

  /**
   * After a phase move. `moved` is the phase the server answered with, shown at once; then the
   * conference is read again, so that all the page has of it is current. A reading that fails
   * leaves the page as it is.
   */
  const reread = useCallback(
    async (moved?: ConferencePhase) => {
      if (shown.current !== url) return;
      if (moved) {
        setConf((now) => (now?.ok ? { ...now, data: { ...now.data, phase: moved } } : now));
      }
      const r = await api<ConferenceDetail>(url);
      if (r.ok && shown.current === url) setConf(r);
    },
    [url],
  );

  return { conf, reread };
}

/**
 * One overview figure: the catalog's sentence ("{n} drafts in progress") with its number set
 * large. The sentence stays whole, in the order each language wants.
 */
function Figure({ k, n }: { k: MessageKey; n: number }) {
  const { t } = useT();
  const [before, after = ""] = t(k, { n: "{n}" }).split("{n}");
  return (
    <li>
      {before}
      <strong className="stat-value">{n}</strong>
      {after}
    </li>
  );
}

/**
 * "Manage conference": where a conference stands and what can be moved (spec 03, §1.9). Its
 * name, the menu of its management pages, its phase, and the figures of its proposals. The
 * list of those proposals has a page of its own (Submissions.tsx).
 *
 * For the conference's chairs, and for its track chairs, who see the same figures (they count
 * the whole conference's proposals, and a count reveals nothing) and the phase, which they
 * cannot move.
 */
export function ManagePage() {
  const { slug = "" } = useParams();
  const { t } = useT();
  const { conf, reread } = useConference(slug);
  const overview = useApi<Overview>(`/api/conferences/${slug}/overview`);
  const cap = useApi<{ over: { personId: string }[] }>(
    `/api/conferences/${slug}/cap-report?statuses=submitted,accepted,confirmed,published`,
  );
  const me = useApi<Me>("/api/me");

  // Nobody is signed in: the sign-in form, whatever was answered about the conference (its
  // requests refuse a visitor and someone who does not chair it alike).
  if (me && nobodySignedIn(me)) {
    return <SignInHere title={t("manageTitle")} why={t("chairsNeedSignIn")} />;
  }
  if (!conf || !overview || !me) return <p role="status">{t("loading")}</p>;
  if (!conf.ok) return <PageHeading>{t("confNotFound")}</PageHeading>;
  if (!overview.ok) {
    return (
      <>
        <PageHeading>{t("manageTitle")}</PageHeading>
        <p role="alert">{t("manageNoAccess")}</p>
      </>
    );
  }
  const config = conf.data.config;
  const o = overview.data;
  const who = me.ok ? me.data : null;
  return (
    <>
      <PageHeading title={t("manageTitle")}>{t("manageTitle")}</PageHeading>
      <p className="meta">
        <Localized text={config.title} fallback={config.defaultLanguage} />
      </p>
      <ManageMenu slug={slug} me={who} />
      {/* The conference's short addresses (`aliases` in its configuration): each leads to its
          page, in the visitor's language. They are changed by importing a configuration. */}
      {(config.aliases ?? []).map((alias) => (
        <p className="meta" key={alias}>
          {t("manageShortAddress", { address: `${window.location.origin}/${alias}` })}
        </p>
      ))}
      {/* The phase is the chairs' to move (the chair and admin roles and site admins, who are
          one group). A track chair is told which it is. */}
      <PhaseControl
        slug={slug}
        phase={conf.data.phase}
        mayMove={chairsConference(who, slug)}
        onMoved={reread}
      />
      <h2>{t("submissionsTitle")}</h2>
      <ul className="overview">
        {/* Every proposal sent in (withdrawn ones too), whatever the filter: not what is shown. */}
        <Figure k="manageReceived" n={o.total} />
        <Figure k="manageDrafts" n={o.draftCount} />
        <Figure k="manageIncomplete" n={o.incomplete} />
        <Figure k="managePending" n={o.withPendingInvitations} />
        <Figure k="manageSelfId" n={o.withSelfIdWarnings} />
        {cap?.ok && <Figure k="manageOverCap" n={cap.data.over.length} />}
        {o.withoutAvailableChair > 0 && (
          <li className="notice">{t("manageNoChair", { n: o.withoutAvailableChair })}</li>
        )}
      </ul>
      {/* What the first two figures count, and why the list may show fewer than the first. */}
      <p className="meta">{t("manageCountsNote", { submitted: o.byStatus.submitted ?? 0 })}</p>
    </>
  );
}

type PhaseStep = "next" | "back";

/**
 * Where the conference is, and the one step forward or back, for its chairs (spec 02, §1.3).
 * A button moves nothing: it opens a confirmation in its place, which says in a sentence what
 * the phase does. Going back needs a reason, which the server keeps with the move.
 */
function PhaseControl({
  slug,
  phase,
  mayMove,
  onMoved,
}: {
  slug: string;
  phase: ConferencePhase;
  /** Whether the person may move the phase: without it, the section says which it is. */
  mayMove: boolean;
  /** The phase is not what this page shows any more; `moved` when the server said what it is. */
  onMoved: (moved?: ConferencePhase) => void;
}) {
  const { t } = useT();
  /**
   * The confirmation that is open, if one is, and the phase it asks about. That phase is kept
   * as it was asked: what is confirmed is what the question said, whatever the page learns since.
   */
  const [asking, setAsking] = useState<{
    step: PhaseStep;
    to: ConferencePhase;
    /** The phase the page showed when the question was asked: the server moves only from it. */
    from: ConferencePhase;
  } | null>(null);
  const [reason, setReason] = useState("");
  const [reasonRefused, setReasonRefused] = useState(false);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  /** What takes focus once the confirmation has opened or closed. */
  const focusAfter = useRef<"question" | "status" | PhaseStep | null>(null);
  const questionRef = useRef<HTMLHeadingElement>(null);
  const reasonRef = useRef<HTMLInputElement>(null);
  const statusRef = useRef<HTMLParagraphElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);

  // After every render: what was asked to take focus exists only once it has been rendered.
  useEffect(() => {
    const to = focusAfter.current;
    if (!to) return;
    focusAfter.current = null;
    const target = { question: questionRef, status: statusRef, next: nextRef, back: backRef }[to];
    target.current?.focus();
  });

  // One step either way, in the order of the phases; nothing after the last or before the first.
  const next = nextPhase(phase);
  const back = previousPhase(phase);
  const name = (p: ConferencePhase) => t(phaseKey(p));
  // The sentences name other phases as this language's catalog does.
  const does = (p: ConferencePhase) =>
    t(phaseDoesKey(p), { reviewing: name("reviewing"), confirming: name("confirming") });

  function ask(step: PhaseStep, to: ConferencePhase) {
    setMessage("");
    setReason("");
    setReasonRefused(false);
    focusAfter.current = "question";
    setAsking({ step, to, from: phase });
  }

  /** Close the confirmation and say why at the status line, which takes focus. */
  function close(text: string) {
    focusAfter.current = "status";
    setAsking(null);
    setMessage(text);
  }

  function cancel() {
    if (inFlight.current) return;
    // Back to the button that opened the confirmation, with nothing left to say.
    focusAfter.current = asking?.step ?? null;
    setAsking(null);
    setMessage("");
  }

  function refuseReason() {
    setReasonRefused(true);
    reasonRef.current?.focus();
  }

  async function confirm(e: FormEvent) {
    e.preventDefault();
    if (!asking || inFlight.current) return;
    const { step, to, from } = asking;
    // As for a name: what cannot be seen is taken out before the server refuses it.
    const why = removeStrayInvisible(reason).trim();
    if (step === "back" && !why) return refuseReason();
    inFlight.current = true;
    setBusy(true);
    setMessage("");
    const res = await api<{ phase: ConferencePhase }>(`/api/conferences/${slug}/phase`, {
      method: "PUT",
      body: step === "back" ? { phase: to, from, force: true, reason: why } : { phase: to, from },
    });
    inFlight.current = false;
    setBusy(false);
    if (res.ok) {
      close(t("phaseMoved", { phase: name(res.data.phase) }));
      return onMoved(res.data.phase);
    }
    // A reason the server does not take (nothing in it but punctuation, say).
    if (res.status === 400 && step === "back") return refuseReason();
    if (res.status === 409) {
      // The phase is no longer the one this page showed (another chair moved it, or an earlier
      // try whose answer was lost did): what was asked no longer applies. Show it as it is.
      close(t("phaseOutdated"));
      return onMoved();
    }
    if (res.status === 403) return close(t("phaseNoAccess"));
    // No answer, or not one that says what happened: the confirmation stays, to be tried again.
    setMessage(t("phaseUnconfirmed"));
  }

  return (
    <section className="phase" aria-labelledby="phase-title">
      <h2 id="phase-title">{t("phaseTitle")}</h2>
      <p>{t("phaseNow", { phase: name(phase) })}</p>
      {!mayMove ? null : asking ? (
        <form className="stack wide" onSubmit={confirm} noValidate>
          <h3 tabIndex={-1} ref={questionRef}>
            {t(asking.step === "next" ? "phaseAskNext" : "phaseAskBack", {
              phase: name(asking.to),
            })}
          </h3>
          <p id="phase-does">{does(asking.to)}</p>
          {asking.step === "back" && (
            <div className="stack wide">
              <label htmlFor="phase-reason">{t("phaseReason")}</label>
              <input
                id="phase-reason"
                ref={reasonRef}
                type="text"
                maxLength={500}
                required
                autoComplete="off"
                value={reason}
                aria-invalid={reasonRefused ? "true" : undefined}
                aria-describedby={
                  reasonRefused ? "phase-reason-hint phase-reason-error" : "phase-reason-hint"
                }
                onChange={(e) => {
                  setReason(e.target.value);
                  setReasonRefused(false);
                }}
              />
              <p className="setting-hint" id="phase-reason-hint">
                {t("phaseReasonHint")}
              </p>
              {reasonRefused && (
                <p className="field-error" id="phase-reason-error">
                  {t("phaseReasonNeeded")}
                </p>
              )}
            </div>
          )}
          <p className="actions">
            {/* aria-disabled while the move is on its way, so focus stays on the button. */}
            <button
              type="submit"
              aria-describedby="phase-does"
              aria-disabled={busy ? "true" : undefined}
            >
              {t(asking.step === "next" ? "phaseDoNext" : "phaseDoBack")}
            </button>
            <button
              type="button"
              className="secondary"
              aria-disabled={busy ? "true" : undefined}
              onClick={cancel}
            >
              {t("phaseCancel")}
            </button>
          </p>
        </form>
      ) : (
        <p className="actions">
          {next && (
            <button type="button" ref={nextRef} onClick={() => ask("next", next)}>
              {t("phaseNext", { phase: name(next) })}
            </button>
          )}
          {back && (
            <button
              type="button"
              className="secondary"
              ref={backRef}
              onClick={() => ask("back", back)}
            >
              {t("phaseBack", { phase: name(back) })}
            </button>
          )}
        </p>
      )}
      <p className="status-line" role="status" tabIndex={-1} ref={statusRef}>
        {message}
      </p>
    </section>
  );
}
