import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

/*
 * A conference's own page (spec 06): the call itself, made of sections its chairs own. The
 * page is public, so nobody signs in here: not once in this file.
 *
 * `elo2027-page` is seeded for it (seedCallPage): ELO 2027's configuration as an open call,
 * with the page the repository holds for ELO 2027 published. The tests hold the page to what
 * the server says of that conference and of its page, whatever they hold.
 */

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];
const CALL = "elo2027-page";

type Texts = Record<string, string>;
type Section = {
  kind: string;
  anchor: string;
  heading?: Texts;
  menu?: Texts;
  part?: true;
  folded?: true;
  items?: unknown[];
  extra?: unknown[];
  people?: { name: string; links: { label: string; href: string }[] }[];
};
type Own = { page: { sections: Section[] }; pictures: Record<string, { width: number }> };
type Conference = {
  callState: "open" | "upcoming" | "closed";
  config: {
    title: Texts;
    theme: Texts;
    host: string;
    website?: string;
    contactEmail: string;
    rules: { presenterCap: { max: number } | null };
    submissionTypes: { key: string; name: Texts }[];
  };
};

const own = async (page: Page) =>
  (await (await page.request.get(`/api/conferences/${CALL}/page`)).json()) as Own;
const conference = async (page: Page) =>
  (await (await page.request.get(`/api/conferences/${CALL}`)).json()) as Conference;

/**
 * Go to a page and wait until it is drawn. The first page a browser draws after it has just
 * started can take longer than an assertion waits, so the first heading is given time.
 */
async function arrive(page: Page, path: string) {
  await page.goto(path);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 20_000 });
}

async function expectAccessibleInBothThemes(page: Page) {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
    expect(
      results.violations.map((v) => `${colorScheme} ${v.id}: ${v.help} (${v.nodes.length})`),
    ).toEqual([]);
  }
  await page.emulateMedia({ colorScheme: "light" });
}

async function expectNoHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

/** Every picture on the page has loaded, and says what it shows or stands beside its name. */
async function expectPicturesShown(page: Page, n: number) {
  const pictures = page.locator(".own-page img");
  await expect(pictures).toHaveCount(n);
  for (const picture of await pictures.all()) {
    await picture.scrollIntoViewIfNeeded();
    await expect
      .poll(() => picture.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth))
      .toBeGreaterThan(0);
    expect((await picture.getAttribute("alt"))?.length).toBeGreaterThan(3);
    // From the app's own route, by an id: never from another site, never inlined.
    expect(await picture.getAttribute("src")).toMatch(
      new RegExp(`^/api/conferences/${CALL}/page/images/[0-9a-f-]{36}$`),
    );
  }
}

