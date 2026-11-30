import type { Lang } from "./i18n";

/**
 * Countries and languages by name, for the profile: a person types or picks a name in the
 * language of the page, and the profile keeps the code. The codes are the two lists below; the
 * names are the browser's own (`Intl.DisplayNames`) wherever it has one.
 *
 * The rule the lists serve: whatever the server takes, a person can still enter. So a code of
 * either list may be typed as a code, every language of the list has a name of its own in every
 * browser, and a language that is in no list can be entered by its code (asLanguageCode).
 */

/**
 * ISO 3166-1 alpha-2: the 249 codes that are officially assigned. And XK, which is not ISO's:
 * it is the code Kosovo goes by, and browsers name it.
 */
export const COUNTRY_CODES: readonly string[] = (
  "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR " +
  "BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ " +
  "EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW " +
  "GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY " +
  "KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV " +
  "MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY " +
  "QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG " +
  "TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM " +
  "ZW XK"
).split(" ");

/**
 * The languages the form offers, each with its English name: ISO 639-1's 183 two-letter codes,
 * and after them the three-letter codes (ISO 639-3) of languages this conference has reason to
 * name. One more language is one more line. The name here is what a person reads where the
 * browser has none of its own for the code; a browser has none for about fifty of these.
 */
const LANGUAGES: Readonly<Record<string, string>> = {
  aa: "Afar",
  ab: "Abkhazian",
  ae: "Avestan",
  af: "Afrikaans",
  ak: "Akan",
  am: "Amharic",
  an: "Aragonese",
  ar: "Arabic",
  as: "Assamese",
  av: "Avaric",
  ay: "Aymara",
  az: "Azerbaijani",
  ba: "Bashkir",
  be: "Belarusian",
  bg: "Bulgarian",
  bi: "Bislama",
  bm: "Bambara",
  bn: "Bengali",
  bo: "Tibetan",
  br: "Breton",
  bs: "Bosnian",
  ca: "Catalan",
  ce: "Chechen",
  ch: "Chamorro",
  co: "Corsican",
  cr: "Cree",
  cs: "Czech",
  cu: "Church Slavic",
  cv: "Chuvash",
  cy: "Welsh",
  da: "Danish",
  de: "German",
  dv: "Dhivehi",
  dz: "Dzongkha",
  ee: "Ewe",
  el: "Greek",
  en: "English",
  eo: "Esperanto",
  es: "Spanish",
  et: "Estonian",
  eu: "Basque",
  fa: "Persian",
  ff: "Fula",
  fi: "Finnish",
  fj: "Fijian",
  fo: "Faroese",
  fr: "French",
  fy: "Western Frisian",
  ga: "Irish",
  gd: "Scottish Gaelic",
  gl: "Galician",
  gn: "Guarani",
  gu: "Gujarati",
  gv: "Manx",
  ha: "Hausa",
  he: "Hebrew",
  hi: "Hindi",
  ho: "Hiri Motu",
  hr: "Croatian",
  ht: "Haitian Creole",
  hu: "Hungarian",
  hy: "Armenian",
  hz: "Herero",
  ia: "Interlingua",
  id: "Indonesian",
  ie: "Interlingue",
  ig: "Igbo",
  ii: "Sichuan Yi",
  ik: "Inupiaq",
  io: "Ido",
  is: "Icelandic",
  it: "Italian",
  iu: "Inuktitut",
  ja: "Japanese",
  jv: "Javanese",
  ka: "Georgian",
  kg: "Kongo",
  ki: "Kikuyu",
  kj: "Kuanyama",
  kk: "Kazakh",
  kl: "Kalaallisut",
  km: "Khmer",
  kn: "Kannada",
  ko: "Korean",
  kr: "Kanuri",
  ks: "Kashmiri",
  ku: "Kurdish",
  kv: "Komi",
  kw: "Cornish",
  ky: "Kyrgyz",
  la: "Latin",
  lb: "Luxembourgish",
  lg: "Ganda",
  li: "Limburgish",
  ln: "Lingala",
  lo: "Lao",
  lt: "Lithuanian",
  lu: "Luba-Katanga",
  lv: "Latvian",
  mg: "Malagasy",
  mh: "Marshallese",
  mi: "Maori",
  mk: "Macedonian",
  ml: "Malayalam",
  mn: "Mongolian",
  mr: "Marathi",
  ms: "Malay",
  mt: "Maltese",
  my: "Burmese",
  na: "Nauru",
  nb: "Norwegian Bokmål",
  nd: "North Ndebele",
  ne: "Nepali",
  ng: "Ndonga",
  nl: "Dutch",
  nn: "Norwegian Nynorsk",
  no: "Norwegian",
  nr: "South Ndebele",
  nv: "Navajo",
  ny: "Nyanja",
  oc: "Occitan",
  oj: "Ojibwa",
  om: "Oromo",
  or: "Odia",
  os: "Ossetic",
  pa: "Punjabi",
  pi: "Pali",
  pl: "Polish",
  ps: "Pashto",
  pt: "Portuguese",
  qu: "Quechua",
  rm: "Romansh",
  rn: "Rundi",
  ro: "Romanian",
  ru: "Russian",
  rw: "Kinyarwanda",
  sa: "Sanskrit",
  sc: "Sardinian",
  sd: "Sindhi",
  se: "Northern Sami",
  sg: "Sango",
  si: "Sinhala",
  sk: "Slovak",
  sl: "Slovenian",
  sm: "Samoan",
  sn: "Shona",
  so: "Somali",
  sq: "Albanian",
  sr: "Serbian",
  ss: "Swati",
  st: "Southern Sotho",
  su: "Sundanese",
  sv: "Swedish",
  sw: "Swahili",
  ta: "Tamil",
  te: "Telugu",
  tg: "Tajik",
  th: "Thai",
  ti: "Tigrinya",
  tk: "Turkmen",
  tl: "Tagalog",
  tn: "Tswana",
  to: "Tongan",
  tr: "Turkish",
  ts: "Tsonga",
  tt: "Tatar",
  tw: "Twi",
  ty: "Tahitian",
  ug: "Uyghur",
  uk: "Ukrainian",
  ur: "Urdu",
  uz: "Uzbek",
  ve: "Venda",
  vi: "Vietnamese",
  vo: "Volapük",
  wa: "Walloon",
  wo: "Wolof",
  xh: "Xhosa",
  yi: "Yiddish",
  yo: "Yoruba",
  za: "Zhuang",
  zh: "Chinese",
  zu: "Zulu",
  nah: "Nahuatl",
  arn: "Mapudungun",
  guc: "Wayuunaiki",
};

