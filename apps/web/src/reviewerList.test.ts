import { RoleInvitationListRow } from "@elochair/schema";
import { LIMITS, ROLE_INVITATIONS } from "@elochair/schema/pure";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { LANGS, type Lang } from "./i18n";
import { COUNTRY_CODES, LANGUAGE_CODES } from "./names";
import {
  addressesIn,
  type ColumnRole,
  checkRows,
  countryAsText,
  editOf,
  isAddress,
  type ListRow,
  listAsText,
  listRows,
  MOST_CELL,
  mailLanguage,
  parseCountry,
  parseLanguages,
  personName,
  type ReadList,
  type RowEdit,
  readCountry,
  readList,
  recognizeColumns,
  recognizeList,
  sentRow,
  shortened,
  understand,
  withEdit,
  withRole,
} from "./reviewerList";

/*
 * A pasted list of reviewers, as the People page reads it (spec 05, §1.7). Every name and
 * address here is made up.
 */

const RUNS = { numRuns: 300 };

/** A list read to its end: the grid, what each column was taken for, and the rows. */
function read(text: string, lang: Lang = "en") {
  const got = readList(text);
  if (!got.ok) throw new Error(`not read: ${got.problem}`);
  const roles = recognizeColumns(got.grid, lang);
  return { grid: got.grid, roles, rows: listRows(got.grid, roles, lang) };
}
/** What a row says of a person, without what the page keeps beside it. */
const said = (r: ListRow) => ({
  email: r.email,
  name: r.name,
  affiliation: r.affiliation,
  country: r.country,
  languages: r.languages,
});
const people = (text: string, lang: Lang = "en") => read(text, lang).rows.map(said);
const ANA = {
  email: "ana@example.org",
  name: "Ana Pérez",
  affiliation: "Universidad del Norte",
  country: "CO",
  languages: ["es", "en"],
};
const JOAO = {
  email: "joao@example.org",
  name: "João Silva",
  affiliation: "Universidade de Lisboa",
  country: "PT",
  languages: ["pt"],
};
const nobody = (email: string) => ({
  email,
  name: "",
  affiliation: "",
  country: null,
  languages: [],
});

describe("an address", () => {
  it("is what the server takes for one, and nothing else", () => {
    const server = (s: string) => RoleInvitationListRow.shape.email.safeParse(s).success;
    for (const s of [
      "a@b.co",
      "A@B.CO",
      "a+b@c-d.example.org",
      "a'b@c.org",
      "a_b@c.org",
      "a@b",
      "a..b@c.org",
      ".a@b.org",
      "a.@b.org",
      "ana@example.org ",
      " ana@example.org",
      "ána@example.org",
      "a@exämple.org",
      "a@b.c",
      "a@-b.org",
      "a@b.o1",
      "a@b_c.org",
      "a@1.2.3.4",
      "a@@b.org",
      "",
      "@",
      `${"a".repeat(243)}@example.org`,
      `${"a".repeat(242)}@example.org`,
    ]) {
      expect(isAddress(s), s).toBe(server(s));
    }
    fc.assert(
      fc.property(
        fc.oneof(fc.emailAddress(), fc.string(), fc.string({ unit: "grapheme" })),
        (s) => {
          expect(isAddress(s)).toBe(server(s));
        },
      ),
      { numRuns: 2000 },
    );
  });

  it("is found wherever it is written, each once, without what stands around it", () => {
    expect(addressesIn("Ana <ana@example.org>")).toEqual(["ana@example.org"]);
    expect(addressesIn("mailto:ana@example.org.")).toEqual(["ana@example.org"]);
    expect(addressesIn("(ana@example.org); ANA@example.org, joao@example.org")).toEqual([
      "ana@example.org",
      "joao@example.org",
    ]);
    expect(addressesIn("no address here")).toEqual([]);
  });
});

describe("rows copied from a spreadsheet", () => {
  it("reads tabs as columns, and the first row as headings that are used and not invited", () => {
    const { grid, roles, rows } = read(
      [
        "Name\tEmail\tAffiliation\tCountry\tLanguages",
        "Ana Pérez\tana@example.org\tUniversidad del Norte\tColombia\tSpanish, English",
        "João Silva\tjoao@example.org\tUniversidade de Lisboa\tPortugal\tPortuguês",
      ].join("\n"),
    );
    expect(grid.separator).toBe("tab");
    expect(grid.headings).toEqual(["Name", "Email", "Affiliation", "Country", "Languages"]);
    expect(roles).toEqual(["name", "email", "affiliation", "country", "languages"]);
    expect(rows.map(said)).toEqual([ANA, JOAO]);
    // Each row knows the line of the text it came from: the headings were line 1.
    expect(rows.map((r) => r.line)).toEqual([2, 3]);
  });

  it("knows the headings in Spanish and in Portuguese, with or without their accents", () => {
    const es = read(
      [
        "Nombre;Apellidos;Correo electrónico;Institución;País;Idiomas",
        "Ana;Pérez;ana@example.org;Universidad del Norte;Colombia;español e inglés",
        "João;Silva;JOAO@Example.org;Universidade de Lisboa;Portugal;português",
      ].join("\n"),
      "es",
    );
    expect(es.roles).toEqual([
      "givenName",
      "familyName",
      "email",
      "affiliation",
      "country",
      "languages",
    ]);
    expect(es.rows.map(said)).toEqual([ANA, JOAO]);
    const pt = read(
      [
        "Nome\tE-mail\tInstituicao\tPais\tLinguas",
        "João Silva\tjoao@example.org\tUniversidade de Lisboa\tPortugal\tPortuguês",
        "Ana Pérez\tana@example.org\tUniversidad del Norte\tColômbia\tEspanhol e Inglês",
      ].join("\n"),
      "pt",
    );
    expect(pt.roles).toEqual(["name", "email", "affiliation", "country", "languages"]);
    expect(pt.rows.map(said)).toEqual([JOAO, ANA]);
  });

  it("takes a heading for the name as the given name when another column has the family name", () => {
    expect(read("Name\tSurname\tEmail\nAna\tPérez\tana@example.org").roles).toEqual([
      "givenName",
      "familyName",
      "email",
    ]);
    expect(read("First name\tLast name\tE-mail\nAna\tPérez\tana@example.org").roles).toEqual([
      "givenName",
      "familyName",
      "email",
    ]);
    expect(read("Full name\tEmail\nAna Pérez\tana@example.org").roles).toEqual(["name", "email"]);
    expect(people("Apellido\tNombre\tCorreo\nPérez\tAna\tana@example.org")[0]?.name).toBe(
      "Ana Pérez",
    );
  });

  it("does not guess what a column is under a heading it has no word for", () => {
    const { roles, rows } = read(
      "Name\tEmail\tNotes\tPhone\nAna Pérez\tana@example.org\tMet at a festival\t555 0100",
    );
    expect(roles).toEqual(["name", "email", "none", "none"]);
    expect(rows.map(said)).toEqual([{ ...nobody("ana@example.org"), name: "Ana Pérez" }]);
    // What a heading does not say is still recognized where it cannot be mistaken.
    expect(read("Name\tWhere\tContact\nAna Pérez\tColombia\tana@example.org").roles).toEqual([
      "name",
      "country",
      "email",
    ]);
  });

  it("uses one column for each thing: a second column of addresses is shown and not used", () => {
    const { roles, rows } = read(
      "Email\tName\tEmail\nana@example.org\tAna Pérez\tana.perez@example.com",
    );
    expect(roles).toEqual(["email", "name", "none"]);
    expect(rows.map((r) => [r.email, r.problem])).toEqual([["ana@example.org", null]]);
  });

  it("takes no row for headings that has an address, and reads a list that is only headings as empty", () => {
    expect(read("Name\tEmail\nAna Pérez\tana@example.org").grid.headings).not.toBeNull();
    expect(read("Ana Pérez\tana@example.org\nName\tEmail").grid.headings).toBeNull();
    expect(read("email@example.org\tName").grid.headings).toBeNull();
    expect(readList("Name\tEmail\n")).toEqual({ ok: false, problem: "empty" });
  });

  it("recognizes the columns by what is in them when there are no headings, in any order", () => {
    const rows = [
      "Ana\tPérez\tana@example.org\tUniversidad del Norte\tCO\tes",
      "João\tSilva\tjoao@example.org\tUniversidade de Lisboa\tPT\tpt",
      "Kim\tRoe\tkim@example.org\tExample College\tUS\ten",
    ];
    expect(read(rows.join("\n")).roles).toEqual([
      "givenName",
      "familyName",
      "email",
      "affiliation",
      "country",
      "languages",
    ]);
    expect(people(rows.join("\n"))[2]).toEqual({
      email: "kim@example.org",
      name: "Kim Roe",
      affiliation: "Example College",
      country: "US",
      languages: ["en"],
    });
    const turned = [
      "Colombia\tana@example.org\tSpanish\tUniversidad del Norte\tAna Pérez",
      "Portugal\tjoao@example.org\tPortuguese\tUniversidade de Lisboa\tJoão Silva",
    ];
    expect(read(turned.join("\n")).roles).toEqual([
      "country",
      "email",
      "languages",
      "affiliation",
      "name",
    ]);
  });

  it("tells a country's code from a language's by its capitals", () => {
    expect(read("a@example.org\tES\nb@example.org\tPT\nc@example.org\tCO").roles).toEqual([
      "email",
      "country",
    ]);
    expect(read("a@example.org\tes\nb@example.org\tpt\nc@example.org\ten").roles).toEqual([
      "email",
      "languages",
    ]);
    // Capitals that are no country's are languages after all.
    expect(read("a@example.org\tES\nb@example.org\tEN\nc@example.org\tPT").roles).toEqual([
      "email",
      "languages",
    ]);
  });

  it("leaves alone what is no part of a person: numbers, links, titles, formulas", () => {
    const { roles, rows } = read(
      [
        '1\tDr.\tAna Pérez\tana@example.org\thttps://example.org/ana\t=HYPERLINK("https://example.org")',
        "2\tProf.\tJoão Silva\tjoao@example.org\thttps://example.org/joao\t=1+1",
      ].join("\n"),
    );
    expect(roles).toEqual(["none", "none", "name", "email", "none", "none"]);
    expect(rows.map((r) => [r.name, r.affiliation])).toEqual([
      ["Ana Pérez", ""],
      ["João Silva", ""],
    ]);
  });

  it("takes the column of text beside the names for the affiliation, whatever it is called", () => {
    expect(
      people("Ana Pérez\tana@example.org\tBrown\nJoão Silva\tjoao@example.org\tAcme Widgets"),
    ).toEqual([
      { ...nobody("ana@example.org"), name: "Ana Pérez", affiliation: "Brown" },
      { ...nobody("joao@example.org"), name: "João Silva", affiliation: "Acme Widgets" },
    ]);
  });

  it("reads a cell in quotes whole, with the tab, the comma or the line break inside it", () => {
    const { rows } = read(
      'Name,Email,Affiliation\n"Roe,\nKim",kim@example.org,"Example College, Department of ""New"" Media"\nAna Pérez,ana@example.org,Universidad del Norte',
    );
    expect(rows.map(said)).toEqual([
      {
        ...nobody("kim@example.org"),
        name: "Kim Roe",
        affiliation: 'Example College, Department of "New" Media',
      },
      { ...nobody("ana@example.org"), name: "Ana Pérez", affiliation: "Universidad del Norte" },
    ]);
    // The second person began on the fourth line of the text.
    expect(rows.map((r) => r.line)).toEqual([2, 4]);
    // A quote that nothing closes is a character like any other.
    expect(people('Ana "Anita Pérez\tana@example.org')[0]?.name).toBe('Ana "Anita Pérez');
    expect(people('"Ana Pérez\tana@example.org')[0]?.email).toBe("ana@example.org");
  });

  it("ignores empty lines, spaces at either end, a byte-order mark and the line ends of any system", () => {
    const text =
      "\uFEFFName\tEmail\r\n\r\n   \r\nAna Pérez  \t  ANA@Example.ORG \r\n\t\t\r\nJoão\u00A0Silva\tjoao@example.org\r\n\r\n";
    expect(people(text)).toEqual([
      { ...nobody("ana@example.org"), name: "Ana Pérez" },
      { ...nobody("joao@example.org"), name: "João Silva" },
    ]);
    expect(read(text).rows.map((r) => r.line)).toEqual([4, 6]);
    expect(people("ana@example.org\rjoao@example.org\u2028kim@example.org")).toHaveLength(3);
  });

  it("removes what cannot be seen from what was pasted", () => {
    // A zero-width space and a direction mark, as a web page may leave them in a name.
    const [row] = read("Ana\u200B Pérez\u202E\tana@example.org").rows;
    expect(row?.name).toBe("Ana Pérez");
    expect(RoleInvitationListRow.safeParse(sentRow(row as ListRow, "en")).success).toBe(true);
  });

  it("reads a row with an empty cell, and one that is shorter than the others", () => {
    expect(
      people(
        "Ana Pérez\t\tana@example.org\nJoão Silva\tUniversidade de Lisboa\tjoao@example.org\nKim Roe",
      ),
    ).toEqual([
      { ...nobody("ana@example.org"), name: "Ana Pérez" },
      { ...nobody("joao@example.org"), name: "João Silva", affiliation: "Universidade de Lisboa" },
      { ...nobody(""), name: "Kim Roe" },
    ]);
  });
});