test("a conference's own page is its call: the sections its chairs published, in their order, with what the settings say filled in and never typed", async ({
  page,
}) => {
  const { page: published, pictures } = await own(page);
  const { config } = await conference(page);
  await arrive(page, `/en/c/${CALL}`);

  // The theme is the headline, and the tab is named for the conference and its theme.
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(config.theme.en ?? "");
  await expect(page).toHaveTitle(`${config.title.en}: ${config.theme.en} – ELOchair`);
  const hero = page.locator(".page-hero");
  await expect(hero).toContainText(config.host);
  await expect(hero.locator(".countdown")).toContainText("days left");

  // Every section is where its anchor says, in the page's order.
  const anchors = published.sections.map((s) => s.anchor);
  const found = await page
    .locator(".own-page [id]")
    .evaluateAll(
      (els, wanted) => els.map((e) => e.id).filter((id) => wanted.includes(id)),
      anchors,
    );
  expect(found).toEqual(anchors);

  // The headings a section has of its own, each with its echo in the conference's other
  // language; numbered as the call numbers them.
  const headed = published.sections.filter((s) => s.heading && !s.folded && s.kind !== "hero");
  for (const section of headed) {
    const heading = page.locator(`#${section.anchor}`).getByRole("heading", {
      level: section.part ? 3 : 2,
      name: section.heading?.en,
    });
    await expect(heading, section.anchor).toBeVisible();
    await expect(heading.locator(".echo")).toHaveText(section.heading?.es ?? "");
  }
  await expect(page.locator(".own-page .section-number")).toHaveText([
    "01",
    "02",
    "03",
    "04",
    "05",
    "06",
  ]);

  // The pictures: the three logos and the photograph, each of the size the server said.
  expect(Object.keys(pictures)).toHaveLength(4);
  await expectPicturesShown(page, 4);

  // From the settings, never typed: when proposals are due, how often one person may
  // present, the formats with the way to start each, the deadlines, and whom to write to.
  const formats = page.locator("#submit");
  await expect(formats.locator(".page-formats-lead")).toContainText("Deadline for all proposals:");
  if (config.rules.presenterCap) {
    await expect(formats.locator(".page-formats-lead")).toContainText(
      `at most ${config.rules.presenterCap.max} times`,
    );
  }
  const first = config.submissionTypes[0];
  await expect(formats.getByRole("link", { name: /Start this proposal/ })).toHaveAttribute(
    "href",
    `/en/c/${CALL}/submit?format=${first?.key}`,
  );
  const dates = published.sections.find((s) => s.kind === "dates");
  await expect(page.locator("#dates .timeline > li")).toHaveCount(5 + (dates?.extra?.length ?? 0));
  await expect(page.locator("#contact")).toContainText(config.contactEmail);

  // The page is the call: nothing on it sends the reader to "the full call" somewhere else.
  if (config.website) await expect(page.locator(`a[href="${config.website}"]`)).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: /Read the full call|Read the CFP|Official format/ }),
  ).toHaveCount(0);

  // A link that leaves the site says nothing of where its reader came from.
  const team = published.sections.find((s) => s.kind === "people");
  const link = team?.people?.[0]?.links[0];
  expect(link).toBeTruthy();
  const outside = page.locator(`#team a[href="${link?.href}"]`);
  await expect(outside).toHaveAttribute("rel", "noopener noreferrer");
  for (const a of await page.locator('.own-page a[href^="https://"]').all()) {
    expect(await a.getAttribute("rel")).toBe("noopener noreferrer");
  }

  await expectNoHorizontalScroll(page);
  await expectAccessibleInBothThemes(page);
});

test("the page is read in the reader's language: Spanish where the chairs wrote it, and the conference's main language, marked as such, where they wrote none", async ({
  page,
}) => {
  const { page: published } = await own(page);
  const call = published.sections.find((s) => s.anchor === "theme");

  await arrive(page, `/es/c/${CALL}`);
  const es = page.locator("#theme");
  await expect(es.getByRole("heading", { level: 2, name: call?.heading?.es })).toBeVisible();
  await expect(es.locator("h2 .echo")).toHaveText(call?.heading?.en ?? "");
  await expect(es.locator(".prose")).not.toHaveAttribute("lang");
  await expect(es.locator(".prose")).toContainText("La Conferencia 2027");
  await expect(page.locator("#submit .page-formats-lead")).toContainText(
    "Fecha límite para todas las propuestas:",
  );
  await expect(page.getByRole("navigation", { name: "En esta página" })).toBeAttached();
  await expectAccessibleInBothThemes(page);

  // No Portuguese was written: a reader of the Portuguese site is shown the English, and
  // their screen reader is told that it is English.
  await page.goto(`/pt/c/${CALL}`);
  const pt = page.locator("#theme");
  await expect(pt.locator(".prose")).toHaveAttribute("lang", "en");
  await expect(pt.locator(".prose")).toContainText("The Electronic Literature Organization");
  await expect(pt.locator("h2 > span[lang='en']")).toHaveText(call?.heading?.en ?? "");
  // The app's own words are Portuguese all the same.
  await expect(page.locator("#submit .page-formats-lead")).toContainText(
    "Prazo para todas as propostas:",
  );
  await expectAccessibleInBothThemes(page);
});