/** The same, in the app's other languages, for the languages added by hand. */
const NAMED_HERE: Readonly<Record<string, Partial<Record<Lang, string>>>> = {
  nah: { es: "náhuatl", pt: "náuatle" },
  arn: { es: "mapudungun", pt: "mapudungun" },
  guc: { es: "wayuunaiki", pt: "wayuunaiki" },
};

/** Every code the form offers by name. Each is a `LanguageCode` (packages/schema). */
export const LANGUAGE_CODES: readonly string[] = Object.keys(LANGUAGES);

const LANGUAGE_CODE = /^[a-z]{2,3}(-[A-Z]{2})?$/;

/** Has `code` the form of a language code as the server takes it (`LanguageCode`)? */
export const isLanguageCode = (code: string): boolean => LANGUAGE_CODE.test(code);

/**
 * What was typed, read as a language code and written as the server takes one ("nah", and
 * "Nah" or "pt-br" from a keyboard that sets its own capitals). Null when it has not the form
 * of one. This is the way in for a language that is in no list.
 */
export function asLanguageCode(text: string): string | null {
  const [, language, region] = /^([a-z]{2,3})(?:-([a-z]{2}))?$/i.exec(text.trim()) ?? [];
  if (!language) return null;
  return language.toLowerCase() + (region ? `-${region.toUpperCase()}` : "");
}

/**
 * The languages as the form before this one took them, in one line of text: codes between
 * commas or spaces. Those the server would take, each once.
 */
export const languagesTyped = (text: string): string[] => [
  ...new Set(text.split(/[,\s]+/).filter(isLanguageCode)),
];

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

/**
 * Spanish and Portuguese write a language without a capital ("español"); alone in a list it
 * starts with one.
 */
const capital = (name: string, locale: string) =>
  name.charAt(0).toLocaleUpperCase(locale) + name.slice(1);

