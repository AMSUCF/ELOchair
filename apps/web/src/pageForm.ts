import type { ConferencePage, PageButton, PageSection, PageSectionKind } from "@elochair/schema";
import {
  anchorProblem,
  PAGE,
  type PublishProblem,
  pageButtons,
  pageLinkProblem,
} from "@elochair/schema/pure";
import type { MessageKey } from "./i18n";
import { readBody, readItems, type TextProblem, writeBody, writeItems } from "./pageText";

/*
 * A section of a conference's page as the editor's form holds it (spec 06, step 2), and the
 * way there and back. A form holds what was typed: a box of text for each language (an empty
 * box is a text that is not written), a text's marks as they are typed (pageText.ts), and an
 * empty string where nothing is chosen. `toForm` makes a form of a section; `fromForm` makes
 * the section of a form, or says what is wrong and where, so that the page can say it at the
 * field before anything is sent. The server decides all the same.
 *
 * Pure, and tested here: a section made into a form and back is the section it was.
 */

/** A text per language, as typed: "" where it is not written. */
export type Typed = Record<string, string>;

export type ButtonForm = {
  to: PageButton["to"];
  label: Typed;
  format: string;
  section: string;
  href: string;
};

type Base = { anchor: string; menu: Typed };
type Headed = Base & { heading: Typed; part: boolean };

export type SectionForm =
  | (Base & { kind: "hero"; note: Typed; buttons: ButtonForm[] })
  | (Headed & { kind: "text"; label: Typed; body: Typed })
  | (Headed & { kind: "list"; numbered: boolean; folded: boolean; items: Typed })
  | (Headed & { kind: "picture"; image: string; alt: Typed; caption: Typed; body: Typed })
  | (Headed & { kind: "logos"; items: { image: string; name: string; href: string }[] })
  | (Headed & {
      kind: "cards";
      cards: { label: Typed; title: Typed; lines: { text: Typed; amount: string }[] }[];
    })
  | (Headed & {
      kind: "people";
      people: {
        name: string;
        role: Typed;
        links: { label: string; href: string }[];
        image: string;
      }[];
    })
  | (Base & { kind: "button"; button: ButtonForm })
  | (Base & { kind: "formats"; heading: Typed })
  | (Base & { kind: "dates"; heading: Typed; extra: { on: string; shown: Typed; label: Typed }[] })
  | (Base & { kind: "contact" });

/** What is wrong with a form, and at which field (its path, as the form's ids are made). */
export type FormProblem = {
  path: string;
  code:
    | "main_language"
    | "required"
    | "anchor_form"
    | "anchor_reserved"
    | "anchor_taken"
    | "link"
    | "items_differ"
    | "folded_heading"
    | "section_unknown"
    | "format_unknown"
    | "too_many";
  /** The address that cannot be a link, and why. */
  link?: TextProblem;
};

/** A text per language as boxes: each language of the form, "" where there is no text. */
const typed = (text: Record<string, string> | undefined, langs: readonly string[]): Typed =>
  Object.fromEntries(langs.map((lang) => [lang, text?.[lang] ?? ""]));

const typedWith = <T>(
  text: Record<string, T> | undefined,
  langs: readonly string[],
  write: (value: T) => string,
): Typed =>
  Object.fromEntries(
    langs.map((lang) => [lang, text?.[lang] === undefined ? "" : write(text[lang] as T)]),
  );

const buttonForm = (button: PageButton | undefined, langs: readonly string[]): ButtonForm => ({
  to: button?.to ?? "start",
  label: typed(button?.label, langs),
  format: button?.to === "format" ? button.format : "",
  section: button?.to === "section" ? button.section : "",
  href: button?.to === "link" ? button.href : "",
});

