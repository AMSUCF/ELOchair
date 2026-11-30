import type { Lang } from "./i18n";

/**
 * Countries and languages by name, for the profile: a person types or picks a name in the
 * language of the page, and the profile keeps the code. The codes are the two lists below; the
 * names are the browser's own (`Intl.DisplayNames`), so there is no list of names to translate
 * or to keep up to date here.
 */

/** ISO 3166-1 alpha-2: the 249 codes that are officially assigned. */
export const COUNTRY_CODES: readonly string[] = (
  "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR " +
  "BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ " +
  "EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW " +
  "GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY " +
  "KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV " +
  "MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY " +
  "QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG " +
  "TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW"
).split(" ");

/** ISO 639-1: the 183 two-letter codes in use. Each is a `LanguageCode` (packages/schema). */
export const LANGUAGE_CODES: readonly string[] = (
  "aa ab ae af ak am an ar as av ay az ba be bg bi bm bn bo br bs ca ce ch co cr cs cu cv cy da " +
  "de dv dz ee el en eo es et eu fa ff fi fj fo fr fy ga gd gl gn gu gv ha he hi ho hr ht hu hy " +
  "hz ia id ie ig ii ik io is it iu ja jv ka kg ki kj kk kl km kn ko kr ks ku kv kw ky la lb lg " +
  "li ln lo lt lu lv mg mh mi mk ml mn mr ms mt my na nb nd ne ng nl nn no nr nv ny oc oj om or " +
  "os pa pi pl ps pt qu rm rn ro ru rw sa sc sd se sg si sk sl sm sn so sq sr ss st su sv sw ta " +
  "te tg th ti tk tl tn to tr ts tt tw ty ug uk ur uz ve vi vo wa wo xh yi yo za zh zu"
).split(" ");

type Kind = "region" | "language";

/** The page's language as the names are asked for: the Portuguese of this app is Portugal's. */
const LOCALES: Record<Lang, string> = { en: "en", es: "es", pt: "pt-PT" };

/**
 * A name typed in another of these is understood too: someone reading the English page types
 * "Brasil", and a browser may fill the field in its own language. Brazil's Portuguese is among
 * them because its names differ from Portugal's ("Irã", "Irão").
 */
const UNDERSTOOD = ["en", "es", "pt-PT", "pt"];

/**
 * A name as it is compared: without capitals, without accents, and with one kind of apostrophe,
 * so that "mexico" is México and "Cote d'Ivoire" is Côte d’Ivoire.
 */
const plain = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[’ʼ`´]/g, "'")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

type Names = {
  /** Code → its name, for showing what is saved. */
  byCode: Map<string, string>;
  /** Plain name → code, for what is typed. */
  byName: Map<string, string>;
  /** The names to suggest, in the order of the language's alphabet. */
  sorted: string[];
};

const made = new Map<string, Names>();

function names(kind: Kind, locale: string): Names {
  const key = `${kind}:${locale}`;
  const found = made.get(key);
  if (found) return found;
  const display = new Intl.DisplayNames([locale], { type: kind, fallback: "none" });
  const byCode = new Map<string, string>();
  const byName = new Map<string, string>();
  for (const code of kind === "region" ? COUNTRY_CODES : LANGUAGE_CODES) {
    const name = display.of(code);
    if (!name) continue;
    // Spanish and Portuguese write a language without a capital ("español"); alone in a list it
    // starts with one.
    const shown = name.charAt(0).toLocaleUpperCase(locale) + name.slice(1);
    byCode.set(code, shown);
    // Two codes may have one name (the browser calls both "ak" and "tw" Akan): the name is
    // suggested once, and stands for the first of them.
    if (!byName.has(plain(shown))) byName.set(plain(shown), code);
  }
  const sorted = [...byName.values()]
    .map((code) => byCode.get(code) as string)
    .sort(new Intl.Collator(locale).compare);
  const all = { byCode, byName, sorted };
  made.set(key, all);
  return all;
}

/**
 * The code a typed name stands for, and the language it is a name in: the page's language is
 * asked first, then the others.
 */
function find(kind: Kind, text: string, lang: Lang): { code: string; locale: string } | null {
  const typed = plain(text);
  if (!typed) return null;
  for (const locale of [LOCALES[lang], ...UNDERSTOOD]) {
    const code = names(kind, locale).byName.get(typed);
    if (code) return { code, locale };
  }
  return null;
}

/** Every country's name in the language of the page, to suggest. */
export const countryNames = (lang: Lang): string[] => names("region", LOCALES[lang]).sorted;

/** A saved country as the page shows it: its name, or the code itself when it has none here. */
export const countryName = (code: string, lang: Lang): string =>
  names("region", LOCALES[lang]).byCode.get(code) ?? code;

const COUNTRIES = new Set(COUNTRY_CODES);

/**
 * The country that `text` names, or null when it names none. A code typed as it is stored, in
 * capitals ("CO"), is that country: the field used to ask for the code, and a code in the form
 * must never be mistaken for text that is no country.
 */
export function countryCode(text: string, lang: Lang): string | null {
  const typed = text.trim();
  return COUNTRIES.has(typed) ? typed : (find("region", text, lang)?.code ?? null);
}

/** Every language's name in the language of the page, to suggest. */
export const languageNames = (lang: Lang): string[] => names("language", LOCALES[lang]).sorted;

/** A saved language as the page shows it: its name, or the code itself ("pt-BR", "nah"). */
export const languageName = (code: string, lang: Lang): string =>
  names("language", LOCALES[lang]).byCode.get(code) ?? code;

/** The language that `text` names, or null when it names none. Names only: "es" is no name. */
export const languageCode = (text: string, lang: Lang): string | null =>
  find("language", text, lang)?.code ?? null;

/**
 * Is `text` also the beginning of a longer name ("Malay" of "Malayalam", "Norwegian" of
 * "Norwegian Bokmål")? Then typing it does not say yet which language is meant. The longer
 * names are those of the page's language and of the language `text` is a name in: "Portugues"
 * on the English page may be on its way to "Portuguese".
 */
export function startsAnotherLanguage(text: string, lang: Lang): boolean {
  const typed = plain(text);
  const named = find("language", text, lang)?.locale ?? LOCALES[lang];
  return [...new Set([LOCALES[lang], named])].some((locale) =>
    [...names("language", locale).byName.keys()].some(
      (name) => name !== typed && name.startsWith(typed),
    ),
  );
}