/**
 * What each language of the list is called on a page in `locale`, by its code. Every language
 * has a name, and no two read the same, whatever the browser knows (`nameOf` is its answer for
 * a code, or nothing):
 * - the browser's name for it, in the language of the page;
 * - where the browser has none, the name from the list above with the code after it, "Tibetan
 *   (bo)": the name may not be in the language of the page, and the code says which is meant;
 * - where the browser gives several codes one name (it calls both "ak" and "tw" Akan), the
 *   first of them keeps that name and the others take theirs from the list above, and each
 *   carries its code: "Akan (ak)", "Twi (tw)".
 */
export function languageLabels(
  locale: string,
  nameOf: (code: string) => string | undefined,
): Map<string, string> {
  const lang = locale.slice(0, 2) as Lang;
  const own = (code: string) =>
    `${capital(NAMED_HERE[code]?.[lang] ?? LANGUAGES[code] ?? code, locale)} (${code})`;
  const labels = new Map<string, string>();
  const first = new Map<string, string>();
  const shared = new Set<string>();
  for (const code of LANGUAGE_CODES) {
    const name = nameOf(code);
    const before = name ? first.get(plain(name)) : undefined;
    if (name && before === undefined) {
      first.set(plain(name), code);
      labels.set(code, capital(name, locale));
    } else {
      if (before !== undefined) shared.add(before);
      labels.set(code, own(code));
    }
  }
  for (const code of shared) labels.set(code, `${labels.get(code)} (${code})`);
  // Whatever still reads the same after that (no browser known does this) is told apart by its
  // code as well.
  for (;;) {
    const readers = new Map<string, string[]>();
    for (const [code, label] of labels) {
      readers.set(plain(label), [...(readers.get(plain(label)) ?? []), code]);
    }
    const alike = [...readers.values()].filter((codes) => codes.length > 1).flat();
    if (alike.length === 0) return labels;
    for (const code of alike) labels.set(code, `${labels.get(code)} (${code})`);
  }
}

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
  if (kind === "language") {
    for (const [code, label] of languageLabels(locale, (code) => display.of(code))) {
      byCode.set(code, label);
      byName.set(plain(label), code);
    }
    // A language is also found by its name without the code after it, and by its name in the
    // list above, in any of the app's languages ("Mapudungun" where the browser says Mapuche).
    for (const code of LANGUAGE_CODES) {
      const more = [
        (byCode.get(code) as string).replace(/( \([^()]*\))+$/, ""),
        LANGUAGES[code] as string,
        ...Object.values(NAMED_HERE[code] ?? {}),
      ];
      for (const name of more) if (!byName.has(plain(name))) byName.set(plain(name), code);
    }
  } else {
    for (const code of COUNTRY_CODES) {
      const name = display.of(code);
      if (!name) continue;
      byCode.set(code, name);
      if (!byName.has(plain(name))) byName.set(plain(name), code);
    }
  }
  // (Should a browser ever give two countries one name, it is suggested once.)
  const sorted = [...new Set(byCode.values())].sort(new Intl.Collator(locale).compare);
  const all = { byCode, byName, sorted };
  made.set(key, all);
  return all;
}

/** The code a typed name stands for: in the page's language first, then in the others. */
function find(kind: Kind, text: string, lang: Lang): string | null {
  const typed = plain(text);
  if (!typed) return null;
  for (const locale of [LOCALES[lang], ...UNDERSTOOD]) {
    const code = names(kind, locale).byName.get(typed);
    if (code) return code;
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
 * The country that `text` names, or null when it names none. A code of the list typed as it is
 * stored, in capitals ("CO"), is that country: the field used to ask for the code, and a code
 * in the form must never be mistaken for text that is no country.
 */
export function countryCode(text: string, lang: Lang): string | null {
  const typed = text.trim();
  return COUNTRIES.has(typed) ? typed : find("region", text, lang);
}

/** Every language of the list by its name in the language of the page, to suggest. */
export const languageNames = (lang: Lang): string[] => names("language", LOCALES[lang]).sorted;

/** A saved language as the page shows it: its name, or the code itself ("pt-BR", "quc"). */
export const languageName = (code: string, lang: Lang): string =>
  names("language", LOCALES[lang]).byCode.get(code) ?? code;

const LISTED = new Set(LANGUAGE_CODES);

/**
 * The language of the list that `text` stands for, or null: its name, in any of the app's
 * languages, or its code ("es", "nah").
 */
export function languageCode(text: string, lang: Lang): string | null {
  const named = find("language", text, lang);
  if (named) return named;
  const code = asLanguageCode(text);
  return code !== null && LISTED.has(code) ? code : null;
}