/** A section as the form holds it, with a box for each of `langs`. */
export function toForm(section: PageSection, langs: readonly string[]): SectionForm {
  const base = { anchor: section.anchor, menu: typed(section.menu, langs) };
  const headed = {
    ...base,
    heading: typed("heading" in section ? section.heading : undefined, langs),
    part: "part" in section && section.part === true,
  };
  switch (section.kind) {
    case "hero":
      return {
        kind: "hero",
        ...base,
        note: typed(section.note, langs),
        buttons: section.buttons.map((b) => buttonForm(b, langs)),
      };
    case "text":
      return {
        kind: "text",
        ...headed,
        label: typed(section.label, langs),
        body: typedWith(section.body, langs, writeBody),
      };
    case "list": {
      // One box per language, an item to a line: the items' texts in that language.
      const items = Object.fromEntries(
        langs.map((lang) => [
          lang,
          section.items.every((item) => item[lang] === undefined)
            ? ""
            : writeItems(section.items.map((item) => item[lang] ?? [])),
        ]),
      );
      return {
        kind: "list",
        ...headed,
        numbered: section.numbered === true,
        folded: section.folded === true,
        items,
      };
    }
    case "picture":
      return {
        kind: "picture",
        ...headed,
        image: section.image.id,
        alt: typed(section.image.alt, langs),
        caption: typed(section.caption, langs),
        body: typedWith(section.body, langs, writeBody),
      };
    case "logos":
      return {
        kind: "logos",
        ...headed,
        items: section.items.map((l) => ({ image: l.image, name: l.name, href: l.href ?? "" })),
      };
    case "cards":
      return {
        kind: "cards",
        ...headed,
        cards: section.cards.map((card) => ({
          label: typed(card.label, langs),
          title: typed(card.title, langs),
          lines: card.lines.map((l) => ({ text: typed(l.text, langs), amount: l.amount ?? "" })),
        })),
      };
    case "people":
      return {
        kind: "people",
        ...headed,
        people: section.people.map((p) => ({
          name: p.name,
          role: typed(p.role, langs),
          links: p.links.map((l) => ({ ...l })),
          image: p.image ?? "",
        })),
      };
    case "button":
      return { kind: "button", ...base, button: buttonForm(section.button, langs) };
    case "formats":
      return { kind: "formats", ...base, heading: typed(section.heading, langs) };
    case "dates":
      return {
        kind: "dates",
        ...base,
        heading: typed(section.heading, langs),
        extra: section.extra.map((d) => ({
          on: d.on,
          shown: typed(d.shown, langs),
          label: typed(d.label, langs),
        })),
      };
    case "contact":
      return { kind: "contact", ...base };
  }
}

/** An anchor that no section of the page has yet: the kind's own word, then "-2", "-3". */
export function freeAnchor(kind: PageSectionKind, taken: readonly string[]): string {
  const word = { hero: "top", formats: "submit", dates: "dates", contact: "contact" }[
    kind as string
  ];
  const stem = word ?? kind;
  if (!taken.includes(stem)) return stem;
  for (let n = 2; ; n++) if (!taken.includes(`${stem}-${n}`)) return `${stem}-${n}`;
}

/** A new, empty section of a kind, as the form begins it. */
export function emptyForm(
  kind: PageSectionKind,
  langs: readonly string[],
  taken: readonly string[],
): SectionForm {
  const none = typed(undefined, langs);
  const base = { anchor: freeAnchor(kind, taken), menu: { ...none } };
  const headed = { ...base, heading: { ...none }, part: false };
  const button = (): ButtonForm => buttonForm(undefined, langs);
  switch (kind) {
    case "hero":
      return { kind, ...base, note: { ...none }, buttons: [button()] };
    case "text":
      return { kind, ...headed, label: { ...none }, body: { ...none } };
    case "list":
      return { kind, ...headed, numbered: false, folded: false, items: { ...none } };
    case "picture":
      return {
        kind,
        ...headed,
        image: "",
        alt: { ...none },
        caption: { ...none },
        body: { ...none },
      };
    case "logos":
      return { kind, ...headed, items: [{ image: "", name: "", href: "" }] };
    case "cards":
      return {
        kind,
        ...headed,
        cards: [{ label: { ...none }, title: { ...none }, lines: [] }],
      };
    case "people":
      return { kind, ...headed, people: [{ name: "", role: { ...none }, links: [], image: "" }] };
    case "button":
      return { kind, ...base, button: button() };
    case "formats":
      return { kind, ...base, heading: { ...none } };
    case "dates":
      return { kind, ...base, heading: { ...none }, extra: [] };
    case "contact":
      return { kind, ...base };
  }
}

