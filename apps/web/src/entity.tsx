import { entityRevision, MARC_RELATORS, MOST_RELATORS, relatorTerm } from "@elochair/schema/pure";
import { useMemo, useRef, useState } from "react";
import { api, type Contributor, type EntryEntity, type MySubmission } from "./api";
import { useT } from "./i18n";
import { COUNTRY_CODES, countryName } from "./names";
import { TermChoice } from "./terms";

/*
 * What ELMS records of whoever made a work (spec 08, §2), in a person's card on a proposal of
 * a format that asks: a person or a group, where they are from, the name they are credited
 * under, what they did in making the work, and whether they are its lead. Said in one line
 * for whoever is given it, and changed in a small form of its own by whoever may change the
 * person's entry. It is saved by itself, beside the entry's name, bio and link.
 */

type Exclusive = <T>(work: () => Promise<T>) => Promise<T | null>;
const NONE: EntryEntity = {
  type: null,
  country: null,
  creditedAs: null,
  relators: [],
  primary: false,
};

/** What is said of them, in one line; nothing where nothing is. */
export function EntityLine({ entity }: { entity: EntryEntity | undefined }) {
  const { lang, t } = useT();
  if (!entity) return null;
  const parts = [
    entity.relators.map((code) => relatorTerm(code) ?? code).join(", "),
    entity.type ? t(entity.type === "group" ? "entityGroup" : "entityPerson") : "",
    entity.country ? countryName(entity.country, lang) : "",
    entity.creditedAs ? t("entityCredited", { name: entity.creditedAs }) : "",
    entity.primary ? t("entityLead") : "",
  ].filter(Boolean);
  if (parts.length === 0) return null;
  return (
    <p className="meta entity-line">
      {t("entityTitle")}: {parts.join(" · ")}
    </p>
  );
}

