import {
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
 * Names people write for a country that are not the names the lists have. Each stands for one
 * country and no other; a name that could be two countries ("Korea", "Congo") is not here, and
 * is shown as not understood.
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
  britain: "GB",
  england: "GB",
  scotland: "GB",
  wales: "GB",
  "northern ireland": "GB",
  "gran bretana": "GB",
  "gra bretanha": "GB",
  inglaterra: "GB",
  escocia: "GB",
  "the netherlands": "NL",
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

/**
 * The country a cell names, as its two-letter code, or null: a name in any of the app's three
 * languages, a code of the list in capitals ("CO"), or one of the few other names above.
 */
export function parseCountry(text: string, lang: Lang): string | null {
  const typed = clean(text);
  if (!typed) return null;
  // As it is written ("EE. UU." ends in a dot), then without what may follow it in a list.
  const listed = countryCode(typed, lang) ?? countryCode(typed.replace(/[.,;]+$/, ""), lang);
  if (listed) return listed;
  const also = COUNTRY_ALSO[plain(typed)];
  return also && COUNTRY_CODES.includes(also) ? also : null;
}

/** Names people write for a language that the lists do not have. */
const LANGUAGE_ALSO: Readonly<Record<string, string>> = {
  castellano: "es",
  castilian: "es",
  castelhano: "es",
  mandarin: "zh",
  "mandarin chinese": "zh",
  mandarim: "zh",
  cantonese: "zh",
  farsi: "fa",
  "brazilian portuguese": "pt",
  "portugues brasileiro": "pt",
  "portugues de brasil": "pt",
  "portugues do brasil": "pt",
};

/** One language by its name in any of the app's languages, or by its code in the list. */
function oneLanguage(text: string, lang: Lang): string | null {
  const typed = clean(text);
  if (!typed) return null;
  const without = clean(typed.replace(/\([^()]*\)/g, " "));
  return (
    languageCode(typed, lang) ??
    (without ? languageCode(without, lang) : null) ??
    LANGUAGE_ALSO[plain(without || typed)] ??
    null
  );
}

/** What stands between two languages in one cell: punctuation, or "and" in the three languages. */
const BETWEEN_LANGUAGES = /\s*[,;/|·&+\n]\s*|\s+(?:and|y|e|et)\s+/iu;

/**
 * The languages a cell names, as codes, each once, and what in it is no language of the list.
 * The cell as a whole is tried first ("Norwegian Bokmål"), then its parts between commas,
 * semicolons, slashes or "and", then its words ("en es"). No more are kept than a profile takes:
 * the others are given back with what was not understood.
 */
export function parseLanguages(text: string, lang: Lang): { codes: string[]; unknown: string[] } {
  const typed = clean(text);
  if (!says(typed)) return { codes: [], unknown: [] };
  const whole = oneLanguage(typed, lang);
  let parts = whole ? [typed] : typed.split(BETWEEN_LANGUAGES).map(clean).filter(Boolean);
  // Words with nothing between them ("en es pt", "English Spanish"): only if every one is known.
  if (!whole && parts.length === 1) {
    const words = typed.split(" ");
    if (words.length > 1 && words.every((w) => oneLanguage(w, lang))) parts = words;
  }
  const codes: string[] = [];
  const unknown: string[] = [];
  for (const part of parts) {
    const code = oneLanguage(part, lang);
    if (!code) unknown.push(part);
    else if (codes.includes(code)) continue;
    else if (codes.length >= ROLE_INVITATIONS.listLanguages) unknown.push(part);
    else codes.push(code);
  }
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
    cells.push(clean(cell));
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
  parseCountry(first, "en") === null &&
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
};

export type ReadList =
  | { ok: true; grid: Grid }
  /** Nothing to read; more rows than a list may have; or more columns (each says how many). */
  | { ok: false; problem: "empty" }
  | { ok: false; problem: "too_many"; rows: number }
  | { ok: false; problem: "too_wide"; columns: number };

/** The most characters a pasted list may have: far more than 500 rows of people need. */
const MOST_CHARACTERS = 400_000;
/**
 * The most columns a list may have. What is known of a person is five things; a row with
 * hundreds of cells is something else that was pasted by mistake, and is not laid out.
 */
export const MOST_COLUMNS = 40;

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
  const raw = text
    .replace(/^\u{FEFF}/u, "")
    .replace(/\r\n?|[\u{2028}\u{2029}]/gu, "\n")
    .replace(/\u{A0}/gu, " ")
    // A name in a writer's quotes is a name in quotes.
    .replace(/[\u{201C}\u{201D}]/gu, '"');
  if (!/\S/.test(raw)) return { ok: false, problem: "empty" };
  if (raw.length > MOST_CHARACTERS) {
    return { ok: false, problem: "too_many", rows: raw.split("\n").length };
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
  if (
    !addresses &&
    first.cells.every((c) => addressesIn(c).length === 0) &&
    first.cells.some((c) => HEADING_OF.has(plain(c)))
  ) {
    headings = first.cells;
    rows = rows.slice(1);
    if (rows.length === 0) return { ok: false, problem: "empty" };
  }
  if (rows.length > ROLE_INVITATIONS.listRows) {
    return { ok: false, problem: "too_many", rows: rows.length };
  }

  // A column in which a cell holds an address beside other words ("Ana Pérez
  // <ana@example.org>", "ana@example.org (Ana Pérez)") becomes three columns, for every row:
  // what stands before the address, the address, and what stands after it.
  let width = rows.reduce((most, r) => Math.max(most, r.cells.length), headings?.length ?? 0);
  if (width > MOST_COLUMNS) return { ok: false, problem: "too_wide", columns: width };
  for (let col = width - 1; col >= 0; col--) {
    if (!rows.some((r) => beside(r.cells[col] ?? "") !== null)) continue;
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
    parseCountry(cell, lang) === null &&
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
 * What each column of a list holds: by its heading where the first row is headings and the
 * heading is one the page knows, and otherwise by what is in it.
 * - The address: the column in which most cells hold an address.
 * - The country and the languages: a column in which half the cells or more are a country, or
 *   name languages, of the lists the app has. Capitals decide between the two codes ("ES" is Spain,
 *   "es" is Spanish).
 * - The affiliation: a column with the words institutions are called by; or else the column of
 *   text that is left once the name is found.
 * - The name: the first column of names. Two columns of single names side by side are the
 *   given name and the family name.
 * Whatever is not recognized is "none": it is shown, and not used.
 */
export function recognizeColumns(grid: Grid, lang: Lang): ColumnRole[] {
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

  const isCountry = (cell: string) => parseCountry(cell, lang) !== null;
  const isLanguages = (cell: string) => {
    const { codes, unknown } = parseLanguages(cell, lang);
    // A column of short words with one capital ("Li", "An") is names before it is codes.
    return codes.length > 0 && unknown.length === 0 && !/^\p{Lu}\p{Ll}{1,2}$/u.test(cell);
  };

  if (!taken("email"))
    give(
      "email",
      best((c) => addressesIn(c).length > 0, 0.5),
    );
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
  if (!taken("affiliation"))
    give(
      "affiliation",
      best((c) => AFFILIATION_WORDS.test(c), 0.3),
    );

  const named = taken("name") || taken("givenName") || taken("familyName");
  const texts = Array.from({ length: grid.width }, (_, col) => col).filter(
    (col) => free(col) && share(col, wordy) >= 0.6,
  );
  const names = texts.filter((col) => share(col, (c) => nameLike(c, lang)) >= 0.6);
  const words = (col: number) => {
    const cells = columns[col] as string[];
    return cells.reduce((n, c) => n + c.split(" ").length, 0) / Math.max(1, cells.length);
  };
  if (!named && names.length > 0) {
    const [a, b] = names as [number, number | undefined];
    if (b === a + 1 && words(a) <= 1.6 && words(b) <= 1.6) {
      roles[a] = "givenName";
      roles[b] = "familyName";
    } else {
      // A whole name has more words than whatever else reads like one.
      const whole = names.reduce((most, col) => (words(col) > words(most) ? col : most), a);
      roles[whole] = "name";
    }
  }
  if (!taken("affiliation") && !grid.headings) {
    // What is left of the text, once the name is found, is most likely where they work. Under
    // headings it is not guessed: a column the page has no word for ("Notes") is left alone.
    const left = texts.find((col) => roles[col] === "none");
    if (left !== undefined && names.length > 0) roles[left] = "affiliation";
  }
  return roles;
}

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
  /** What the row says for a country that is no country of the list; "" when it says none. */
  countryUnknown: string;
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
 * title after its one comma, stays as it was written.
 */
export function personName(text: string): string {
  const typed = says(clean(text).replace(/^["“'](.*)["”']$/, "$1"));
  const parts = typed.split(",").map((p) => p.trim());
  // "Smith, John, PhD" is John Smith, PhD.
  const title = parts.length === 3 && AFTER_A_NAME.test(parts[2] as string) ? parts.pop() : null;
  if (parts.length !== 2) return typed;
  const [family, given] = parts as [string, string];
  if (!family || !given || AFTER_A_NAME.test(given)) return typed;
  return `${given} ${family}${title ? `, ${title}` : ""}`;
}

/**
 * A row from its text: what the server would be sent, what was not understood, and what keeps
 * it from being sent. The same reading serves a row of the pasted list and a row the chair
 * has corrected by hand.
 */
export function understand(text: RowText, line: number, lang: Lang): ListRow {
  const found = addressesIn(text.email);
  const typedAddress = clean(text.email);
  const address = found.length === 1 ? (found[0] as string) : "";
  const name = personName(text.name);
  const affiliation = says(clean(text.affiliation));
  const countryText = says(clean(text.country));
  const country = countryText ? parseCountry(countryText, lang) : null;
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
    languages: languages.codes,
    languagesUnknown: languages.unknown,
    problem,
    text: {
      email: found.length > 0 ? found.join(", ") : typedAddress,
      name,
      affiliation,
      country: country === null ? countryText : countryName(country, lang),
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
export function listRows(grid: Grid, roles: readonly ColumnRole[], lang: Lang): ListRow[] {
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
    );
  });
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

/** A value between commas: in quotes if it holds a comma, a quote or a space at either end. */
const quoted = (value: string): string =>
  /[",\n]|^\s|\s$/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;

/**
 * Rows given back as text, to paste again another day (the ones over the day's limit). The
 * first line is headings, so that every column is read again as what it is; countries and
 * languages are written by the names the page reads back.
 */
export function listAsText(rows: readonly ListRow[], lang: Lang): string {
  const lines = rows.map((row) =>
    [
      row.email,
      row.name,
      row.affiliation,
      row.country === null ? "" : countryName(row.country, lang),
      row.languages.map((code) => languageName(code, lang)).join("; "),
    ]
      .map(quoted)
      .join(","),
  );
  return ["Email,Name,Affiliation,Country,Languages", ...lines].join("\n");
}
