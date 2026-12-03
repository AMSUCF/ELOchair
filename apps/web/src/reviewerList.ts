import {
  csvCell,
  isTestAddress,
  LIMITS,
  ROLE_INVITATIONS,
  removeStrayInvisible,
} from "@elochair/schema/pure";
import type { Lang } from "./i18n";
import { COUNTRY_CODES, countryCode, countryName, languageCode, languageName } from "./names";

/*
 * A pasted list of reviewers, read in the browser (spec 05, §1.7).
 *
 * A chair pastes rows copied from a spreadsheet, a file of values between commas or
 * semicolons, lines of text, or the "To" line of an email. Everything here is a pure function
 * of that text: nothing is sent anywhere while a list is read, shown and corrected. The People
 * page sends one request, with the rows the chair confirmed, and the server checks every one
 * of them again.
 *
 * Three steps, each of which the page can do again when the chair corrects something:
 * - readList: the text as rows of cells, with its first row taken for headings if it is one;
 * - recognizeColumns: what each column holds, from its heading or from what is in it;
 * - listRows: each row as it would be sent, with what was not understood said, never guessed.
 * And checkRows says which rows cannot be used, and why.
 *
 * Only an address is ever certain: it is the one thing a row needs, and it is found wherever
 * it stands in the row. A country and a language count only if they are in the lists the app
 * already has (names.ts): their names in English, Spanish and Portuguese, and their codes.
 *
 * Nothing is decided silently. A name that fits more than one country is asked about, with the
 * countries it fits. Two columns of text that could each be the name are taken in the usual
 * order, and the page is told to say so (recognizeList). And a list that is no list (too many
 * rows, a piece of text too long to be about a person) is refused before anything is built.
 */

/**
 * An address the server takes: the rule of its input schema (Zod's `z.email()`, and 254
 * characters), written out because browser code carries no Zod. A test holds the two together.
 */