export function EntityCard({
  submissionId,
  version,
  person,
  who,
  roles,
  canEdit,
  locked,
  run,
  onSaved,
  onStale,
  announce,
}: {
  submissionId: string;
  version: number;
  person: Contributor;
  /** What the page calls the person, for the labels of the controls. */
  who: string;
  /** The roles the format offers first: MARC relator codes. */
  roles: readonly string[];
  canEdit: boolean;
  locked: boolean;
  run: Exclusive;
  onSaved: (s: MySubmission) => void;
  onStale: () => void;
  announce: (text: string) => void;
}) {
  const { lang, t } = useT();
  const saved = person.entity ?? NONE;
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<EntryEntity>(saved);
  const [error, setError] = useState("");
  const opener = useRef<HTMLButtonElement>(null);
  const id = (part: string) => `entity-${person.personId}-${part}`;
  const countries = useMemo(
    () =>
      COUNTRY_CODES.map((code) => ({ code, name: countryName(code, lang) })).sort((a, b) =>
        a.name.localeCompare(b.name, lang),
      ),
    [lang],
  );
  // Every other role of the list, for "another role": found by typing.
  const others = useMemo(
    () =>
      MARC_RELATORS.filter(([code]) => !roles.includes(code)).map(([code]) => ({
        key: code,
        label: relatorTerm(code) ?? code,
      })),
    [roles],
  );
  const full = form.relators.length >= MOST_RELATORS;
  const set = (next: Partial<EntryEntity>) => setForm((was) => ({ ...was, ...next }));
  const close = () => {
    setEditing(false);
    setError("");
    requestAnimationFrame(() => opener.current?.focus());
  };

  async function save() {
    if (locked) return;
    await run(async () => {
      const res = await api<MySubmission>(
        `/api/submissions/${submissionId}/contributors/${person.personId}/entity`,
        {
          method: "PUT",
          body: {
            version,
            base: entityRevision(person.entity),
            ...form,
            creditedAs: form.creditedAs?.trim() ? form.creditedAs.trim() : null,
          },
        },
      );
      if (res.ok) {
        onSaved(res.data);
        announce(t("entitySaved", { name: who }));
        return close();
      }
      // Someone changed the proposal, or what is said of this person, meanwhile: the page
      // loads it as it is now, and nothing is saved over what they have not seen.
      if (res.status === 409) {
        announce(t("entityStale"));
        setEditing(false);
        return onStale();
      }
      setError(t("entityFailed"));
    });
  }

  if (!canEdit) return <EntityLine entity={person.entity} />;
  return (
    <div className="entity">
      <EntityLine entity={person.entity} />
      {!editing ? (
        <p className="actions">
          <button
            type="button"
            className="secondary"
            ref={opener}
            aria-disabled={locked ? "true" : undefined}
            onClick={() => {
              if (locked) return;
              setForm(saved);
              setEditing(true);
            }}
          >
            {t("entityEdit", { name: who })}
          </button>
        </p>
      ) : (
        <div className="stack wide entity-form">
          <fieldset>
            <legend>{t("entityType", { name: who })}</legend>
            {(["person", "group", null] as const).map((type) => (
              <label key={type ?? "unsaid"} className="choice">
                <input
                  type="radio"
                  name={id("type")}
                  checked={form.type === type}
                  onChange={() => set({ type })}
                />
                <span>
                  {t(
                    type === "person"
                      ? "entityPerson"
                      : type === "group"
                        ? "entityGroup"
                        : "entityUnsaid",
                  )}
                </span>
              </label>
            ))}
          </fieldset>
          <div className="stack">
            <label htmlFor={id("country")}>{t("entityCountry")}</label>
            <select
              id={id("country")}
              value={form.country ?? ""}
              onChange={(e) => set({ country: e.target.value || null })}
            >
              <option value="">{t("entityUnsaid")}</option>
              {countries.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div className="stack">
            <label htmlFor={id("credited")}>{t("entityCreditedAs")}</label>
            <p className="meta" id={id("credited-help")}>
              {t("entityCreditedHelp")}
            </p>
            <input
              id={id("credited")}
              type="text"
              maxLength={200}
              value={form.creditedAs ?? ""}
              aria-describedby={id("credited-help")}
              onChange={(e) => set({ creditedAs: e.target.value })}
            />
          </div>
          <fieldset>
            <legend>{t("entityRoles")}</legend>
            <p className="meta">{t("entityRolesHelp", { max: MOST_RELATORS })}</p>
            {roles.map((code) => {
              const on = form.relators.includes(code);
              return (
                <label key={code} className="choice">
                  <input
                    type="checkbox"
                    checked={on}
                    disabled={full && !on}
                    onChange={(e) =>
                      set({
                        relators: e.target.checked
                          ? [...form.relators, code]
                          : form.relators.filter((x) => x !== code),
                      })
                    }
                  />
                  <span>{relatorTerm(code) ?? code}</span>
                </label>
              );
            })}
          </fieldset>
          <TermChoice
            id={id("other-roles")}
            legend={t("entityAnotherRole")}
            help={<p className="meta">{t("entityAnotherRoleHelp")}</p>}
            find={{ label: t("entityFindRole"), help: t("entityFindRoleHelp") }}
            options={others}
            chosen={form.relators.filter((code) => !roles.includes(code))}
            max={MOST_RELATORS - form.relators.filter((code) => roles.includes(code)).length}
            onChange={(codes) =>
              set({ relators: [...form.relators.filter((code) => roles.includes(code)), ...codes] })
            }
          />
          <div className="stack">
            <label className="choice">
              <input
                type="checkbox"
                checked={form.primary}
                aria-describedby={id("primary-help")}
                onChange={(e) => set({ primary: e.target.checked })}
              />
              <span>{t("entityPrimary")}</span>
            </label>
            <p className="meta" id={id("primary-help")}>
              {t("entityPrimaryHelp")}
            </p>
          </div>
          <p className="field-error" role="alert">
            {error}
          </p>
          <p className="actions">
            <button type="button" aria-disabled={locked ? "true" : undefined} onClick={save}>
              {t("entitySave")}
            </button>
            <button type="button" className="secondary" onClick={close}>
              {t("entityCancel")}
            </button>
          </p>
        </div>
      )}
    </div>
  );
}