describe("values between commas or semicolons", () => {
  it("reads the line of the spec: a name and an address, then the rest between commas", () => {
    const { grid, roles, rows } = read(
      "Ana Pérez <ana@example.org>, Universidad del Norte, Colombia, Spanish; English",
    );
    expect(grid.separator).toBe("comma");
    expect(roles).toEqual(["name", "email", "affiliation", "country", "languages"]);
    expect(rows.map(said)).toEqual([ANA]);
  });

  it("chooses the comma or the semicolon by which divides the list", () => {
    const byComma =
      '"Pérez, Ana",ana@example.org,"University of California, Berkeley",USA,"English, Spanish"\n"Silva, João",joao@example.org,Universidade de Lisboa,Portugal,Portuguese';
    expect(read(byComma).grid.separator).toBe("comma");
    expect(people(byComma)).toEqual([
      {
        ...ANA,
        affiliation: "University of California, Berkeley",
        country: "US",
        languages: ["en", "es"],
      },
      JOAO,
    ]);
    const bySemicolon =
      "Pérez, Ana;ana@example.org;Universidad del Norte;Colombia;Spanish, English\nSilva, João;joao@example.org;Universidade de Lisboa;Portugal;Portuguese";
    expect(read(bySemicolon).grid.separator).toBe("semicolon");
    expect(people(bySemicolon)).toEqual([ANA, JOAO]);
    // Two values, a comma in the first: the semicolon leaves the address a cell of its own.
    expect(people("Pérez, Ana; ana@example.org")).toEqual([
      { ...nobody("ana@example.org"), name: "Ana Pérez" },
    ]);
  });

  it("divides a line that the list's separator does not divide by the other, if it has it", () => {
    expect(
      people(
        "Name\tEmail\nAna Pérez\tana@example.org\nJoão Silva, joao@example.org\nKim Roe; kim@example.org",
      ),
    ).toEqual([
      { ...nobody("ana@example.org"), name: "Ana Pérez" },
      { ...nobody("joao@example.org"), name: "João Silva" },
      { ...nobody("kim@example.org"), name: "Kim Roe" },
    ]);
    expect(
      people(
        "Ana Pérez, ana@example.org, Colombia\nJoão Silva; joao@example.org; Portugal\nKim Roe, kim@example.org, Canada",
      ).map((p) => p.country),
    ).toEqual(["CO", "PT", "CA"]);
  });

  it("reads a family name before a comma and the given name before the address as one name", () => {
    expect(
      people(
        "Pérez, Ana <ana@example.org>, Universidad del Norte, Colombia\nSilva, João <joao@example.org>, Universidade de Lisboa, Portugal",
      ),
    ).toEqual([
      { ...ANA, languages: [] },
      { ...JOAO, languages: [] },
    ]);
    // Not when what stands before the comma is where they work, or a country.
    expect(people("Universidad del Norte, Ana Pérez <ana@example.org>")).toEqual([
      { ...nobody("ana@example.org"), name: "Ana Pérez", affiliation: "Universidad del Norte" },
    ]);
    expect(people("Colombia, Ana Pérez <ana@example.org>")[0]).toMatchObject({
      name: "Ana Pérez",
      country: "CO",
    });
  });

  it("puts the address first or last, and still knows which column is which", () => {
    expect(
      people(
        "ana@example.org, Ana Pérez, Universidad del Norte\njoao@example.org, João Silva, Universidade de Lisboa",
      ),
    ).toEqual([
      { ...ANA, country: null, languages: [] },
      { ...JOAO, country: null, languages: [] },
    ]);
  });
});