/** What the page around a section is, for the questions a form asks of it. */
export type FormContext = {
  /** The conference's main language: every text that is written is written in it. */
  main: string;
  /** The anchors of the page's other sections. */
  others: readonly string[];
  /** The formats the call takes here, by key. */
  formats: readonly string[];
};

/**
 * The section a form holds, or what is wrong with the form and where. Nothing is guessed: a
 * text that is written in another language and not in the main one is a problem, not a text
 * moved over.
 */
export function fromForm(
  form: SectionForm,
  ctx: FormContext,
): { section: PageSection; problems: [] } | { section: null; problems: FormProblem[] } {
  const problems: FormProblem[] = [];
  const bad = (path: string, code: FormProblem["code"], link?: FormProblem["link"]) => {
    problems.push({ path, code, ...(link ? { link } : {}) });
  };
  /** A text of one line per language, or nothing where no box is filled. */
  const line = (path: string, text: Typed, required = false) => {
    const written = Object.entries(text)
      .map(([lang, words]) => [lang, words.trim()] as const)
      .filter(([, words]) => words !== "");
    if (written.length === 0) {
      if (required) bad(`${path}.${ctx.main}`, "required");
      return undefined;
    }
    if (!written.some(([lang]) => lang === ctx.main)) bad(`${path}.${ctx.main}`, "main_language");
    return Object.fromEntries(written);
  };
  /** A body per language, read from what was typed. */
  const body = (path: string, text: Typed, required = false) => {
    const read = Object.entries(text).flatMap(([lang, words]) => {
      const { blocks, problems: links } = readBody(words);
      for (const link of links) bad(`${path}.${lang}`, "link", link);
      return blocks.length > 0 ? [[lang, blocks] as const] : [];
    });
    if (read.length === 0) {
      if (required) bad(`${path}.${ctx.main}`, "required");
      return undefined;
    }
    if (!read.some(([lang]) => lang === ctx.main)) bad(`${path}.${ctx.main}`, "main_language");
    return Object.fromEntries(read);
  };
  const outside = (path: string, address: string, required: boolean) => {
    const href = address.trim();
    if (href === "") {
      if (required) bad(path, "required");
      return undefined;
    }
    const problem = href.toLowerCase().startsWith("https://")
      ? pageLinkProblem(href)
      : "not_allowed";
    if (problem) bad(path, "link", { address: href, problem });
    return href;
  };
  const button = (path: string, b: ButtonForm): PageButton => {
    const label = line(`${path}.label`, b.label, b.to === "section" || b.to === "link");
    switch (b.to) {
      case "start":
        return { to: "start", ...(label ? { label } : {}) };
      case "format":
        if (!ctx.formats.includes(b.format)) {
          bad(`${path}.format`, b.format ? "format_unknown" : "required");
        }
        return { to: "format", format: b.format, ...(label ? { label } : {}) };
      case "section":
        if (!ctx.others.includes(b.section)) {
          bad(`${path}.section`, b.section ? "section_unknown" : "required");
        }
        return { to: "section", section: b.section, label: label ?? {} };
      case "link":
        return {
          to: "link",
          href: outside(`${path}.href`, b.href, true) ?? "",
          label: label ?? {},
        };
    }
  };

  const anchor = form.anchor.trim();
  const wrong = anchorProblem(anchor);
  if (wrong) bad("anchor", wrong === "form" ? "anchor_form" : "anchor_reserved");
  else if (ctx.others.includes(anchor)) bad("anchor", "anchor_taken");
  const menu = line("menu", form.menu);
  const base = { anchor, ...(menu ? { menu } : {}) };
  const headed = (f: Headed) => {
    const heading = line("heading", f.heading);
    return {
      ...base,
      ...(heading ? { heading } : {}),
      ...(f.part ? { part: true as const } : {}),
    };
  };

  let section: PageSection;
  switch (form.kind) {
    case "hero": {
      const note = line("note", form.note);
      if (form.buttons.length > PAGE.buttons) bad("buttons", "too_many");
      section = {
        kind: "hero",
        ...base,
        ...(note ? { note } : {}),
        buttons: form.buttons.map((b, i) => button(`buttons.${i}`, b)),
      };
      break;
    }
    case "text": {
      const label = line("label", form.label);
      section = {
        kind: "text",
        ...headed(form),
        ...(label ? { label } : {}),
        body: body("body", form.body, true) ?? {},
      };
      break;
    }
    case "list": {
      const read = Object.entries(form.items).flatMap(([lang, words]) => {
        const { items, problems: links } = readItems(words);
        for (const link of links) bad(`items.${lang}`, "link", link);
        return items.length > 0 ? [{ lang, items }] : [];
      });
      const main = read.find((r) => r.lang === ctx.main);
      if (!main) bad(`items.${ctx.main}`, read.length > 0 ? "main_language" : "required");
      // An item is one thing in every language: each language written has as many items.
      for (const r of read) {
        if (main && r.items.length !== main.items.length) bad(`items.${r.lang}`, "items_differ");
      }
      const head = headed(form);
      if (form.folded && !head.heading) bad(`heading.${ctx.main}`, "folded_heading");
      section = {
        kind: "list",
        ...head,
        ...(form.numbered ? { numbered: true as const } : {}),
        ...(form.folded ? { folded: true as const } : {}),
        items: (main?.items ?? []).map((_, i) =>
          Object.fromEntries(
            read.flatMap((r) => (r.items[i] ? [[r.lang, r.items[i]] as const] : [])),
          ),
        ),
      };
      break;
    }
    case "picture": {
      if (!form.image) bad("image", "required");
      const caption = line("caption", form.caption);
      const text = body("body", form.body);
      section = {
        kind: "picture",
        ...headed(form),
        image: { id: form.image, alt: line("alt", form.alt, true) ?? {} },
        ...(caption ? { caption } : {}),
        ...(text ? { body: text } : {}),
      };
      break;
    }
    case "logos": {
      if (form.items.length === 0) bad("items", "required");
      if (form.items.length > PAGE.logos) bad("items", "too_many");
      section = {
        kind: "logos",
        ...headed(form),
        items: form.items.map((logo, i) => {
          if (!logo.image) bad(`items.${i}.image`, "required");
          if (!logo.name.trim()) bad(`items.${i}.name`, "required");
          const href = outside(`items.${i}.href`, logo.href, false);
          return { image: logo.image, name: logo.name.trim(), ...(href ? { href } : {}) };
        }),
      };
      break;
    }
    case "cards": {
      if (form.cards.length === 0) bad("cards", "required");
      if (form.cards.length > PAGE.cards) bad("cards", "too_many");
      section = {
        kind: "cards",
        ...headed(form),
        cards: form.cards.map((card, i) => {
          const label = line(`cards.${i}.label`, card.label);
          return {
            ...(label ? { label } : {}),
            title: line(`cards.${i}.title`, card.title, true) ?? {},
            lines: card.lines.map((l, j) => ({
              text: line(`cards.${i}.lines.${j}.text`, l.text, true) ?? {},
              ...(l.amount.trim() ? { amount: l.amount.trim() } : {}),
            })),
          };
        }),
      };
      break;
    }
    case "people": {
      if (form.people.length === 0) bad("people", "required");
      section = {
        kind: "people",
        ...headed(form),
        people: form.people.map((person, i) => {
          if (!person.name.trim()) bad(`people.${i}.name`, "required");
          const role = line(`people.${i}.role`, person.role);
          return {
            name: person.name.trim(),
            ...(role ? { role } : {}),
            links: person.links.map((l, j) => {
              if (!l.label.trim()) bad(`people.${i}.links.${j}.label`, "required");
              return {
                label: l.label.trim(),
                href: outside(`people.${i}.links.${j}.href`, l.href, true) ?? "",
              };
            }),
            ...(person.image ? { image: person.image } : {}),
          };
        }),
      };
      break;
    }
    case "button":
      section = { kind: "button", ...base, button: button("button", form.button) };
      break;
    case "formats": {
      const heading = line("heading", form.heading);
      section = { kind: "formats", ...base, ...(heading ? { heading } : {}) };
      break;
    }
    case "dates": {
      const heading = line("heading", form.heading);
      section = {
        kind: "dates",
        ...base,
        ...(heading ? { heading } : {}),
        extra: form.extra.map((d, i) => {
          if (!/^\d{4}-\d{2}-\d{2}$/.test(d.on)) bad(`extra.${i}.on`, "required");
          const shown = line(`extra.${i}.shown`, d.shown);
          return {
            on: d.on,
            ...(shown ? { shown } : {}),
            label: line(`extra.${i}.label`, d.label, true) ?? {},
          };
        }),
      };
      break;
    }
    case "contact":
      section = { kind: "contact", ...base };
      break;
  }
  return problems.length > 0 ? { section: null, problems } : { section, problems: [] };
}