test("the page's menu leads to its sections: one button on a phone, a row of links on a wide screen, and nothing scrolls sideways at 320 pixels with the text at twice its size", async ({
  page,
}) => {
  const { page: published } = await own(page);
  const named = published.sections.filter((s) => s.menu);
  expect(named.length).toBeGreaterThan(3);
  await arrive(page, `/en/c/${CALL}`);
  const menu = page.getByRole("navigation", { name: "On this page" });
  const toggle = menu.getByRole("button", { name: "On this page" });

  // A phone: the list is closed until its button opens it, and closes when a link is taken.
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(menu.getByRole("link")).toHaveCount(0);
  expect((await toggle.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(menu.getByRole("link")).toHaveText(named.map((s) => s.menu?.en ?? ""));
  await menu.getByRole("link", { name: "Dates" }).click();
  await expect(page).toHaveURL(new RegExp(`/en/c/${CALL}#dates$`));
  await expect(page.locator("#dates")).toBeFocused();
  await expect(page.locator("#dates")).toBeInViewport();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");

  // A wide screen: the links are there, and no button.
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(toggle).toBeHidden();
  await expect(menu.getByRole("link")).toHaveText(named.map((s) => s.menu?.en ?? ""));
  await expectNoHorizontalScroll(page);
  await expectPicturesShown(page, 4);
  await expectAccessibleInBothThemes(page);

  // The narrowest phone, with the text at twice its size, in each language.
  await page.setViewportSize({ width: 320, height: 740 });
  for (const lang of ["en", "es", "pt"]) {
    await page.goto(`/${lang}/c/${CALL}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "200%";
    });
    await expectNoHorizontalScroll(page);
    // The folded list too, once it is open.
    await page.locator("#references summary").click();
    await expectNoHorizontalScroll(page);
  }
});

test("the page's buttons lead into the system while the call is open, and say plainly when it is not yet or no longer open", async ({
  page,
}) => {
  await arrive(page, `/en/c/${CALL}`);
  const hero = page.locator(".page-hero");
  const submit = hero.getByRole("link", { name: /Submit a proposal/ });
  await expect(submit).toHaveAttribute("href", `/en/c/${CALL}/submit`);
  expect((await submit.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  await expect(
    page.locator("#submit-portal").getByRole("link", { name: /Submit your proposal/ }),
  ).toHaveAttribute("href", `/en/c/${CALL}/submit`);
  await expect(page.locator("#membership").getByRole("link")).toHaveAttribute(
    "rel",
    "noopener noreferrer",
  );

  // "Read the call" stays on the page: the section takes the view and the focus.
  await hero.getByRole("link", { name: /Read the call/ }).click();
  await expect(page).toHaveURL(new RegExp(`/en/c/${CALL}#theme$`));
  await expect(page.locator("#theme")).toBeFocused();
  await expect(page.locator("#theme")).toBeInViewport();

  // The start of a proposal: the Start page, which asks who is there.
  await page.goto(`/en/c/${CALL}`);
  await submit.click();
  await expect(page).toHaveURL(new RegExp(`/en/c/${CALL}/submit$`));

  // Where the call stands is the server's answer; the page only shows it.
  const real = await conference(page);
  for (const [callState, line] of [
    ["upcoming", /^Submissions open /],
    ["closed", /^The submission window has closed\./],
  ] as const) {
    await page.route(`**/api/conferences/${CALL}`, (route) =>
      route.fulfill({ json: { ...real, callState, callOpen: false } }),
    );
    await page.goto(`/en/c/${CALL}`);
    await expect(page.locator(".page-hero .actions .status-line")).toHaveText(line);
    await expect(page.locator("#submit-portal .status-line")).toHaveText(line);
    await expect(page.locator(`.own-page a[href*="/c/${CALL}/submit"]`)).toHaveCount(0);
    await expect(page.locator(".page-hero .countdown")).toHaveCount(0);
    await page.unroute(`**/api/conferences/${CALL}`);
  }
});

test("where the site is about one conference, the front address shows that conference's page in place, a link to one of its sections lands there, and no other conference is listed or linked", async ({
  page,
}) => {
  // The server names the one conference where exactly one is public and not archived. Here
  // several are, so its answer is narrowed to that case; the rest of it is the server's own.
  const list = (await (await page.request.get("/api/conferences")).json()) as {
    conferences: { slug: string }[];
    single: string | null;
  };
  expect(list.single).toBeNull();
  await page.route("**/api/conferences", (route) =>
    route.fulfill({ json: { ...list, single: CALL } }),
  );
  const { config } = await conference(page);

  // An address people have published, with no language in it and a section named after it:
  // the fragment survives the step that picks the language.
  await arrive(page, "/#dates");
  await expect(page).toHaveURL(/\/en\/#dates$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(config.theme.en ?? "");
  await expect(page.locator("#dates")).toBeInViewport();
  await expect(page.locator("#dates")).toBeFocused();
  // The page wears its conference's identity at the front address too.
  await expect(page.locator(".home")).toHaveAttribute("data-dressed", "elo2027");

  await page.goto("/en/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(config.theme.en ?? "");
  await expect(page).toHaveURL(/\/en\/$/);
  await expect(page.getByRole("heading", { name: "Other conferences" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Conferences" })).toHaveCount(0);
  for (const other of list.conferences.filter((k) => k.slug !== CALL)) {
    await expect(page.locator(`a[href*="/c/${other.slug}"]`)).toHaveCount(0);
  }
  await expectPicturesShown(page, 4);
  // A format is chosen in place, in the address of the front page.
  await page.goto("/es/#format-panel");
  await expect(page).toHaveURL(/\/es\/#format-panel$/);
  await expect(page.locator("#format-panel")).toBeFocused();
  // The header's mark leads to the front address, which is the conference.
  await page.goto(`/en/c/${CALL}`);
  await page.locator(".site-header .brand").click();
  await expect(page).toHaveURL(/\/en\/$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(config.theme.en ?? "");
  await expectAccessibleInBothThemes(page);
});

test("the public page and its pictures need no session: a browser that has never been here is shown all of it, and nothing it asks for is refused", async ({
  browser,
}) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  const asked: { status: number; path: string; cookie: string | null; cache: string | null }[] = [];
  page.on("response", (response) => {
    const url = new URL(response.url());
    if (url.pathname.startsWith("/api/")) {
      asked.push({
        status: response.status(),
        path: url.pathname,
        cookie: response.headers()["set-cookie"] ?? null,
        cache: response.headers()["cache-control"] ?? null,
      });
    }
  });
  await arrive(page, `/en/c/${CALL}`);
  await expectPicturesShown(page, 4);
  expect(await context.cookies()).toEqual([]);
  expect(asked.filter((r) => r.status >= 400)).toEqual([]);
  expect(asked.filter((r) => r.cookie)).toEqual([]);
  // Nothing the page asked for is about who is asking, but the header's own question.
  expect([...new Set(asked.map((r) => r.path.replace(/[0-9a-f-]{36}$/, ":id")))].sort()).toEqual([
    `/api/conferences/${CALL}`,
    // How the conference's pages look (spec 06, step 3): as public as the page.
    `/api/conferences/${CALL}/look`,
    `/api/conferences/${CALL}/page`,
    `/api/conferences/${CALL}/page/images/:id`,
    "/api/me/menu",
  ]);
  const pictures = asked.filter((r) => r.path.includes("/page/images/"));
  expect(pictures).toHaveLength(4);
  for (const picture of pictures) expect(picture.cache).toMatch(/^public, max-age=\d+$/);

  // What a shared link and a search engine are told, without running the page: its title,
  // one sentence, its one address and the picture the chairs chose.
  const document = await (await context.request.get(`/en/c/${CALL}`)).text();
  const origin = new URL(page.url()).origin;
  expect(document).toContain(`<link rel="canonical" href="${origin}/en/c/${CALL}" />`);
  expect(document).toMatch(/<title>[^<]+: [^<]+ – ELOchair<\/title>/);
  expect(document).toMatch(/<meta property="og:description" content="[^"]{40,}" \/>/);
  const image = /<meta property="og:image" content="([^"]+)" \/>/.exec(document)?.[1];
  expect(image).toMatch(
    new RegExp(`^${origin}/api/conferences/${CALL}/page/images/[0-9a-f-]{36}$`),
  );
  const fetched = await context.request.get(image ?? "");
  expect(fetched.status()).toBe(200);
  expect(fetched.headers()["content-type"]).toBe("image/png");
  await context.close();
});

test("a conference without a page of its own is shown as it always was", async ({ page }) => {
  const none = await (await page.request.get("/api/conferences/elo2027-open/page")).json();
  expect(none).toEqual({ page: null, pictures: {} });
  await arrive(page, "/en/c/elo2027-open");
  await expect(page.locator(".own-page")).toHaveCount(0);
  await expect(page.locator(".invitation")).toBeVisible();
});