describe("lines of text", () => {
  it("reads one address to a line", () => {
    expect(people("ana@example.org\njoao@example.org\n\n  kim@example.org  \n")).toEqual([
      nobody("ana@example.org"),
      nobody("joao@example.org"),
      nobody("kim@example.org"),
    ]);
  });

  it("reads the To line of an email: names, addresses in angle brackets, commas or semicolons", () => {
    const expected = [
      { ...nobody("ana@example.org"), name: "Ana Pérez" },
      { ...nobody("joao@example.org"), name: "João Silva" },
      nobody("kim@example.org"),
    ];
    for (const text of [
      "Ana Pérez <ana@example.org>, João Silva <joao@example.org>, kim@example.org",
      "Pérez, Ana <ana@example.org>; Silva, João <joao@example.org>; kim@example.org",
      '"Pérez, Ana" <ana@example.org>, "Silva, João" <joao@example.org>, <kim@example.org>',
      "“Pérez, Ana” <ana@example.org>;\nSilva, João <mailto:joao@example.org>;\nmailto:kim@example.org.",
      "Ana Pérez <ana@example.org>\nJoão Silva <joao@example.org>\nkim@example.org",
    ]) {
      expect(people(text), text).toEqual(expected);
    }
    expect(people("ana@example.org joao@example.org  kim@example.org").map((p) => p.email)).toEqual(
      ["ana@example.org", "joao@example.org", "kim@example.org"],
    );
  });

  it("reads lines that are not all alike: some with a name, some with more", () => {
    expect(
      people("Ana Pérez <ana@example.org>\nJoão Silva <joao@example.org>, Brasil\nkim@example.org"),
    ).toEqual([
      { ...nobody("ana@example.org"), name: "Ana Pérez" },
      { ...nobody("joao@example.org"), name: "João Silva", country: "BR" },
      nobody("kim@example.org"),
    ]);
  });

  it("reads a name beside an address without anything between them", () => {
    expect(
      people("Ana Pérez ana@example.org Universidad del Norte\nJoão Silva joao@example.org"),
    ).toEqual([
      { ...nobody("ana@example.org"), name: "Ana Pérez", affiliation: "Universidad del Norte" },
      { ...nobody("joao@example.org"), name: "João Silva" },
    ]);
    expect(people("ana@example.org (Ana Pérez)\njoao@example.org (João Silva)")).toEqual([
      { ...nobody("ana@example.org"), name: "Ana Pérez" },
      { ...nobody("joao@example.org"), name: "João Silva" },
    ]);
  });

  it("finds the address wherever it stands in a row, whatever the columns were taken for", () => {
    const { rows } = read(
      "Ana Pérez\tana@example.org\tColombia\nJoão Silva\tPortugal\tjoao@example.org\nKim Roe\tCanada",
    );
    expect(rows.map((r) => [r.email, r.problem])).toEqual([
      ["ana@example.org", null],
      ["joao@example.org", null],
      ["", "no_address"],
    ]);
  });
});

describe("a name", () => {
  it("written family name first is turned round, and a title after it stays where it is", () => {
    expect(personName("Pérez, Ana")).toBe("Ana Pérez");
    expect(personName("  de la Cruz ,  María José ")).toBe("María José de la Cruz");
    expect(personName("Ana Pérez, PhD")).toBe("Ana Pérez, PhD");
    expect(personName("Smith, John, PhD")).toBe("John Smith, PhD");
    expect(personName("Roe, Kim, Lee, Ana")).toBe("Roe, Kim, Lee, Ana");
    expect(personName("Roe,")).toBe("Roe,");
    expect(personName('"Ana Pérez"')).toBe("Ana Pérez");
  });

  it("is kept as it was written, in any script", () => {
    const text = [
      "María José de la Cruz\tmj@example.org",
      "Seán O'Brien\tsean@example.org",
      "Jean-Luc Example\tjl@example.org",
      "王小明\twang@example.org",
      "Алексей Иванов\talexei@example.org",
    ].join("\n");
    expect(read(text).roles).toEqual(["name", "email"]);
    expect(people(text).map((p) => p.name)).toEqual([
      "María José de la Cruz",
      "Seán O'Brien",
      "Jean-Luc Example",
      "王小明",
      "Алексей Иванов",
    ]);
  });

  it("is no language's code and no country because it is short: Li, An, Jordan", () => {
    expect(
      people(
        "First\tLast\tEmail\nLi\tWu\tli@example.org\nAn\tHo\tan@example.org\nJordan\tChad\tjc@example.org",
      ).map((p) => p.name),
    ).toEqual(["Li Wu", "An Ho", "Jordan Chad"]);
    expect(read("Li\tWu\tli@example.org\nAn\tHo\tan@example.org").roles).toEqual([
      "givenName",
      "familyName",
      "email",
    ]);
  });

  it("that is only a dash or a question mark is no name", () => {
    expect(
      people("Name\tEmail\tAffiliation\n-\tana@example.org\tn/a\n?\tjoao@example.org\t—"),
    ).toEqual([{ ...nobody("ana@example.org"), affiliation: "n/a" }, nobody("joao@example.org")]);
  });
});

describe("a country", () => {
  it("is known by its name in the three languages, by its code, and by another name it has", () => {
    const known: [string, string][] = [
      ["Colombia", "CO"],
      ["colombia", "CO"],
      ["Colômbia", "CO"],
      ["CO", "CO"],
      ["Brasil", "BR"],
      ["Brazil", "BR"],
      ["México", "MX"],
      ["Mexico", "MX"],
      ["Reino Unido", "GB"],
      ["United Kingdom", "GB"],
      ["UK", "GB"],
      ["U.K.", "GB"],
      ["Great Britain", "GB"],
      ["GB", "GB"],
      ["USA", "US"],
      ["U.S.A.", "US"],
      ["United States of America", "US"],
      ["Estados Unidos", "US"],
      ["los Estados Unidos", "US"],
      ["Holland", "NL"],
      ["Holanda", "NL"],
      ["Alemania", "DE"],
      ["Alemanha", "DE"],
      ["Germany.", "DE"],
      ["Czech Republic", "CZ"],
      ["Turkey", "TR"],
      ["South Korea", "KR"],
      ["Republic of Korea", "KR"],
      ["Hong Kong", "HK"],
      ["El Salvador", "SV"],
      ["la India", "IN"],
    ];
    for (const lang of LANGS) {
      for (const [text, code] of known) expect(parseCountry(text, lang), text).toBe(code);
    }
  });

  it("a name that fits more than one country is not looked up at all: it is asked about, with the countries it fits", () => {
    // In whichever language the page is, and in whichever of the three the name is written.
    const fits: [string, string[]][] = [
      ["Congo", ["CD", "CG"]],
      ["congo", ["CD", "CG"]],
      ["el Congo", ["CD", "CG"]],
      ["Korea", ["KP", "KR"]],
      ["Corea", ["KP", "KR"]],
      ["Coreia", ["KP", "KR"]],
      ["Guinea", ["GN", "GQ", "GW", "PG"]],
      ["Guiné", ["GN", "GQ", "GW", "PG"]],
      ["Sudan", ["SD", "SS"]],
      ["Sudán", ["SD", "SS"]],
      ["Sudão", ["SD", "SS"]],
      ["China", ["CN", "HK", "MO"]],
      ["Georgia", ["GE", "GS"]],
      ["Samoa", ["AS", "WS"]],
      ["Netherlands", ["BQ", "NL"]],
      ["the Netherlands", ["BQ", "NL"]],
      ["Países Baixos", ["BQ", "NL"]],
      ["Virgin Islands", ["VG", "VI"]],
      ["U.S.", ["UM", "US", "VI"]],
      ["EE. UU.", ["UM", "US", "VI"]],
      ["EUA", ["UM", "US", "VI"]],
    ];
    for (const lang of LANGS) {
      for (const [text, codes] of fits) {
        const read = readCountry(text, lang);
        expect(read.code, text).toBeNull();
        expect([...read.candidates].sort(), text).toEqual(codes);
        expect(parseCountry(text, lang), text).toBeNull();
      }
    }
    // Which of them a name is, is the chair's to say; and then it is that one, in every row.
    const meant = new Map([[readCountry("Congo", "en").key, "CD"]]);
    expect(readCountry("Congo", "en", meant)).toMatchObject({ code: "CD", candidates: [] });
    expect(readCountry("el CONGO.", "es", meant).code).toBe("CD");
    // An answer that is none of the countries the name fits decides nothing.
    expect(readCountry("Congo", "en", new Map([["congo", "CO"]])).code).toBeNull();
    // A code is a code, whatever names it is a part of; and a whole name that fits one only.
    for (const [text, code] of [
      ["CD", "CD"],
      ["CN", "CN"],
      ["Congo - Kinshasa", "CD"],
      ["South Sudan", "SS"],
      ["Equatorial Guinea", "GQ"],
      ["Guinea-Bissau", "GW"],
      ["Papua New Guinea", "PG"],
      ["North Korea", "KP"],
      ["Niger", "NE"],
      ["Dominica", "DM"],
      ["Ireland", "IE"],
    ] as const) {
      expect(readCountry(text, "en"), text).toMatchObject({ code, candidates: [] });
    }
    // The list is made from the app's own lists of names: every whole name of a country that
    // is also a part of another country's name is asked about, in each language.
    for (const lang of LANGS) {
      for (const code of COUNTRY_CODES) {
        const name = countryAsText(code, lang);
        expect(readCountry(name, lang).code, `${code} ${name}`).toBe(code);
      }
    }
    // A word that is in the names of many countries is no name of a country at all.
    for (const text of ["Islands", "Islas", "de"]) {
      expect(readCountry(text, "en"), text).toMatchObject({ code: null, candidates: [] });
    }
  });

  it("a part of a country is not another name for it, and is given back as typed", () => {
    for (const text of ["England", "Scotland", "Wales", "Inglaterra", "Britain"]) {
      for (const lang of LANGS) {
        expect(readCountry(text, lang), text).toMatchObject({ code: null, candidates: [] });
      }
    }
  });

  it("with something in brackets or after it, is not narrowed to the part that is known: all of it is given back", () => {
    // None of these is a name the lists have as it stands, and none is cut down to one that is.
    const whole = [
      "Korea (South)",
      "Congo (Kinshasa)",
      "Georgia (country)",
      "Georgia (US)",
      "Colombia (Bogotá)",
      "Bogotá, Colombia",
      "Colombia, Bogotá",
      "Brazil - São Paulo",
      "USA (California)",
      "United States (USA)",
      "México (MX)",
      "CO (Colombia)",
      "Spain / Portugal",
    ];
    for (const lang of LANGS) {
      for (const text of whole) {
        expect(readCountry(text, lang), text).toMatchObject({ code: null, candidates: [] });
      }
    }
    const { roles, rows } = read(
      ["Email\tCountry", ...whole.map((text, i) => `p${i}@example.org\t${text}`)].join("\n"),
    );
    expect(roles).toEqual(["email", "country"]);
    // Each row has no country, and says what it was given, whole.
    expect(rows.map((r) => [r.country, r.countryUnknown, r.countryChoice])).toEqual(
      whole.map((text) => [null, text, null]),
    );
    // What is exactly a name of the list is that country: a dash that is in the name, an
    // article before it, a full stop after it.
    for (const [text, code] of [
      ["Congo - Kinshasa", "CD"],
      ["Congo - Brazzaville", "CG"],
      ["the United Kingdom", "GB"],
      ["Mexico.", "MX"],
    ] as const) {
      expect(readCountry(text, "en"), text).toMatchObject({ code, candidates: [] });
    }
  });

  it("is never guessed: what names no country, or more than one, is given back as typed", () => {
    for (const text of ["Atlantis", "Korea", "Congo", "Colomb", "co", "Europe", "N/A", ""]) {
      expect(parseCountry(text, "en"), text).toBeNull();
    }
    const { roles, rows } = read(
      "a@example.org\tColombia\nb@example.org\tAtlantis\nc@example.org\tBrasil\nd@example.org\tKorea\ne@example.org\t-\nf@example.org\tCongo",
    );
    // A name that fits several countries is still a country's name: the column is found.
    expect(roles).toEqual(["email", "country"]);
    expect(rows.map((r) => [r.country, r.countryUnknown, r.countryChoice?.candidates])).toEqual([
      ["CO", "", undefined],
      [null, "Atlantis", undefined],
      ["BR", "", undefined],
      [null, "Korea", ["KP", "KR"]],
      [null, "", undefined],
      [null, "Congo", ["CD", "CG"]],
    ]);
    // What was not understood keeps a row from nothing, and is not sent.
    expect(rows.map((r) => r.problem)).toEqual([null, null, null, null, null, null]);
    for (const row of [rows[1], rows[3], rows[5]]) {
      expect(sentRow(row as ListRow, "en")).toEqual({
        email: row?.email,
        languages: [],
        lang: "en",
      });
    }
    // Once the chair has said which Congo, the rows that say Congo have it; the others stay.
    const got = readList("a@example.org\tCongo\nb@example.org\tKorea\nc@example.org\tcongo");
    if (!got.ok) throw new Error("not read");
    const meant = new Map([["congo", "CG"]]);
    const chosen = listRows(got.grid, recognizeColumns(got.grid, "en"), "en", meant);
    expect(chosen.map((r) => [r.country, r.countryUnknown, r.countryChoice === null])).toEqual([
      ["CG", "", true],
      [null, "Korea", false],
      ["CG", "", true],
    ]);
    // And the row's form, read again with what the chair said, is the same row.
    for (const row of chosen) expect(understand(row.text, row.line, "en", meant)).toEqual(row);
  });

  it("every code and every name the profile form offers is read back", () => {
    for (const lang of LANGS) {
      for (const code of COUNTRY_CODES) {
        expect(parseCountry(code, lang), code).toBe(code);
        const { text } = understand(
          { email: "a@example.org", name: "", affiliation: "", country: code, languages: "" },
          1,
          lang,
        );
        expect(parseCountry(text.country, lang), `${code} ${text.country}`).toBe(code);
      }
    }
    // By its name where the name reads back; by its code where the name fits several.
    expect(countryAsText("CO", "en")).toBe("Colombia");
    expect(countryAsText("CN", "en")).toBe("CN");
    expect(countryAsText("SD", "es")).toBe("SD");
    expect(countryAsText("CN", "en", new Map([["china", "CN"]]))).toBe("China");
  });
});