/**
 * A form that an earlier visit left unsaved, as it may be put back over the form as it is
 * now: only where it is a form of the same kind and of the same shape (the same boxes, the
 * same kinds of value in them). Anything else is left out, and never sent.
 */
export function sameShape(found: unknown, now: unknown): boolean {
  if (Array.isArray(now)) {
    const item = now[0];
    return Array.isArray(found) && (item === undefined || found.every((f) => sameShape(f, item)));
  }
  if (now !== null && typeof now === "object") {
    if (found === null || typeof found !== "object" || Array.isArray(found)) return false;
    const [a, b] = [Object.keys(found).sort(), Object.keys(now).sort()];
    return (
      a.length === b.length &&
      a.every((key, i) => key === b[i]) &&
      b.every((key) =>
        sameShape((found as Record<string, unknown>)[key], (now as Record<string, unknown>)[key]),
      )
    );
  }
  return typeof found === typeof now;
}

/** Every value of a form by where it is ("heading.en", "cards.0.lines.1.amount"), as text. */
function flat(value: unknown, path: string, into: Map<string, string>): void {
  const at = (key: string | number) => (path ? `${path}.${key}` : `${key}`);
  if (Array.isArray(value)) {
    for (const [i, item] of value.entries()) flat(item, at(i), into);
  } else if (value !== null && typeof value === "object") {
    for (const [key, inner] of Object.entries(value)) flat(inner, at(key), into);
  } else into.set(path, String(value ?? ""));
}