const ADDRESS =
  /^(?:[A-Za-z0-9_'+-]+\.)*[A-Za-z0-9_'+-]*[A-Za-z0-9_+-]@(?:[A-Za-z0-9][A-Za-z0-9-]*\.)+[A-Za-z]{2,}$/;
export const isAddress = (text: string): boolean => text.length <= 254 && ADDRESS.test(text);

/** What an address never holds, and so what stands around one: spaces, brackets, quotes, commas. */
const AROUND_AN_ADDRESS = /[\s<>()[\]{},;:"]+/;

/**
 * The addresses written in a piece of text, each once, as they are written (without a final
 * dot): whatever reads as an address to a person, which is something, an at sign, something.
 * The text is cut at what no address holds and each piece is looked at once, so that a long
 * piece of anything else costs no more than its length.
 */
export function addressesIn(text: string): string[] {
  const found = new Map<string, string>();
  if (!text.includes("@")) return [];
  for (const piece of text.split(AROUND_AN_ADDRESS)) {
    const address = piece.replace(/\.+$/, "");
    const at = address.indexOf("@");
    if (at <= 0 || at === address.length - 1) continue;
    if (!found.has(address.toLowerCase())) found.set(address.toLowerCase(), address);
  }
  return [...found.values()];
}

/** One line of text as a person meant it: nothing invisible, one space between words. */
function clean(text: string): string {
  return removeStrayInvisible(text)
    .replace(/[\p{Cc}\p{Zl}\p{Zp}\p{Zs}]+/gu, " ")
    .trim();
}

/** A cell that says "nothing": empty, or only a dash, a dot or a question mark. */
const says = (text: string): string => (/[\p{L}\p{N}]/u.test(text) ? text : "");

/** As names are compared: without capitals or accents, with spaces for punctuation. */
const plain = (text: string): string =>
  text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/* ------------------------------------------------------------------------------------------ */
/* Countries and languages                                                                    */
/* ------------------------------------------------------------------------------------------ */

/**
 * Other names for a country of the list: each is another name for that one entry, and for no
 * other. A part of a country (England, Scotland) is not its name, and is not here. Written as
 * `plain` writes them.
 */
const COUNTRY_ALSO: Readonly<Record<string, string>> = {
  usa: "US",
  "u s a": "US",
  "u s": "US",
  "united states of america": "US",
  "estados unidos de america": "US",
  "estados unidos da america": "US",
  eeuu: "US",
  "ee uu": "US",
  eua: "US",
  uk: "GB",
  "u k": "GB",
  "great britain": "GB",
  "gran bretana": "GB",
  "gra bretanha": "GB",
  holland: "NL",
  holanda: "NL",
  "czech republic": "CZ",
  czechia: "CZ",
  "republica checa": "CZ",
  turkey: "TR",
  turkiye: "TR",
  "south korea": "KR",
  "republic of korea": "KR",
  russia: "RU",
  "ivory coast": "CI",
  "cote d ivoire": "CI",
  "hong kong": "HK",
  macau: "MO",
  macao: "MO",
  palestine: "PS",
  palestina: "PS",
  burma: "MM",
  myanmar: "MM",
  "cape verde": "CV",
  "cabo verde": "CV",
  uae: "AE",
  vatican: "VA",
};

/** The languages names are read in: the app's three, and Brazil's Portuguese (as in names.ts). */
const NAME_LOCALES = ["en", "es", "pt-PT", "pt"];

/** A country as the page read it: its code; or, where the name fits several, which they are. */
export type CountryRead = {
  code: string | null;
  /**
   * The countries the name fits, when it fits more than one and nobody has said which is
   * meant (their codes, in the order of the list); else none.
   */
  candidates: string[];
  /** What a choice among them is kept under: the name as it is compared. */
  key: string;
};

/** More candidates than these is no name of a country at all ("islands", "de"). */
const MOST_CANDIDATES = 5;

let everyName: { code: string; words: string[] }[] | null = null;
/** Every name of every country of the list, in every language names are read in, as words. */
function countryNames(): { code: string; words: string[] }[] {
  if (everyName) return everyName;
  const all: { code: string; words: string[] }[] = [];
  for (const locale of NAME_LOCALES) {
    const display = new Intl.DisplayNames([locale], { type: "region", fallback: "none" });
    for (const code of COUNTRY_CODES) {
      const name = display.of(code);
      if (name) all.push({ code, words: plain(name).split(" ") });
    }
  }
  for (const [name, code] of Object.entries(COUNTRY_ALSO)) {
    all.push({ code, words: name.split(" ") });
  }
  everyName = all;
  return all;
}

const fitted = new Map<string, string[]>();
/**
 * The countries a name fits: those with a name, in any of the languages, that holds these
 * words as whole words, one after the other. "Congo" fits two, "Guinea" four, "Colombia" one.
 * Made from the lists the app has, not from a list kept by hand.
 */
function countriesNamed(key: string): string[] {
  const known = fitted.get(key);
  if (known) return known;
  const words = key.split(" ");
  const fits = new Set<string>();
  for (const name of countryNames()) {
    for (let at = 0; at + words.length <= name.words.length; at++) {
      if (words.every((word, i) => name.words[at + i] === word)) {
        fits.add(name.code);
        break;
      }
    }
  }
  const codes = COUNTRY_CODES.filter((code) => fits.has(code));
  // (A list of people names a few dozen countries: the memory this takes is small.)
  if (fitted.size < 5000) fitted.set(key, codes);
  return codes;
}

/** The article some languages put before a country's name: "the Netherlands", "la India". */
const ARTICLE = /^(?:the|el|la|los|las|o|a|os|as)\s+/i;

/**
 * The country a cell names.
 * - A code of the list in capitals ("CO") is that country.
 * - A name that fits more than one country is not looked up at all: "Congo" is two countries
 *   and "Guinea" is part of four names, "Sudan" and "China" among such names although each is
 *   one country's own. It is given back with the countries it fits, for the chair to say which
 *   is meant; `meant` holds what the chair said, by the name as it is compared.
 * - Otherwise: a name in any of the app's three languages, or one of the few other names
 *   above. With its article ("El Salvador") before without it ("the Netherlands").
 */
export function readCountry(
  text: string,
  lang: Lang,
  meant?: ReadonlyMap<string, string>,
): CountryRead {
  const typed = clean(text);
  const nothing = { code: null, candidates: [], key: "" };
  if (!typed) return nothing;
  if (/^[A-Z]{2}$/.test(typed) && COUNTRY_CODES.includes(typed)) {
    return { code: typed, candidates: [], key: "" };
  }
  const forms = ARTICLE.test(typed) ? [typed, typed.replace(ARTICLE, "")] : [typed];
  for (const form of forms) {
    // As it is written ("EE. UU." ends in a dot), then without what may follow it in a list.
    const bare = form.replace(/[.,;]+$/, "");
    const key = plain(bare);
    if (!key) continue;
    const fits = countriesNamed(key);
    if (fits.length > 1) {
      const chosen = meant?.get(key);
      if (chosen && fits.includes(chosen)) return { code: chosen, candidates: [], key };
      return { code: null, candidates: fits.length <= MOST_CANDIDATES ? fits : [], key };
    }
    const code = countryCode(form, lang) ?? countryCode(bare, lang) ?? COUNTRY_ALSO[key] ?? null;
    if (code && COUNTRY_CODES.includes(code)) return { code, candidates: [], key };
  }
  return nothing;
}

/** The country a cell names, as its code; null when it names none, or more than one. */
export const parseCountry = (text: string, lang: Lang): string | null =>
  readCountry(text, lang).code;

/** A cell that speaks of a country: one it names, or a name that fits several. */
const countryCell = (text: string, lang: Lang): boolean => {
  const read = readCountry(text, lang);
  return read.code !== null || read.candidates.length > 0;
};

/**
 * A country as text that reads back as that country: its name in the language of the page, or
 * its code where the name alone fits more than one country.
 */
export function countryAsText(
  code: string,
  lang: Lang,
  meant?: ReadonlyMap<string, string>,
): string {
  const name = countryName(code, lang);
  return readCountry(name, lang, meant).code === code ? name : code;
}

/**
 * Other names for a language of the list: each is another name for that one entry. A language
 * that the list does not have is not rewritten into one it has ("Cantonese" and "Mandarin" are
 * not "Chinese", and "Brazilian Portuguese" is not the list's "Portuguese"): it is shown as
 * not understood.
 */
const LANGUAGE_ALSO: Readonly<Record<string, string>> = {
  castellano: "es",
  castilian: "es",
  castelhano: "es",
  farsi: "fa",
};

/** One part of a cell of languages, as it was read. */
type LanguageRead = {
  /** The language of the list it names, or null. */
  code: string | null;
  /** What stood in brackets after the name and is no part of the entry, brackets and all. */
  leftOut: string[];
};

/**
 * One language by its name in any of the app's languages, or by its code in the list.
 *
 * What stands in brackets after a name says which kind is meant, or how well it is spoken
 * ("Portuguese (Brazil)", "Chinese (Cantonese)", "Spanish (native)"), and the list holds
 * neither. The name before the brackets is the language the person said, and it is taken; what
 * the brackets say is NOT DROPPED SILENTLY: it is given back as left out, for the row to say,
 * whatever it is ("(Brazil)" as much as "(Cantonese)": the page keeps no list of what does not
 * matter). Where the two together are an entry of the list themselves, they are that entry,
 * which is exactly what was said, and nothing is left out: "Norwegian (Nynorsk)" is Norwegian
 * Nynorsk.
 */
function readLanguage(text: string, lang: Lang): LanguageRead {
  const typed = clean(text);
  const none: LanguageRead = { code: null, leftOut: [] };
  if (!typed) return none;
  const named = (name: string): string | null =>
    languageCode(name, lang) ?? LANGUAGE_ALSO[plain(name)] ?? null;
  const whole = named(typed);
  if (whole) return { code: whole, leftOut: [] };
  const brackets = typed.match(/\([^()]*\)/g) ?? [];
  const outside = clean(typed.replace(/\([^()]*\)/g, " "));
  if (brackets.length === 0 || !outside) return none;
  const inside = brackets.map((b) => clean(b.slice(1, -1))).join(" ");
  const together = inside ? (named(`${outside} ${inside}`) ?? named(`${inside} ${outside}`)) : null;
  if (together) return { code: together, leftOut: [] };
  const code = named(outside);
  // Brackets with nothing in them say nothing, and are not shown.
  return code ? { code, leftOut: brackets.filter((b) => says(b) !== "") } : none;
}

/** The language one part of a cell names, whatever else the part says. */
const oneLanguage = (text: string, lang: Lang): string | null => readLanguage(text, lang).code;

/**
 * What stands between two languages in one cell: punctuation, a dash with a space on either
 * side ("English - fluent": a hyphen, or a longer dash), or "and" in the three languages.
 */
const BETWEEN_LANGUAGES = /\s*[,;/|·&+\n]\s*|\s+[-\u{2013}\u{2014}]\s+|\s+(?:and|y|e|et)\s+/iu;

/**
 * The languages a cell names, and everything else it says.
 * - `codes`: the languages, as codes, each once.
 * - `unknown`: what is not kept, in the order it was written, for the row to say: a part that
 *   is no language of the list, and what stood in brackets after one that is.
 * - `strangers`: how many of those are parts that named no language at all.
 * The cell as a whole is tried first ("Norwegian Bokmål"), then its parts between commas,
 * semicolons, slashes, dashes or "and", then its words ("en es"). No more are kept than a
 * profile takes: the others are given back with what was not understood.
 */
function languagesIn(
  text: string,
  lang: Lang,
): { codes: string[]; unknown: string[]; strangers: number } {
  const typed = clean(text);
  if (!says(typed)) return { codes: [], unknown: [], strangers: 0 };
  const whole = oneLanguage(typed, lang);
  let parts = whole ? [typed] : typed.split(BETWEEN_LANGUAGES).map(clean).filter(Boolean);
  // Words with nothing between them ("en es pt", "English Spanish"): only if every one is known.
  if (!whole && parts.length === 1) {
    const words = typed.split(" ");
    if (words.length > 1 && words.every((w) => oneLanguage(w, lang))) parts = words;
  }
  const codes: string[] = [];
  const unknown: string[] = [];
  let strangers = 0;
  for (const part of parts) {
    const { code, leftOut } = readLanguage(part, lang);
    if (!code) {
      unknown.push(part);
      strangers += 1;
    } else if (!codes.includes(code) && codes.length >= ROLE_INVITATIONS.listLanguages) {
      // One language more than a profile takes: the part is given back as it was written.
      unknown.push(part);
      strangers += 1;
    } else {
      if (!codes.includes(code)) codes.push(code);
      unknown.push(...leftOut);
    }
  }
  return { codes, unknown, strangers };
}

/**
 * The languages a cell names, as codes, each once, and what in it is not kept: what is no
 * language of the list, and what stood in brackets after one that is (languagesIn). Nothing a
 * person wrote about a language is dropped without being given back here.
 */
export function parseLanguages(text: string, lang: Lang): { codes: string[]; unknown: string[] } {
  const { codes, unknown } = languagesIn(text, lang);
  return { codes, unknown };
}

/* ------------------------------------------------------------------------------------------ */
/* The text as rows of cells                                                                  */
/* ------------------------------------------------------------------------------------------ */

/** What stands between the cells of a list: a tab (a spreadsheet), a comma, a semicolon. */
export type Separator = "tab" | "comma" | "semicolon" | "none";
const SEPARATORS: Record<Exclude<Separator, "none">, string> = {
  tab: "\t",
  comma: ",",
  semicolon: ";",
};

type RawRow = { line: number; cells: string[] };

/**
 * A cell as it was before it was made safe for a spreadsheet. The app writes a cell that could
 * run as a formula with an apostrophe before it (csvCell), and so do people in a spreadsheet:
 * the apostrophe is no part of what the cell says.
 */
const unguarded = (cell: string): string => cell.replace(/^'(?='*[=+\-@])/, "");

/**
 * The text cut into rows, and each row into cells at `sep` ("" for no separator: one cell to a
 * row). A cell that begins with a double quote runs to the quote that closes it, as
 * spreadsheets and CSV files write a value that holds the separator or a line break; a doubled
 * quote inside it is one quote. A quote that is never closed is an ordinary character. Empty
 * lines are left out.
 */
function cut(text: string, sep: string): RawRow[] {
  const rows: RawRow[] = [];
  let cells: string[] = [];
  let line = 1;
  let startLine = 1;
  let i = 0;
  const end = text.length;
  const finishRow = () => {
    // A line with no letter and no digit in it (empty, or only commas) is no row.
    if (cells.some((c) => /[\p{L}\p{N}]/u.test(c))) rows.push({ line: startLine, cells });
    cells = [];
  };
  while (i <= end) {
    // At the start of a cell.
    let cell = "";
    let j = i;
    while (j < end && text[j] === " ") j += 1;
    if (text[j] === '"') {
      // Look for the closing quote; without one the quote is a character like any other.
      let k = j + 1;
      let inside = "";
      let closed = false;
      while (k < end) {
        if (text[k] === '"') {
          if (text[k + 1] === '"') {
            inside += '"';
            k += 2;
            continue;
          }
          closed = true;
          break;
        }
        inside += text[k];
        k += 1;
      }
      if (closed) {
        line += (inside.match(/\n/g) ?? []).length;
        cell = inside;
        i = k + 1;
      }
    }
    // The rest of the cell, up to the separator or the end of the line.
    while (i < end && text[i] !== "\n" && !(sep && text[i] === sep)) {
      cell += text[i];
      i += 1;
    }
    cells.push(unguarded(clean(cell)));
    if (i >= end || text[i] === "\n") {
      finishRow();
      if (i >= end) break;
      line += 1;
      startLine = line;
    }
    i += 1;
  }
  return rows;
}

/**
 * Words an institution's name has, in the three languages and a few more, each as a word of
 * its own ("Laboratorio", not the "lab" in "Labrador").
 */
const AFFILIATION_WORDS = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:${[
    "universi[dt]\\p{L}*",
    "college",
    "colegio",
    "colégio",
    "school",
    "escuela",
    "escola",
    "école",
    "hochschule",
    "institut\\p{L}*",
    "polit[eé]c?n\\p{L}*",
    "polytechni\\p{L}*",
    "acad[eé]m\\p{L}*",
    "facul\\p{L}*",
    "depart\\p{L}*",
    "laborat\\p{L}*",
    "lab",
    "center",
    "centre",
    "centro",
    "museum",
    "museo",
    "museu",
    "library",
    "biblioteca",
    "foundation",
    "fundación",
    "fundação",
    "press",
    "inc",
    "ltd",
    "llc",
    "gmbh",
    "corp\\p{L}*",
    "company",
    "studio",
    "estudio",
    "estúdio",
    "collective",
    "colectivo",
    "coletivo",
    "independent\\p{L}*",
    "independiente",
    "independente",
    "freelance\\p{L}*",
    "organi[sz]ation",
    "organización",
    "organização",
    "association",
    "asociación",
    "associação",
    "society",
    "sociedad",
    "sociedade",
    "council",
    "consejo",
    "conselho",
    "ministry",
    "ministerio",
    "ministério",
    "consortium",
    "agency",
    "agencia",
    "agência",
    "hospital",
    "archives?",
    "archivo",
    "arquivo",
    "gallery",
    "galería",
    "galeria",
    "theatre",
    "theater",
    "teatro",
    "publish\\p{L}*",
    "editorial",
    "editora",
  ].join("|")})(?![\\p{L}\\p{N}])`,
  "iu",
);

/**
 * A word that is a language of the list. A short word with one capital ("Li", "An", "Ho") is
 * a name before it is a language's code: codes are written "li" or "LI".
 */
const languageWord = (cell: string): boolean =>
  oneLanguage(cell, "en") !== null && !/^\p{Lu}\p{Ll}{1,2}$/u.test(cell);

/**
 * Whether "first, given" before an address is one name, written family name first: both are a
 * few words of letters, and what stands before the comma is no institution, no country and no
 * language (those are a column of their own: "Colombia, Ana Pérez <ana@example.org>").
 */
const familyFirst = (first: string, given: string): boolean =>
  NAME_WORDS.test(first) &&
  NAME_WORDS.test(given) &&
  !AFFILIATION_WORDS.test(first) &&
  !countryCell(first, "en") &&
  !languageWord(first);

/** A name as it stands before an address in angle brackets: a few words, no digits. */
const NAME_WORDS = /^[\p{L}\p{M}][\p{L}\p{M}.'’-]*(?: [\p{L}\p{M}.'’-]+){0,3}$/u;
const ANGLE = /^(.*?)<\s*([^<>\s]+@[^<>\s]+)\s*>(.*)$/;

/** What wraps a name or an address and is no part of it: brackets, quotes, "mailto:". */
const bare = (text: string): string =>
  clean(
    text.replace(/mailto:\s*$/i, "").replace(/^[\s<>()[\]{}"'“”,;:]+|[\s<>()[\]{}"'“”,;:]+$/g, ""),
  );

/**
 * A cell that holds one address beside other words, in its three parts: what stands before
 * the address, the address, and what stands after it. Null for a cell that is an address and
 * nothing else, that has none, or that has several.
 */
function beside(cell: string): [string, string, string] | null {
  const found = addressesIn(cell);
  if (found.length !== 1) return null;
  const address = found[0] as string;
  const at = cell.indexOf(address);
  const before = bare(cell.slice(0, at));
  const after = bare(cell.slice(at + address.length).replace(/^\.+/, ""));
  return before || after ? [before, address, after] : null;
}

/**
 * The "To" line of an email, or lines like it: nothing but addresses, each alone or after a
 * name ("Ana Pérez <ana@example.org>"), with commas, semicolons, spaces or line breaks between
 * them. A name may be written family name first ("Pérez, Ana <ana@example.org>"). Null when
 * the text is anything else.
 */
function addressLines(text: string): RawRow[] | null {
  // A name before an address is short: the pattern looks no further back than that, so that a
  // long text that is no list of addresses is known for one at its first line.
  const unit =
    /[\s,;]*(?:("[^"\n]{0,120}"|[^<>@,;\n"]{0,120}(?:,[^<>@,;\n"]{0,120})?)\s{0,8}<\s{0,8}(?:mailto:)?([^<>\s@]{1,254}@[^<>\s@]{1,254})\s{0,8}>|(?:mailto:)?([^<>\s@,;:"]{1,254}@[^<>\s@,;:"]{1,254}))[\s,;]*/iy;
  const rows: RawRow[] = [];
  let at = 0;
  /** The line the next person begins on, counted as the text is gone through. */
  let line = 1;
  while (at < text.length) {
    unit.lastIndex = at;
    const match = unit.exec(text);
    if (!match || match[0].length === 0) return null;
    const name = clean((match[1] ?? "").replace(/^"|"$/g, ""));
    const address = match[2] ?? match[3] ?? "";
    // A name before an address is a few words, and an address alone is an address.
    const [before, after] = name.split(",").map((part) => part.trim());
    if (after === undefined ? name && !NAME_WORDS.test(name) : !familyFirst(before ?? "", after)) {
      return null;
    }
    const begins = match[0].search(/\S/);
    const lines = (part: string) => (part.match(/\n/g) ?? []).length;
    rows.push({
      line: line + lines(match[0].slice(0, begins)),
      cells: [name, address.replace(/\.+$/, "")],
    });
    line += lines(match[0]);
    at = match.index + match[0].length;
  }
  return rows.length > 0 ? rows : null;
}

/** How well a separator divides the text: the rows it divides, then the cells that are an address. */
function divides(rows: RawRow[]): [number, number, number] {
  let divided = 0;
  let addresses = 0;
  let cells = 0;
  for (const row of rows) {
    if (row.cells.length > 1) divided += 1;
    cells += row.cells.length;
    addresses += row.cells.filter(isAddress).length;
  }
  return [divided, addresses, cells];
}

/** The headings a first row may have, in English, Spanish and Portuguese, as `plain` writes them. */
const HEADINGS: Record<
  Exclude<ColumnRole, "none" | "name"> | "fullName" | "name",
  readonly string[]
> = {
  email: [
    "email",
    "e mail",
    "mail",
    "email address",
    "e mail address",
    "mail address",
    "address",
    "correo",
    "correo electronico",
    "correo e",
    "direccion de correo",
    "direccion de correo electronico",
    "direccion",
    "endereco de email",
    "endereco de e mail",
    "endereco eletronico",
    "correio eletronico",
    "endereco",
  ],
  fullName: [
    "full name",
    "nombre completo",
    "nombre y apellido",
    "nombre y apellidos",
    "nombres y apellidos",
    "nome completo",
    "nome e apelido",
    "nome e sobrenome",
  ],
  // A whole name, unless another column has the family name: then it is the given name.
  name: [
    "name",
    "names",
    "nombre",
    "nombres",
    "nome",
    "nomes",
    "reviewer",
    "revisor",
    "revisora",
    "person",
    "persona",
    "pessoa",
  ],
  givenName: [
    "first name",
    "firstname",
    "first",
    "given name",
    "given names",
    "forename",
    "primer nombre",
    "nombre de pila",
    "primeiro nome",
    "nome proprio",
  ],
  familyName: [
    "last name",
    "lastname",
    "last",
    "surname",
    "family name",
    "apellido",
    "apellidos",
    "apelido",
    "apelidos",
    "sobrenome",
    "sobrenomes",
    "ultimo nome",
  ],
  affiliation: [
    "affiliation",
    "affiliations",
    "institution",
    "organization",
    "organisation",
    "university",
    "employer",
    "company",
    "afiliacion",
    "filiacion",
    "institucion",
    "organizacion",
    "universidad",
    "entidad",
    "afiliacao",
    "filiacao",
    "instituicao",
    "organizacao",
    "universidade",
    "entidade",
  ],
  country: ["country", "country region", "country of residence", "nation", "pais"],
  languages: [
    "language",
    "languages",
    "language s",
    "languages spoken",
    "language spoken",
    "spoken languages",
    "speaks",
    "idioma",
    "idiomas",
    "idioma s",
    "idiomas hablados",
    "idiomas falados",
    "lengua",
    "lenguas",
    "lenguas habladas",
    "lingua",
    "linguas",
    "linguas faladas",
  ],
};

type Heading = keyof typeof HEADINGS;
const HEADING_OF = new Map<string, Heading>(
  (Object.entries(HEADINGS) as [Heading, readonly string[]][]).flatMap(([role, words]) =>
    words.map((word) => [word, role] as [string, Heading]),
  ),
);

/** A list as the page reads it: rows of cells, all as wide as the widest. */
export type Grid = {
  separator: Separator;
  /** The first row, when it was read as headings: it is used, and not invited. */
  headings: string[] | null;
  /** The rows of people, each with the line of the text it began on (from 1). */
  rows: { line: number; cells: string[] }[];
  /** How many columns there are. */
  width: number;
  /**
   * The columns that are the words written before an address in angle brackets ("Ana Pérez
   * <ana@example.org>"): what stands there is the person's name, beyond doubt.
   */
  named: number[];
};

export type ReadList =
  | { ok: true; grid: Grid }
  /**
   * Nothing to read; more rows than a list may have; more columns; or a piece of text longer
   * than anything about a person is (each says how many).
   */
  | { ok: false; problem: "empty" }
  | { ok: false; problem: "too_many"; rows: number }
  | { ok: false; problem: "too_wide"; columns: number }
  | { ok: false; problem: "too_long"; characters: number };

/** The most characters a pasted list may have: far more than 500 rows of people need. */
const MOST_CHARACTERS = 400_000;
/**
 * The most columns a list may have. What is known of a person is five things; a row with
 * hundreds of cells is something else that was pasted by mistake, and is not laid out.
 */
export const MOST_COLUMNS = 40;
/**
 * The most characters one cell may have. The longest thing kept about a person is an
 * affiliation of 300 characters; a cell with a name and an address in it is a few hundred. A
 * longer piece of text is something else, pasted by mistake.
 */
export const MOST_CELL = 1000;
/** A piece of text too long to be about a person. */
const tooLong = (characters: number): boolean => characters > MOST_CELL;

/**
 * How much there is, before anything is built from it: how many lines hold something, and how
 * long the longest piece of text is between two of the things that can stand between cells (a
 * tab, a comma, a semicolon, a line break). One pass, which keeps nothing.
 */
function measure(text: string): { lines: number; longest: number } {
  let lines = 0;
  let longest = 0;
  let piece = 0;
  let held = false;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    // 10 line feed, 9 tab, 44 comma, 59 semicolon.
    if (c === 10 || c === 9 || c === 44 || c === 59) {
      if (piece > longest) longest = piece;
      piece = 0;
      if (c === 10) {
        if (held) lines += 1;
        held = false;
      }
    } else {
      piece += 1;
      // 32 space.
      if (c !== 32) held = true;
    }
  }
  if (piece > longest) longest = piece;
  if (held) lines += 1;
  return { lines, longest };
}

/** Whether the cells of a row are headings: none holds an address, and one is a known word. */
const isHeadings = (cells: readonly string[]): boolean =>
  cells.every((c) => addressesIn(c).length === 0) && cells.some((c) => HEADING_OF.has(plain(c)));

/** Whether a text begins with a row of headings, whatever stands between its cells. */
function headed(text: string): boolean {
  const first = text.split("\n", 30).find((line) => /\S/.test(line)) ?? "";
  return ["\t", ",", ";"].some((sep) => isHeadings(cut(first, sep)[0]?.cells ?? []));
}

/**
 * The pasted text as a grid.
 * - Its separator is the tab if it has tabs (rows copied from a spreadsheet); else the comma
 *   or the semicolon, whichever divides it better; a line the list's separator does not divide
 *   is divided by the other, if it has it.
 * - A cell that holds a name and an address ("Ana Pérez <ana@example.org>") becomes two
 *   columns, in every row.
 * - The first row is taken for headings when it holds no address and one of its cells is a
 *   heading the page knows.
 */
export function readList(text: string): ReadList {
  // Refused before anything is built from it: a text far longer than a list of people is.
  if (text.length > MOST_CHARACTERS) {
    return { ok: false, problem: "too_many", rows: measure(text.replace(/\r\n?/g, "\n")).lines };
  }
  const raw = text
    .replace(/^\u{FEFF}/u, "")
    .replace(/\r\n?|[\u{2028}\u{2029}]/gu, "\n")
    .replace(/\u{A0}/gu, " ")
    // A name in a writer's quotes is a name in quotes.
    .replace(/[\u{201C}\u{201D}]/gu, '"');
  if (!/\S/.test(raw)) return { ok: false, problem: "empty" };
  // And so are: a piece of text too long to be about a person, and more lines than a list has
  // rows. (A cell in quotes may run over several lines: then the rows are counted below.)
  const size = measure(raw);
  if (tooLong(size.longest)) {
    return { ok: false, problem: "too_long", characters: size.longest };
  }
  if (!raw.includes('"')) {
    const people = size.lines - (headed(raw) ? 1 : 0);
    if (people > ROLE_INVITATIONS.listRows) return { ok: false, problem: "too_many", rows: people };
  }

  let separator: Separator = "none";
  let rows: RawRow[];
  const addresses = raw.includes("\t") ? null : addressLines(raw);
  if (addresses) {
    rows = addresses;
  } else if (raw.includes("\t")) {
    separator = "tab";
    rows = cut(raw, "\t");
  } else {
    const byComma = cut(raw, ",");
    const bySemicolon = cut(raw, ";");
    const [c, s] = [divides(byComma), divides(bySemicolon)];
    if (c[0] === 0 && s[0] === 0) {
      rows = cut(raw, "");
    } else {
      const semicolon = s[0] !== c[0] ? s[0] > c[0] : s[1] !== c[1] ? s[1] > c[1] : s[2] > c[2];
      separator = semicolon ? "semicolon" : "comma";
      rows = semicolon ? bySemicolon : byComma;
    }
  }
  if (!addresses && separator !== "none") {
    // A line the separator does not divide is divided by another one that it has.
    const others = (["comma", "semicolon"] as const).filter((x) => x !== separator);
    rows = rows.map((row) => {
      if (row.cells.length !== 1) return row;
      for (const other of others) {
        const again = cut(row.cells[0] as string, SEPARATORS[other])[0];
        if (again && again.cells.length > 1) return { line: row.line, cells: again.cells };
      }
      return row;
    });
    // A family name, a comma, and the given name before the address: one name, not two cells.
    rows = rows.map((row) => {
      const [first, second, ...rest] = row.cells;
      if (first === undefined || second === undefined) return row;
      const angle = ANGLE.exec(second);
      const given = clean(angle?.[1] ?? "");
      const joins = angle !== null && familyFirst(first, given);
      return joins ? { line: row.line, cells: [`${first}, ${second}`, ...rest] } : row;
    });
  }
  if (rows.length === 0) return { ok: false, problem: "empty" };

  // Headings: a first row without an address that has a heading the page knows.
  let headings: string[] | null = null;
  const first = rows[0] as RawRow;
  if (!addresses && isHeadings(first.cells)) {
    headings = first.cells;
    rows = rows.slice(1);
    if (rows.length === 0) return { ok: false, problem: "empty" };
  }
  if (rows.length > ROLE_INVITATIONS.listRows) {
    return { ok: false, problem: "too_many", rows: rows.length };
  }
  // A cell may hold the commas of a list that is divided by tabs: measured again as it is.
  let longest = 0;
  for (const r of rows) for (const c of r.cells) if (c.length > longest) longest = c.length;
  if (tooLong(longest)) return { ok: false, problem: "too_long", characters: longest };

  // A column in which a cell holds an address beside other words ("Ana Pérez
  // <ana@example.org>", "ana@example.org (Ana Pérez)") becomes three columns, for every row:
  // what stands before the address, the address, and what stands after it.
  let width = rows.reduce((most, r) => Math.max(most, r.cells.length), headings?.length ?? 0);
  if (width > MOST_COLUMNS) return { ok: false, problem: "too_wide", columns: width };
  /** Columns of names beyond doubt, as they are numbered once every column is in its place. */
  let named: number[] = addresses ? [0] : [];
  for (let col = width - 1; col >= 0; col--) {
    if (!rows.some((r) => beside(r.cells[col] ?? "") !== null)) continue;
    // The columns to its right move two places; and the words before an address in angle
    // brackets, where most of its cells are written so, are the name.
    const angled = rows.filter((r) => ANGLE.test(r.cells[col] ?? "")).length;
    const written = rows.filter((r) => (r.cells[col] ?? "") !== "").length;
    named = named.map((n) => (n > col ? n + 2 : n));
    if (angled * 2 >= written) named.push(col);
    const split = (cell: string): [string, string, string] =>
      beside(cell) ?? (addressesIn(cell).length > 0 ? ["", cell, ""] : [cell, "", ""]);
    rows = rows.map((r) => {
      const cells = [...r.cells];
      while (cells.length <= col) cells.push("");
      cells.splice(col, 1, ...split(cells[col] as string));
      return { line: r.line, cells };
    });
    if (headings) {
      const cells = [...headings];
      while (cells.length <= col) cells.push("");
      const heading = cells[col] as string;
      // A heading for the address belongs to the address; any other to the name before it.
      cells.splice(
        col,
        1,
        ...(HEADING_OF.get(plain(heading)) === "email" ? ["", heading, ""] : [heading, "", ""]),
      );
      headings = cells;
    }
    width += 2;
  }
  // A column with nothing in it, in any row, is no column.
  for (let col = width - 1; col >= 0; col--) {
    if (rows.some((r) => (r.cells[col] ?? "") !== "")) continue;
    for (const r of rows) r.cells.splice(col, 1);
    headings?.splice(col, 1);
    named = named.filter((n) => n !== col).map((n) => (n > col ? n - 1 : n));
    width -= 1;
  }
  const wide = (cells: string[]) => [
    ...cells,
    ...Array.from({ length: width - cells.length }, () => ""),
  ];
  return {
    ok: true,
    grid: {
      separator,
      headings: headings ? wide(headings) : null,
      rows: rows.map((r) => ({ line: r.line, cells: wide(r.cells) })),
      width,
      named: named.sort((a, b) => a - b),
    },
  };
}

/* ------------------------------------------------------------------------------------------ */
/* What each column holds                                                                     */
/* ------------------------------------------------------------------------------------------ */

/** What a column of the list is taken for. Each but "none" belongs to one column at most. */
export type ColumnRole =
  | "email"
  | "name"
  | "givenName"
  | "familyName"
  | "affiliation"
  | "country"
  | "languages"
  | "none";

export const COLUMN_ROLES: readonly ColumnRole[] = [
  "email",
  "name",
  "givenName",
  "familyName",
  "affiliation",
  "country",
  "languages",
  "none",
];

/** A cell that reads as a person's name: a few words of letters, with one comma at most. */
function nameLike(cell: string, lang: Lang): boolean {
  const words = cell.replace(",", " ").replace(/ {2,}/g, " ").trim();
  return (
    cell.length <= 80 &&
    (cell.match(/,/g) ?? []).length <= 1 &&
    /^["(]?[\p{L}\p{M}][\p{L}\p{M}.'’"()-]*(?: [\p{L}\p{M}.'’"()-]+){0,5}$/u.test(words) &&
    !AFFILIATION_WORDS.test(cell) &&
    !countryCell(cell, lang) &&
    !languageWord(cell)
  );
}

/**
 * Text a person wrote: letters in it, and neither an address, nor a link, nor a number, nor a
 * spreadsheet's formula.
 */
const wordy = (cell: string): boolean =>
  /\p{L}/u.test(cell) &&
  !cell.includes("@") &&
  !/^https?:|^www\.|^=/i.test(cell) &&
  !TITLE.test(cell);

/** A column of these is how people are addressed, not what they are called. */
const TITLE =
  /^(?:dr|dra|prof|profa|professor|professora|profesor|profesora|mr|mrs|ms|mx|miss|sr|sra|srta|mtro|mtra|lic|ing)\.?[ªº]?$/iu;

/**
 * Two columns the page could not tell apart, and what it took them for: the usual order (the
 * name, then the affiliation), or a given name and a family name. The page says so at the
 * columns, so that the chair checks them.
 */
export type Unsure = {
  columns: [number, number];
  taken: "name_affiliation" | "given_family";
};

/** A name written family name first: "Pérez, Ana". */
const familyGiven = (cell: string): boolean => {
  const [first, given, more] = cell.split(",").map((part) => part.trim());
  return more === undefined && given !== undefined && familyFirst(first ?? "", given);
};

/**
 * What each column of a list holds: by its heading where the first row is headings and the
 * heading is one the page knows, and otherwise by what is in it.
 * - The address: the column in which most cells hold an address.
 * - The country and the languages: a column in which half the cells or more are a country, or
 *   name languages, of the lists the app has. Capitals decide between the two codes ("ES" is
 *   Spain, "es" is Spanish).
 * - The affiliation, where it is plain: a column in which half the cells or more have a word
 *   institutions are called by.
 * - The name, where it is plain: the words before an address in angle brackets, or a column of
 *   names written family name first ("Pérez, Ana").
 * - Between a name and an affiliation NOTHING IS DECIDED SILENTLY. Where one of the two is
 *   plain, the other column of text is the other. Where neither is, two columns that could each
 *   be either are taken in the usual order (the first is the name, the second the
 *   affiliation), or for a given name and a family name if both hold single words, and
 *   `unsure` names the two, for the page to say so.
 * Whatever is not recognized is "none": it is shown, and not used.
 */
export function recognizeList(
  grid: Grid,
  lang: Lang,
): { roles: ColumnRole[]; unsure: Unsure | null } {
  const roles: ColumnRole[] = Array.from({ length: grid.width }, () => "none");
  /** Columns whose heading says what they are: what is in them decides nothing. */
  const headed = new Set<number>();
  const taken = (role: ColumnRole) => roles.includes(role);
  const free = (col: number) => roles[col] === "none" && !headed.has(col);

  if (grid.headings) {
    const found = grid.headings.map((h) => HEADING_OF.get(plain(h)));
    const family = found.includes("familyName");
    const given = found.includes("givenName");
    found.forEach((heading, col) => {
      if (!heading) return;
      const role: ColumnRole =
        heading === "fullName"
          ? "name"
          : heading === "name"
            ? family && !given
              ? "givenName"
              : "name"
            : heading;
      // A second column with the same heading (two addresses) is shown, and not used.
      if (!taken(role)) roles[col] = role;
      headed.add(col);
    });
  }

  const columns = Array.from({ length: grid.width }, (_, col) =>
    // A cell that says nothing (empty, or a dash) decides nothing.
    grid.rows.map((r) => says(r.cells[col] ?? "")).filter((c) => c !== ""),
  );
  const share = (col: number, is: (cell: string) => boolean): number => {
    const cells = columns[col] as string[];
    return cells.length === 0 ? 0 : cells.filter(is).length / cells.length;
  };
  /** The free column in which the largest share of cells passes, if that share is enough. */
  const best = (is: (cell: string) => boolean, enough: number, among = free): number | null => {
    let at: number | null = null;
    let most = 0;
    for (let col = 0; col < grid.width; col++) {
      if (!among(col)) continue;
      const s = share(col, is);
      if (s >= enough && s > most) {
        at = col;
        most = s;
      }
    }
    return at;
  };
  const give = (role: ColumnRole, col: number | null) => {
    if (col !== null && !taken(role)) roles[col] = role;
  };

  // A name that fits several countries is still a country's name: the column is the country's.
  const isCountry = (cell: string) => countryCell(cell, lang);
  const isLanguages = (cell: string) => {
    // What a language's brackets say ("Portuguese (Brazil)") does not make the cell less a
    // cell of languages: only a part that names no language at all does.
    const { codes, strangers } = languagesIn(cell, lang);
    // A column of short words with one capital ("Li", "An") is names before it is codes.
    return codes.length > 0 && strangers === 0 && !/^\p{Lu}\p{Ll}{1,2}$/u.test(cell);
  };

  if (!taken("email")) {
    give(
      "email",
      best((c) => addressesIn(c).length > 0, 0.5),
    );
  }
  if (!taken("country")) {
    // A column that is as much languages as countries is languages, unless it is codes in
    // capitals: "ES", "PT" and "BR" are countries, "es" and "pt" languages.
    const col = best(
      isCountry,
      0.5,
      (c) => free(c) && share(c, isCountry) >= share(c, isLanguages),
    );
    give("country", col);
  }
  if (!taken("languages")) give("languages", best(isLanguages, 0.5));
  // Plainly institutions: half the cells or more have a word institutions are called by.
  if (!taken("affiliation")) {
    give(
      "affiliation",
      best((c) => AFFILIATION_WORDS.test(c), 0.5),
    );
  }

  let unsure: Unsure | null = null;
  const named = taken("name") || taken("givenName") || taken("familyName");
  const texts = Array.from({ length: grid.width }, (_, col) => col).filter(
    (col) => free(col) && share(col, wordy) >= 0.6,
  );
  const words = (col: number) => {
    const cells = columns[col] as string[];
    return cells.reduce((n, c) => n + c.split(" ").length, 0) / Math.max(1, cells.length);
  };
  if (!named) {
    // Plainly the name: the words before an address, or names written family name first.
    const plainly = texts.find((col) => grid.named.includes(col) || share(col, familyGiven) >= 0.5);
    const names = texts.filter((col) => share(col, (c) => nameLike(c, lang)) >= 0.6);
    const [a, b] = names as [number | undefined, number | undefined];
    const single = (col: number) => words(col) <= 1.6;
    if (plainly !== undefined) {
      roles[plainly] = "name";
    } else if (a !== undefined && b === a + 1 && single(a) && single(b)) {
      // Two columns of single words side by side: a given name and a family name, most
      // often. Without headings and without a column that is plainly the affiliation, the
      // second could as well be where they work ("Ana", "Brown"): the page says so.
      roles[a] = "givenName";
      roles[b] = "familyName";
      if (!grid.headings && !taken("affiliation"))
        unsure = { columns: [a, b], taken: "given_family" };
    } else if (a !== undefined) {
      roles[a] = "name";
      // Another column that reads like names, with nothing to say which of the two is the
      // name: the usual order, said plainly.
      if (b !== undefined && !grid.headings && !taken("affiliation")) {
        roles[b] = "affiliation";
        unsure = { columns: [a, b], taken: "name_affiliation" };
      }
    }
  }
  if (!taken("affiliation") && !grid.headings) {
    // What is left of the text, once the name is known, is where they work: it reads like no
    // name, or the name is plain. Under headings it is not taken for anything: a column the
    // page has no word for ("Notes") is left alone.
    const left = texts.find((col) => roles[col] === "none");
    if (left !== undefined && (taken("name") || taken("givenName"))) roles[left] = "affiliation";
  }
  return { roles, unsure };
}

/** What each column of a list holds (recognizeList, without what it was unsure of). */
export const recognizeColumns = (grid: Grid, lang: Lang): ColumnRole[] =>
  recognizeList(grid, lang).roles;

/**
 * The roles once the chair says that column `col` holds `role`: the column that had that role,
 * if another did, holds nothing the page uses any more. A whole name and its two halves do not
 * go together: choosing one sets the other aside.
 */
export function withRole(
  roles: readonly ColumnRole[],
  col: number,
  role: ColumnRole,
): ColumnRole[] {
  const halves: ColumnRole[] = ["givenName", "familyName"];
  return roles.map((was, i) => {
    if (i === col) return role;
    if (role === "none") return was;
    if (was === role) return "none";
    if (role === "name" && halves.includes(was)) return "none";
    if (halves.includes(role) && was === "name") return "none";
    return was;
  });
}

/* ------------------------------------------------------------------------------------------ */
/* Each row as it would be sent                                                               */
/* ------------------------------------------------------------------------------------------ */

/** A row as text, one value for each thing the page asks: what its edit form holds. */
export type RowText = {
  email: string;
  name: string;
  affiliation: string;
  country: string;
  languages: string;
};

/** Why a row cannot be sent as it is, whatever else is known. */
export type RowProblem = "no_address" | "bad_address" | "several_addresses" | "too_long";

/** One person of the list, as the page understood them and as they would be sent. */
export type ListRow = {
  /** The line of the pasted text the row began on. */
  line: number;
  /** The address, in small letters as the server keeps it; "" when the row has none it can use. */
  email: string;
  name: string;
  affiliation: string;
  /** The country's two-letter code, or null. */
  country: string | null;
  /** What the row says for a country that was not understood; "" when it says none. */
  countryUnknown: string;
  /**
   * Set where that name fits more than one country: the countries it fits (their codes), and
   * the key a choice among them is kept under. The row has no country until the chair says.
   */
  countryChoice: { key: string; candidates: string[] } | null;
  /** The languages' codes. */
  languages: string[];
  /** What the row says for languages that is no language of the list. */
  languagesUnknown: string[];
  problem: RowProblem | null;
  /** The row as text, for its edit form. */
  text: RowText;
};

/** Endings of a name that are no given name: "Ana Pérez, PhD" is not "PhD Ana Pérez". */
const AFTER_A_NAME =
  /^(?:ph\.?\s?d\.?|m\.?d\.?|m\.?a\.?|m\.?sc\.?|m\.?f\.?a\.?|jr\.?|sr\.?|ii|iii|iv|dr\.?|prof\.?)$/i;

/**
 * A person's name as it is kept: "Pérez, Ana" is Ana Pérez. A name with two commas, or with a
 * title after its one comma, stays as it was written. Read again, a name is the same name.
 */
export function personName(text: string): string {
  // A name in quotes is the name: "Ana Pérez". (Until none is left: read again, a name is the
  // same name.)
  let unquoted = clean(text);
  for (;;) {
    const inside = /^["“'](.*)["”']$/.exec(unquoted)?.[1];
    if (inside === undefined) break;
    unquoted = inside.trim();
  }
  const typed = says(unquoted);
  const parts = typed.split(",").map((p) => p.trim());
  // "Smith, John, PhD" is John Smith, PhD.
  const title = parts.length === 3 && AFTER_A_NAME.test(parts[2] as string) ? parts.pop() : null;
  if (parts.length !== 2) return typed;
  const [family, given] = parts as [string, string];
  // Turned round only where both are the words of a name: a comma in anything else (a formula,
  // an address, a sentence) is a comma.
  if (!NAME_WORDS.test(family) || !NAME_WORDS.test(given) || AFTER_A_NAME.test(given)) {
    return typed;
  }
  return `${given} ${family}${title ? `, ${title}` : ""}`;
}

/**
 * A row from its text: what the server would be sent, what was not understood, and what keeps
 * it from being sent. The same reading serves a row of the pasted list and a row the chair
 * has corrected by hand.
 */
export function understand(
  text: RowText,
  line: number,
  lang: Lang,
  /** Which country the chair said a name means, where it fits several (readCountry). */
  meant?: ReadonlyMap<string, string>,
): ListRow {
  const found = addressesIn(text.email);
  const typedAddress = clean(text.email);
  const address = found.length === 1 ? (found[0] as string) : "";
  const name = personName(text.name);
  const affiliation = says(clean(text.affiliation));
  const countryText = says(clean(text.country));
  const read = readCountry(countryText, lang, meant);
  const country = read.code;
  const languages = parseLanguages(text.languages, lang);
  const problem: RowProblem | null =
    found.length > 1
      ? "several_addresses"
      : found.length === 0
        ? typedAddress.includes("@")
          ? "bad_address"
          : "no_address"
        : !isAddress(address)
          ? "bad_address"
          : name.length > LIMITS.name || affiliation.length > LIMITS.affiliation
            ? "too_long"
            : null;
  const email = problem === null || problem === "too_long" ? address.toLowerCase() : "";
  return {
    line,
    email,
    name,
    affiliation,
    country,
    countryUnknown: country === null ? countryText : "",
    countryChoice:
      country === null && read.candidates.length > 0
        ? { key: read.key, candidates: read.candidates }
        : null,
    languages: languages.codes,
    languagesUnknown: languages.unknown,
    problem,
    text: {
      email: found.length > 0 ? found.join(", ") : typedAddress,
      name,
      affiliation,
      country: country === null ? countryText : countryAsText(country, lang, meant),
      languages: [...languages.codes.map((c) => languageName(c, lang)), ...languages.unknown].join(
        ", ",
      ),
    },
  };
}

/**
 * Every row of a list as it would be sent, by what each column was taken for. The address is
 * the one thing found wherever it stands: a row whose address column holds none is given the
 * address written elsewhere in it, if there is exactly one.
 */
export function listRows(
  grid: Grid,
  roles: readonly ColumnRole[],
  lang: Lang,
  meant?: ReadonlyMap<string, string>,
): ListRow[] {
  const at = (role: ColumnRole) => roles.indexOf(role);
  const cols = {
    email: at("email"),
    name: at("name"),
    given: at("givenName"),
    family: at("familyName"),
    affiliation: at("affiliation"),
    country: at("country"),
    languages: at("languages"),
  };
  return grid.rows.map((row) => {
    const cell = (col: number) => (col < 0 ? "" : (row.cells[col] ?? ""));
    let email = cell(cols.email);
    if (addressesIn(email).length === 0) {
      const elsewhere = row.cells.flatMap((c, col) => (col === cols.email ? [] : addressesIn(c)));
      const distinct = [...new Map(elsewhere.map((a) => [a.toLowerCase(), a])).values()];
      if (distinct.length > 0) email = distinct.join(", ");
    }
    const whole = cell(cols.name);
    const halves = [cell(cols.given), cell(cols.family)].filter(Boolean).join(" ");
    return understand(
      {
        email,
        name: whole || halves,
        affiliation: cell(cols.affiliation),
        country: cell(cols.country),
        languages: cell(cols.languages),
      },
      row.line,
      lang,
      meant,
    );
  });
}

/**
 * What a chair corrected in one row, detail by detail: only the details the chair changed.
 * Every other detail of the row goes on following the columns as they stand, so that what is
 * shown is what the columns and the chair's own corrections say, and nothing left over from
 * an earlier reading of the columns.
 */
export type RowEdit = Partial<RowText>;

const DETAILS: readonly (keyof RowText)[] = [
  "email",
  "name",
  "affiliation",
  "country",
  "languages",
];

/**
 * The corrections once the chair has left a row's form. `typed` is what the form holds, `row`
 * the row as the columns give it (without any correction), and `before` what was corrected
 * earlier. A detail is a correction while it is not what the columns give; one the chair put
 * back as it was is no correction any more.
 */
export function editOf(
  row: ListRow,
  typed: RowText,
  shown: RowText,
  before: RowEdit = {},
): RowEdit {
  const edit: RowEdit = {};
  for (const detail of DETAILS) {
    // Left as the form showed it: what it was before stays (a correction, or none).
    if (typed[detail] === shown[detail]) {
      if (before[detail] !== undefined) edit[detail] = before[detail];
    } else if (typed[detail] !== row.text[detail]) {
      edit[detail] = typed[detail];
    }
  }
  return edit;
}

/** A row with the chair's corrections laid over what the columns give. */
export function withEdit(
  row: ListRow,
  edit: RowEdit | undefined,
  lang: Lang,
  meant?: ReadonlyMap<string, string>,
): ListRow {
  if (!edit || Object.keys(edit).length === 0) return row;
  return understand({ ...row.text, ...edit }, row.line, lang, meant);
}

/** Why a row is set apart from the ones that will be sent. */
export type Unusable =
  | RowProblem
  /** An earlier row of the list has the same address. */
  | "twice"
  /** The address already reviews for the conference, or has an invitation to review waiting. */
  | "already_reviewer"
  | "already_invited"
  /** A test person's address (spec 04): nobody is invited at one. */
  | "test_address";

/**
 * For each row, why it cannot be used, or null. `known` is what the People page already shows
 * the chair: who reviews for the conference, and who has an invitation to review waiting.
 * Nothing is asked of the server for this.
 */
export function checkRows(
  rows: readonly ListRow[],
  known: { reviewers: ReadonlySet<string>; invited: ReadonlySet<string> },
): (Unusable | null)[] {
  const seen = new Set<string>();
  return rows.map((row) => {
    if (row.problem && row.problem !== "too_long") return row.problem;
    const twice = seen.has(row.email);
    seen.add(row.email);
    if (twice) return "twice";
    if (isTestAddress(row.email)) return "test_address";
    if (known.reviewers.has(row.email)) return "already_reviewer";
    if (known.invited.has(row.email)) return "already_invited";
    return row.problem;
  });
}

/** The three languages an invitation can be written in. */
const MAIL_LANGS: readonly Lang[] = ["en", "es", "pt"];

/**
 * The language of the email to one person: the one chosen for the list; or, where the chair
 * asked for each person's own, the first of the row's languages that an invitation can be
 * written in, and the chosen one for a row that names none of the three.
 */
export function mailLanguage(row: Pick<ListRow, "languages">, chosen: Lang, own: boolean): Lang {
  if (!own) return chosen;
  return (row.languages.find((code) => MAIL_LANGS.includes(code as Lang)) as Lang) ?? chosen;
}

/** One person as the request that sends the list carries them (RoleInvitationListRow). */
export type SentRow = {
  email: string;
  name?: string;
  affiliation?: string;
  country?: string;
  languages: string[];
  lang: Lang;
};

/**
 * A row as it is sent: the address, what the chairs typed that was understood, and the
 * language of the email. What was not understood is not sent.
 */
export function sentRow(row: ListRow, lang: Lang): SentRow {
  return {
    email: row.email,
    ...(row.name ? { name: row.name } : {}),
    ...(row.affiliation ? { affiliation: row.affiliation } : {}),
    ...(row.country ? { country: row.country } : {}),
    languages: row.languages,
    lang,
  };
}

/**
 * A value as one cell of the text that is given back: in quotes, and written so that a
 * spreadsheet cannot run it (csvCell, which the app's CSV exports use). A value that begins
 * with an apostrophe before such a character gets one more, so that taking the safe form off
 * again (unguarded) gives the value back as it was.
 */
const safeCell = (value: string): string => csvCell(/^'+[=+\-@]/.test(value) ? `'${value}` : value);

/**
 * Rows given back as text, to paste again another day (the ones over the day's limit).
 * - The first line is headings, so that every column is read again as what it is.
 * - Countries and languages are written by the names the page reads back; a country whose
 *   name alone fits several is written by its code.
 * - Pasted into a spreadsheet instead, no cell runs as a formula; pasted here, it is read
 *   again as the same rows.
 */
export function listAsText(rows: readonly ListRow[], lang: Lang): string {
  const lines = rows.map((row) =>
    [
      row.email,
      row.name,
      row.affiliation,
      row.country === null ? "" : countryAsText(row.country, lang),
      row.languages.map((code) => languageName(code, lang)).join("; "),
    ]
      .map(safeCell)
      .join(","),
  );
  return ["Email,Name,Affiliation,Country,Languages", ...lines].join("\n");
}

/**
 * Text cut short for showing, with an ellipsis: what a row holds that is no address, or far
 * too long, is shown by its beginning. The text itself is cut, so that a screen reader is
 * read the short text too.
 */
export function shortened(text: string, most = 80): string {
  const chars = Array.from(text);
  return chars.length > most ? `${chars.slice(0, most - 1).join("")}…` : text;
}