describe("the languages", () => {
  it("are known by name in the three languages and by code, whatever stands between them", () => {
    const known: [string, string[]][] = [
      ["Spanish; English", ["es", "en"]],
      ["English/Spanish", ["en", "es"]],
      ["en, es", ["en", "es"]],
      ["EN", ["en"]],
      ["en es pt", ["en", "es", "pt"]],
      ["English Spanish", ["en", "es"]],
      ["español y portugués", ["es", "pt"]],
      ["Português e Inglês", ["pt", "en"]],
      ["English and Spanish & French", ["en", "es", "fr"]],
      ["English - Spanish", ["en", "es"]],
      ["Castellano", ["es"]],
      ["Castilian", ["es"]],
      ["Castelhano", ["es"]],
      ["Farsi", ["fa"]],
      ["Norwegian Bokmål", ["nb"]],
      ["Nahuatl | Wayuunaiki", ["nah", "guc"]],
      ["Spanish, spanish, ES", ["es"]],
      ["-", []],
      ["", []],
    ];
    for (const lang of LANGS) {
      for (const [text, codes] of known) {
        expect(parseLanguages(text, lang), text).toEqual({ codes, unknown: [] });
      }
    }
  });

  it("are never guessed: what is no language of the list is given back as typed", () => {
    expect(parseLanguages("English, Klingon; Elvish", "en")).toEqual({
      codes: ["en"],
      unknown: ["Klingon", "Elvish"],
    });
    expect(parseLanguages("English and a bit of Spanish", "en")).toEqual({
      codes: ["en"],
      unknown: ["a bit of Spanish"],
    });
    expect(parseLanguages("many", "en")).toEqual({ codes: [], unknown: ["many"] });
    expect(parseLanguages("(Mandarin)", "en")).toEqual({ codes: [], unknown: ["(Mandarin)"] });
    // A language the list does not have is not rewritten into one it has.
    for (const lang of LANGS) {
      for (const text of [
        "Cantonese",
        "Mandarin",
        "Mandarin Chinese",
        "Mandarim",
        "Brazilian Portuguese",
        "Português do Brasil",
      ]) {
        expect(parseLanguages(text, lang), text).toEqual({ codes: [], unknown: [text] });
      }
      expect(parseLanguages("English, Cantonese", lang)).toEqual({
        codes: ["en"],
        unknown: ["Cantonese"],
      });
    }
    // A code that is in no list of the app is not one the page knows.
    expect(parseLanguages("quc, pt-BR", "en")).toEqual({ codes: [], unknown: ["quc", "pt-BR"] });
  });

  it("nothing a person wrote about a language is dropped without being given back", () => {
    // The language before the brackets is taken, and what the brackets say is given back as
    // left out, whatever it is: a kind of the language, a place, a level.
    const narrowed: [string, string[], string[]][] = [
      ["Chinese (Cantonese)", ["zh"], ["(Cantonese)"]],
      ["Portuguese (Brazil)", ["pt"], ["(Brazil)"]],
      ["Chinese (Mandarin)", ["zh"], ["(Mandarin)"]],
      ["Spanish (native)", ["es"], ["(native)"]],
      ["French (B2)", ["fr"], ["(B2)"]],
      ["English (US)", ["en"], ["(US)"]],
      ["French (CA)", ["fr"], ["(CA)"]],
      ["Spanish (native), English (fluent)", ["es", "en"], ["(native)", "(fluent)"]],
      ["Chinese (Mandarin), English", ["zh", "en"], ["(Mandarin)"]],
      ["English and Spanish (Latin America)", ["en", "es"], ["(Latin America)"]],
      // Said twice with two kinds: one language, and both kinds given back.
      ["Chinese (Cantonese); Chinese (Mandarin)", ["zh"], ["(Cantonese)", "(Mandarin)"]],
      ["Chinese (Mandarin) (native)", ["zh"], ["(Mandarin)", "(native)"]],
      // In the order it was written, among what is no language at all.
      ["Klingon, Chinese (Cantonese), Elvish", ["zh"], ["Klingon", "(Cantonese)", "Elvish"]],
      // After a dash, a slash or a comma, what is no language is given back in the same way.
      ["English - fluent", ["en"], ["fluent"]],
      ["English \u{2013} fluent", ["en"], ["fluent"]],
      ["English \u{2014} fluent", ["en"], ["fluent"]],
      ["English/fluent", ["en"], ["fluent"]],
      ["English, fluent", ["en"], ["fluent"]],
      ["Chinese - Cantonese", ["zh"], ["Cantonese"]],
      // Where no part of it is a name the page knows, all of it is given back.
      ["Français (B2)", [], ["Français (B2)"]],
      ["Spanish: native", [], ["Spanish: native"]],
      ["native Spanish", [], ["native Spanish"]],
      ["Spanish [native]", [], ["Spanish [native]"]],
      ["Cantonese (Chinese)", [], ["Cantonese (Chinese)"]],
      // A dash without spaces is part of a word, not something between two.
      ["Serbo-Croatian", [], ["Serbo-Croatian"]],
    ];
    for (const lang of LANGS) {
      for (const [text, codes, unknown] of narrowed) {
        expect(parseLanguages(text, lang), text).toEqual({ codes, unknown });
      }
    }
    // What is exactly an entry of the list is that entry, and nothing of it is left out:
    // brackets that are part of a name the list has, or that make one with what is before them.
    const exact: [string, string[]][] = [
      ["Norwegian", ["no"]],
      ["Norwegian (Nynorsk)", ["nn"]],
      ["Norwegian (Bokmål)", ["nb"]],
      ["Sami (Northern)", ["se"]],
      ["Gaelic (Scottish)", ["gd"]],
      ["Akan (ak)", ["ak"]],
      ["Twi (tw)", ["tw"]],
      ["Nahuatl (nah)", ["nah"]],
      // Brackets that say nothing say nothing.
      ["Spanish ()", ["es"]],
    ];
    for (const [text, codes] of exact) {
      expect(parseLanguages(text, "en"), text).toEqual({ codes, unknown: [] });
    }
  });

  it("a row says what was left out of its languages, counts as a row to look at, and sends only the language", () => {
    // The two the reviewer tried, under headings, and one row with nothing left out.
    const { roles, rows } = read(
      [
        "Email\tLanguages",
        "ana@example.org\tChinese (Cantonese)",
        "joao@example.org\tPortuguese (Brazil)",
        "kim@example.org\tSpanish; English",
      ].join("\n"),
    );
    expect(roles).toEqual(["email", "languages"]);
    expect(rows.map((r) => [r.languages, r.languagesUnknown])).toEqual([
      [["zh"], ["(Cantonese)"]],
      [["pt"], ["(Brazil)"]],
      [["es", "en"], []],
    ]);
    // What the page counts as "rows with a language that was not understood": the first two.
    expect(rows.filter((r) => r.languagesUnknown.length > 0)).toHaveLength(2);
    // What was left out keeps a row from nothing, and is not sent.
    expect(rows.map((r) => r.problem)).toEqual([null, null, null]);
    expect(sentRow(rows[0] as ListRow, "en")).toEqual({
      email: "ana@example.org",
      languages: ["zh"],
      lang: "en",
    });
    // The row's form holds both, and read again it is the same row: nothing is lost on the way
    // through "Edit", and nothing is said twice.
    expect((rows[0] as ListRow).text.languages).toBe("Chinese, (Cantonese)");
    for (const row of rows) expect(understand(row.text, row.line, "en")).toEqual(row);
    // The text that is given back holds what is kept, and is read again as the same rows.
    for (const lang of LANGS) expect(people(listAsText(rows, lang), lang)).toEqual(rows.map(said));
    expect(listAsText(rows, "en").split("\n")[1]).toBe('"ana@example.org","","","","Chinese"');

    // Without headings too, a column of languages with their kinds is the languages' column.
    const bare = read(
      [
        "ana@example.org,Portuguese (Brazil)",
        "joao@example.org,English (US)",
        "kim@example.org,Spanish (Mexico)",
      ].join("\n"),
    );
    expect(bare.roles).toEqual(["email", "languages"]);
    expect(bare.rows.map((r) => [r.languages, r.languagesUnknown])).toEqual([
      [["pt"], ["(Brazil)"]],
      [["en"], ["(US)"]],
      [["es"], ["(Mexico)"]],
    ]);
  });

  it("are as many as a profile takes, and the rest is given back", () => {
    const twelve = LANGUAGE_CODES.slice(0, 12);
    const got = parseLanguages(twelve.join(", "), "en");
    expect(got.codes).toEqual(twelve.slice(0, ROLE_INVITATIONS.listLanguages));
    expect(got.unknown).toEqual(twelve.slice(ROLE_INVITATIONS.listLanguages));
  });

  it("every language the profile form offers is read back by its code and by its name", () => {
    for (const lang of LANGS) {
      for (const code of LANGUAGE_CODES) {
        expect(parseLanguages(code, lang).codes, code).toEqual([code]);
        const { text } = understand(
          { email: "a@example.org", name: "", affiliation: "", country: "", languages: code },
          1,
          lang,
        );
        expect(parseLanguages(text.languages, lang), `${code} ${text.languages}`).toEqual({
          codes: [code],
          unknown: [],
        });
      }
    }
  });
});