/** Where a path stands among others: its parts in order, numbers as numbers. */
const pathOrder = (a: string, b: string) =>
  a.localeCompare(b, "en", { numeric: true, sensitivity: "base" });

/**
 * Where two forms of one section differ, field by field: what one holds (`saved`: the section
 * as it is saved now) and what the other holds (`yours`: what was typed). A field only one of
 * them has (a line that was added, a person who was removed) is empty on the other side. For
 * a chair whose section someone else saved meanwhile: they are shown both before anything is
 * replaced.
 */
export function formDifferences(
  saved: object,
  yours: object,
): { path: string; saved: string; yours: string }[] {
  const [a, b] = [new Map<string, string>(), new Map<string, string>()];
  flat(saved, "", a);
  flat(yours, "", b);
  return [...new Set([...a.keys(), ...b.keys()])]
    .sort(pathOrder)
    .map((path) => ({ path, saved: a.get(path) ?? "", yours: b.get(path) ?? "" }))
    .filter((d) => d.saved !== d.yours);
}

/** Whether two forms hold the same, value for value. */
export const sameForm = (a: object, b: object): boolean => formDifferences(a, b).length === 0;

/** What each box of a form is called, by the last name of its path. */
const FIELD_WORDS: Record<string, MessageKey> = {
  anchor: "pageFieldAnchor",
  menu: "pageFieldMenu",
  heading: "pageFieldHeading",
  part: "pageFieldPart",
  note: "pageFieldNote",
  buttons: "pageFieldButtons",
  to: "pageFieldButtonTo",
  format: "pageFieldFormat",
  section: "pageFieldSection",
  href: "pageFieldAddress",
  label: "pageFieldLabel",
  body: "pageFieldBody",
  items: "pageFieldItems",
  numbered: "pageFieldNumbered",
  folded: "pageFieldFolded",
  image: "pageFieldPicture",
  alt: "pageFieldAlt",
  caption: "pageFieldCaption",
  name: "pageFieldName",
  cards: "pageFieldCards",
  title: "pageFieldCardTitle",
  lines: "pageFieldLines",
  text: "pageFieldLineText",
  amount: "pageFieldAmount",
  people: "pageFieldPeople",
  role: "pageFieldRole",
  links: "pageFieldLinks",
  extra: "pageFieldExtra",
  on: "pageFieldDay",
  shown: "pageFieldShown",
  description: "pageFieldDescription",
  preview: "pageFieldPreviewPicture",
};
/** The same name inside another is another box: a button's words, a card's small label. */
const FIELD_WORDS_IN: Record<string, Record<string, MessageKey>> = {
  buttons: { label: "pageFieldButtonLabel" },
  button: { label: "pageFieldButtonLabel" },
  cards: { label: "pageFieldCardLabel" },
  links: { label: "pageFieldLinkLabel" },
  extra: { label: "pageFieldWhat" },
  people: { image: "pageFieldPersonPicture" },
  logos: { name: "pageFieldLogoName" },
};