describe("the rows that cannot be used", () => {
  const known = { reviewers: new Set<string>(), invited: new Set<string>() };

  it("are those without an address, with one that is none, or with several", () => {
    const { rows } = read(
      [
        "Name\tEmail",
        "Ana Pérez\tana@example.org",
        "No Address\t",
        "Half Address\tjoao@example",
        "Not One\tkim at example.org",
        "Two Of Them\ta@example.org; b@example.org",
        "Accent\tjoão@example.org",
      ].join("\n"),
    );
    expect(rows.map((r) => [r.email, r.problem, r.text.email])).toEqual([
      ["ana@example.org", null, "ana@example.org"],
      ["", "no_address", ""],
      ["", "bad_address", "joao@example"],
      ["", "no_address", "kim at example.org"],
      ["", "several_addresses", "a@example.org, b@example.org"],
      ["", "bad_address", "joão@example.org"],
    ]);
    expect(checkRows(rows, known)).toEqual([
      null,
      "no_address",
      "bad_address",
      "no_address",
      "several_addresses",
      "bad_address",
    ]);
  });

  it("are the second and later rows of an address, however it is written", () => {
    const { rows } = read("ana@example.org\nANA@Example.org\njoao@example.org\nana@example.org");
    expect(checkRows(rows, known)).toEqual([null, "twice", null, "twice"]);
  });

  it("are someone who reviews already, someone with an invitation waiting, and a test person", () => {
    const { rows } = read(
      "ana@example.org\nJOAO@example.org\nkim@example.org\nelo2027.author1@testpeople.invalid",
    );
    expect(
      checkRows(rows, {
        reviewers: new Set(["joao@example.org"]),
        invited: new Set(["kim@example.org"]),
      }),
    ).toEqual([null, "already_reviewer", "already_invited", "test_address"]);
  });

  it("are a name or an affiliation longer than the server keeps", () => {
    const long = "N".repeat(LIMITS.name + 1);
    const { rows } = read(
      `Name\tEmail\tAffiliation\n${long}\tana@example.org\t\nJoão Silva\tjoao@example.org\t${"U".repeat(LIMITS.affiliation + 1)}\n${"N".repeat(LIMITS.name)}\tkim@example.org\t${"U".repeat(LIMITS.affiliation)}`,
    );
    expect(checkRows(rows, known)).toEqual(["too_long", "too_long", null]);
  });
});

describe("what the chair corrects", () => {
  it("a column given a role takes it from the column that had it", () => {
    const roles: ColumnRole[] = ["name", "email", "affiliation", "none"];
    expect(withRole(roles, 3, "affiliation")).toEqual(["name", "email", "none", "affiliation"]);
    expect(withRole(roles, 3, "none")).toEqual(roles);
    expect(withRole(roles, 2, "none")).toEqual(["name", "email", "none", "none"]);
    // A whole name and its two halves do not go together.
    expect(withRole(roles, 3, "familyName")).toEqual([
      "none",
      "email",
      "affiliation",
      "familyName",
    ]);
    expect(withRole(["givenName", "familyName", "email"], 0, "name")).toEqual([
      "name",
      "none",
      "email",
    ]);
    expect(withRole(["givenName", "none", "email"], 1, "familyName")).toEqual([
      "givenName",
      "familyName",
      "email",
    ]);
  });

  it("the rows follow the roles: a column set aside is not used, and one taken up is", () => {
    const { grid, roles } = read("Ana Pérez\tana@example.org\tBrown\tColombia");
    expect(roles).toEqual(["name", "email", "affiliation", "country"]);
    const [row] = listRows(grid, withRole(withRole(roles, 2, "none"), 3, "affiliation"), "en");
    expect(said(row as ListRow)).toEqual({
      ...nobody("ana@example.org"),
      name: "Ana Pérez",
      affiliation: "Colombia",
    });
  });

  it("a row corrected by hand is read as a pasted one is", () => {
    const row = understand(
      {
        email: " ANA@Example.org ",
        name: "Pérez, Ana",
        affiliation: " Universidad  del Norte ",
        country: "colombia",
        languages: "español, klingon",
      },
      7,
      "es",
    );
    expect(row).toEqual({
      line: 7,
      email: "ana@example.org",
      name: "Ana Pérez",
      affiliation: "Universidad del Norte",
      country: "CO",
      countryUnknown: "",
      countryChoice: null,
      languages: ["es"],
      languagesUnknown: ["klingon"],
      problem: null,
      text: {
        email: "ANA@Example.org",
        name: "Ana Pérez",
        affiliation: "Universidad del Norte",
        country: "Colombia",
        languages: "Español, klingon",
      },
    });
    // Reading what the form holds again changes nothing.
    expect(understand(row.text, 7, "es")).toEqual(row);
  });

  it("the email is in the language chosen, or in a person's own where the chair asks", () => {
    const speaks = (languages: string[]) => ({ languages });
    expect(mailLanguage(speaks(["pt", "en"]), "es", false)).toBe("es");
    expect(mailLanguage(speaks(["pt", "en"]), "es", true)).toBe("pt");
    expect(mailLanguage(speaks(["fr", "en", "es"]), "es", true)).toBe("en");
    expect(mailLanguage(speaks(["fr", "de"]), "es", true)).toBe("es");
    expect(mailLanguage(speaks([]), "pt", true)).toBe("pt");
  });
});