/** A word of where a box is: what it is called, the number of an item, or a language. */
export type PathWord = { key: MessageKey } | { item: number } | { lang: string };

/**
 * Where a box of a form is, in words, from its path: "cards.0.lines.1.text.es" is the cards,
 * the first, its lines, the second, the line, in Spanish. For telling a chair which of their
 * boxes differs from what is saved.
 */
export function pathWords(path: string, kind?: PageSectionKind): PathWord[] {
  const words: PathWord[] = [];
  let inside = "";
  for (const part of path.split(".")) {
    if (/^\d+$/.test(part)) {
      words.push({ item: Number(part) + 1 });
      continue;
    }
    // A row of logos keeps its logos under "items", as a list keeps its items.
    const name = part === "items" && kind === "logos" ? "logos" : part;
    const key =
      name === "logos" ? "pageFieldLogos" : (FIELD_WORDS_IN[inside]?.[name] ?? FIELD_WORDS[name]);
    if (key) words.push({ key });
    else if (name !== "button") words.push({ lang: name });
    if (key || name === "button") inside = name;
  }
  return words;
}

/** What a box holds, as it is told to a chair: its text, or a word for what is not text. */
export type ValueWord = { text: string } | { key: MessageKey } | { picture: string };

export function valueWord(path: string, value: string): ValueWord {
  const last = path.split(".").pop() ?? "";
  if (value === "") return { key: "pageDiffNothing" };
  if (["part", "numbered", "folded"].includes(last)) {
    return { key: value === "true" ? "pageDiffYes" : "pageDiffNo" };
  }
  if (last === "to" && ["start", "format", "section", "link"].includes(value)) {
    return { key: `pageButtonTo_${value as PageButton["to"]}` };
  }
  if (last === "image" || last === "preview") return { picture: value };
  return { text: value };
}

/** The sentence for a page that cannot be published yet, by what it still needs. */
export const incompleteKey = (missing: readonly PublishProblem[]): MessageKey =>
  missing.includes("hero")
    ? missing.includes("start")
      ? "pageIncomplete_hero_start"
      : "pageIncomplete_hero"
    : "pageIncomplete_start";

/**
 * Why the server did not take a change to the page, as the editor says it. "stale": someone
 * else changed the page meanwhile, which the editor answers with the page as it is now.
 *
 * "Try again in a moment" is said only of what a moment can change: no answer at all, or a
 * server that failed. A change the server refused will be refused again as it is, so the
 * sentence says what it named.
 */
export function refusalWords(res: {
  status: number;
  error: string;
  issues: readonly { path: string }[];
  body: Record<string, unknown> | null;
}): "stale" | { key: MessageKey; vars?: Record<string, string | number> } {
  if (res.status === 409 && res.error === "stale") return "stale";
  if (res.status === 422 && Array.isArray(res.body?.problems)) {
    const problems = res.body.problems as { code: string }[];
    return {
      key: "pageEditorRefused",
      vars: { n: problems.length, codes: [...new Set(problems.map((p) => p.code))].join(", ") },
    };
  }
  if (res.status === 422 && res.error === "page_incomplete" && Array.isArray(res.body?.missing)) {
    return { key: incompleteKey(res.body.missing as PublishProblem[]) };
  }
  if (res.status === 403 || res.status === 404) return { key: "pageEditorNoAccess" };
  if (res.status === 0 || res.status >= 500 || res.status === 429)
    return { key: "pageEditorFailed" };
  const where = [...new Set(res.issues.map((issue) => issue.path))].join(", ");
  return { key: "pageEditorNotTaken", vars: { where: where || res.error } };
}

/**
 * The buttons of a page that lead to one of its sections, each with the section it is in: the
 * buttons at the top of the page, and the button sections. A section's own button is not
 * among them. While there is one, the section cannot be removed (a button would lead
 * nowhere), and the editor says which button it is.
 */
export function buttonsLeadingTo(
  page: Pick<ConferencePage, "sections">,
  anchor: string,
): { in: PageSection; button: PageButton }[] {
  // The page's buttons as the server finds them (pageButtons), each with its section.
  return pageButtons(page).flatMap(({ path, button }) => {
    const inside = page.sections[path[1] as number];
    return inside &&
      inside.anchor !== anchor &&
      button.to === "section" &&
      button.section === anchor
      ? [{ in: inside, button }]
      : [];
  });
}

/** What a section is called in a list of sections: its heading, else its menu name, else nothing. */
export function sectionName(section: PageSection, lang: string, main: string): string | null {
  const text = ("heading" in section ? section.heading : undefined) ?? section.menu;
  return text?.[lang] ?? text?.[main] ?? null;
}

/**
 * Of two orders of the same things, the most of them that stand in the same order in both
 * (a longest common subsequence): whatever is not among them is what was moved.
 */
function inOrder(was: readonly string[], is: readonly string[]): Set<string> {
  const best: number[][] = Array.from({ length: was.length + 1 }, () =>
    new Array<number>(is.length + 1).fill(0),
  );
  const at = (i: number, j: number) => best[i]?.[j] ?? 0;
  for (let i = was.length - 1; i >= 0; i--) {
    for (let j = is.length - 1; j >= 0; j--) {
      (best[i] as number[])[j] =
        was[i] === is[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1));
    }
  }
  const stayed = new Set<string>();
  for (let i = 0, j = 0; i < was.length && j < is.length; ) {
    if (was[i] === is[j]) {
      stayed.add(was[i] as string);
      i += 1;
      j += 1;
    } else if (at(i + 1, j) >= at(i, j + 1)) i += 1;
    else j += 1;
  }
  return stayed;
}

/** One line of what publishing would change, by the section it is about. */
export type PageChange = {
  what: "added" | "removed" | "changed" | "moved";
  anchor: string;
  kind: PageSectionKind;
  section: PageSection;
};

/**
 * What differs between the page that is public and the draft, section by section, by their
 * anchors: sections the draft has and the public page has not, sections it no longer has,
 * sections that say something else, and sections that only stand somewhere else. `share`
 * says whether what a shared link is told differs (the sentence, the picture).
 */
export function pageChanges(
  published: ConferencePage | null,
  draft: ConferencePage,
): { sections: PageChange[]; share: boolean } {
  const before = new Map((published?.sections ?? []).map((s) => [s.anchor, s]));
  const after = new Map(draft.sections.map((s) => [s.anchor, s]));
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const sections: PageChange[] = [];
  // Among the sections both pages have, which stand in another place relative to each other.
  const kept = (list: readonly PageSection[], other: Map<string, PageSection>) =>
    list.filter((s) => other.has(s.anchor)).map((s) => s.anchor);
  const stayed = inOrder(kept(published?.sections ?? [], after), kept(draft.sections, before));
  for (const section of draft.sections) {
    const old = before.get(section.anchor);
    const line = { anchor: section.anchor, kind: section.kind, section };
    if (!old) sections.push({ what: "added", ...line });
    else if (!same(old, section)) sections.push({ what: "changed", ...line });
    else if (!stayed.has(section.anchor)) sections.push({ what: "moved", ...line });
  }
  for (const section of published?.sections ?? []) {
    if (!after.has(section.anchor)) {
      sections.push({ what: "removed", anchor: section.anchor, kind: section.kind, section });
    }
  }
  return {
    sections,
    share: !same(published?.description, draft.description) || published?.preview !== draft.preview,
  };
}