describe("rows given back as text", () => {
  it("are read again as the rows they were", () => {
    const { rows } = read(
      [
        "Name\tEmail\tAffiliation\tCountry\tLanguages",
        "Ana Pérez, PhD\tana@example.org\tUniversity of California, Berkeley\tColombia\tSpanish, English",
        'João "Jo" Silva\tjoao@example.org\t\tPortugal\tPortuguês',
        "\tkim@example.org\t\t\t",
      ].join("\n"),
    );
    for (const lang of LANGS) {
      const text = listAsText(rows, lang);
      expect(text.split("\n")[0]).toBe("Email,Name,Affiliation,Country,Languages");
      expect(people(text, lang)).toEqual(rows.map(said));
    }
    expect(listAsText(rows, "en")).toBe(
      [
        "Email,Name,Affiliation,Country,Languages",
        '"ana@example.org","Ana Pérez, PhD","University of California, Berkeley","Colombia","Spanish; English"',
        '"joao@example.org","João ""Jo"" Silva","","Portugal","Portuguese"',
        '"kim@example.org","","","",""',
      ].join("\n"),
    );
  });

  it("cannot run as a formula in a spreadsheet, and pasted here again are the same rows", () => {
    // What a spreadsheet would run: a cell that begins with =, +, - or @.
    const { rows } = read(
      [
        "Name\tEmail\tAffiliation",
        '=IMPORTDATA("https://example.org/x")\ta@example.org\t=1+1',
        "+Ana\t+b@example.org\t-Dept",
        "@handle\t-c@example.org\t@example",
        "'=kept as typed\td@example.org\t''+two",
      ].join("\n"),
    );
    expect(rows.map((r) => [r.email, r.name, r.affiliation, r.problem])).toEqual([
      ["a@example.org", '=IMPORTDATA("https://example.org/x")', "=1+1", null],
      ["+b@example.org", "+Ana", "-Dept", null],
      ["-c@example.org", "@handle", "@example", null],
      // An apostrophe before such a character is the safe form, taken off as it is read.
      ["d@example.org", "=kept as typed", "'+two", null],
    ]);
    const text = listAsText(rows, "en");
    expect(text.split("\n")).toEqual([
      "Email,Name,Affiliation,Country,Languages",
      `"a@example.org","'=IMPORTDATA(""https://example.org/x"")","'=1+1","",""`,
      `"'+b@example.org","'+Ana","'-Dept","",""`,
      `"'-c@example.org","'@handle","'@example","",""`,
      `"d@example.org","'=kept as typed","''+two","",""`,
    ]);
    expect(people(text)).toEqual(rows.map(said));
  });

  it("no cell of it begins as a formula does, and it reads back, whatever the rows hold", () => {
    // (Not "'@x": something, an at sign, something is an address wherever it stands.)
    const start = fc.constantFrom("=", "+", "-", "@", "'", "'=", "''+", "'-", "", "", "");
    const rest = fc.constantFrom(
      "1+1",
      "SUM(A1:A9)",
      'HYPERLINK("https://example.org","x")',
      "Ana",
      "Pérez",
      "cmd|' /C calc'!A0",
      "Universidad del Norte",
      "a, b",
      'say "hi"',
    );
    const value = fc.tuple(start, rest).map(([a, b]) => `${a}${b}`);
    const person = fc.record({
      n: fc.integer({ min: 1, max: 60 }),
      lead: fc.constantFrom("", "+", "-", "'", "_"),
      name: value,
      affiliation: value,
    });
    fc.assert(
      fc.property(
        fc.uniqueArray(person, { minLength: 1, maxLength: 10, selector: (p) => p.n }),
        fc.constantFrom(...LANGS),
        (list, lang) => {
          const rows = list.map((p, i) =>
            understand(
              {
                email: `${p.lead}person-${p.n}@example.org`,
                name: p.name,
                affiliation: p.affiliation,
                country: "",
                languages: "",
              },
              i + 1,
              lang,
            ),
          );
          expect(rows.every((r) => r.problem === null)).toBe(true);
          const text = listAsText(rows, lang);
          // Every cell is in quotes, and none begins, inside them, with what starts a formula.
          for (const line of text.split("\n").slice(1)) {
            const cells = line.match(/"(?:[^"]|"")*"/g) ?? [];
            expect(cells).toHaveLength(5);
            for (const cell of cells) expect(cell, line).not.toMatch(/^"[=+\-@\t\r]/);
          }
          // And pasted here again, it is the rows it was made from.
          expect(people(text, lang)).toEqual(rows.map(said));
        },
      ),
      RUNS,
    );
  });

  it("whatever the rows say, in the three languages", () => {
    const word = fc.constantFrom(
      "Ana",
      "Pérez",
      "João",
      "de la Cruz",
      "O'Brien",
      "Universidad del Norte",
      "Example College, Department of Media",
      'The "New" Lab',
      "Ng",
      "王小明",
      "PhD",
      "x; y",
    );
    const text = fc.array(word, { minLength: 0, maxLength: 3 }).map((w) => w.join(" "));
    const person = fc.record({
      n: fc.integer({ min: 1, max: 60 }),
      name: text,
      affiliation: text,
      country: fc.option(fc.constantFrom(...COUNTRY_CODES), { nil: null }),
      languages: fc.uniqueArray(fc.constantFrom(...LANGUAGE_CODES), { maxLength: 4 }),
    });
    fc.assert(
      fc.property(
        fc.uniqueArray(person, { minLength: 1, maxLength: 12, selector: (p) => p.n }),
        fc.constantFrom(...LANGS),
        (list, lang) => {
          const rows = list.map((p, i) =>
            understand(
              {
                email: `person-${p.n}@example.org`,
                name: p.name,
                affiliation: p.affiliation,
                country: p.country ?? "",
                languages: p.languages.join(", "),
              },
              i + 1,
              lang,
            ),
          );
          expect(rows.every((r) => r.problem === null && r.languagesUnknown.length === 0)).toBe(
            true,
          );
          expect(people(listAsText(rows, lang), lang)).toEqual(rows.map(said));
        },
      ),
      RUNS,
    );
  });
});

describe("a name and an affiliation are never told apart silently", () => {
  /** What the columns were taken for, what the page was unsure of, and who the rows are. */
  const told = (text: string) => {
    const got = readList(text);
    if (!got.ok) throw new Error(`not read: ${got.problem}`);
    const { roles, unsure } = recognizeList(got.grid, "en");
    return {
      roles,
      unsure,
      who: listRows(got.grid, roles, "en").map((r) => [r.name, r.affiliation]),
    };
  };

  it("two columns that could each be the name are taken in the usual order, and the page is told to say so", () => {
    // No headings, and institutions with none of the words the page knows them by.
    const usual = told(
      "Ana Pérez,Tinderbox Arts,ana@example.org\nJoão Silva,Babel Ink,joao@example.org",
    );
    expect(usual.roles).toEqual(["name", "affiliation", "email"]);
    expect(usual.unsure).toEqual({ columns: [0, 1], taken: "name_affiliation" });
    expect(usual.who).toEqual([
      ["Ana Pérez", "Tinderbox Arts"],
      ["João Silva", "Babel Ink"],
    ]);
    // An institution of several words is not the name because it has more words.
    const longer = told(
      "Ana Pérez,Electronic Literature Org,ana@example.org\nJoão Silva,The Babel Ink Works,joao@example.org",
    );
    expect(longer.who[0]).toEqual(["Ana Pérez", "Electronic Literature Org"]);
    expect(longer.unsure).toEqual({ columns: [0, 1], taken: "name_affiliation" });
    // Written the other way round, the page cannot know: the same order, and the same warning,
    // which is what lets the chair put it right.
    const turned = told(
      "Tinderbox Arts,Ana Pérez,ana@example.org\nBabel Ink,João Silva,joao@example.org",
    );
    expect(turned.unsure).toEqual({ columns: [0, 1], taken: "name_affiliation" });
    // With the address between them, too.
    expect(
      told("Ana Pérez,ana@example.org,Tinderbox Arts\nJoão Silva,joao@example.org,Babel Ink")
        .unsure,
    ).toEqual({ columns: [0, 2], taken: "name_affiliation" });
  });

  it("the reviewer's rows are read as they were meant: the person is the name, in either order of clear words", () => {
    // An institution called by a word institutions are called by is plainly the affiliation.
    const first = told(
      "Ana Pérez,Electronic Literature Organization,ana@example.org\nJoão Silva,Museum of Imaginary Books,joao@example.org",
    );
    expect(first.roles).toEqual(["name", "affiliation", "email"]);
    expect(first.who).toEqual([
      ["Ana Pérez", "Electronic Literature Organization"],
      ["João Silva", "Museum of Imaginary Books"],
    ]);
    expect(first.unsure).toBeNull();
    // The institution first, then the name: decided by the same words, and nothing to ask.
    const second = told(
      "Universidad del Norte,Ana Pérez,ana@example.org\nUniversidade de Lisboa,João Silva,joao@example.org",
    );
    expect(second.roles).toEqual(["affiliation", "name", "email"]);
    expect(second.who).toEqual([
      ["Ana Pérez", "Universidad del Norte"],
      ["João Silva", "Universidade de Lisboa"],
    ]);
    expect(second.unsure).toBeNull();
    // The reviewer's institution, written first: the one word it is called by decides.
    const third = told(
      "Electronic Literature Organization,Ana Pérez,ana@example.org\nInvented Letters Organisation,João Silva,joao@example.org",
    );
    expect(third.roles).toEqual(["affiliation", "name", "email"]);
    expect(third.who).toEqual([
      ["Ana Pérez", "Electronic Literature Organization"],
      ["João Silva", "Invented Letters Organisation"],
    ]);
    expect(third.unsure).toBeNull();
  });

  it("with headings, both orders are read by the headings, and nothing is asked", () => {
    const named = told("Name,Affiliation,Email\nAna Pérez,Tinderbox Arts,ana@example.org");
    expect(named.roles).toEqual(["name", "affiliation", "email"]);
    expect(named.who).toEqual([["Ana Pérez", "Tinderbox Arts"]]);
    expect(named.unsure).toBeNull();
    const turned = told("Affiliation,Name,Email\nTinderbox Arts,Ana Pérez,ana@example.org");
    expect(turned.roles).toEqual(["affiliation", "name", "email"]);
    expect(turned.who).toEqual([["Ana Pérez", "Tinderbox Arts"]]);
    expect(turned.unsure).toBeNull();
    // In Spanish and in Portuguese alike.
    expect(told("Institución;Nombre;Correo\nTinderbox Arts;Ana Pérez;ana@example.org").who).toEqual(
      [["Ana Pérez", "Tinderbox Arts"]],
    );
    expect(told("Instituição\tNome\tE-mail\nBabel Ink\tJoão Silva\tjoao@example.org").who).toEqual([
      ["João Silva", "Babel Ink"],
    ]);
  });

  it("where the name is plain, the other column is the affiliation, and nothing is asked", () => {
    // The words before an address in angle brackets are the person's name.
    const angle = told(
      "Ana Pérez <ana@example.org>, Tinderbox Arts\nJoão Silva <joao@example.org>, Babel Ink",
    );
    expect(angle.who).toEqual([
      ["Ana Pérez", "Tinderbox Arts"],
      ["João Silva", "Babel Ink"],
    ]);
    expect(angle.unsure).toBeNull();
    // So are names written family name first, wherever their column stands.
    const family = told(
      'Tinderbox Arts,"Pérez, Ana",ana@example.org\nBabel Ink,"Silva, João",joao@example.org',
    );
    expect(family.roles).toEqual(["affiliation", "name", "email"]);
    expect(family.who).toEqual([
      ["Ana Pérez", "Tinderbox Arts"],
      ["João Silva", "Babel Ink"],
    ]);
    expect(family.unsure).toBeNull();
  });

  it("two columns of single words are taken for a given name and a family name, and that is said too", () => {
    const single = told("Ana,Brown,ana@example.org\nJoão,Acme,joao@example.org");
    expect(single.roles).toEqual(["givenName", "familyName", "email"]);
    expect(single.unsure).toEqual({ columns: [0, 1], taken: "given_family" });
    // Beside a column that is plainly the affiliation, they are the two halves of a name.
    const clear = told(
      "Ana,Pérez,Universidad del Norte,ana@example.org\nJoão,Silva,Universidade de Lisboa,joao@example.org",
    );
    expect(clear.roles).toEqual(["givenName", "familyName", "affiliation", "email"]);
    expect(clear.unsure).toBeNull();
  });
});

describe("a correction is one detail of one row", () => {
  const text = [
    "Name\tEmail\tAffiliation",
    "Row One\tone@example.org\tInstitute One",
    "Row Two\ttwo@example.org\tInstitute Two",
    "Row Three\tthree@example.org\tInstitute Three",
  ].join("\n");
  const got = readList(text);
  if (!got.ok) throw new Error("not read");
  const { grid } = got;
  const roles = recognizeColumns(grid, "en");

  it("everything else of the row follows the columns as they now stand: what is sent is what is shown", () => {
    const base = listRows(grid, roles, "en");
    // The chair corrects the address of the second row, and nothing else of it.
    const row = base[1] as ListRow;
    const edit = editOf(row, { ...row.text, email: " SECOND@Example.org " }, row.text);
    expect(edit).toEqual({ email: " SECOND@Example.org " });
    expect(sentRow(withEdit(row, edit, "en"), "en")).toEqual({
      email: "second@example.org",
      name: "Row Two",
      affiliation: "Institute Two",
      languages: [],
      lang: "en",
    });
    // Then the third column is said to be nothing the page uses.
    const after = listRows(grid, withRole(roles, 2, "none"), "en");
    const corrected = withEdit(after[1] as ListRow, edit, "en");
    // The row keeps the address the chair typed, and has no affiliation: no row has one.
    expect(sentRow(corrected, "en")).toEqual({
      email: "second@example.org",
      name: "Row Two",
      languages: [],
      lang: "en",
    });
    expect(corrected.affiliation).toBe("");
    expect(after.map((r) => r.affiliation)).toEqual(["", "", ""]);
    // And the column given back, the row has what the column says again.
    expect(withEdit(base[1] as ListRow, edit, "en").affiliation).toBe("Institute Two");
  });

  it("a detail the chair corrected stays corrected whatever the columns become, and only that detail", () => {
    const base = listRows(grid, roles, "en");
    const row = base[2] as ListRow;
    const edit = editOf(row, { ...row.text, affiliation: "Typed By The Chair" }, row.text);
    expect(edit).toEqual({ affiliation: "Typed By The Chair" });
    // The name's column is taken away: the name goes, the corrected affiliation stays.
    const after = listRows(grid, withRole(roles, 0, "none"), "en");
    expect(said(withEdit(after[2] as ListRow, edit, "en"))).toEqual({
      ...nobody("three@example.org"),
      affiliation: "Typed By The Chair",
    });
  });

  it("corrections add up, and one put back as the columns give it is no correction any more", () => {
    const row = listRows(grid, roles, "en")[0] as ListRow;
    let edit: RowEdit = editOf(row, { ...row.text, name: "Corrected Name" }, row.text);
    let shown = withEdit(row, edit, "en").text;
    // The form is opened again, showing the corrected name; now the address is changed.
    edit = editOf(row, { ...shown, email: "first@example.org" }, shown, edit);
    expect(edit).toEqual({ name: "Corrected Name", email: "first@example.org" });
    shown = withEdit(row, edit, "en").text;
    // The name is typed back as it was pasted: it follows the column again.
    edit = editOf(row, { ...shown, name: "Row One" }, shown, edit);
    expect(edit).toEqual({ email: "first@example.org" });
    // Leaving the form without changing anything changes nothing.
    shown = withEdit(row, edit, "en").text;
    expect(editOf(row, shown, shown, edit)).toEqual(edit);
    expect(withEdit(row, {}, "en")).toBe(row);
    expect(withEdit(row, undefined, "en")).toBe(row);
  });
});

describe("what is no list is refused before anything is built from it", () => {
  it("a piece of text longer than anything about a person is, at once", () => {
    // The reviewer's line: 300,000 characters shaped like an address.
    const line = `${"a".repeat(299_980)}@example.org`;
    const started = performance.now();
    expect(readList(line)).toEqual({ ok: false, problem: "too_long", characters: line.length });
    expect(performance.now() - started).toBeLessThan(200);
    // A cell of a thousand characters is the longest there is.
    const cell = (n: number) => `ana@example.org\t${"n".repeat(n)}`;
    expect(readList(cell(MOST_CELL)).ok).toBe(true);
    expect(readList(cell(MOST_CELL + 1))).toEqual({
      ok: false,
      problem: "too_long",
      characters: MOST_CELL + 1,
    });
    // Measured as the cell it is: one that holds commas, in a list divided by tabs.
    const withCommas = `ana@example.org\t${"word, ".repeat(250)}`;
    expect(readList(withCommas)).toMatchObject({ ok: false, problem: "too_long" });
    // And one in quotes, over several lines.
    expect(readList(`ana@example.org,"${"line\n".repeat(400)}"`)).toMatchObject({
      ok: false,
      problem: "too_long",
    });
  });

  it("more rows than a list may have, at once, with how many people it has", () => {
    const rows = (n: number) =>
      Array.from({ length: n }, (_, i) => `Person ${i}\tperson-${i}@example.org\tColombia`);
    const started = performance.now();
    expect(readList(rows(5000).join("\n"))).toEqual({ ok: false, problem: "too_many", rows: 5000 });
    expect(performance.now() - started).toBeLessThan(200);
    // A row of headings is no person.
    expect(readList(["Name\tEmail\tCountry", ...rows(5000)].join("\n"))).toEqual({
      ok: false,
      problem: "too_many",
      rows: 5000,
    });
    expect(readList(["Name\tEmail\tCountry", ...rows(500)].join("\n")).ok).toBe(true);
    expect(readList(["Name,Email,Country", ...rows(501)].join("\n").replace(/\t/g, ","))).toEqual({
      ok: false,
      problem: "too_many",
      rows: 501,
    });
    // Cells in quotes may run over lines: then the rows are counted as rows.
    const quoted = Array.from({ length: 300 }, (_, i) => `"Person\n${i}",p${i}@example.org`);
    const read = readList(quoted.join("\n"));
    expect(read.ok && read.grid.rows.length).toBe(300);
  });

  it("is measured first: among thousands of lines, the endless piece is what is said", () => {
    // Counting the rows as rows would mean building them: the piece is found before that.
    const rows = Array.from({ length: 5000 }, (_, i) => `Person ${i}\tperson-${i}@example.org`);
    rows[2500] = `Person\t${"x".repeat(2000)}@example.org`;
    expect(readList(rows.join("\n"))).toEqual({
      ok: false,
      problem: "too_long",
      characters: 2012,
    });
  });

  it("text that is shown and cannot be used is shown by its beginning", () => {
    expect(shortened("ana@example.org")).toBe("ana@example.org");
    expect(shortened("x".repeat(80))).toBe("x".repeat(80));
    expect(shortened("x".repeat(81))).toBe(`${"x".repeat(79)}…`);
    expect(shortened("abcdef", 4)).toBe("abc…");
    // Cut between characters, never inside one.
    expect(shortened("😀😀😀😀😀", 3)).toBe("😀😀…");
  });
});

describe("whatever is pasted", () => {
  /** Cells of every kind a list may hold, and some that no list should. */
  const cell = fc.oneof(
    fc.constantFrom(
      "ana@example.org",
      "JOAO@Example.org",
      "Ana Pérez <ana@example.org>",
      "<kim@example.org>",
      "not@an@address",
      "@",
      "Ana Pérez",
      "Pérez, Ana",
      "Universidad del Norte",
      "Colombia",
      "CO",
      "es",
      "Spanish; English",
      "Name",
      "Email",
      "País",
      '"',
      '""',
      '"unclosed',
      "<",
      ">",
      "<script>alert(1)</script>",
      '=HYPERLINK("https://example.org")',
      "\u200B",
      "\u202Eevil",
      "\uD800",
      "\u0000",
      "x".repeat(400),
      "",
      " ",
    ),
    fc.string({ unit: "grapheme", maxLength: 12 }),
    fc.emailAddress(),
  );
  const pasted = fc
    .array(
      fc.tuple(
        fc.array(cell, { minLength: 0, maxLength: 6 }),
        fc.constantFrom("\t", ",", ";", ", ", " "),
      ),
      { minLength: 0, maxLength: 12 },
    )
    .chain((lines) =>
      fc
        .constantFrom("\n", "\r\n", "\n\n")
        .map((end) => lines.map(([cells, sep]) => cells.join(sep)).join(end)),
    );

  it("is read without a failure, and every row is either set apart or one the server takes", () => {
    fc.assert(
      fc.property(pasted, fc.constantFrom(...LANGS), (text, lang) => {
        const got: ReadList = readList(text);
        if (!got.ok) {
          // (A row of many cells, each an address beside a name, is wider than a list may be.)
          expect(["empty", "too_wide", "too_long"]).toContain(got.problem);
          return;
        }
        const roles = recognizeColumns(got.grid, lang);
        expect(roles).toHaveLength(got.grid.width);
        // Each role but "none" belongs to one column at most.
        const used = roles.filter((r) => r !== "none");
        expect(new Set(used).size).toBe(used.length);
        const rows = listRows(got.grid, roles, lang);
        expect(rows).toHaveLength(got.grid.rows.length);
        const why = checkRows(rows, { reviewers: new Set(), invited: new Set() });
        rows.forEach((row, i) => {
          if (why[i] !== null) return;
          // What would be sent for a row that can be used is a row the server takes.
          const sent = RoleInvitationListRow.safeParse(sentRow(row, mailLanguage(row, lang, true)));
          expect(sent.success, JSON.stringify(row)).toBe(true);
          // And its edit form, read again, is the same row.
          expect(understand(row.text, row.line, lang)).toEqual(row);
        });
      }),
      { numRuns: 1000 },
    );
  });

  it("is text and nothing else: a formula or a tag is a value like any other", () => {
    const { rows } = read(
      'Name\tEmail\tAffiliation\n<img src=x onerror=alert(1)>\tana@example.org\t=HYPERLINK("https://example.org","x")',
    );
    expect(said(rows[0] as ListRow)).toEqual({
      ...nobody("ana@example.org"),
      name: "<img src=x onerror=alert(1)>",
      affiliation: '=HYPERLINK("https://example.org","x")',
    });
  });
});

describe("a long list", () => {
  const row = (i: number) =>
    `Person ${String.fromCharCode(65 + (i % 26))}${i}\tperson-${i}@example.org\tUniversidad del Norte\t${["Colombia", "Brasil", "Portugal", "USA"][i % 4]}\t${["Spanish; English", "Português", "en, es, pt"][i % 3]}`;
  const list = (n: number) =>
    [
      "Name\tEmail\tAffiliation\tCountry\tLanguages",
      ...Array.from({ length: n }, (_, i) => row(i)),
    ].join("\n");

  it("of 500 rows is read at once", () => {
    const text = list(ROLE_INVITATIONS.listRows);
    // Once before the clock starts: the first reading makes the lists of names.
    read(list(3));
    const started = performance.now();
    const { roles, rows } = read(text);
    const took = performance.now() - started;
    expect(roles).toEqual(["name", "email", "affiliation", "country", "languages"]);
    expect(rows).toHaveLength(500);
    expect(rows.every((r) => r.problem === null && r.country !== null)).toBe(true);
    expect(
      checkRows(rows, { reviewers: new Set(), invited: new Set() }).every((w) => w === null),
    ).toBe(true);
    // A frame is 16 ms; this allows a slow machine a great deal more, and a freeze none.
    expect(took).toBeLessThan(1000);
  });

  it("of anything at all is read in the time its length takes: nothing pasted by mistake holds the page", () => {
    const pasted: [string, string][] = [
      ["one word with no end", "a".repeat(300_000)],
      ["one line of words", "word ".repeat(60_000)],
      ["one line of names and commas", "Ana Perez, ".repeat(30_000)],
      ["at signs and nothing else", "@".repeat(200_000)],
      ["angle brackets that open and never close", "<a ".repeat(100_000)],
      ["quotes that open and never close", '"a,'.repeat(100_000)],
      ["brackets and no address", "(((".repeat(100_000)],
      ["one address after a very long name", `${"x".repeat(200_000)} <ana@example.org>`],
      ["a line of addresses with nothing between them", "a@example.org".repeat(20_000)],
      ["thousands of people on one line", "Ana <ana@example.org>, ".repeat(15_000)],
      ["thousands of lines of one address", "ana@example.org\n".repeat(20_000)],
      ["tabs and nothing else", "\t".repeat(300_000)],
    ];
    for (const [what, text] of pasted) {
      const started = performance.now();
      const got = readList(text);
      if (got.ok) {
        const roles = recognizeColumns(got.grid, "en");
        checkRows(listRows(got.grid, roles, "en"), { reviewers: new Set(), invited: new Set() });
      }
      expect(performance.now() - started, what).toBeLessThan(2000);
    }
  });

  it("of more rows than a list may have is not read, and says how many it has", () => {
    expect(readList(list(ROLE_INVITATIONS.listRows + 1))).toEqual({
      ok: false,
      problem: "too_many",
      rows: 501,
    });
    expect(readList("x".repeat(400_001))).toMatchObject({ ok: false, problem: "too_many" });
    // Nor is a row of hundreds of cells: that is no list of people.
    expect(readList(Array.from({ length: 41 }, (_, i) => `cell ${i}`).join("\t"))).toEqual({
      ok: false,
      problem: "too_wide",
      columns: 41,
    });
    expect(readList(Array.from({ length: 40 }, (_, i) => `cell ${i}`).join("\t")).ok).toBe(true);
    expect(readList("")).toEqual({ ok: false, problem: "empty" });
    expect(readList(" \n\t\n")).toEqual({ ok: false, problem: "empty" });
    expect(readList(",,,\n;;")).toEqual({ ok: false, problem: "empty" });
  });
});
