import { readFile } from "node:fs/promises";
import AxeBuilder from "@axe-core/playwright";
import {
  type APIRequestContext,
  type Browser,
  type BrowserContext,
  expect,
  type Locator,
  type Page,
  type Request,
  type Route,
  test,
} from "@playwright/test";

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];
const CALL = "elo2027-open";
/** LEFT-TO-RIGHT MARK: invisible, and often pasted along with a name. */
const LRM = String.fromCodePoint(0x200e);
const NAME_INVALID =
  "Use letters or digits, at most 200 characters, without hidden formatting characters.";
const words = (n: number) =>
  Array.from(
    { length: n },
    (_, i) => ["electronic", "literature", "poem", "machine", "reader"][i % 5],
  ).join(" ");

async function expectAccessible(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`)).toEqual([]);
}

/** axe in the light theme and again with the phone set to dark mode. */
async function expectAccessibleInBothThemes(page: Page) {
  await expectAccessible(page);
  await page.emulateMedia({ colorScheme: "dark" });
  await expectAccessible(page);
  await page.emulateMedia({ colorScheme: "light" });
}

/** House rule 8: anything people tap is at least 44px tall. */
async function expectTouchTarget(target: Locator) {
  await expect(target).toBeVisible();
  const box = await target.boundingBox();
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
}

async function expectNoHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

async function latestMail(request: APIRequestContext, email: string) {
  const res = await request.get(`/api/_test/outbox/latest?to=${encodeURIComponent(email)}`);
  return (await res.json()) as { subject: string; text: string };
}

/** A second phone (a co-author's), on the same server. */
async function newPhone(browser: Browser) {
  const context = await browser.newContext({
    baseURL: test.info().project.use.baseURL,
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    locale: "en-US",
  });
  return context.newPage();
}

/** The latest sign-in email to an address, by its kind: other email may reach it meanwhile. */
async function signInMail(request: APIRequestContext, email: string) {
  const mail = await request.get(
    `/api/_test/outbox/latest?kind=magic_link&to=${encodeURIComponent(email)}`,
  );
  return ((await mail.json()) as { text: string }).text;
}

/**
 * Sign in as someone new to the call does (spec 02, §1.11): signed out on the conference's
 * page, choose a format, "Start this proposal", and sign in on the start page itself, with the
 * link from the email. It leads back to the start page, with that format chosen.
 *
 * This is the one sign-in in the browser tests that goes the whole way by the emailed link from
 * a page other than the sign-in page. It takes the place of a sign-in this file made anyway:
 * the server rations them, and the suite is close to the limit.
 */
async function signInToStart(
  page: Page,
  request: APIRequestContext,
  email: string,
  format: string,
) {
  const conference = (await (await request.get(`/api/conferences/${CALL}`)).json()) as {
    config: { submissionTypes: { key: string; name: Record<string, string> }[] };
  };
  const formats = conference.config.submissionTypes;
  const chosen = formats.find((type) => type.name.en === format);
  if (!chosen) throw new Error(`the call takes no format named ${format}`);
  // Not the first: the first is what the start page chooses when it is told nothing.
  expect(formats[0]?.key).not.toBe(chosen.key);
  const here = `/en/c/${CALL}/submit?format=${chosen.key}`;

  await page.goto(`/en/c/${CALL}`);
  await page.getByRole("combobox", { name: "Format", exact: true }).selectOption(chosen.key);
  await page.locator(".format-panel").getByRole("link", { name: "Start this proposal" }).click();
  await expect(page).toHaveURL(here);

  // Nobody is signed in. The page says why to sign in and which format was chosen, and has
  // the sign-in form on it: there is no other page to go to first.
  await expect(page.getByRole("heading", { level: 1, name: "Start a proposal" })).toBeVisible();
  await expect(page.getByText("Sign in to start a proposal.")).toBeVisible();
  await expect(page.getByText(`Selected format: ${format}`)).toBeVisible();
  await expect(
    page.getByText("We will email you a link that signs you in. No password needed."),
  ).toBeVisible();
  await expect(page.getByText("The link in the email brings you back to this page.")).toBeVisible();
  await expect(page.getByRole("radio")).toHaveCount(0);
  await expect(page.locator('main a[href$="/sign-in"]')).toHaveCount(0);
  // The header has "Sign in" where a name would be, and no pages of one's own to offer.
  const header = page.locator(".site-header");
  await expectTouchTarget(header.getByRole("link", { name: "Sign in" }));
  await expect(header.getByRole("link", { name: "My submissions" })).toHaveCount(0);
  const send = page.getByRole("button", { name: "Email me a link" });
  await expectTouchTarget(send);
  await expectTouchTarget(page.getByText("I already have a code"));
  await expectAccessibleInBothThemes(page);
  await expectNoHorizontalScroll(page);
  await page.setViewportSize({ width: 360, height: 740 });
  await expectNoHorizontalScroll(page);
  await page.setViewportSize({ width: 390, height: 844 });

  await page.getByLabel("Email address").fill(email);
  await send.click();
  await expect(page.getByText("Check your email.")).toBeVisible();
  // The code from the same email can be typed here, as on the sign-in page.
  await expect(page.getByLabel("Code from the email")).toBeVisible();
  await expectAccessible(page);

  // The link names this page beside its token, in the fragment, which no server is sent.
  const link = /https?:\/\/\S+/.exec(await signInMail(request, email))?.[0] ?? "";
  const sent = new URL(link);
  expect(sent.origin).toBe(new URL(page.url()).origin);
  expect(sent.pathname + sent.search).toBe("/en/auth/verify");
  const fragment = new URLSearchParams(sent.hash.slice(1));
  expect([...fragment.keys()]).toEqual(["token", "next"]);
  expect(fragment.get("next")).toBe(here);
  expect(link.endsWith(`&next=${encodeURIComponent(here)}`)).toBe(true);

  // The email's link often opens in a tab of its own. Here another tab of the same browser
  // is left open meanwhile, on another page that needs someone signed in.
  const waiting = await page.context().newPage();
  await waiting.goto("/en/my");
  await expect(waiting.getByText("Please sign in to see your proposals.")).toBeVisible();

  // Opening it signs nobody in: it says who, and waits for the tap. Nothing of the fragment
  // stays in the address bar.
  await page.goto(link);
  await expect(page.getByText(`This link signs you in as ${email}.`)).toBeVisible();
  await expect(page).toHaveURL(/\/en\/auth\/verify$/);
  expect((await page.request.get("/api/me")).status()).toBe(401);
  await page.getByRole("button", { name: "Sign in" }).click();

  // Signed in, and back where they were going: the start form, with their format chosen.
  await expect(page).toHaveURL(here);
  const heading = page.getByRole("heading", { level: 1, name: "Start a proposal" });
  await expect(heading).toBeFocused();
  // The format they chose is the one the form is for, said at its top; the other formats are
  // not on the page, and the rest of the form follows at once.
  const box = page.getByRole("group", { name: "Format" });
  await expect(box.getByText(`Selected format: ${format}`)).toBeInViewport();
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await expect(page.getByRole("list", { name: "Format" })).toHaveCount(0);
  await expect(box.getByRole("button", { name: "Choose another format" })).toBeVisible();
  await expect(page.getByLabel("Language of your abstract")).toBeInViewport();
  await expect(page.getByRole("button", { name: `Start: ${format}` })).toBeVisible();
  await expect(page.getByLabel("Email address")).toHaveCount(0);
  expect((await page.request.get("/api/me")).status()).toBe(200);
  // The tab left open, which nobody touched, has started again for them (spec 02, §1.13): its
  // form is gone, and the page shows what it is for. Its header names them too.
  await expect(waiting.getByText("You have no proposals yet.")).toBeVisible();
  await expect(waiting.getByLabel("Email address")).toHaveCount(0);
  await expect(waiting.getByText("Please sign in to see your proposals.")).toHaveCount(0);
  await expect(waiting).toHaveURL(/\/en\/my$/);
  await expect(
    waiting.locator(".site-header").getByRole("link", { name: `Your account: ${email}` }),
  ).toBeVisible();
  await waiting.close();
  // The header says who is signed in, at its right end: by their address, until they say
  // what they are called. They have no proposals yet, so it offers no "My submissions".
  await expectTouchTarget(
    header.getByRole("link", { name: `Your account: ${email}`, exact: true }),
  );
  await expect(header.getByRole("link", { name: "Sign in" })).toHaveCount(0);
  await expect(header.getByRole("link", { name: "My submissions" })).toHaveCount(0);
}

/** Sign in with the emailed code (the path the installed app uses). */
async function signIn(page: Page, request: APIRequestContext, email: string) {
  await page.goto("/en/sign-in");
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Email me a link" }).click();
  await expect(page.getByText("Check your email.")).toBeVisible();
  // The sign-in email, by its kind: other email may reach the same address meanwhile.
  const mail = await request.get(
    `/api/_test/outbox/latest?kind=magic_link&to=${encodeURIComponent(email)}`,
  );
  const code = /\b(\d{4}) (\d{4})\b/.exec(((await mail.json()) as { text: string }).text);
  await page.getByLabel("Code from the email").fill(`${code?.[1]}${code?.[2]}`);
  await page.getByRole("button", { name: "Sign in with code" }).click();
  await expect(page).toHaveURL(/\/en\/me$/);
}

async function setName(page: Page, name: string) {
  await page.goto("/en/me");
  const field = page.getByLabel("Your name, as it should appear");
  // "Save profile" is there to press only when something changed. On the second attempt of a
  // test (CI tries twice) the name is saved already, and there is nothing to press.
  if ((await field.inputValue()) !== name) {
    await field.fill(name);
    await page.getByRole("button", { name: "Save profile" }).click();
    await expect(page.getByText("Profile saved.")).toBeVisible();
  }
  // The details at the top follow the saved profile, and so does the name in the header,
  // which is the link to this page.
  await expect(page.locator(".details")).toContainText(name);
  await expect(
    page.locator(".site-header").getByRole("link", { name: `Your account: ${name}`, exact: true }),
  ).toHaveAttribute("aria-current", "page");
}

async function start(page: Page, format: string) {
  await page.goto(`/en/c/${CALL}`);
  await page.getByRole("link", { name: "Start a proposal" }).click();
  // The page asks for the format first: one row to a format, and pressing one chooses it.
  await page
    .getByRole("list", { name: "Format" })
    .getByRole("button", { name: new RegExp(`^${format} · `) })
    .click();
  await page.getByRole("radio", { name: "In person" }).check();
  await page.getByRole("button", { name: /^Start: / }).click();
  await expect(page).toHaveURL(/\/en\/s\/[0-9a-f-]+$/);
}

async function acceptAgreements(page: Page) {
  const boxes = page.getByRole("checkbox", { name: /^I accept:/ });
  await expect(boxes.first()).toBeVisible(); // the page loads its data after a reload
  for (const box of await boxes.all()) await box.check();
}

/** The invitation link in the latest email to this address (keep it to open it later). */
async function invitationLink(request: APIRequestContext, email: string) {
  const sent = /https?:\/\/\S+#token=\S+/.exec((await latestMail(request, email)).text)?.[0];
  expect(sent, `an invitation link in the latest email to ${email}`).toBeTruthy();
  // The email may be in Spanish or Portuguese; open the same invitation in English for the test.
  return (sent as string).replace(/\/(es|pt)\/invitation#/, "/en/invitation#");
}

/** Open an invitation link in a fresh browser (no account needed). */
async function openInvitation(browser: Browser, link: string, flaky = false) {
  const page = await newPhone(browser);
  // A dropped connection is not a dead link: the page keeps the token and offers to try again.
  if (flaky) await page.route("**/api/invitations/info", (route) => route.abort());
  await page.goto(link);
  await expect(
    page.getByRole("heading", { level: 1, name: "Invitation to a proposal" }),
  ).toBeVisible();
  if (flaky) {
    await expect(page.getByText("We could not reach the server.")).toBeVisible();
    await expect(page).not.toHaveURL(/token=/);
    await page.unroute("**/api/invitations/info");
    await page.getByRole("button", { name: "Try again" }).click();
    // The invitation arrives as new content: its heading takes focus (not the page body).
    await expect(page.getByRole("button", { name: "Decline" })).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
  }
  return page;
}

/** The token page's one status line says how the answer went and takes focus. */
async function expectAnswered(page: Page, text: string) {
  const status = page.getByRole("status");
  await expect(status).toContainText(text);
  await expect(status).toBeFocused();
}

/** Answer an invitation from the link in the email (or one kept earlier), in a fresh browser. */
async function answerByLink(
  browser: Browser,
  request: APIRequestContext,
  email: string,
  answer: "confirm" | "decline",
  opts: { name?: string; invitedName?: string; flaky?: boolean; link?: string } = {},
) {
  const page = await openInvitation(
    browser,
    opts.link ?? (await invitationLink(request, email)),
    opts.flaky,
  );
  if (answer === "confirm") {
    const name = page.getByLabel(/^Your name/);
    // Never prefilled with what the owner typed: the name asked for here is their account's.
    // What the proposal calls them is said beside it, with where they can correct it.
    await expect(name).toHaveValue("");
    if (opts.invitedName) {
      await expect(
        page.getByText(
          `This proposal lists you as “${opts.invitedName}”. Once you have confirmed, you can correct that on the proposal's page.`,
        ),
      ).toBeVisible();
    }
    await expectAccessible(page);
    if (opts.name) await name.fill(opts.name);
    await acceptAgreements(page);
    await page.getByRole("button", { name: "Confirm my participation" }).click();
    await expectAnswered(page, "Thank you: you are confirmed.");
    // Confirming signed nobody in: the page has the sign-in form on it, where it used to link
    // to the sign-in page (spec 02, §1.11). The link it asks for leads to "Your account", never
    // back to this page, which is nothing without its token: the request names no address.
    // It is answered here, and reaches no server.
    expect((await page.request.get("/api/me")).status()).toBe(401);
    let asked: unknown;
    await page.route("**/api/auth/request-link", (route) => {
      asked = route.request().postDataJSON();
      return route.fulfill({ status: 202, json: { ok: true } });
    });
    await expect(page.getByLabel("Email address")).toHaveValue("");
    await expect(page.locator('main a[href$="/sign-in"]')).toHaveCount(0);
    await page.getByLabel("Email address").fill(email);
    await page.getByRole("button", { name: "Email me a link" }).click();
    await expect(page.getByText("Check your email.")).toBeVisible();
    expect(asked).toEqual({ email, lang: "en" });
    await expect(page).not.toHaveURL(/token=/);
    await expectAccessible(page);
  } else {
    await page.getByRole("button", { name: "Decline" }).click();
    await expectAnswered(page, "You declined.");
    // Someone who declined is offered no sign-in.
    await expect(page.getByLabel("Email address")).toHaveCount(0);
  }
  await page.context().close();
}

/** The owner saves the form as a draft. */
async function saveDraft(page: Page) {
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("Saved.", { exact: true })).toBeVisible();
}

/**
 * "Add a person", near the top of the People section, opens the form people are added with
 * (spec 05, §1.2). It stays open once pressed, until the page is loaded again.
 */
async function addPerson(page: Page) {
  const add = page.getByRole("button", { name: "Add a person" });
  if ((await add.getAttribute("aria-expanded")) !== "true") await add.click();
  await expect(page.getByLabel("Email", { exact: true })).toBeVisible();
}

/** The owner invites someone, then waits until `listed` people are on the proposal. */
async function invite(
  page: Page,
  email: string,
  listed: number,
  opts: { name?: string; role?: string } = {},
) {
  await addPerson(page);
  await page.getByLabel("Email", { exact: true }).fill(email);
  if (opts.name) await page.getByLabel("Name (optional)").fill(opts.name);
  if (opts.role) await page.getByLabel("Role", { exact: true }).selectOption(opts.role);
  await page.getByRole("button", { name: "Send invitation", exact: true }).click();
  await expect(page.locator(".people > li")).toHaveCount(listed);
}

const RESTORED = "Your unsaved changes were restored from this device. Review them, then save.";

/** The unsaved text the app keeps in this browser (apps/web/src/unsaved.ts), by storage key. */
const unsavedKeys = (page: Page) =>
  page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("elochair:unsaved:")));

/** Everything this browser's store holds for the app, keys and values, as one text. */
const wholeStore = (page: Page) =>
  page.evaluate(() => JSON.stringify(Object.entries(localStorage)));

/** What this browser keeps of text typed into people's cards and not saved, as it is stored. */
const keptEntries = (page: Page) =>
  page.evaluate(() =>
    Object.entries(localStorage)
      .filter(([key]) => key.startsWith("elochair:unsaved:") && key.includes(":entry:"))
      .map(
        ([, value]) =>
          JSON.parse(value) as { version: number; at: number; values: Record<string, string> },
      ),
  );

/**
 * Collects what a screen reader would announce: text that arrives in a live region which was
 * already on the page. (A region that is rendered together with its text is not announced.)
 */
async function listenForAnnouncements(page: Page) {
  await page.addInitScript(() => {
    const heard: string[] = [];
    Object.assign(window, { heard });
    new MutationObserver((records) => {
      for (const record of records) {
        const at = record.target instanceof Element ? record.target : record.target.parentElement;
        const region = at?.closest("[aria-live], [role=status]");
        if (region?.textContent) heard.push(region.textContent);
      }
    }).observe(document, { subtree: true, childList: true, characterData: true });
  });
}

/**
 * What a tab tells the others when someone signs in (their address) or out (null), said here
 * without anyone doing either: by another tab of the same browser, on the line the app uses
 * (apps/web/src/session.ts). For what a real sign-in would cost: one more of the sign-in links
 * the server rations.
 */
async function sayFromThisTab(tab: Page, email: string | null) {
  await tab.evaluate((who) => {
    // Who is signed in now, and then the word: in that order, down the one line.
    const line = new BroadcastChannel("elochair:session");
    line.postMessage({ now: who });
    line.postMessage("elochair:session");
  }, email);
}

const announcements = (page: Page) =>
  page.evaluate(() => (window as unknown as { heard: string[] }).heard.join("\n"));

/** What a page is told of a format's people (spec 05): its team's size and its own roles. */
type FormatPeople = {
  key: string;
  name: Record<string, string>;
  team: { min: number; max: number };
  roles?: { key: string; label: Record<string, string> }[];
};
type ToldFormats = { config: { submissionTypes: FormatPeople[] } };

/** A format's own roles, by the names the page was told: the open call's formats have them. */
function ownRoles(format: FormatPeople) {
  const roles = format.roles ?? [];
  expect(roles.length, `${format.key} names its roles`).toBeGreaterThan(0);
  return roles;
}

/**
 * axe in both themes, in the conference's own look and again in the plain one. The look is the
 * conference's by `data-dressed`; without it the page is as any other conference's, which is
 * what is checked here without signing anyone in at a second conference.
 */
async function expectAccessibleInBothLooks(page: Page) {
  await expectAccessibleInBothThemes(page);
  const dressed = await page.evaluate(() => {
    const marked = [...document.querySelectorAll("[data-dressed]")];
    for (const el of marked) {
      el.setAttribute("data-was-dressed", el.getAttribute("data-dressed") ?? "");
      el.removeAttribute("data-dressed");
    }
    return marked.length;
  });
  expect(dressed).toBeGreaterThan(0);
  await expectAccessibleInBothThemes(page);
  await page.evaluate(() => {
    for (const el of document.querySelectorAll("[data-was-dressed]")) {
      el.setAttribute("data-dressed", el.getAttribute("data-was-dressed") ?? "");
      el.removeAttribute("data-was-dressed");
    }
  });
}

/** Nothing scrolls sideways at either phone width. */
async function expectFitsBothWidths(page: Page) {
  await expectNoHorizontalScroll(page);
  await page.setViewportSize({ width: 360, height: 740 });
  await expectNoHorizontalScroll(page);
  await page.setViewportSize({ width: 390, height: 844 });
}

/**
 * Nothing scrolls sideways at 320 pixels with the text at twice its size: what does not fit
 * wraps, or is as wide as the page and no wider.
 */
async function expectFitsLargeText(page: Page) {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
  await expectNoHorizontalScroll(page);
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "";
  });
  await page.setViewportSize({ width: 390, height: 844 });
}

/**
 * "About the work" (spec 08): what the archive records of a work, asked of a work for the
 * exhibition under a heading of its own, every question optional. Tried with the keyboard:
 * a long list of the archive's terms, of which none is shown until one is looked for; and a
 * question whose terms are typed, with suggestions that fence nobody in.
 */
async function expectWorkQuestions(page: Page) {
  const about = page.getByRole("region", { name: "About the work" });
  await expect(about.getByRole("heading", { level: 2, name: "About the work" })).toBeVisible();
  await expect(about).toContainText(
    "What you say here can go into the archive without anyone typing it again. Every question in this part is optional.",
  );
  // It comes after the format's own questions, and has the archive's questions only.
  expect(
    await about.evaluate(
      (part, own) => (own ? part.compareDocumentPosition(own) : 0),
      await page.getByLabel("The space the work needs").elementHandle(),
    ),
  ).toBe(2); // DOCUMENT_POSITION_PRECEDING: the format's own question is before the part
  const chosenIn = (group: Locator) => group.locator(".term-chosen > li > span");

  // A long list: what is chosen, and a box that finds the rest. No checkbox until then.
  const genres = about.getByRole("group", { name: "Genres", exact: true });
  await expect(genres.getByRole("checkbox")).toHaveCount(0);
  await expect(genres.getByText("Nothing chosen yet.")).toBeVisible();
  const find = genres.getByLabel("Find a term");
  const shown = genres.getByRole("status");
  await expect(shown).toHaveText("");
  await find.focus();
  await page.keyboard.type("poe");
  // The terms that begin with what was typed come first, then those that have it, then
  // those whose definition has it. How many are shown is said.
  await expect(shown).toHaveText("2 shown");
  await expect(genres.getByRole("checkbox").first()).toHaveAccessibleName("Poetry");
  await expect(genres.getByRole("checkbox").nth(1)).toHaveAccessibleName("Code Poetry");
  // A term is named by itself, and its definition is its description: in the archive's own
  // words, which are English whatever the language of the page.
  await expect(genres.getByRole("checkbox", { name: "Code Poetry" })).toHaveAccessibleDescription(
    "A type of poetry that intermixes classical poetics and the syntax/structure of computer code",
  );
  await expect(genres.locator(".term-says").first()).toHaveAttribute("lang", "en");
  // Enter in the box finds, and sends nothing. Tab goes on to "Show all", then to the
  // first term, which the space bar chooses.
  await page.keyboard.press("Enter");
  await expect(find).toBeFocused();
  await page.keyboard.press("Tab");
  const all = genres.getByRole("button", { name: /^Show all \d+$/ });
  await expect(all).toBeFocused();
  await expect(all).toHaveAttribute("aria-expanded", "false");
  await page.keyboard.press("Tab");
  await expect(genres.getByRole("checkbox", { name: "Poetry", exact: true })).toBeFocused();
  await page.keyboard.press("Space");
  await expect(chosenIn(genres)).toHaveText(["Poetry"]);
  await expect(genres.getByText("Nothing chosen yet.")).toHaveCount(0);
  // "Show all" shows the whole list, and says how long it is.
  await all.focus();
  await page.keyboard.press("Enter");
  const hide = genres.getByRole("button", { name: "Hide the list" });
  await expect(hide).toBeFocused();
  await expect(hide).toHaveAttribute("aria-expanded", "true");
  const count = await genres.getByRole("checkbox").count();
  expect(count).toBeGreaterThan(40);
  await expect(shown).toHaveText(`${count} shown`);
  await expect(genres.getByRole("checkbox", { name: "Poetry", exact: true })).toBeChecked();
  await genres.getByRole("checkbox", { name: "Installation", exact: true }).focus();
  await page.keyboard.press("Space");
  await expect(chosenIn(genres)).toHaveText(["Poetry", "Installation"]);
  // The whole list open, on the narrowest screen with the text at twice its size, and to axe.
  await expectTouchTarget(hide);
  await expectTouchTarget(genres.getByRole("button", { name: "Remove Poetry" }));
  await expectTouchTarget(genres.locator("label.term-option").first());
  await expectFitsLargeText(page);
  await expectAccessibleInBothThemes(page);
  await hide.focus();
  await page.keyboard.press("Enter");
  await expect(genres.getByRole("checkbox")).toHaveCount(2); // what "poe" finds, again
  // Taking a term away, by its own button: the box to find another takes the focus.
  await genres.getByRole("button", { name: "Remove Installation" }).focus();
  await page.keyboard.press("Enter");
  await expect(chosenIn(genres)).toHaveText(["Poetry"]);
  await expect(find).toBeFocused();
  await expect(shown).toHaveText("Removed: Installation");

  // A definition matters: "2D" does not mean that the work exists in two dimensions.
  const digital = about.getByRole("group", { name: "Digital qualities", exact: true });
  await digital.getByLabel("Find a term").fill("2d");
  await expect(
    digital.getByRole("checkbox", { name: "2D", exact: true }),
  ).toHaveAccessibleDescription(
    /should not be used simply to identify works that exist in 2d space$/,
  );
  await digital.getByRole("checkbox", { name: "2D", exact: true }).check();
  await expect(chosenIn(digital)).toHaveText(["2D"]);

  // Terms that are typed. A suggestion is offered while typing, and taken by the keyboard:
  // it is written as the list has it.
  const languages = about.getByRole("group", { name: "Computer languages", exact: true });
  const add = languages.getByLabel("Add a term");
  const offered = languages.getByRole("status");
  await add.focus();
  await page.keyboard.type("javas");
  await expect(offered).toHaveText("Suggestions: 1");
  await page.keyboard.press("Tab");
  await expect(languages.getByRole("button", { name: "Add", exact: true })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(languages.getByRole("button", { name: "JavaScript", exact: true })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(chosenIn(languages)).toHaveText(["JavaScript"]);
  await expect(add).toBeFocused();
  await expect(add).toHaveValue("");
  // What the press did is said, where a screen reader hears it.
  await expect(offered).toHaveText("Added: JavaScript");
  // Typing a term nobody suggested is the way to give one: it is kept as it was typed.
  await page.keyboard.type("My Own Engine");
  await expect(offered).toHaveText("No suggestion matches. \u201CAdd\u201D keeps what you typed.");
  await page.keyboard.press("Enter");
  await expect(chosenIn(languages)).toHaveText(["JavaScript", "My Own Engine"]);
  // The same term in other letters is the same term: it is there once.
  await page.keyboard.type("JAVASCRIPT");
  await page.keyboard.press("Enter");
  await expect(offered).toHaveText("Already in the answer: JavaScript");
  await page.keyboard.type("python");
  await page.keyboard.press("Enter");
  await expect(chosenIn(languages)).toHaveText(["JavaScript", "My Own Engine", "Python"]);
  await languages.getByRole("button", { name: "Remove Python" }).focus();
  await page.keyboard.press("Enter");
  await expect(chosenIn(languages)).toHaveText(["JavaScript", "My Own Engine"]);
  await expect(add).toBeFocused();
  await expect(offered).toHaveText("Removed: Python");
  await page.keyboard.type("ja");
  await expect(offered).toHaveText(/^Suggestions: \d+$/);
  await expectTouchTarget(languages.getByRole("button", { name: "Java", exact: true }));
  await expectTouchTarget(languages.getByRole("button", { name: "Remove My Own Engine" }));
  await expectFitsLargeText(page);
  await expectAccessibleInBothThemes(page);
  await add.fill("");
}

/**
 * What the archive records of whoever made a work (spec 08, §2), in the person's card: said
 * in a small form of its own, saved by itself, and then read in one line.
 */
async function expectEntityForm(page: Page, who: string) {
  const open = page.getByRole("button", { name: `Say what ${who} did in making the work` });
  await open.click();
  const form = page.locator(".entity-form");
  await form.getByRole("radio", { name: "A group" }).check();
  await form.getByLabel("Country of origin").selectOption({ label: "Colombia" });
  await form.getByLabel("Credited as").fill("The Garden Collective");
  // The format's short list first, then every other role of the archive's list, by search.
  const did = form.getByRole("group", { name: "What they did" });
  await expect(did.getByRole("checkbox")).toHaveCount(18);
  await did.getByRole("checkbox", { name: "Author" }).check();
  await did.getByRole("checkbox", { name: "Programmer" }).check();
  const another = form.getByRole("group", { name: "Another role" });
  await expect(another.getByRole("checkbox")).toHaveCount(0);
  await another.getByLabel("Find a role").fill("choreo");
  await another.getByRole("checkbox", { name: "Choreographer" }).check();
  await form.getByRole("checkbox", { name: "The lead creator of this work" }).check();
  await expectFitsLargeText(page);
  await expectAccessibleInBothThemes(page);
  await form.getByRole("button", { name: "Save what they did" }).click();
  await expect(page.getByText(`Saved what ${who} did in making the work.`)).toBeVisible();
  await expect(form).toHaveCount(0);
  await expect(open).toBeFocused();
  await expect(page.locator(".entity-line")).toHaveText(
    "In the making of this work: Author, Programmer, Choreographer \u00B7 A group \u00B7 Colombia \u00B7 credited as The Garden Collective \u00B7 lead creator",
  );
}

/**
 * The start form for a chosen format (spec 05, §1.1 and §1.2): the roles are the format's own,
 * under its own names and in its order, with the first chosen; and a format for more than one
 * person says how many it takes, and that the others are added on the next page.
 */
async function expectStartFormPeople(page: Page, format: FormatPeople) {
  const roles = ownRoles(format);
  const role = page.getByLabel("Your role in this proposal");
  await expect(role.locator("option")).toHaveText(roles.map((r) => r.label.en ?? ""));
  await expect(role).toHaveValue(roles[0]?.key ?? "");
  const { min, max } = format.team;
  expect(max, `${format.key} takes more than one person`).toBeGreaterThan(1);
  const takes =
    min === max ? `${max} people` : min <= 1 ? `up to ${max} people` : `${min} to ${max} people`;
  await expect(
    page
      .getByRole("group", { name: "Format" })
      .getByText(`This format takes ${takes}. You add the others on the next page.`),
  ).toBeVisible();
}

/**
 * Waits until the page has heard of every request it made so far: one more request, there and
 * back. After it, a request that an earlier key or press would have made has been counted.
 */
const settled = (page: Page) => page.evaluate(() => fetch("/healthz").then(() => null));

/**
 * The address field of "Add a person", by the keyboard and by every way out of it (spec 05,
 * §1.3), on a proposal with only its owner on it. The rules, each in a step of its own:
 * Enter in a text field of the form sends nothing, and in the address field asks what "Check
 * this address" asks; leaving the field asks, whichever way it is left, except for "Send
 * invitation" (tried where an invitation is sent, in the panel's test), for closing the form,
 * and for another window taking the focus; and one address is asked about once.
 */
async function expectAddressFieldRules(page: Page) {
  const NO_ACCOUNT =
    "No account uses this address yet. They will be sent an invitation by email, and make their account when they accept.";
  const checks: string[] = [];
  const invites: string[] = [];
  const note = (r: Request) => {
    if (r.method() !== "POST") return;
    if (r.url().endsWith("/address-check")) checks.push(r.postDataJSON().email);
    if (r.url().endsWith("/contributors")) invites.push(r.url());
  };
  page.on("request", note);
  const section = page.getByRole("region", { name: "People" });
  const add = section.getByRole("button", { name: "Add a person" });
  const address = page.getByLabel("Email", { exact: true });
  const name = page.getByLabel("Name (optional)");
  const affiliation = page.getByLabel("Affiliation (optional)");
  const check = page.getByRole("button", { name: "Check this address" });
  const answer = page.locator("#address-check");
  await expect(section.locator(".people > li")).toHaveCount(1);
  await add.click();
  await expect(address).toBeFocused();

  await test.step("Enter in the address field asks once, and sends no invitation", async () => {
    await address.pressSequentially("e2e-enter@example.org");
    await settled(page);
    expect(checks).toEqual([]);
    await address.press("Enter");
    await expect(answer).toHaveText(NO_ACCOUNT);
    // The focus stays where the person is typing.
    await expect(address).toBeFocused();
    expect(checks).toEqual(["e2e-enter@example.org"]);
    // Enter again, for an address that was answered: nothing more is asked.
    await address.press("Enter");
    await address.press("Enter");
    await settled(page);
    expect(checks).toHaveLength(1);
    await expect(answer).toHaveText(NO_ACCOUNT);
    // Nor does leaving the field for the button, or pressing it.
    await address.press("Tab");
    await expect(check).toBeFocused();
    await check.click();
    await settled(page);
    expect(checks).toHaveLength(1);
    expect(invites).toEqual([]);
    await expect(section.locator(".people > li")).toHaveCount(1);
    // Half an address: Enter says what is needed, as the button does, and asks nothing.
    await address.fill("e2e-enter");
    await address.press("Enter");
    await expect(answer).toHaveText("Type a whole email address first, such as name@example.org.");
    await expect(address).toBeFocused();
  });

  await test.step("Enter in the name and the affiliation fields does nothing", async () => {
    await address.fill("e2e-enter-elsewhere@example.org");
    await name.click();
    await expect(answer).toHaveText(NO_ACCOUNT);
    const asked = checks.length;
    await name.fill("Enid Enter");
    await name.press("Enter");
    await expect(name).toBeFocused();
    await affiliation.fill("Universidad Ficticia");
    await affiliation.press("Enter");
    await expect(affiliation).toBeFocused();
    await settled(page);
    // Nothing was sent, nothing more was asked, and what was typed is still there.
    expect(invites).toEqual([]);
    expect(checks).toHaveLength(asked);
    await expect(section.locator(".people > li")).toHaveCount(1);
    await expect(section.getByText("Invitation sent.")).toHaveCount(0);
    await expect(address).toHaveValue("e2e-enter-elsewhere@example.org");
    await expect(name).toHaveValue("Enid Enter");
  });

  await test.step("leaving the field by Shift+Tab asks", async () => {
    const asked = checks.length;
    await address.fill("e2e-shift-tab@example.org");
    await expect(answer).toHaveText("");
    await address.press("Shift+Tab");
    // The stop before the field is the button that opened the form, which stays open.
    await expect(add).toBeFocused();
    await expect(add).toHaveAttribute("aria-expanded", "true");
    await expect(answer).toHaveText(NO_ACCOUNT);
    expect(checks.slice(asked)).toEqual(["e2e-shift-tab@example.org"]);
  });

  await test.step("leaving the field by a click on another field asks, and once", async () => {
    const asked = checks.length;
    await address.fill("e2e-click-away@example.org");
    await affiliation.click();
    await expect(answer).toHaveText(NO_ACCOUNT);
    expect(checks.slice(asked)).toEqual(["e2e-click-away@example.org"]);
    // The field is entered and left again, three ways: its address was asked about already.
    await address.click();
    await name.click();
    await address.click();
    await address.press("Tab");
    await address.focus();
    await address.press("Shift+Tab");
    await settled(page);
    expect(checks).toHaveLength(asked + 1);
  });

  await test.step("a press on “Check this address” asks once: the leave and the press are one question", async () => {
    const asked = checks.length;
    await address.fill("e2e-press-check@example.org");
    await check.click();
    await expect(answer).toHaveText(NO_ACCOUNT);
    await settled(page);
    expect(checks.slice(asked)).toEqual(["e2e-press-check@example.org"]);
  });

  await test.step("another window taking the focus is not leaving the field", async () => {
    const asked = checks.length;
    await address.fill("e2e-other-window@example.org");
    // The field loses the focus as it does when another window or tab comes to the front:
    // the page no longer has it.
    await address.evaluate((field) => {
      const real = document.hasFocus;
      document.hasFocus = () => false;
      field.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
      document.hasFocus = real;
    });
    await settled(page);
    expect(checks).toHaveLength(asked);
    await expect(answer).toHaveText("");
    // Back in the page, leaving the field asks, once.
    await address.press("Tab");
    await expect(answer).toHaveText(NO_ACCOUNT);
    expect(checks.slice(asked)).toEqual(["e2e-other-window@example.org"]);
  });

  await test.step("the owner's own address: the page knows, asks nobody, and sends nothing", async () => {
    // Checking one's own address said only that it has an account (the live pass of
    // 2026-12-04, item 16). The page lists who is on the proposal: it says so itself, without
    // a request, and "Send invitation" is not available while that address is in the field.
    const mine = (
      (await (await page.request.get("/api/me")).json()) as {
        person: { email: string };
      }
    ).person.email;
    const asked = checks.length;
    await address.fill(mine.toUpperCase());
    await page.keyboard.press("Enter");
    await expect(answer).toHaveText("This is your own address: you are already on this proposal.");
    const send = page.getByRole("button", { name: "Send invitation", exact: true });
    await expect(send).toHaveAttribute("aria-disabled", "true");
    await expect(send).toHaveAttribute("aria-describedby", "address-check");
    // Pressed all the same (the button keeps its place and the focus): nothing is sent.
    await send.click({ force: true });
    await settled(page);
    expect(checks).toHaveLength(asked);
    await expect(page.locator(".people > li")).toHaveCount(1);
    await expect(page.getByText("That person is already listed.")).toHaveCount(0);
    // Another address in the field: the button is available again.
    await address.fill("e2e-someone-new@example.org");
    await expect(send).not.toHaveAttribute("aria-disabled", "true");
    await expect(answer).toHaveText("");
  });

  await test.step("closing the form asks nothing, and a late answer says nothing", async () => {
    // By "Close", with an address that was not asked about: nothing is asked for it.
    await address.fill("e2e-close-unasked@example.org");
    const asked = checks.length;
    await page.getByRole("button", { name: "Close" }).click();
    await expect(add).toBeFocused();
    await expect(add).toHaveAttribute("aria-expanded", "false");
    await expect(page.locator("#add-person")).toHaveCount(0);
    await settled(page);
    expect(checks).toHaveLength(asked);
    // And by the button that opened it.
    await add.click();
    await expect(address).toBeFocused();
    await address.fill("e2e-close-by-toggle@example.org");
    await add.click();
    await expect(page.locator("#add-person")).toHaveCount(0);
    await settled(page);
    expect(checks).toHaveLength(asked);

    // An answer that is still on its way when the form is closed: it opens nothing, and the
    // form, opened again, says nothing of it.
    let answerNow: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      answerNow = resolve;
    });
    const hold = async (route: Route) => {
      await held;
      await route.continue();
    };
    await page.route("**/address-check", hold);
    await add.click();
    await address.fill("e2e-close-late@example.org");
    await address.press("Enter");
    await expect(answer).toHaveText("Checking the address…");
    const late = page.waitForResponse((r) => r.url().endsWith("/address-check"));
    await page.getByRole("button", { name: "Close" }).click();
    await expect(page.locator("#add-person")).toHaveCount(0);
    answerNow();
    expect((await late).status()).toBe(200);
    await settled(page);
    await page.unroute("**/address-check", hold);
    await expect(page.locator("#add-person")).toHaveCount(0);
    await expect(add).toHaveAttribute("aria-expanded", "false");
    await add.click();
    await expect(address).toHaveValue("e2e-close-late@example.org");
    await expect(answer).toHaveText("");
    expect(checks.slice(asked)).toEqual(["e2e-close-late@example.org"]);
  });

  // Through all of it nobody was invited, and the form is put away as it was found.
  await settled(page);
  expect(invites).toEqual([]);
  await expect(section.locator(".people > li")).toHaveCount(1);
  await address.fill("");
  await name.fill("");
  await affiliation.fill("");
  await page.getByRole("button", { name: "Close" }).click();
  page.off("request", note);
}

test("submit a talk from a phone: word count, self-identification, co-author, agreements, receipt", async ({
  page,
  request,
  browser,
}) => {
  const owner = "e2e-owner@example.org";
  await signIn(page, request, owner);
  await setName(page, "Ana Testing Owner");
  await page.goto(`/en/c/${CALL}`);
  // The call's page invites: it says the call is open, and when proposals are due.
  await expect(page.locator(".hero-eyebrow")).toContainText("Call for proposals");
  await expect(page.getByText("Proposals due")).toBeVisible();
  await expectAccessibleInBothThemes(page);
  await start(page, "Paper");
  await expectAccessible(page);

  await page.getByLabel("Title").fill("Poems that read");
  // The call gives papers a maximum length and no minimum.
  await page.getByLabel("Abstract (anonymized)").fill(`${words(305)} as Ana Testing Owner argued`);
  await expect(page.locator("#abstract-count")).toHaveText("310 words: at most 300 allowed");
  await page.getByLabel("Abstract (anonymized)").fill(`${words(240)} as Ana Testing Owner argued`);
  await expect(page.locator("#abstract-count")).toHaveText("245 words (at most 300)");
  await expect(page.getByText("The abstract mentions an author's name.")).toBeVisible();
  // Saved, the server's check finds the name too; rewording clears the warning before saving.
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("Saved.", { exact: true })).toBeVisible();
  await expect(page.getByText("The abstract mentions an author's name.")).toBeVisible();
  await page.getByLabel("Abstract (anonymized)").fill(words(260));
  await expect(page.locator("#abstract-count")).toHaveText("260 words (at most 300)");
  await expect(page.getByText("The abstract mentions an author's name.")).toHaveCount(0);
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("Saved.", { exact: true })).toBeVisible();
  // A draft does not count yet: the note says what submitting would do.
  await expect(page.getByText(/^If you submit this, you will hold 1 of at most 2/)).toBeVisible();

  await addPerson(page);
  await page.getByLabel("Email", { exact: true }).fill("e2e-coauthor@example.org");
  await page.getByLabel("Name (optional)").fill("Bruno Coauthor");
  await page.getByLabel("Language of the invitation email").selectOption("es");
  await page.getByRole("button", { name: "Send invitation", exact: true }).click();
  await expect(page.getByText("Invitation sent.")).toBeVisible();
  // Each person's controls say whose they are.
  await expect(page.getByRole("button", { name: "Remove: Bruno Coauthor" })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Role: Bruno Coauthor" })).toBeVisible();
  const invitation = await latestMail(request, "e2e-coauthor@example.org");
  expect(invitation.subject).toContain("confirma tu participación");
  expect(invitation.text).not.toContain("Poems that read");
  // Focus is never dropped: the emptied email field is ready for the next address, and after a
  // removal the status line says who was removed.
  await expect(page.getByLabel("Email", { exact: true })).toBeFocused();
  await invite(page, "e2e-removed@example.org", 3, { name: "Rita Removed" });
  await page.getByRole("button", { name: "Remove: Rita Removed" }).click();
  await expect(page.locator(".people > li")).toHaveCount(2);
  await expect(page.getByText("You removed Rita Removed from this proposal.")).toBeFocused();

  // The owner keeps typing while the co-author confirms: the save is stale, the text survives.
  await page.getByLabel("Title").fill("Poems that read their readers");
  await answerByLink(browser, request, "e2e-coauthor@example.org", "confirm", {
    name: "Bruno Coauthor",
    invitedName: "Bruno Coauthor",
  });
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("This proposal was changed elsewhere")).toBeVisible();
  await expect(page.getByLabel("Title")).toHaveValue("Poems that read their readers");
  await page.getByRole("button", { name: "Load the latest version and keep my changes" }).click();
  await expect(page.getByText("Loaded the latest version and kept your changes.")).toBeVisible();
  await expect(page.getByLabel("Title")).toHaveValue("Poems that read their readers");
  await expect(
    page.locator(".people > li").filter({ hasText: "Bruno Coauthor" }).locator(".badge"),
  ).toHaveText("Confirmed");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("Saved.", { exact: true })).toBeVisible();

  await expectTouchTarget(page.getByRole("link", { name: "Read", exact: true }).first());
  await expectTouchTarget(page.getByRole("main").getByRole("link", { name: "My submissions" }));
  await acceptAgreements(page);
  await page.getByRole("button", { name: "Submit proposal" }).click();
  await expect(page.getByText("Submitted. A receipt is on its way")).toBeVisible();
  await expect(page.getByText("Submitted", { exact: true })).toBeVisible();
  await expect(page.getByText(/^You hold 1 of at most 2/)).toBeVisible();
  expect((await latestMail(request, owner)).subject).toContain("proposal received");
  // Withdraw and Remove (danger buttons) must stay readable on a phone in dark mode.
  await expect(page.getByRole("button", { name: "Withdraw" })).toBeVisible();
  await expectAccessibleInBothThemes(page);

  await page.reload();
  await expect(page.getByLabel("Title")).toHaveValue("Poems that read their readers");
  await page.goto("/en/my");
  const card = page.getByRole("link", { name: "Poems that read their readers" });
  await expectTouchTarget(card);
  await expectAccessible(page);

  // She signs out with the proposal still open in another tab (spec 02, §1.13). That tab,
  // which nobody touched, goes on showing nothing of it: not its title, and not the people on
  // it. It has the sign-in form, at the same address.
  const proposal = (await card.getAttribute("href")) as string;
  const left = await page.context().newPage();
  await left.goto(proposal);
  await expect(left.getByLabel("Title")).toHaveValue("Poems that read their readers");
  await expect(left.getByRole("main")).toContainText("Bruno Coauthor");
  // The browser tab is named after the proposal.
  await expect(left).toHaveTitle("Poems that read their readers – ELOchair");
  // Whatever that tab asks the server from now on is held back, to show what it does before
  // any answer.
  let answer: () => void = () => {};
  const held = new Promise<void>((resolve) => {
    answer = resolve;
  });
  await left.route(/\/api\//, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto("/en/me");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/en\/$/);
  // The proposal's title is gone from the page and from the name of the browser tab, which
  // is the app's alone until the page has a heading again.
  await expect(left).toHaveTitle("ELOchair");
  await expect(left.getByLabel("Title")).toHaveCount(0);
  await expect(left.locator("body")).not.toContainText("Poems that read");
  await expect(left.getByLabel("Email address")).toHaveCount(0);
  answer();
  await expect(left.getByRole("heading", { level: 1, name: "Proposal" })).toBeVisible();
  await expect(left).toHaveTitle("Proposal – ELOchair");
  await expect(left.getByText(/^Sign in to read this proposal\./)).toBeVisible();
  await expect(left.getByLabel("Email address")).toBeVisible();
  await expect(left.getByLabel("Title")).toHaveCount(0);
  await expect(left.locator("body")).not.toContainText("Poems that read");
  await expect(left.locator("body")).not.toContainText("Coauthor");
  await expect(left.locator("body")).not.toContainText("Ana Testing Owner");
  expect(new URL(left.url()).pathname).toBe(proposal);
  await left.close();
});

test("a panel of three: one invitee declines and is replaced", async ({
  page,
  request,
  browser,
}) => {
  const owner = "e2e-panel@example.org";
  await signIn(page, request, owner);
  await setName(page, "Pia Panel Owner");

  // The start form (spec 05, §1.1 and §1.2). Each format offers its own roles under its own
  // names, and says how many people it takes. What the page says is held to what it was told
  // of the call, which the organisers change.
  await page.goto(`/en/c/${CALL}`);
  const toldStart = page
    .waitForResponse((r) => new URL(r.url()).pathname === `/api/conferences/${CALL}` && r.ok())
    .then((r) => r.json() as Promise<ToldFormats>);
  await page.getByRole("link", { name: "Start a proposal" }).click();
  const offered = (await toldStart).config.submissionTypes;
  const formatNamed = (name: string) => {
    const found = offered.find((x) => x.name.en === name);
    if (!found) throw new Error(`the call takes no format named ${name}`);
    return found;
  };
  const formatList = page.getByRole("list", { name: "Format" });
  const choose = (format: FormatPeople) =>
    formatList.getByRole("button", { name: new RegExp(`^${format.name.en} · `) }).click();
  // A work for the exhibition has artists, not authors.
  const exhibition = formatNamed("Work for the exhibition");
  await choose(exhibition);
  await expectStartFormPeople(page, exhibition);
  expect(ownRoles(exhibition).map((r) => r.label.en)).not.toContain("Lead author");
  // A panel: its first role is not the lead's, and that is what its owner starts as.
  await page.getByRole("button", { name: "Choose another format" }).click();
  const panel = formatNamed("Panel");
  await choose(panel);
  await expectStartFormPeople(page, panel);
  const panelRoles = ownRoles(panel);
  expect(panelRoles.map((r) => r.key)).not.toContain("lead");
  await expectTouchTarget(page.getByLabel("Your role in this proposal"));
  await expectAccessibleInBothLooks(page);
  await expectFitsBothWidths(page);
  await page.getByRole("radio", { name: "In person" }).check();
  // What the proposal's page is told of its conference: the People section is held to it.
  const toldProposal = page
    .waitForResponse((r) =>
      /^\/api\/submissions\/[^/]+\/conference$/.test(new URL(r.url()).pathname),
    )
    .then((r) => r.json() as Promise<ToldFormats>);
  await page.getByRole("button", { name: /^Start: / }).click();
  await expect(page).toHaveURL(/\/en\/s\/[0-9a-f-]+$/);
  const mine = (await toldProposal).config.submissionTypes.find((x) => x.key === panel.key);
  if (!mine) throw new Error("the proposal's conference has no such format");
  const mineRoles = ownRoles(mine);
  const { min, max } = mine.team;
  expect(min).toBeGreaterThan(1);

  // The People section says how many people are on the proposal of how many it needs, and
  // "Add a person" is a button near its top, above the list (spec 05, §1.2).
  const section = page.getByRole("region", { name: "People" });
  const standing = section.locator("#people-standing");
  await expect(standing).toHaveText(
    `This proposal has 1 of the ${min} people it needs. Add ${min - 1} more before you submit.`,
  );
  const add = section.getByRole("button", { name: "Add a person" });
  await expectTouchTarget(add);
  await expect(add).toHaveAttribute("aria-expanded", "false");
  const top = async (target: Locator) => (await target.boundingBox())?.y ?? 0;
  expect(await top(add)).toBeLessThan(await top(section.locator(".people")));
  expect(await top(standing)).toBeLessThan(await top(add));
  // The owner is what the format's first role is called, and chooses among the format's own.
  const ownRole = section.getByRole("combobox", { name: "Role: Pia Panel Owner" });
  await expect(ownRole).toHaveValue(mineRoles[0]?.key ?? "");
  await expect(ownRole.locator("option")).toHaveText(mineRoles.map((r) => r.label.en ?? ""));

  // "Add a person": the form opens under the button, and the address field takes the focus.
  const checks: string[] = [];
  page.on("request", (r) => {
    if (r.url().endsWith("/address-check")) checks.push(r.postData() ?? "");
  });
  await add.click();
  await expect(add).toHaveAttribute("aria-expanded", "true");
  const address = page.getByLabel("Email", { exact: true });
  await expect(address).toBeFocused();
  // Nobody is invited as the lead: the roles offered are the format's others. The form begins
  // with the role after the one the proposal was started with: a panel's panelists.
  const invitable = mineRoles.filter((r) => r.key !== "lead");
  await expect(page.getByLabel("Role", { exact: true }).locator("option")).toHaveText(
    invitable.map((r) => r.label.en ?? ""),
  );
  await expect(page.getByLabel("Role", { exact: true })).toHaveValue(
    (invitable.find((r) => r.key !== mineRoles[0]?.key) ?? invitable[0])?.key ?? "",
  );
  // The email check (spec 05, §1.3). Its answer is a status that is on the page before
  // anything is asked, so that it is announced; and nothing is asked while an address is
  // being typed.
  const answer = page.locator("#address-check");
  await expect(answer).toHaveAttribute("role", "status");
  await expect(answer).toHaveText("");
  await address.pressSequentially("reviewer-1@example.org");
  expect(checks).toEqual([]);
  // Leaving the field asks, by the keyboard too: the next stop is the form's own button.
  // A seeded account's address: an account uses it.
  const said = page
    .waitForResponse((r) => r.url().endsWith("/address-check"))
    .then((r) => r.json());
  await address.press("Tab");
  await expect(page.getByRole("button", { name: "Check this address" })).toBeFocused();
  await expect(answer).toHaveText(
    "This address already has an ELOchair account. They will get the invitation by email and see it when they sign in.",
  );
  // Pressing the button for an address that was answered asks nothing again.
  await page.getByRole("button", { name: "Check this address" }).click();
  await expect(answer).toHaveText(/^This address already has an ELOchair account\./);
  // The whole answer: one word, and nothing of the person.
  expect(await said).toEqual({ view: "address_check", answer: "account" });
  expect(checks).toEqual([JSON.stringify({ email: "reviewer-1@example.org" })]);
  // Another address: what was said goes, and the form's own button asks about the new one.
  await address.fill("e2e-nobody-has-this@example.org");
  await expect(answer).toHaveText("");
  const check = page.getByRole("button", { name: "Check this address" });
  await expectTouchTarget(check);
  await check.click();
  await expect(answer).toHaveText(
    "No account uses this address yet. They will be sent an invitation by email, and make their account when they accept.",
  );
  expect(checks).toHaveLength(2);
  await expectAccessibleInBothLooks(page);
  await expectFitsBothWidths(page);
  // Half an address is not asked about: the button says what it needs.
  await address.fill("e2e-nobody");
  await check.click();
  await expect(answer).toHaveText("Type a whole email address first, such as name@example.org.");
  expect(checks).toHaveLength(2);
  await address.fill("");

  await page.getByLabel("Title").fill("Panel on platforms");
  // A panel is a rationale of up to 150 words and an abstract for each of its papers.
  await page.getByLabel("Rationale for the panel (anonymized)").fill(words(120));
  await page.getByLabel("Abstract of each paper or talk (anonymized)").fill(words(420));
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("Saved.", { exact: true })).toBeVisible();
  // With too few people it cannot be submitted, and the list of what is missing says so in
  // the submit check's own numbers, as the People section did.
  await acceptAgreements(page);
  await page.getByRole("button", { name: "Submit proposal" }).click();
  await expect(page.locator(".error-summary")).toContainText(
    `This format needs between ${min} and ${max} people (1 now).`,
  );
  const invites: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().endsWith("/contributors")) invites.push(r.url());
  });
  const asked = checks.length;
  for (const who of ["one", "two"]) {
    await addPerson(page);
    // The role first, so that the address is the last thing typed before the invitation goes:
    // leaving the address field for "Send invitation" asks nothing about it (spec 05, §1.3).
    await page.getByLabel("Role", { exact: true }).selectOption("panelist");
    await page.getByLabel("Email", { exact: true }).fill(`e2e-panelist-${who}@example.org`);
    const send = page.getByRole("button", { name: "Send invitation", exact: true });
    // A double tap sends one invitation, not a second (stale) request.
    if (who === "two") await send.dblclick();
    else await send.click();
    await expect(page.locator(".people > li")).toHaveCount(who === "one" ? 2 : 3);
    await expect(page.getByText("Invitation sent.")).toBeVisible();
  }
  expect(invites).toHaveLength(2);
  await settled(page);
  expect(checks).toHaveLength(asked);
  await expect(page.getByText("This proposal was changed elsewhere")).toHaveCount(0);
  // Three people are on it now, invited ones among them: the section says how many it can have.
  expect(min).toBeLessThanOrEqual(3);
  expect(max).toBeGreaterThan(3);
  await expect(standing).toHaveText(`This proposal has 3 of the ${max} people it can have.`);

  await answerByLink(browser, request, "e2e-panelist-one@example.org", "decline");
  // The owner hears about the decline at once.
  expect((await latestMail(request, owner)).subject).toContain(
    "declined to take part in your proposal",
  );
  await answerByLink(browser, request, "e2e-panelist-two@example.org", "confirm", {
    name: "Panelist Two",
  });
  expect((await latestMail(request, owner)).subject).toContain(
    "confirmed taking part in your proposal",
  );

  await page.reload();
  await addPerson(page);
  await page.getByLabel("Email", { exact: true }).fill("e2e-panelist-three@example.org");
  await page.getByLabel("Role", { exact: true }).selectOption("panelist");
  // By the keyboard the invitation is sent by its own button, with Enter while it has the
  // focus, and once.
  await page.getByRole("button", { name: "Send invitation", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByText("Invitation sent.")).toBeVisible();
  await expect(page.locator(".people > li")).toHaveCount(3);
  await settled(page);
  expect(invites).toHaveLength(3);
  await answerByLink(browser, request, "e2e-panelist-three@example.org", "confirm", {
    name: "Panelist Three",
    flaky: true,
  });

  await page.reload();
  await acceptAgreements(page);
  await page.getByRole("button", { name: "Submit proposal" }).click();
  await expect(page.getByText("Submitted. A receipt is on its way")).toBeVisible();
});

test("an exhibition work submitted by URL, on a phone whose clock is wrong", async ({
  page,
  request,
}) => {
  // The server decides whether the call is open; a phone set years ahead still sees it open.
  await page.clock.setFixedTime(new Date("2099-01-01T00:00:00Z"));
  await signIn(page, request, "e2e-artist@example.org");
  await setName(page, "Ada Artist");
  await start(page, "Work for the exhibition");
  const editor = page.url();
  // The address field of "Add a person", by the keyboard and by every way out of it.
  await expectAddressFieldRules(page);
  await page.getByLabel("Title").fill("A garden of forking links");
  await page.getByLabel("Abstract", { exact: true }).fill(words(280));
  await page
    .getByLabel("Link to the work or to documentation of it (optional)")
    .fill("https://example.net/garden");
  // The exhibition's form (spec 05, §1.6): its two places for pictures are optional, and left
  // empty here (adding one is tried on files-room, in settings.spec.ts).
  const diagram = page.getByRole("group", { name: "A diagram of the space (optional)" });
  await expect(diagram).toContainText("One picture");
  await expect(diagram).toContainText("A phone photo of a sketch on paper is fine.");
  await expect(page.getByRole("group", { name: "Images of the work (optional)" })).toContainText(
    "Up to 5 pictures (JPEG, PNG or WebP), of up to 10 MB each.",
  );

  // Leaving with unsaved changes asks first; staying keeps the text.
  let asked = "";
  page.once("dialog", (dialog) => {
    asked = dialog.message();
    dialog.dismiss();
  });
  await page.getByRole("navigation").getByRole("link", { name: "My submissions" }).click();
  await expect.poll(() => asked).toContain("unsaved changes");
  expect(page.url()).toBe(editor);
  await expect(page.getByLabel("Title")).toHaveValue("A garden of forking links");

  // It is not submitted without its two technical answers, and the list of what is missing
  // names each question by its label: two lines that both said "This is required." would not
  // say which two. Each line leads to its own question.
  const space = page.getByLabel("The space the work needs");
  const equipment = page.getByLabel("The computers and equipment the work runs on");
  const missing = page.locator(".error-summary");
  await acceptAgreements(page);
  await page.getByRole("button", { name: "Submit proposal" }).click();
  await expect(missing).toBeFocused();
  await expect(missing.getByRole("link")).toHaveText([
    "The space the work needs: This is required.",
    "The computers and equipment the work runs on: This is required.",
  ]);
  await missing.getByRole("link", { name: "The computers and equipment the work runs on" }).click();
  await expect(equipment).toBeFocused();
  await missing.getByRole("link", { name: "The space the work needs" }).click();
  await expect(space).toBeFocused();
  // In Spanish the questions are named in Spanish. (What was typed was saved before the
  // refusal, so the page can be left without being asked.)
  await page.goto(editor.replace("/en/s/", "/es/s/"));
  const acepto = page.getByRole("checkbox", { name: /^Acepto:/ });
  await expect(acepto.first()).toBeVisible();
  for (const box of await acepto.all()) await box.check();
  await page.getByRole("button", { name: "Enviar propuesta" }).click();
  await expect(missing.getByRole("link")).toHaveText([
    "El espacio que necesita la obra: Este campo es obligatorio.",
    "Los computadores y equipos con los que funciona la obra: Este campo es obligatorio.",
  ]);
  await page.goto(editor);
  await expect(page.getByLabel("Title")).toHaveValue("A garden of forking links");

  // What the archive records of the work and of who made it (spec 08): optional, all of it.
  await expectEntityForm(page, "Ada Artist");
  await expectWorkQuestions(page);

  // The two answers, where "none" is an answer. Submitting saves the unsaved changes first,
  // then submits the saved version.
  await space.fill("A table against a wall, near a socket.");
  await equipment.fill("none");
  await acceptAgreements(page);
  await page.getByRole("button", { name: "Submit proposal" }).click();
  await expect(page.getByText("Submitted. A receipt is on its way")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Title")).toHaveValue("A garden of forking links");
  await expect(page.getByText("Submitted", { exact: true })).toBeVisible();
  // The terms are as they were given, and what was said of the artist is too.
  const kept = (question: string) =>
    page.getByRole("group", { name: question, exact: true }).locator(".term-chosen > li > span");
  await expect(kept("Genres")).toHaveText(["Poetry"]);
  await expect(kept("Digital qualities")).toHaveText(["2D"]);
  await expect(kept("Computer languages")).toHaveText(["JavaScript", "My Own Engine"]);
  await expect(page.locator(".entity-line")).toContainText("Author, Programmer, Choreographer");

  // In Spanish and in Portuguese the part and its questions are in the page's language, and
  // the archive's terms stay the archive's. With a whole list open and the form of what the
  // artist did open, nothing is wider than the narrowest screen with the text at twice its size.
  for (const [code, title, all, say] of [
    ["es", "Sobre la obra", /^Mostrar los \d+$/, /^Decir qu\u00E9 hizo Ada Artist/],
    ["pt", "Sobre a obra", /^Mostrar os \d+$/, /^Dizer o que Ada Artist fez/],
  ] as const) {
    await page.goto(editor.replace("/en/s/", `/${code}/s/`));
    const part = page.getByRole("region", { name: title });
    await expect(part.getByRole("heading", { level: 2, name: title })).toBeVisible();
    const list = part.getByRole("group", { name: "G\u00E9neros", exact: true });
    await list.getByRole("button", { name: all }).click();
    await expect(list.getByRole("checkbox", { name: "Poetry", exact: true })).toBeChecked();
    await page.getByRole("button", { name: say }).click();
    await expect(page.locator(".entity-form")).toBeVisible();
    await expectFitsLargeText(page);
    await expectAccessible(page);
  }
});

test("a workshop says how many people it is for, within the call's 15 to 30", async ({
  page,
  request,
}) => {
  // Changed with spec 02, §1.11: this author used to sign in on the sign-in page. They now
  // arrive signed out, choose the workshop on the conference's page, and sign in on the start
  // page with the emailed link, which brings them back to it with the workshop chosen.
  await signInToStart(page, request, "e2e-workshop@example.org", "Workshop");
  // This person signed in a moment ago, and their account has no name. The start form asks
  // for it, once: before, nobody did, and the new proposal listed its owner as "No name yet"
  // (the user tests of 2026-12-04, problem 4). Pressed with nothing filled in, the list of
  // what to fix names each thing: the name in its own sentence, and the question about
  // taking part by its label (problem 3; it used to read "This is required." and no more).
  const account = "Your name, as it should appear *";
  await expect(page.getByLabel(account)).toBeVisible();
  await expect(
    page.getByText(
      "Your account has no name yet. It is saved to your account and put on this proposal; you can change it in either place afterwards.",
    ),
  ).toBeVisible();
  await page.getByRole("button", { name: "Start: Workshop" }).click();
  const toFix = page.locator(".error-summary");
  await expect(toFix).toBeFocused();
  await expect(toFix.getByRole("link")).toHaveText([
    "Enter your name.",
    "How do you plan to take part: This is required.",
  ]);
  await toFix.getByRole("link", { name: "Enter your name." }).click();
  await expect(page.getByLabel(account)).toBeFocused();
  // Nothing was started: the page is still the start form.
  await expect(page).toHaveURL(/\/submit\?format=/);
  await page.goto(`/en/c/${CALL}`);
  // What the start page is told about the call: the formats below are held to it.
  const told = page
    .waitForResponse((r) => new URL(r.url()).pathname === `/api/conferences/${CALL}` && r.ok())
    .then(
      (r) =>
        r.json() as Promise<{
          config: {
            title: Record<string, string>;
            submissionTypes: {
              key: string;
              name: Record<string, string>;
              description: Record<string, string>;
            }[];
          };
        }>,
    );
  await page.getByRole("link", { name: "Start a proposal" }).click();
  // Nothing named a format, so the page asks for one first, and for nothing else. Every
  // format the call takes here is there with its description, all at once: nobody has to
  // choose a format to read what it is. (Changed twice on the owner's word: the page used to
  // say only what the chosen format is, and then to keep every format on the page after one
  // was chosen.) The one the call takes by email is not offered.
  const { title, submissionTypes: formats } = (await told).config;
  expect(formats.length).toBeGreaterThan(1);
  const list = page.getByRole("list", { name: "Format" });
  // The top of the page is two short lines, and the list follows them at once. (Changed on the
  // owner's word: it was the heading "Start a proposal", the conference on a line of its own,
  // and then the sentence "Choose a format for your proposal.", which left four of the seven
  // formats on a tablet's first screen.) The heading is the question itself, and takes the
  // focus as a page's heading does; a small line above it says which conference this is and
  // where the person is; and the browser tab is still named "Start a proposal".
  const heading = page.getByRole("heading", { level: 1 });
  await expect(heading).toHaveText("Choose a format");
  await expect(heading).toBeFocused();
  await expect(page).toHaveTitle("Start a proposal – ELOchair");
  const where = page.locator(".start-where");
  await expect(where).toHaveText(`${title.en} · Start a proposal`);
  await expect(page.getByText("Choose a format for your proposal.")).toHaveCount(0);
  await heading.evaluate((h1) => h1.setAttribute("data-same", "yes"));
  await expect(list.getByRole("button")).toHaveCount(formats.length);
  await expect(list.getByRole("button", { name: /Curatorial/ })).toHaveCount(0);
  await expect(list.locator('[aria-current="true"]')).toHaveCount(0);
  await expect(page.getByRole("radio")).toHaveCount(0);
  await expect(page.getByLabel("Language of your abstract")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Start: / })).toHaveCount(0);
  // A format's name and lengths are what its row is called, and its description is read
  // after them.
  await expect(
    list.getByRole("button", { name: "Lightning talk · up to 150 words · 5 minutes" }),
  ).toBeVisible();
  const beginning = (text: string) => new RegExp(`^${text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`);
  const named = (format: (typeof formats)[number]) =>
    list.getByRole("button", { name: beginning(`${format.name.en} · `) });
  /** A format's row: its name is the button, and the whole row is pressed as that button is. */
  const row = (format: (typeof formats)[number]) =>
    list.locator("li", {
      has: page.getByRole("button", { name: beginning(`${format.name.en} · `) }),
    });
  for (const format of formats) {
    const about = format.description.en ?? "";
    expect(about, `a description of ${format.key}`).not.toBe("");
    await expect(page.getByText(about, { exact: true })).toHaveCount(1);
    await expect(page.getByText(about, { exact: true })).toBeVisible();
    await expect(named(format)).toHaveAccessibleDescription(about);
    await expectTouchTarget(row(format));
  }
  // A row uses its width, on a phone and on a wide screen alike: the description stands under
  // the format's name and lengths, from the same edge, and all of it shows; the arrow is at
  // the end of the row, half-way up. Nothing scrolls sideways, and both themes pass.
  const [first, last] = [formats[0], formats.at(-1)] as [
    (typeof formats)[number],
    (typeof formats)[number],
  ];
  const places = (format: (typeof formats)[number]) =>
    row(format).evaluate((el) => {
      const part = (which: string) => el.querySelector(which);
      const at = (which: string) => part(which)?.getBoundingClientRect();
      const [whole, name, about, mark] = [
        el.getBoundingClientRect(),
        at(".format-row-name"),
        at(".format-row-about"),
        at(".format-row-mark"),
      ];
      const [called, lengths] = [at(".format-row-name strong"), at(".format-row-lengths")];
      const text = part(".format-row-about");
      const middle = (box?: DOMRect) => ((box?.top ?? 0) + (box?.bottom ?? 0)) / 2;
      return {
        nameLeft: Math.round(name?.left ?? 0),
        aboutLeft: Math.round(about?.left ?? 0),
        under: (about?.top ?? 0) >= (name?.bottom ?? 0),
        lengthsBesideName: (lengths?.top ?? 0) < (called?.bottom ?? 0),
        allOfIt: (text?.scrollHeight ?? 0) <= (text?.clientHeight ?? 0) + 1,
        markAtTheEnd: (mark?.left ?? 0) >= (about?.right ?? 0),
        markOffMiddle: Math.abs(middle(mark) - middle(whole)),
        type: Math.min(
          ...[".format-row-name strong", ".format-row-lengths", ".format-row-about"].map(
            (which) => {
              const words = part(which);
              return words ? Number.parseFloat(getComputedStyle(words).fontSize) : 0;
            },
          ),
        ),
      };
    });
  const asItShould = async () => {
    const rows = await Promise.all(formats.map(places));
    expect(new Set(rows.map((at) => at.nameLeft)).size).toBe(1);
    expect(rows.every((at) => at.under && at.aboutLeft === at.nameLeft)).toBe(true);
    expect(rows.every((at) => at.allOfIt && at.markAtTheEnd && at.markOffMiddle <= 2)).toBe(true);
    // Not made to fit by small print: nothing of a row is under 14px.
    expect(rows.every((at) => at.type >= 14)).toBe(true);
    return rows;
  };
  await asItShould();
  await expectAccessibleInBothThemes(page);
  await expectNoHorizontalScroll(page);
  await page.setViewportSize({ width: 360, height: 740 });
  await asItShould();
  await expectNoHorizontalScroll(page);

  // On a tablet held sideways (the owner's: a page of 1024 by 800) all of the call's formats
  // are on the first screen with the header, each with its lengths and its whole description:
  // the list ends inside the screen, and begins about 90px under the header bar. (Before: the
  // names stood in one column and the descriptions beside them in another, about 470px wide,
  // which made the rows tall; the list ended 214px below this screen.) A format's lengths
  // follow its name on one line here. The same in the forest theme.
  await page.setViewportSize({ width: 1024, height: 800 });
  await page.evaluate(() => document.fonts.ready);
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    const tablet = await asItShould();
    expect(tablet.every((at) => at.lengthsBesideName)).toBe(true);
    const edges = await page.evaluate(() => {
      const bottom = (which: string) =>
        document.querySelector(which)?.getBoundingClientRect().bottom ?? Number.NaN;
      const box = document.querySelector(".format-rows")?.getBoundingClientRect();
      return {
        header: bottom(".nav-pill"),
        listTop: box?.top ?? Number.NaN,
        listBottom: box?.bottom ?? Number.NaN,
        listWidth: box?.width ?? Number.NaN,
        screen: window.innerHeight,
        screenWidth: window.innerWidth,
        scrolled: window.scrollY,
      };
    });
    expect(edges.scrolled, colorScheme).toBe(0);
    expect(edges.screen, colorScheme).toBe(800);
    expect(edges.listBottom, colorScheme).toBeLessThanOrEqual(edges.screen);
    expect(edges.listTop - edges.header, colorScheme).toBeLessThanOrEqual(96);
    // The list is wider here than a page's column of text (46rem, 736px): it has all of this
    // screen but the 16px at each side. At a column's width the same list ends 11px inside
    // this screen in English and 10px below it in Spanish.
    expect(edges.listWidth, colorScheme).toBe(edges.screenWidth - 32);
    for (const format of formats) {
      await expect(named(format)).toBeInViewport({ ratio: 1 });
      await expect(page.getByText(format.description.en ?? "", { exact: true })).toBeInViewport({
        ratio: 1,
      });
    }
  }
  await page.emulateMedia({ colorScheme: "light" });
  await expectNoHorizontalScroll(page);
  await expectAccessibleInBothThemes(page);
  await page.setViewportSize({ width: 390, height: 844 });

  // Pressing a row, anywhere on it, chooses that format, and the list gives way to the rest
  // of the form: the other formats are gone from the page. What took the list's place says
  // which format it is, and takes the focus.
  await row(last).click();
  await expect(list).toHaveCount(0);
  const chosen = page.getByRole("group", { name: "Format" });
  await expect(chosen.getByText(`Selected format: ${last.name.en}`)).toBeFocused();
  // The top stays as short, and now says what the page is: the same heading with other
  // words, under the conference alone.
  await expect(heading).toHaveText("Start a proposal");
  await expect(heading).toHaveAttribute("data-same", "yes");
  await expect(where).toHaveText(title.en ?? "");
  await expect(page).toHaveTitle("Start a proposal – ELOchair");
  await expect(chosen).toContainText(last.description.en ?? "");
  await expect(page.getByText(first.description.en ?? "", { exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Language of your abstract")).toBeVisible();
  await expect(page.getByRole("radio")).toHaveCount(3); // how you take part
  await expect(page.getByRole("button", { name: `Start: ${last.name.en}` })).toBeVisible();
  await expectAccessibleInBothThemes(page);
  await expectNoHorizontalScroll(page);
  // "Choose another format" brings the list back, with theirs marked and in focus, and what
  // they had filled in is kept.
  await page.getByRole("radio", { name: "Online" }).check();
  const another = chosen.getByRole("button", { name: "Choose another format" });
  await expectTouchTarget(another);
  await another.click();
  await expect(named(last)).toBeFocused();
  await expect(heading).toHaveText("Choose a format");
  await expect(heading).toHaveAttribute("data-same", "yes");
  await expect(named(last)).toHaveAttribute("aria-current", "true");
  await expect(row(last)).toContainText("Selected");
  await expect(list.locator('[aria-current="true"]')).toHaveCount(1);
  await expect(page.getByRole("button", { name: /^Start: / })).toHaveCount(0);
  await expectAccessibleInBothThemes(page);
  await list.getByRole("button", { name: /^Workshop · / }).click();
  await expect(chosen.getByText("Selected format: Workshop")).toBeFocused();
  await expect(page.getByRole("radio", { name: "Online" })).toBeChecked();
  await page.getByRole("radio", { name: "In person" }).check();
  // Their name, typed here: it is saved to their account and is on the proposal's card for
  // them from the first moment, and the header names them by it.
  await page.getByLabel(account).fill("Wanda Workshop");
  // What is typed there is kept in this browser like any other form's writing (review of pull
  // request 68, RC-github---amsucf-elochair-68-006: it was lost on a reload). The page is loaded again, the format
  // chosen again, and the name is in its field; it is kept under this person and no other.
  await expect
    .poll(async () => (await unsavedKeys(page)).filter((k) => k.endsWith(":start-name")))
    .toHaveLength(1);
  await page.reload();
  await list.getByRole("button", { name: /^Workshop · / }).click();
  await expect(page.getByLabel(account)).toHaveValue("Wanda Workshop");
  await page.getByRole("radio", { name: "In person" }).check();
  await page.getByRole("button", { name: "Start: Workshop" }).click();
  await expect(page).toHaveURL(/\/en\/s\/[0-9a-f-]+$/);
  // Saved to the account and on the proposal: nothing of it is kept in the browser any more.
  expect((await unsavedKeys(page)).filter((k) => k.endsWith(":start-name"))).toEqual([]);
  const own = page.getByRole("region", { name: "People" }).locator(".people > li");
  await expect(own).toHaveCount(1);
  await expect(own.locator("strong", { hasText: "Wanda Workshop" })).toBeVisible();
  await expect(own.getByText("No name yet")).toHaveCount(0);
  await expect(
    page.locator(".site-header").getByRole("link", { name: "Your account: Wanda Workshop" }),
  ).toBeVisible();
  const proposal = new URL(page.url()).pathname;

  await page.getByLabel("Title").fill("Mapping attention by hand");
  await page.getByLabel("Description of the workshop and its goals (anonymized)").fill(words(180));
  const people = page.getByLabel("Expected number of participants (between 15 and 30)");
  await people.fill("40");
  await page.getByLabel("Tools and room conditions you will need").fill("Tables, paper and pens.");
  await saveDraft(page);
  await acceptAgreements(page);
  await page.getByRole("button", { name: "Submit proposal" }).click();
  // Refused with the reason beside the field, and the proposal stays a draft.
  await expect(page.getByText("Enter a number from 15 to 30.").first()).toBeVisible();
  await expect(page.locator(".badge.status-draft")).toBeVisible();
  await expectAccessible(page);

  // People are counted whole: a fraction inside the range is refused too.
  await people.fill("15.5");
  await saveDraft(page);
  await acceptAgreements(page);
  await page.getByRole("button", { name: "Submit proposal" }).click();
  await expect(page.getByText("Enter a whole number.").first()).toBeVisible();
  await expect(page.locator(".badge.status-draft")).toBeVisible();

  // Typed and not saved, the head count is kept in this browser like any other answer. After a
  // reload it is back as the number it was, and the server takes it as one.
  await people.fill("20");
  await expect.poll(() => unsavedKeys(page)).toHaveLength(1);
  await page.reload();
  await expect(people).toHaveValue("20");
  await expect(page.getByText(RESTORED)).toBeVisible();
  await saveDraft(page);
  await expect.poll(() => unsavedKeys(page)).toEqual([]);
  await acceptAgreements(page);
  await page.getByRole("button", { name: "Submit proposal" }).click();
  await expect(page.getByText("Submitted. A receipt is on its way")).toBeVisible();

  // What they add to their account afterwards reaches no card by itself: a card is the
  // proposal's own. On their own card one button fills what is empty from their account
  // (problem 4): here an affiliation and a bio, on a proposal that is submitted already.
  const useAccount = own.getByRole("button", { name: "Use what my account says" });
  await expectTouchTarget(useAccount);
  // The account has nothing for what is empty yet, and the card says so and stays closed.
  await useAccount.click();
  await expect(
    page.getByText(
      "Your account has nothing for what is empty here. Type it here, or add it under “Your account” first.",
    ),
  ).toBeVisible();
  await expect(page.getByRole("form", { name: /^Name, affiliation, bio and link/ })).toHaveCount(0);
  await page.goto("/en/me");
  await page.getByLabel("Affiliation", { exact: true }).fill("Taller Inventado");
  await page.getByLabel("Bio in English").fill("Wanda draws maps of attention.");
  await page.getByRole("button", { name: "Save profile" }).click();
  await expect(page.getByText("Profile saved.")).toBeVisible();
  await page.goto(proposal);
  await expect(own.getByText("No bio yet.")).toBeVisible();
  await expect(own.getByText("Taller Inventado")).toHaveCount(0);
  let entrySaves = 0;
  page.on("request", (r) => {
    if (r.method() === "PUT" && r.url().endsWith("/entry")) entrySaves += 1;
  });
  await useAccount.click();
  // The form opens with what was empty filled in, as if it were typed: nothing is saved
  // until they have read it and pressed Save, and the name that was there is untouched.
  const mine = page.getByRole("form", { name: "Name, affiliation, bio and link: Wanda Workshop" });
  await expect(mine.getByLabel("Name, as it should appear in the program *")).toHaveValue(
    "Wanda Workshop",
  );
  await expect(mine.getByLabel("Affiliation (optional)")).toHaveValue("Taller Inventado");
  await expect(mine.getByLabel("Bio (optional)")).toHaveValue("Wanda draws maps of attention.");
  await expect(
    page.getByText(
      "What was empty here has been filled in from your account. Read it, then press Save.",
    ),
  ).toBeVisible();
  expect(entrySaves).toBe(0);
  await expectAccessible(page);
  await expectNoHorizontalScroll(page);
  await mine.getByRole("button", { name: "Save" }).click();
  await expect(
    page.getByText("Saved what the program will print about Wanda Workshop."),
  ).toBeVisible();
  expect(entrySaves).toBe(1);
  await expect(own.getByText("Taller Inventado")).toBeVisible();
  await expect(own.getByText("Wanda draws maps of attention.")).toBeVisible();
  // The card lacks nothing an account can give now: the button is gone.
  await expect(useAccount).toHaveCount(0);
  await expect(page.locator(".badge.status-submitted")).toBeVisible();
});

test("invitees answer in the app: asked for their own name, one confirms then leaves, one declines", async ({
  page,
  request,
  browser,
}) => {
  const owner = "e2e-inapp-owner@example.org";
  await signIn(page, request, owner);
  await setName(page, "Olga Inapp Owner");
  await start(page, "Paper");
  await page.getByLabel("Title").fill("Reading in the app");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("Saved.", { exact: true })).toBeVisible();
  for (const [email, name] of [
    ["e2e-inapp-co@example.org", "Typed By Owner"],
    ["e2e-inapp-no@example.org", ""],
  ] as const) {
    await addPerson(page);
    await page.getByLabel("Email", { exact: true }).fill(email);
    if (name) await page.getByLabel("Name (optional)").fill(name);
    await page.getByRole("button", { name: "Send invitation", exact: true }).click();
    await expect(page.getByText("Invitation sent.")).toBeVisible();
  }
  // The invitation that fills the format leaves nobody to add (spec 05, §1.2): the form and
  // its button go, the focus is on the line that says the invitation was sent, and the
  // section says the proposal has everyone it can have. How many that is, is the call's.
  const id = new URL(page.url()).pathname.split("/").at(-1);
  const itsCall = (await (await page.request.get(`/api/submissions/${id}/conference`)).json()) as {
    config: { submissionTypes: FormatPeople[] };
  };
  const most = itsCall.config.submissionTypes.find((x) => x.name.en === "Paper")?.team.max ?? 0;
  expect(most).toBeGreaterThan(3);
  expect(most).toBeLessThanOrEqual(6);
  const people = page.getByRole("region", { name: "People" });
  for (let n = 4; n <= most; n++) {
    await addPerson(page);
    await page.getByLabel("Email", { exact: true }).fill(`e2e-inapp-more-${n}@example.org`);
    await page.getByRole("button", { name: "Send invitation", exact: true }).click();
    await expect(people.locator(".people > li")).toHaveCount(n);
  }
  await expect(people.getByText("Invitation sent.")).toBeFocused();
  await expect(people.getByRole("button", { name: "Add a person" })).toHaveCount(0);
  await expect(page.getByLabel("Email", { exact: true })).toHaveCount(0);
  await expect(people.locator("#people-standing")).toHaveText(
    `This proposal has all ${most} people it can have.`,
  );
  await expectAccessible(page);

  const co = await newPhone(browser);
  await signIn(co, request, "e2e-inapp-co@example.org");
  await co.goto("/en/my");
  await co.getByRole("link", { name: "Reading in the app" }).click();
  await expect(co.getByText("You have been invited to take part in this proposal.")).toBeVisible();
  const name = co.getByLabel(/^Your name/);
  await expect(name).toHaveValue("");
  await expectAccessible(co);
  await acceptAgreements(co);
  await co.getByRole("button", { name: "Confirm my participation" }).click();
  await expect(co.locator("#inv-name-error")).toHaveText("Enter your name to confirm.");
  await expect(name).toBeFocused();
  // A name the server does not accept is not a missing one: the field says what it needs.
  await name.fill("—");
  await co.getByRole("button", { name: "Confirm my participation" }).click();
  await expect(co.locator("#inv-name-error")).toHaveText(NAME_INVALID);
  await expect(name).toBeFocused();
  await expect(name).toHaveAttribute("maxlength", "200");
  // An invisible mark pasted along with the name is dropped before sending.
  await name.fill(`Cora Coauthor${LRM}`);
  await co.getByRole("button", { name: "Confirm my participation" }).click();
  const confirmed = co.getByText("You are confirmed. The owner has been told.");
  await expect(confirmed).toBeVisible();
  // The Confirm button goes away: focus is on the outcome, not lost.
  await expect(confirmed).toBeFocused();

  co.once("dialog", (dialog) => dialog.accept());
  await co.getByRole("button", { name: "Leave this proposal" }).click();
  await expect(co.getByText("You left this proposal. The owner has been told.")).toBeVisible();
  await expect(co.getByRole("button", { name: "Leave this proposal" })).toHaveCount(0);
  await co.getByRole("main").getByRole("link", { name: "My submissions" }).click();
  await expect(co.getByRole("heading", { level: 1, name: "My submissions" })).toBeVisible();
  await expect(co.getByRole("link", { name: "Reading in the app" })).toHaveCount(0);
  await co.context().close();

  const no = await newPhone(browser);
  await signIn(no, request, "e2e-inapp-no@example.org");
  await no.goto("/en/my");
  await no.getByRole("link", { name: "Reading in the app" }).click();
  await no.getByRole("button", { name: "Decline" }).click();
  await expect(
    no.getByText("You declined. You will not be listed on this proposal."),
  ).toBeVisible();
  await expect(no.getByRole("heading", { level: 1, name: "Reading in the app" })).toBeVisible();
  await expectTouchTarget(no.getByRole("main").getByRole("link", { name: "My submissions" }));
  await no.context().close();
});

test("a new invitee must give their own name to confirm by link: it is their account's, and the proposal's where its owner typed none", async ({
  page,
  request,
  browser,
}) => {
  await signIn(page, request, "e2e-names-owner@example.org");
  await setName(page, "Nadia Names Owner");
  await start(page, "Paper");
  await page.getByLabel("Title").fill("Names in their own words");
  await saveDraft(page);
  await invite(page, "e2e-nameless@example.org", 2, { name: "Typed By The Owner" });

  const invitee = await openInvitation(
    browser,
    await invitationLink(request, "e2e-nameless@example.org"),
  );
  // The server says this person has no name yet (nameNeeded): the field is required and empty.
  const name = invitee.getByLabel("Your name *", { exact: true });
  await expect(name).toHaveValue("");
  await expect(name).toHaveAttribute("aria-required", "true");
  await expect(
    invitee.getByText(
      "This proposal lists you as “Typed By The Owner”. Once you have confirmed, you can correct that on the proposal's page.",
    ),
  ).toBeVisible();
  await expect(invitee.getByText("Your own name, for your account.")).toBeVisible();
  await acceptAgreements(invitee);
  await invitee.getByRole("button", { name: "Confirm my participation" }).click();
  await expect(invitee.locator("#inv-name-error")).toHaveText("Enter your name to confirm.");
  await expect(name).toBeFocused();
  await expect(name).toHaveAttribute("aria-invalid", "true");
  await expectAccessible(invitee);
  await name.fill("Nora Ownwords");
  await expect(invitee.locator("#inv-name-error")).toHaveCount(0);

  // A name the server refuses (no letter or digit) is not a dead link: the form and the token
  // stay, and the field says what it needs.
  const confirm = invitee.getByRole("button", { name: "Confirm my participation" });
  await name.fill("—");
  await confirm.click();
  await expect(invitee.locator("#inv-name-error")).toHaveText(NAME_INVALID);
  await expect(name).toBeFocused();
  await expect(name).toHaveAttribute("aria-invalid", "true");
  await expect(name).toHaveAttribute("maxlength", "200");
  await expect(invitee.getByText("This invitation link has expired")).toHaveCount(0);
  await expectAccessible(invitee);
  // An invisible mark pasted along with the name is dropped before sending.
  await name.fill(`Nora Ownwords${LRM}`);
  await confirm.click();
  await expectAnswered(invitee, "Thank you: you are confirmed.");
  await invitee.context().close();

  // What a proposal shows of a person is its own entry for them (spec 05, §1.4), which began
  // as what its owner typed: it stands, confirmed, until the owner or that person changes it.
  // The name the invitee gave is their account's, and is not on the proposal.
  await page.reload();
  const row = page.locator(".people > li").filter({ hasText: "Typed By The Owner" });
  await expect(row.locator(".badge")).toHaveText("Confirmed");
  expect(await row.locator("strong").textContent()).toBe("Typed By The Owner");
  await expect(page.getByRole("main")).not.toContainText("Nora Ownwords");

  // Someone invited by their address alone has no name on the proposal, and the card says so.
  // Confirmed, it takes the name they confirmed under: nobody else typed one.
  await invite(page, "e2e-unnamed@example.org", 3);
  const unnamed = page.locator(".people > li").filter({ hasText: "e2e-unnamed@example.org" });
  await expect(unnamed.locator("strong")).toHaveText("No name yet");
  await answerByLink(browser, request, "e2e-unnamed@example.org", "confirm", {
    name: "Una Unnamed",
  });
  await page.reload();
  const named = page.locator(".people > li").filter({ hasText: "Una Unnamed" });
  await expect(named.locator(".badge")).toHaveText("Confirmed");
  await expect(named.locator("strong")).toHaveText("Una Unnamed");
  await expect(page.getByText("No name yet")).toHaveCount(0);
});

test("withdrawn work: a pending invitee can only decline by link, and a co-author can leave", async ({
  page,
  request,
  browser,
}) => {
  const title = "Withdrawn with company";
  await signIn(page, request, "e2e-withdraw-owner@example.org");
  await setName(page, "Wendy Withdraw Owner");
  await start(page, "Paper");
  const editor = page.url();
  await page.getByLabel("Title").fill(title);
  await page.getByLabel("Abstract (anonymized)").fill(words(260));
  await saveDraft(page);
  await invite(page, "e2e-withdraw-pending@example.org", 2, { name: "Pat Pending" });
  // Kept for later: once the work is withdrawn, the latest email is the withdrawal notice.
  const pendingLink = await invitationLink(request, "e2e-withdraw-pending@example.org");
  await invite(page, "e2e-withdraw-co@example.org", 3, { name: "Typed Coauthor" });
  await answerByLink(browser, request, "e2e-withdraw-co@example.org", "confirm", {
    name: "Carla Confirmed",
  });

  await page.reload();
  await acceptAgreements(page);
  await page.getByRole("button", { name: "Submit proposal" }).click();
  await expect(page.getByText("Submitted. A receipt is on its way")).toBeVisible();
  // The owner has typed a bio into a card and not saved it. Once the proposal is withdrawn no
  // card on it can be changed: the form goes, and so does what the browser kept of the text.
  await page.getByRole("button", { name: "Edit name, bio and link: Pat Pending" }).click();
  await page
    .getByRole("form", { name: "Name, affiliation, bio and link: Pat Pending" })
    .getByLabel("Bio (optional)")
    .fill("TYPED before the proposal was withdrawn.");
  await expect.poll(() => keptEntries(page)).toHaveLength(1);
  // More is typed, and is still waiting to be written when the proposal is withdrawn.
  await page
    .getByRole("form", { name: "Name, affiliation, bio and link: Pat Pending" })
    .getByLabel("Bio (optional)")
    .fill("TYPED before the proposal was withdrawn, and more.");
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Withdraw", exact: true }).click();
  await expect(page.locator(".badge.status-withdrawn")).toHaveText("Withdrawn");
  await expect(page.getByRole("button", { name: "Withdraw", exact: true })).toHaveCount(0);
  await expect(page.locator(".entry-form")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Edit name, bio and link/ })).toHaveCount(0);
  await expect.poll(() => keptEntries(page)).toEqual([]);
  // Longer than a write waits (400 ms): none comes after the right to change the card ended.
  await page.waitForTimeout(700);
  expect(await keptEntries(page)).toEqual([]);
  expect(await wholeStore(page)).not.toContain("TYPED before");

  // The pending invitee is told without the title; their link now offers only Decline.
  const notice = await latestMail(request, "e2e-withdraw-pending@example.org");
  expect(notice.subject).toContain("was withdrawn");
  expect(notice.text).not.toContain(title);
  const pending = await openInvitation(browser, pendingLink);
  await expect(
    pending.getByText("This proposal was withdrawn. You can still decline the invitation."),
  ).toBeVisible();
  await expect(pending.getByRole("button", { name: "Decline" })).toBeVisible();
  await expect(pending.getByRole("button", { name: "Confirm my participation" })).toHaveCount(0);
  await expect(pending.getByLabel(/^Your name/)).toHaveCount(0);
  await expect(pending.getByRole("checkbox")).toHaveCount(0);
  await expectAccessible(pending);
  // While the answer is on its way, Decline keeps focus and refuses repeat presses.
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const answers: string[] = [];
  await pending.route("**/api/invitations/answer", async (route) => {
    answers.push(route.request().url());
    await held;
    await route.continue();
  });
  const decline = pending.getByRole("button", { name: "Decline" });
  await decline.focus();
  await pending.keyboard.press("Enter");
  await expect(decline).toHaveAttribute("aria-disabled", "true");
  await expect(decline).toBeFocused();
  await pending.keyboard.press("Enter");
  release();
  await expectAnswered(pending, "You declined.");
  expect(answers).toHaveLength(1);
  await pending.context().close();

  // The confirmed co-author can still leave the withdrawn proposal from the app.
  const co = await newPhone(browser);
  await signIn(co, request, "e2e-withdraw-co@example.org");
  await co.goto(editor);
  await expect(co.getByRole("heading", { level: 1, name: title })).toBeVisible();
  await expect(co.locator(".badge.status-withdrawn")).toHaveText("Withdrawn");
  await expect(co.getByRole("button", { name: "Decline" })).toHaveCount(0);
  await expectAccessible(co);
  co.once("dialog", (dialog) => dialog.accept());
  await co.getByRole("button", { name: "Leave this proposal" }).click();
  await expect(co.getByText("You left this proposal. The owner has been told.")).toBeVisible();
  await co.context().close();
});

test("reordering around a declined panelist: Move down changes the order, which a reload keeps", async ({
  page,
  request,
  browser,
}) => {
  await signIn(page, request, "e2e-order-owner@example.org");
  await setName(page, "Oscar Order Owner");
  await start(page, "Panel");
  await page.getByLabel("Title").fill("Panel in a new order");
  // The owner's name in the rationale leaves a self-identification warning for the chairs.
  await page
    .getByLabel("Rationale for the panel (anonymized)")
    .fill(`${words(100)} as Oscar Order Owner argued`);
  await page.getByLabel("Abstract of each paper or talk (anonymized)").fill(words(450));
  await saveDraft(page);
  await invite(page, "e2e-order-a@example.org", 2, { name: "Ada Declines", role: "panelist" });
  await answerByLink(browser, request, "e2e-order-a@example.org", "decline");

  // The declined row keeps its slot on the server; the owner's list shows only live people.
  await page.reload();
  await expect(page.locator(".people > li")).toHaveCount(1);
  await invite(page, "e2e-order-b@example.org", 2, { name: "Bea Second", role: "panelist" });
  await invite(page, "e2e-order-c@example.org", 3, { name: "Cy Third", role: "panelist" });
  const order = page.locator(".people > li strong");
  await expect(order).toHaveText(["Oscar Order Owner", "Bea Second", "Cy Third"]);
  await page.getByRole("button", { name: "Move down: Bea Second" }).click();
  await expect(order).toHaveText(["Oscar Order Owner", "Cy Third", "Bea Second"]);
  await page.reload();
  await expect(order).toHaveText(["Oscar Order Owner", "Cy Third", "Bea Second"]);

  // Submitted with three people; one then declines, which leaves the panel short (see Manage).
  const thirdLink = await invitationLink(request, "e2e-order-c@example.org");
  await acceptAgreements(page);
  await page.getByRole("button", { name: "Submit proposal" }).click();
  await expect(page.getByText("Submitted. A receipt is on its way")).toBeVisible();
  await answerByLink(browser, request, "e2e-order-c@example.org", "decline", { link: thirdLink });
});

/**
 * What a proposal holds about each of its people (spec 05, §1.4): the name as it should
 * appear, an affiliation, a bio and a link, kept by its owner on the proposal's page and
 * corrected by a co-author for themself. (It was a test of a note about a co-author's long
 * profile bio: bios are the proposal's own now, and one that is too long is refused where it
 * is written. Its two sign-ins are this test's.)
 */
/**
 * The sessions of the two people of the next test, for the one after it: it needs the same two
 * people signed in, and signing them in again would be two more of the sign-in links the
 * server rations (as in "an unsaved bio survives a reload" below, which puts a session back).
 */
let bioSessions: Record<"owner" | "co", Awaited<ReturnType<BrowserContext["cookies"]>>> | null =
  null;

test("the owner keeps each person's name, bio and link on the proposal, and a co-author corrects their own", async ({
  page,
  request,
  browser,
}) => {
  // elo2027-open keeps ELO 2027's rule for bios: asked for, 300 words at most.
  await listenForAnnouncements(page);
  await signIn(page, request, "e2e-bio-owner@example.org");
  await setName(page, "Bianca Bio Owner");
  await start(page, "Paper");
  await page.getByLabel("Title").fill("Bios at length");
  await page.getByLabel("Abstract (anonymized)").fill(words(260));
  await saveDraft(page);
  const path = new URL(page.url()).pathname;
  const people = page.getByRole("region", { name: "People" });
  const card = (name: string) =>
    people.locator(".people > li").filter({ has: page.locator("strong", { hasText: name }) });
  const edit = (name: string) =>
    people.getByRole("button", { name: `Edit name, bio and link: ${name}` });
  const form = (name: string) =>
    page.getByRole("form", { name: `Name, affiliation, bio and link: ${name}` });
  const entryKeys = async () => (await unsavedKeys(page)).filter((k) => k.includes(":entry:"));
  /** Every save of an entry that leaves the page. */
  let saves = 0;
  page.on("request", (r) => {
    if (r.method() === "PUT" && r.url().endsWith("/entry")) saves += 1;
  });

  // One sentence says what the cards are, and who can change them.
  await expect(
    people.getByText(
      "This is what the program will print about each person: you keep it here, and someone who has confirmed can correct their own.",
    ),
  ).toBeVisible();
  // "Add a person" stays short: the bio and the link are added on the card afterwards.
  await addPerson(page);
  await expect(page.locator("#add-person label")).toHaveText([
    "Email",
    "Name (optional)",
    "Affiliation (optional)",
    "Role",
    "Language of the invitation email",
  ]);
  await invite(page, "e2e-bio-co@example.org", 2, { name: "Typed Bio Person" });
  await page.locator("#add-person").getByRole("button", { name: "Close" }).click();

  // The owner's card began as their profile: their name, and no bio yet. The page notes it,
  // and says where to add one.
  const own = card("Bianca Bio Owner");
  await expect(own.getByText("No bio yet.")).toBeVisible();
  await expect(
    page.getByText(
      "Some people have no bio yet. Add one under People, with “Edit name, bio and link” beside that person.",
    ),
  ).toBeVisible();

  // The form opens in the card, and its first field takes the focus.
  await expectTouchTarget(edit("Bianca Bio Owner"));
  await edit("Bianca Bio Owner").click();
  const mine = form("Bianca Bio Owner");
  const name = mine.getByLabel("Name, as it should appear in the program *");
  const bio = mine.getByLabel("Bio (optional)");
  const link = mine.getByLabel("Link to a portfolio or website (optional)");
  const save = mine.getByRole("button", { name: "Save" });
  await expect(name).toBeFocused();
  await expect(name).toHaveValue("Bianca Bio Owner");
  // With nothing to save the button is there, marked as unavailable, and says why.
  await expect(save).toHaveAttribute("aria-disabled", "true");
  await expect(mine.getByText("There are no changes to save.")).toBeVisible();
  await expectTouchTarget(save);

  // A bio over the conference's limit: the count says so while it is typed, and a save is
  // refused at the bio, which takes the focus and is described by what is wrong.
  await bio.fill(words(301));
  await expect(mine.locator(".word-count")).toHaveText("301 words: at most 300 allowed");
  await save.click();
  const refused = mine.locator(".field-error");
  await expect(refused).toHaveText("At most 300 words allowed (301 now).");
  await expect(bio).toBeFocused();
  await expect(bio).toHaveAttribute("aria-invalid", "true");
  expect((await bio.getAttribute("aria-describedby"))?.split(" ")).toContain(
    await refused.getAttribute("id"),
  );
  await bio.fill(`${words(150)}\n\n${words(150)}`);
  await expect(mine.locator(".word-count")).toHaveText("300 of at most 300 words");
  await expect(refused).toHaveCount(0);
  // A link that is no https address is refused at the link, before anything is sent.
  await link.fill("bianca.example/portfolio");
  await save.click();
  await expect(refused).toHaveText(
    "Enter one whole web address that starts with https://, such as https://example.org/portfolio, with no user name or password in it.",
  );
  await expect(link).toBeFocused();
  await expect(link).toHaveAttribute("aria-invalid", "true");
  expect((await link.getAttribute("aria-describedby"))?.split(" ")).toContain(
    await refused.getAttribute("id"),
  );
  await expectAccessibleInBothThemes(page);
  await expectFitsBothWidths(page);
  await link.fill("https://bianca.example/portfolio");
  await expect(refused).toHaveCount(0);
  // Enter in a one-line field saves nothing: the entry is saved by "Save" alone.
  await link.press("Enter");
  await name.press("Enter");
  await settled(page);
  expect(saves).toBe(0);
  await expect(mine).toBeVisible();

  await save.click();
  const saved = (who: string) => `Saved what the program will print about ${who}.`;
  await expect(people.getByText(saved("Bianca Bio Owner"))).toBeVisible();
  // The form gives its place back to the card, and the focus to the button it opened with.
  await expect(edit("Bianca Bio Owner")).toBeFocused();
  await expect(mine).toHaveCount(0);
  expect(saves).toBe(1);
  // A bio of 300 words is long for a card: its first lines are there, to the end of a word,
  // and one button shows all of it and less again. It says which (aria-expanded) about the
  // paragraph it controls, and keeps the focus. What is not shown is not on the page.
  const whole = `${words(150)} ${words(150)}`;
  const ownBio = own.locator(".entry-bio");
  await expect(ownBio).toHaveCSS("white-space", "pre-wrap");
  const first = ((await ownBio.textContent()) ?? "").trim();
  expect(first.endsWith("…")).toBe(true);
  expect(first.length).toBeLessThanOrEqual(101);
  expect(first.length).toBeGreaterThan(50);
  expect(words(150).startsWith(first.slice(0, -1))).toBe(true);
  expect(words(150)[first.length - 1]).toBe(" ");
  const more = own.getByRole("button", { name: "Show all: Bianca Bio Owner" });
  await expect(more).toHaveText("Show all");
  await expect(more).toHaveAttribute("aria-expanded", "false");
  expect(await more.getAttribute("aria-controls")).toBe(await ownBio.getAttribute("id"));
  await expectTouchTarget(more);
  await expect(own.getByRole("button", { name: /^Show / })).toHaveCount(1);
  await more.focus();
  await page.keyboard.press("Enter");
  await expect(ownBio).toHaveText(whole);
  const less = own.getByRole("button", { name: "Show less: Bianca Bio Owner" });
  await expect(less).toHaveAttribute("aria-expanded", "true");
  await expect(less).toBeFocused();
  await expectAccessible(page);
  await page.keyboard.press("Enter");
  await expect(ownBio).toHaveText(first);
  await expect(more).toBeFocused();
  await expect(more).toHaveAttribute("aria-expanded", "false");
  // A link is two lines at most, however long the address, and all of it is the link.
  await expect(own.locator(".entry-link a > span")).toHaveCSS("-webkit-line-clamp", "2");
  await expectTouchTarget(own.locator(".entry-link a"));
  // The length and who saved it share one quiet line.
  await expect(own.locator(".entry-facts")).toHaveText(
    /^300 of at most 300 words · Last saved by you on .+\.$/,
  );
  await expect(own.locator(".word-count")).toHaveText("300 of at most 300 words");
  await expect(own.getByRole("link", { name: "https://bianca.example/portfolio" })).toHaveAttribute(
    "href",
    "https://bianca.example/portfolio",
  );
  await expect(own.getByText(/^Last saved by you on /)).toBeVisible();
  // The save was said once, in a status line that was on the page before it.
  expect(
    (await announcements(page)).split("\n").filter((line) => line.startsWith("Saved what")),
  ).toEqual([saved("Bianca Bio Owner")]);

  // "Cancel" puts the saved entry back, and the focus on the button. Nothing is sent.
  await edit("Typed Bio Person").click();
  const theirs = form("Typed Bio Person");
  await theirs.getByLabel("Bio (optional)").fill("Typed, and then thought better of.");
  await theirs.getByRole("button", { name: "Cancel" }).click();
  await expect(edit("Typed Bio Person")).toBeFocused();
  await expect(card("Typed Bio Person").getByText("No bio yet.")).toBeVisible();
  expect(saves).toBe(1);

  // What is typed and not saved survives a reload: the form is back, open, with the text and
  // a notice. Only what was typed is kept in the browser, nothing of the saved entry.
  await edit("Typed Bio Person").click();
  await theirs.getByLabel("Bio (optional)").fill("Leo writes long bios. This one is short.");
  await expect.poll(entryKeys).toHaveLength(1);
  expect(await wholeStore(page)).not.toContain("Typed Bio Person");
  await page.reload();
  await expect(theirs.getByLabel("Bio (optional)")).toHaveValue(
    "Leo writes long bios. This one is short.",
  );
  await expect(
    card("Typed Bio Person").getByText(
      "What you typed here and did not save was restored from this device. Review it, then save.",
    ),
  ).toBeVisible();
  // The owner keeps everyone's entry: this bio and this link are for someone still invited.
  await theirs.getByLabel("Link to a portfolio or website (optional)").fill("https://leo.example/");
  await theirs.getByRole("button", { name: "Save" }).click();
  await expect(people.getByText(saved("Typed Bio Person"))).toBeVisible();
  await expect(edit("Typed Bio Person")).toBeFocused();
  await expect.poll(entryKeys).toEqual([]);
  // Everyone has a bio now: the note is gone.
  await expect(page.getByText(/^Some people have no bio yet\./)).toHaveCount(0);

  // A save is on its way and the owner goes on typing: what they typed since stays in the
  // form, which stays open, and is saved by the next press.
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(/\/entry$/, async (route) => {
    await held;
    await route.continue();
  });
  await edit("Bianca Bio Owner").click();
  const affiliation = mine.getByLabel("Affiliation (optional)");
  await affiliation.fill("Institute of Long Bios");
  await save.click();
  await affiliation.fill("Institute of Longer Bios");
  release();
  await expect(people.getByText(saved("Bianca Bio Owner"))).toBeVisible();
  await expect(affiliation).toHaveValue("Institute of Longer Bios");
  await page.unroute(/\/entry$/);
  await save.click();
  await expect(edit("Bianca Bio Owner")).toBeFocused();
  await expect(own.getByText(/^Institute of Longer Bios · /)).toBeVisible();

  // The co-author confirms by the emailed link, under a name of their own for their account.
  // The proposal goes on naming them as its owner typed.
  await answerByLink(browser, request, "e2e-bio-co@example.org", "confirm", {
    name: "Leo Longbio",
    invitedName: "Typed Bio Person",
  });
  await page.reload();
  await expect(card("Typed Bio Person").locator(".badge")).toHaveText("Confirmed");
  await expect(page.getByRole("main")).not.toContainText("Leo Longbio");
  const co = await newPhone(browser);
  await signIn(co, request, "e2e-bio-co@example.org");
  await co.goto(path);
  await expect(
    co.getByText(
      "Only the owner can edit this proposal. Under People, you can correct what it will print about you.",
    ),
  ).toBeVisible();
  await expect(
    co.getByText(
      "This is what the program will print about each person: the proposal's owner keeps it, and you can correct your own.",
    ),
  ).toBeVisible();
  const coCard = (who: string) =>
    co.locator(".people > li").filter({ has: co.locator("strong", { hasText: who }) });
  await expect(coCard("Typed Bio Person").locator(".entry-bio")).toHaveText(
    "Leo writes long bios. This one is short.",
  );
  // A bio that fits is shown whole, with nothing to press; the owner's long one is not.
  await expect(coCard("Typed Bio Person").getByRole("button", { name: /^Show / })).toHaveCount(0);
  await expect(
    coCard("Bianca Bio Owner").getByRole("button", { name: "Show all: Bianca Bio Owner" }),
  ).toHaveAttribute("aria-expanded", "false");
  await expect(
    coCard("Typed Bio Person").getByText(/^Last saved by Bianca Bio Owner on /),
  ).toBeVisible();
  await expect(co.getByRole("main")).not.toContainText("Leo Longbio");
  // They read everyone's entry, and have one form: their own.
  await expect(coCard("Bianca Bio Owner").locator(".entry-bio")).toBeVisible();
  const coEdit = co.getByRole("button", { name: /^Edit name, bio and link/ });
  await expect(coEdit).toHaveCount(1);
  await expect(coEdit).toHaveAccessibleName("Edit name, bio and link: Typed Bio Person");
  await coEdit.click();
  const coForm = co.getByRole("form", {
    name: "Name, affiliation, bio and link: Typed Bio Person",
  });
  const coName = coForm.getByLabel("Name, as it should appear in the program *");
  await expect(coName).toBeFocused();
  await coName.fill("Leo Longbio");
  // The owner changes the proposal meanwhile, so the co-author's save was made on an older
  // version of it. The page loads the proposal again by itself, and what they typed is still
  // in the form.
  await page.getByLabel("Title").fill("Bios at length, revised");
  await saveDraft(page);
  await coForm.getByRole("button", { name: "Save" }).click();
  await expect(
    co.getByText(
      "This proposal was changed elsewhere, and has been loaded again. What you typed is still in the form: check it, then save again.",
    ),
  ).toBeVisible();
  await expect(
    co.getByRole("heading", { level: 1, name: "Bios at length, revised" }),
  ).toBeVisible();
  await expect(coName).toHaveValue("Leo Longbio");
  await expect(co.getByRole("main")).toContainText("Typed Bio Person");
  await coForm.getByRole("button", { name: "Save" }).click();
  await expect(co.getByText(saved("Leo Longbio"))).toBeVisible();
  await expect(
    co.getByRole("button", { name: "Edit name, bio and link: Leo Longbio" }),
  ).toBeFocused();
  await expect(coCard("Leo Longbio").getByText(/^Last saved by you on /)).toBeVisible();
  await expect(co.getByRole("main")).not.toContainText("Typed Bio Person");
  await expectAccessibleInBothThemes(co);
  await expectFitsBothWidths(co);
  const coSession = await co.context().cookies();
  await co.context().close();

  // The owner reads the correction, and whose it was: the last save stands.
  await page.reload();
  await expect(card("Leo Longbio").locator(".badge")).toHaveText("Confirmed");
  await expect(card("Leo Longbio").getByText(/^Last saved by Leo Longbio on /)).toBeVisible();
  await expect(page.getByRole("main")).not.toContainText("Typed Bio Person");
  await expectAccessibleInBothThemes(page);
  await expectFitsBothWidths(page);
  // Nor at 320 pixels with the text at twice its size, in any of the three languages: a
  // role's name that is wider than the card does not push the page sideways.
  await expectFitsLargeText(page);

  // In Spanish and in Portuguese nothing of it is left in English.
  await page.goto(path.replace("/en/", "/es/"));
  const personas = page.getByRole("region", { name: "Personas" });
  await expect(
    personas.getByText(
      "Esto es lo que el programa imprimirá sobre cada persona: lo mantienes aquí, y quien haya confirmado puede corregir lo suyo.",
    ),
  ).toBeVisible();
  await expect(personas.getByText("300 palabras, de 300 como máximo")).toBeVisible();
  await expect(personas.getByText(/^Guardado por última vez por Leo Longbio el /)).toBeVisible();
  await expectFitsLargeText(page);
  await personas
    .getByRole("button", { name: "Editar nombre, biografía y enlace: Leo Longbio" })
    .click();
  const es = page.getByRole("form", {
    name: "Nombre, institución, biografía y enlace: Leo Longbio",
  });
  await expect(es.locator("label")).toHaveText([
    "Nombre, tal como debe aparecer en el programa *",
    "Institución (opcional)",
    "Biografía (opcional)",
    "Enlace a un portafolio o sitio web (opcional)",
  ]);
  await expect(es.locator("p.meta")).toHaveText([
    "Una sola biografía, en el idioma en que la escribas, de 300 palabras como máximo.",
    "Una sola dirección web que empiece por https://",
    "No hay cambios que guardar.",
  ]);
  await expect(es.getByRole("button")).toHaveText(["Guardar", "Cancelar"]);
  await expectAccessible(page);
  await es.getByRole("button", { name: "Cancelar" }).click();
  await page.goto(path.replace("/en/", "/pt/"));
  const pessoas = page.getByRole("region", { name: "Pessoas" });
  await expect(
    pessoas.getByText(
      "Isto é o que o programa vai imprimir sobre cada pessoa: é mantido aqui por si, e quem tiver confirmado pode corrigir o que é seu.",
    ),
  ).toBeVisible();
  await expect(pessoas.getByText("300 palavras, de 300 no máximo")).toBeVisible();
  await expect(pessoas.getByText(/^Guardado pela última vez por Leo Longbio em /)).toBeVisible();
  await expectFitsLargeText(page);
  await pessoas
    .getByRole("button", { name: "Editar nome, biografia e ligação: Leo Longbio" })
    .click();
  const pt = page.getByRole("form", {
    name: "Nome, instituição, biografia e ligação: Leo Longbio",
  });
  await expect(pt.locator("label")).toHaveText([
    "Nome, tal como deve aparecer no programa *",
    "Instituição (opcional)",
    "Biografia (opcional)",
    "Ligação para um portefólio ou sítio web (opcional)",
  ]);
  await expect(pt.getByRole("button")).toHaveText(["Guardar", "Cancelar"]);
  await pt.getByRole("button", { name: "Cancelar" }).click();

  // Sent in, with its entries: its chair reads them below (the last test of this file).
  await page.goto(path);
  await acceptAgreements(page);
  await page.getByRole("button", { name: "Submit proposal" }).click();
  await expect(page.getByText("Submitted. A receipt is on its way")).toBeVisible();
  // Submitted work is still its people's to keep: the form is still offered.
  await expect(edit("Leo Longbio")).toBeVisible();

  // A bio that is longer than the conference allows now (the chairs lowered the limit after
  // it was saved) says so on its own card, with the way to shorten it right under the note:
  // to whoever can correct that card (review of pull request 68, RC-github---amsucf-elochair-68-001: the settings
  // screen promised each person a note on their card, and a co-author's page had none). The
  // lower limit is told to these two pages only, in the page: the call's stored limit is the
  // other tests' too.
  // (A proposal's page is told its conference with the proposal: that answer is the one changed.)
  const ITS_CONFERENCE = "**/api/submissions/*/conference";
  const lowered = (p: Page) =>
    p.route(ITS_CONFERENCE, async (route) => {
      const response = await route.fetch();
      const body = (await response.json()) as { config: { rules: { bio?: object } } };
      body.config.rules.bio = { ...body.config.rules.bio, maxWords: 3 };
      await route.fulfill({ response, json: body });
    });
  const NOTE =
    /^This bio has \d+ words: \d+ more than the 3 the conference now allows\. Shorten it with “Edit name, bio and link”, here\.$/;
  // The owner's page: every card whose bio is over it, since the owner can correct each.
  await lowered(page);
  await page.reload();
  await expect(card("Bianca Bio Owner").getByText(NOTE)).toBeVisible();
  await expect(card("Leo Longbio").getByText(NOTE)).toHaveText(
    "This bio has 8 words: 5 more than the 3 the conference now allows. Shorten it with “Edit name, bio and link”, here.",
  );
  await expect(edit("Leo Longbio")).toHaveAttribute("aria-describedby", /bio-over$/);
  await expectAccessible(page);
  await expectNoHorizontalScroll(page);
  await page.unroute(ITS_CONFERENCE);
  // The co-author's page: on their own card, and on nobody else's (the owner's bio is over
  // the limit too, and is not theirs to correct).
  const leo = await newPhone(browser);
  await leo.context().addCookies(coSession);
  await lowered(leo);
  await leo.goto(path);
  const leosCard = leo
    .locator(".people > li")
    .filter({ has: leo.locator("strong", { hasText: "Leo Longbio" }) });
  await expect(leosCard.getByText(NOTE)).toBeVisible();
  await expect(leo.getByText(NOTE)).toHaveCount(1);
  await expectTouchTarget(
    leosCard.getByRole("button", { name: "Edit name, bio and link: Leo Longbio" }),
  );
  await expectAccessible(leo);
  await expectNoHorizontalScroll(leo);
  await leo.close();
  // The two of them stay signed in for the test below: sign-in links are rationed.
  bioSessions = { owner: await page.context().cookies(), co: coSession };
});

test("text typed into a person's card never replaces a newer save unasked, and goes when the card or the session goes", async ({
  page,
  request,
  browser,
}) => {
  // Two people on two phones, three people invited, and the page loaded many times.
  test.slow();
  await listenForAnnouncements(page);
  const co = await newPhone(browser);
  if (bioSessions) {
    // The two people of the test above, on the sessions they have.
    await page.context().addCookies(bioSessions.owner);
    await co.context().addCookies(bioSessions.co);
  } else {
    // Run by itself (or tried again): they sign in.
    await signIn(page, request, "e2e-bio-owner@example.org");
    await setName(page, "Bianca Bio Owner");
    await signIn(co, request, "e2e-bio-co@example.org");
    await setName(co, "Leo Longbio");
  }
  await start(page, "Paper");
  await page.getByLabel("Title").fill("Typed and not saved");
  await saveDraft(page);
  const path = new URL(page.url()).pathname;
  await invite(page, "e2e-bio-co@example.org", 2, { name: "Leo As Typed" });
  await invite(page, "e2e-bio-gone@example.org", 3, { name: "Gone Soon" });
  await invite(page, "e2e-bio-no@example.org", 4, { name: "Declines Later" });
  const people = page.getByRole("region", { name: "People" });
  const card = (name: string) =>
    people.locator(".people > li").filter({ has: page.locator("strong", { hasText: name }) });
  const edit = (name: string) =>
    people.getByRole("button", { name: `Edit name, bio and link: ${name}` });
  const form = (on: Page, name: string) =>
    on.getByRole("form", { name: `Name, affiliation, bio and link: ${name}` });
  const saved = (who: string) => `Saved what the program will print about ${who}.`;
  const NEWER =
    "These details were saved again after you typed what is in the form below. What you typed has replaced nothing. Choose one:";

  // Leo confirms in the app. The proposal goes on naming him as its owner typed.
  await co.goto(path);
  await acceptAgreements(co);
  await co.getByRole("button", { name: "Confirm my participation" }).click();
  await expect(co.getByText("You are confirmed. The owner has been told.")).toBeVisible();
  // His card became his to change there and then, with no page load in between. What he types
  // into it at once is kept like any other text: it is in the browser a moment later, and a
  // page load brings it back, typed on the entry as it was saved.
  await co.getByRole("button", { name: "Edit name, bio and link: Leo As Typed" }).click();
  const coBio = form(co, "Leo As Typed").getByLabel("Bio (optional)");
  await coBio.fill("LEO typed right after confirming.");
  await expect.poll(() => keptEntries(co)).toHaveLength(1);
  const [atOnce] = await keptEntries(co);
  expect(atOnce?.values).toEqual({ bio: "LEO typed right after confirming." });
  await co.reload();
  await expect(coBio).toHaveValue("LEO typed right after confirming.");
  await expect(
    co.getByText(
      "What you typed here and did not save was restored from this device. Review it, then save.",
    ),
  ).toBeVisible();
  await expect(co.locator(".entry-newer")).toHaveCount(0);
  expect(await keptEntries(co)).toEqual([atOnce]);
  // The rule for a newer save holds for it as for any kept text. The owner saves a bio for
  // him meanwhile: one unbroken word, longer than a card shows of a bio.
  const WORD = "pneumonoultramicroscopicsilicovolcanoconiosis".repeat(4);
  await page.reload();
  await expect(card("Leo As Typed").locator(".badge")).toHaveText("Confirmed");
  await edit("Leo As Typed").click();
  await form(page, "Leo As Typed").getByLabel("Bio (optional)").fill(WORD);
  await form(page, "Leo As Typed").getByRole("button", { name: "Save" }).click();
  await expect(people.getByText(saved("Leo As Typed"))).toBeVisible();
  await co.reload();
  const coAsks = co.locator(".entry-newer");
  await expect(coAsks).toContainText(NEWER);
  await expect(coBio).toHaveValue("LEO typed right after confirming.");
  expect(await keptEntries(co)).toEqual([atOnce]);
  // A word that long is cut where the card's first lines end, since it has to be cut
  // somewhere, and it wraps: it widens neither the notice nor the card.
  await expect(coAsks.locator(".entry-bio")).toHaveText(`${WORD.slice(0, 100)}…`);
  await expectFitsBothWidths(co);
  await coAsks.getByRole("button", { name: "Use what is saved" }).click();
  await expect.poll(() => keptEntries(co)).toEqual([]);
  await expect(co.locator(".people .entry-bio").last()).toHaveText(`${WORD.slice(0, 100)}…`);
  await expectFitsBothWidths(co);
  await expectFitsLargeText(co);
  await co.getByRole("button", { name: "Show all: Leo As Typed" }).click();
  await expect(co.locator(".people .entry-bio").last()).toHaveText(WORD);
  await expectFitsBothWidths(co);
  await expectFitsBothWidths(page);
  await page.reload();

  /** Every save of an entry that leaves the owner's page, and what it was answered. */
  const answers: number[] = [];
  page.on("response", (r) => {
    if (r.request().method() === "PUT" && r.url().endsWith("/entry")) answers.push(r.status());
  });
  await expect(card("Leo As Typed").locator(".badge")).toHaveText("Confirmed");

  // RC-63-002, the reviewer's sequence. The owner types a bio for Leo, and does not save it.
  await edit("Leo As Typed").click();
  const leo = form(page, "Leo As Typed");
  const leoBio = leo.getByLabel("Bio (optional)");
  const leoSave = leo.getByRole("button", { name: "Save" });
  await leoBio.fill("TYPED by the owner, and not saved.");
  await expect.poll(() => keptEntries(page)).toHaveLength(1);
  const [typed] = await keptEntries(page);
  expect(typed?.values).toEqual({ bio: "TYPED by the owner, and not saved." });
  // Somewhere else, Leo saves a newer bio of his own.
  await co.reload();
  await co.getByRole("button", { name: "Edit name, bio and link: Leo As Typed" }).click();
  await form(co, "Leo As Typed").getByLabel("Bio (optional)").fill("NEWER, saved by Leo himself.");
  await form(co, "Leo As Typed").getByRole("button", { name: "Save" }).click();
  await expect(co.getByText(saved("Leo As Typed"))).toBeVisible();
  // The owner's page is loaded, and loaded again, and again. Every time the card says the
  // entry was saved since, shows what is saved now beside what was typed, and offers the two
  // choices. "Save" is there, marked as unavailable, and says why; pressed all the same, by
  // touch and by the keyboard, it sends nothing. And what the browser keeps of the text still
  // says which entry it was typed on.
  const asks = card("Leo As Typed").locator(".entry-newer");
  for (const load of [1, 2, 3]) {
    await page.reload();
    await expect(asks, `load ${load}`).toContainText(NEWER);
    await expect(asks.getByText("Saved now:")).toBeVisible();
    await expect(asks.locator(".entry-bio")).toHaveText("NEWER, saved by Leo himself.");
    await expect(asks.getByText(/^Last saved by Leo As Typed on /)).toBeVisible();
    await expect(asks.getByRole("button")).toHaveText(["Use what is saved", "Keep what I typed"]);
    await expect(leoBio, `load ${load}`).toHaveValue("TYPED by the owner, and not saved.");
    await expect(leoSave, `load ${load}`).toHaveAttribute("aria-disabled", "true");
    await expect(leoSave).toHaveAccessibleDescription(
      "Choose above first: use what is saved, or keep what you typed.",
    );
    await leoSave.click({ force: true });
    await leoSave.focus();
    await page.keyboard.press("Enter");
    await settled(page);
    expect(answers, `load ${load}`).toEqual([]);
    expect(await keptEntries(page), `load ${load}`).toEqual([typed]);
  }
  // It is said aloud when it arrives, and takes no focus: nothing was pressed.
  await expect.poll(() => announcements(page)).toContain(NEWER);
  for (const choice of await asks.getByRole("button").all()) await expectTouchTarget(choice);
  await expectAccessibleInBothThemes(page);
  await expectFitsBothWidths(page);
  // Leo's bio is as he saved it: on his phone, and for the owner.
  await co.reload();
  await expect(co.locator(".people .entry-bio").last()).toHaveText("NEWER, saved by Leo himself.");

  // "Use what is saved": what was typed is dropped, here and in what the browser keeps.
  await asks.getByRole("button", { name: "Use what is saved" }).click();
  await expect(leo).toHaveCount(0);
  await expect(edit("Leo As Typed")).toBeFocused();
  await expect(people.getByText("What is saved stays. What you had typed is gone.")).toBeVisible();
  await expect(card("Leo As Typed").locator(".entry-bio")).toHaveText(
    "NEWER, saved by Leo himself.",
  );
  await expect.poll(() => keptEntries(page)).toEqual([]);
  expect(await wholeStore(page)).not.toContain("TYPED by the owner");
  await page.reload();
  await expect(card("Leo As Typed").locator(".entry-bio")).toHaveText(
    "NEWER, saved by Leo himself.",
  );
  await expect(leo).toHaveCount(0);
  expect(answers).toEqual([]);

  // Two tabs of one person. The owner types in this tab; a second tab of theirs opens on the
  // same text, changes it and saves it.
  await edit("Leo As Typed").click();
  await leoBio.fill("TYPED in the first tab.");
  await expect.poll(() => keptEntries(page)).toHaveLength(1);
  const [inFirstTab] = await keptEntries(page);
  const second = await page.context().newPage();
  await second.goto(path);
  const secondBio = form(second, "Leo As Typed").getByLabel("Bio (optional)");
  await expect(secondBio).toHaveValue("TYPED in the first tab.");
  await secondBio.fill("SAVED from the second tab.");
  await form(second, "Leo As Typed").getByRole("button", { name: "Save" }).click();
  await expect(second.getByText(saved("Leo As Typed"))).toBeVisible();
  await second.close();
  // The first tab still holds its text, typed on the older entry. Its save is refused: the
  // page says the proposal changed, and once it has loaded it the card asks, as above.
  await leoSave.click();
  await expect(page.getByText(/^This proposal was changed elsewhere/)).toBeVisible();
  expect(answers).toEqual([409]);
  await page.getByRole("button", { name: "Load the latest version" }).click();
  await expect(asks).toContainText(NEWER);
  await expect(asks.locator(".entry-bio")).toHaveText("SAVED from the second tab.");
  await expect(asks.getByText(/^Last saved by you on /)).toBeVisible();
  await expect(leoBio).toHaveValue("TYPED in the first tab.");
  await expect(leoSave).toHaveAttribute("aria-disabled", "true");
  await leoSave.click({ force: true });
  await settled(page);
  expect(answers).toEqual([409]);
  // What it keeps names the entry the text was typed on (the second tab's save had emptied
  // the store: it is written again as it was), and the page asks again when loaded.
  const text = async () =>
    (await keptEntries(page)).map(({ version, values }) => ({ version, values }));
  const typedInFirstTab = { version: inFirstTab?.version, values: inFirstTab?.values };
  await expect.poll(text).toEqual([typedInFirstTab]);
  await page.reload();
  await expect(asks).toContainText(NEWER);
  await expect(leoBio).toHaveValue("TYPED in the first tab.");
  await expect(leoSave).toHaveAttribute("aria-disabled", "true");
  expect(await text()).toEqual([typedInFirstTab]);

  // "Keep what I typed": only now can "Save" send it. The focus goes to "Save".
  await asks.getByRole("button", { name: "Keep what I typed" }).click();
  await expect(asks).toHaveCount(0);
  await expect(leoSave).toBeFocused();
  await expect(leoSave).not.toHaveAttribute("aria-disabled", "true");
  await expect(
    people.getByText(
      "What you typed is in the form and is not saved yet. Press Save to replace what is saved with it.",
    ),
  ).toBeVisible();
  await expect(leoBio).toHaveValue("TYPED in the first tab.");
  expect(answers).toEqual([409]);
  // The choice is kept with the text: loaded again, the page does not ask again.
  await expect
    .poll(async () => (await keptEntries(page))[0]?.version)
    .not.toBe(inFirstTab?.version);
  await page.reload();
  await expect(leoBio).toHaveValue("TYPED in the first tab.");
  await expect(asks).toHaveCount(0);
  await leoSave.click();
  await expect(people.getByText(saved("Leo As Typed"))).toBeVisible();
  expect(answers).toEqual([409, 200]);
  await expect(card("Leo As Typed").locator(".entry-bio")).toHaveText("TYPED in the first tab.");
  await expect(card("Leo As Typed").getByText(/^Last saved by you on /)).toBeVisible();
  await expect.poll(() => keptEntries(page)).toEqual([]);

  // RC-63-003. Kept text goes when its card goes. Someone is removed while what was typed
  // about them is kept, and more of it is still waiting to be written.
  await edit("Gone Soon").click();
  const gone = form(page, "Gone Soon").getByLabel("Bio (optional)");
  await gone.fill("ABOUT someone who is removed.");
  await expect.poll(() => keptEntries(page)).toHaveLength(1);
  await gone.fill("ABOUT someone who is removed, and more that is not written yet.");
  await people.getByRole("button", { name: "Remove: Gone Soon" }).click();
  await expect(people.getByText("You removed Gone Soon from this proposal.")).toBeFocused();
  await expect(people.locator(".people > li")).toHaveCount(3);
  // Longer than a write waits (400 ms): none comes after the card has gone.
  await page.waitForTimeout(700);
  expect(await keptEntries(page)).toEqual([]);
  expect(await wholeStore(page)).not.toContain("ABOUT someone");
  await page.reload();
  await expect(people.locator(".people > li")).toHaveCount(3);
  expect(await wholeStore(page)).not.toContain("ABOUT someone");

  // Someone declines while what was typed about them is kept: the page finds out when it
  // is loaded, and ends it.
  await edit("Declines Later").click();
  await form(page, "Declines Later")
    .getByLabel("Bio (optional)")
    .fill("ABOUT someone who says no.");
  await expect.poll(() => keptEntries(page)).toHaveLength(1);
  await answerByLink(browser, request, "e2e-bio-no@example.org", "decline");
  await page.reload();
  await expect(people.locator(".people > li")).toHaveCount(2);
  await expect.poll(() => keptEntries(page)).toEqual([]);
  expect(await wholeStore(page)).not.toContain("ABOUT someone");

  // The proposal is deleted with text typed into one of its cards: that goes with it.
  await start(page, "Paper");
  const scratch = page.getByRole("region", { name: "People" });
  await scratch.getByRole("button", { name: "Edit name, bio and link: Bianca Bio Owner" }).click();
  await form(page, "Bianca Bio Owner")
    .getByLabel("Bio (optional)")
    .fill("ABOUT a draft that goes.");
  await expect.poll(() => keptEntries(page)).toHaveLength(1);
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Delete draft" }).click();
  await expect(page).toHaveURL(/\/en\/my$/);
  await page.waitForTimeout(700);
  expect(await keptEntries(page)).toEqual([]);
  expect(await wholeStore(page)).not.toContain("ABOUT a draft");

  // A sign-out, and whoever uses this browser next. The owner types about Leo and about
  // themself, saves neither, and signs out: nothing of it is left in the browser.
  await page.goto(path);
  await edit("Leo As Typed").click();
  await leoBio.fill("OWNER typed about Leo, unsaved.");
  await edit("Bianca Bio Owner").click();
  await form(page, "Bianca Bio Owner")
    .getByLabel("Bio (optional)")
    .fill("OWNER typed about herself.");
  await expect.poll(() => keptEntries(page)).toHaveLength(2);
  await page.goto("/en/me");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/en\/$/);
  expect(await keptEntries(page)).toEqual([]);
  expect(await wholeStore(page)).not.toContain("OWNER typed");
  // Signed out, the proposal's address has the sign-in form on it, and nothing else.
  await page.goto(path);
  await expect(page.getByLabel("Email address")).toBeVisible();
  await expect(page.locator("body")).not.toContainText("OWNER typed");
  await expect(page.locator("body")).not.toContainText("Leo As Typed");
  // Leo is the next to use this browser, on the session he has. His page of the proposal
  // shows what is saved, with no form open and no word of what the owner typed; and the
  // browser's store holds none either.
  await page.context().addCookies(await co.context().cookies());
  await page.goto(path);
  await expect(
    page.getByText(
      "Only the owner can edit this proposal. Under People, you can correct what it will print about you.",
    ),
  ).toBeVisible();
  await expect(page.locator(".people > li")).toHaveCount(2);
  await expect(page.locator(".entry-form")).toHaveCount(0);
  await expect(page.locator(".entry-newer")).toHaveCount(0);
  await expect(page.locator("body")).not.toContainText("OWNER typed");
  await expect(page.locator(".people .entry-bio").last()).toHaveText("TYPED in the first tab.");
  expect(await keptEntries(page)).toEqual([]);
  expect(await wholeStore(page)).not.toContain("OWNER typed");
  // What he types is kept for him, and is his own card's.
  await page.getByRole("button", { name: "Edit name, bio and link: Leo As Typed" }).click();
  await form(page, "Leo As Typed").getByLabel("Bio (optional)").fill("LEO types about himself.");
  await expect.poll(() => keptEntries(page)).toHaveLength(1);
  expect((await keptEntries(page))[0]?.values).toEqual({ bio: "LEO types about himself." });
  await co.context().close();
});

test("unsaved text in a proposal survives a reload or a lost tab, until it is saved or discarded", async ({
  page,
  request,
  browser,
}) => {
  await listenForAnnouncements(page);
  await signIn(page, request, "e2e-unsaved@example.org");
  await setName(page, "Uma Unsaved");
  // The header offers "My submissions" once there is one, and no longer when it is deleted.
  const mine = page.locator(".site-header").getByRole("link", { name: "My submissions" });
  await expect(mine).toHaveCount(0);
  await start(page, "Paper");
  await expect(mine).toBeVisible();
  const editor = page.url();
  const title = page.getByLabel("Title");
  const abstract = page.getByLabel("Abstract (anonymized)");
  const restored = page.getByText(RESTORED);
  await title.fill("Reading in the dark");
  await saveDraft(page);
  expect(await unsavedKeys(page)).toEqual([]);

  // Typed, not saved, and the page goes away at once: the text is written on the way out.
  await title.fill("Reading in the dark, again");
  await abstract.fill(words(40));
  await page.reload();
  await expect(title).toHaveValue("Reading in the dark, again");
  await expect(abstract).toHaveValue(words(40));
  await expect(restored).toBeVisible();
  await expect(page.getByText("You have unsaved changes.")).toBeVisible();
  // The notice is announced, and focus is not taken from wherever the person is.
  await expect.poll(() => announcements(page)).toContain(RESTORED);
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
  const discard = page.getByRole("button", { name: "Discard unsaved changes" });
  await expectTouchTarget(discard);
  await expectAccessibleInBothThemes(page);

  // Discarding goes back to the saved text; the status line says so and takes focus.
  await discard.click();
  await expect(title).toHaveValue("Reading in the dark");
  await expect(abstract).toHaveValue("");
  await expect(page.getByText("Unsaved changes discarded.")).toBeFocused();
  await expect(restored).toHaveCount(0);
  await page.reload();
  await expect(title).toHaveValue("Reading in the dark");
  await expect(restored).toHaveCount(0);

  // A tab that dies says no goodbye: after a pause in typing, the text is already kept. The
  // proposal opened again (here in a second tab, the first one untouched) has it.
  await title.fill("Reading in the dark, once more");
  await expect.poll(() => unsavedKeys(page)).toHaveLength(1);
  const again = await page.context().newPage();
  await again.goto(editor);
  await expect(again.getByLabel("Title")).toHaveValue("Reading in the dark, once more");
  await expect(again.getByText(RESTORED)).toBeVisible();
  await again.close();

  // Saving removes what was kept: a reload shows the saved text, and no notice.
  await saveDraft(page);
  await expect.poll(() => unsavedKeys(page)).toEqual([]);
  await page.reload();
  await expect(title).toHaveValue("Reading in the dark, once more");
  await expect(restored).toHaveCount(0);

  // Unsaved changes from before the proposal changed elsewhere (an invitee answered): they come
  // back with the same choice as after a stale save, announced as an alert, without taking focus.
  await invite(page, "e2e-unsaved-invitee@example.org", 2);
  await title.fill("Reading in the dark, revised");
  await expect.poll(() => unsavedKeys(page)).toHaveLength(1);
  await answerByLink(browser, request, "e2e-unsaved-invitee@example.org", "decline");
  await page.reload();
  const stale = page.getByRole("alert").filter({ hasText: "This proposal was changed elsewhere" });
  await expect(stale).toContainText("Your unsaved changes were restored from this device.");
  await expect(stale).toContainText("Your unsaved changes are still in the form.");
  await expect(title).toHaveValue("Reading in the dark, revised");
  await expect(restored).toHaveCount(0);
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
  // Until the owner has chosen, another reload asks again.
  await page.reload();
  await expect(stale).toBeVisible();
  await expectAccessibleInBothThemes(page);
  await page.getByRole("button", { name: "Load the latest version and keep my changes" }).click();
  await expect(page.getByText("Loaded the latest version and kept your changes.")).toBeVisible();
  await expect(title).toHaveValue("Reading in the dark, revised");
  // The latest version came with it: the invitee who declined is off the list.
  await expect(page.locator(".people > li")).toHaveCount(1);
  await saveDraft(page);
  await page.reload();
  await expect(title).toHaveValue("Reading in the dark, revised");
  await expect(stale).toHaveCount(0);
  await expect(restored).toHaveCount(0);

  // Deleting the draft removes what was unsaved for it.
  await title.fill("Reading in the dark, never saved");
  await expect.poll(() => unsavedKeys(page)).toHaveLength(1);
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Delete draft" }).click();
  await expect(page).toHaveURL(/\/en\/my$/);
  expect(await unsavedKeys(page)).toEqual([]);
  await expect(mine).toHaveCount(0);

  // Signing out straight after typing: the form on screen does not write its text back.
  await page.locator(".site-header").getByRole("link", { name: "Your account" }).click();
  await page.getByLabel("Bio in English").fill("Uma reads in the dark.");
  // The header forgets who was signed in when they sign out, not when the server next
  // answers it: here its question after the sign-out waits, and then fails.
  const header = page.locator(".site-header");
  await expect(
    header.getByRole("link", { name: "Your account: Uma Unsaved", exact: true }),
  ).toBeVisible();
  let fail: () => void = () => {};
  const failing = new Promise<void>((resolve) => {
    fail = resolve;
  });
  let failed = 0;
  await page.route("**/api/me/menu", async (route) => {
    await failing;
    await route.fulfill({ status: 500, json: { error: "made_up" } });
    failed += 1;
  });
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/en\/$/);
  await expect(header.getByText("Uma Unsaved")).toHaveCount(0);
  await expect(header.getByRole("link", { name: "Your account" })).toHaveCount(0);
  await expect(header.getByRole("link", { name: "My submissions" })).toHaveCount(0);
  // Give a late write time to happen before checking that none did.
  await page.waitForTimeout(600);
  expect(await unsavedKeys(page)).toEqual([]);
  // The answer that fails brings nobody back: the header shows neither her nor "Sign in",
  // which it has not been told. The next page asks again, and is told that nobody is.
  fail();
  await expect.poll(() => failed).toBeGreaterThan(0);
  await page.waitForTimeout(300);
  await expect(header.getByText("Uma Unsaved")).toHaveCount(0);
  await expect(header.getByRole("link", { name: "Sign in" })).toHaveCount(0);
  await page.unroute("**/api/me/menu");
  await page.goto("/en/my");
  await expect(header.getByRole("link", { name: "Sign in" })).toBeVisible();
});

/**
 * The profile as a new account has it, but for the name: nothing else saved. A second attempt
 * of a test (CI tries twice) then starts where the first did, whatever the first one saved
 * before it failed, and fails or passes for the same reasons. Straight to the server from this
 * session, as saveBioElsewhere does.
 */
async function emptyProfile(page: Page) {
  const status = await page.evaluate(async () => {
    const { person } = await (await fetch("/api/me", { credentials: "same-origin" })).json();
    const saved = await fetch("/api/me/profile", {
      method: "PUT",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        displayName: person.displayName,
        affiliation: null,
        country: null,
        languages: [],
        pronouns: null,
        orcid: null,
        bios: {},
      }),
    });
    return saved.status;
  });
  expect(status).toBe(200);
}

/**
 * "Your profile" takes a country and languages by name, and "Save profile" is there to press
 * only when something changed (spec 02, §1.6). It runs on a session a test already has, on
 * "Your account": a sign-in of its own would be one more of the sign-in links the server
 * rations. It needs listenForAnnouncements, and leaves a country and six languages saved and
 * nothing unsaved.
 */
async function profileByName(page: Page) {
  const NOTHING = "There are no changes to save.";
  const UNSAVED = "You have unsaved changes.";
  const sent: { country: string | null; languages: string[] }[] = [];
  const listen = (r: Request) => {
    if (r.method() === "PUT" && new URL(r.url()).pathname === "/api/me/profile") {
      sent.push(r.postDataJSON());
    }
  };
  page.on("request", listen);
  await page.goto("/en/me");
  const save = page.getByRole("button", { name: "Save profile" });
  const state = page.locator("#profile-save-state");
  const saved = page.getByText("Profile saved.");
  const summary = page.locator(".error-summary");
  const country = page.getByLabel("Country");
  const add = page.getByLabel("Languages you work in");
  const addButton = page.getByRole("button", { name: "Add language", exact: true });
  const chosen = page.getByRole("list", { name: "Languages you have chosen" });
  const pronouns = page.getByLabel("Pronouns (optional)");
  // What a browser does when a suggestion is picked: the whole name at once, in an event that
  // names no kind of typing (Chrome), which no test can do through the browser's own list.
  const pick = (field: Locator, name: string) =>
    field.evaluate((el, value) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(el, value);
      el.dispatchEvent(new Event("input", { bubbles: true }));
    }, name);
  /**
   * The languages the page offers, with those already chosen from the list: every language of
   * the list, and no two that read the same. In this browser's own names, which are not the
   * unit tests' (it has none for some fifty of them).
   */
  const expectEveryLanguageOnce = async (offered: number) => {
    const suggested = await page
      .locator("#language-names option")
      .evaluateAll((all) => all.map((option) => (option as HTMLOptionElement).value));
    expect(suggested).toHaveLength(offered);
    const names = [...suggested, ...(await page.locator("ul.chosen span").allTextContents())];
    const read = names.map((name) => name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase());
    expect(new Set(read).size).toBe(names.length);
    return suggested;
  };

  // On arrival there is nothing to save. The button is in its place and says that it does
  // nothing; the line under it says why, to the eye and, as the button's description, to a
  // screen reader. Pressing it sends nothing, and neither does Enter in a field.
  await expect(save).toBeVisible();
  await expect(save).toBeDisabled();
  await expect(state).toHaveText(NOTHING);
  await expect(save).toHaveAccessibleDescription(NOTHING);
  await expectTouchTarget(save);
  await pronouns.press("Enter");
  await save.click({ force: true });

  // A change enables it; taking the change back disables it again. A space is no change: the
  // save would trim it away.
  await pronouns.fill("she");
  await expect(save).toBeEnabled();
  await expect(state).toHaveText(UNSAVED);
  await pronouns.fill(" ");
  await expect(save).toBeDisabled();
  await pronouns.fill("");
  await expect(state).toHaveText(NOTHING);

  // The country is a text field with the browser's own suggestions: every country's name, in
  // the language of the page, Kosovo's among them. Browsers may still fill it.
  await expect(country).toHaveAttribute("list", "country-names");
  await expect(country).toHaveAttribute("autocomplete", "country-name");
  await expect(page.locator("#country-names option")).toHaveCount(250);
  await expect(page.locator('#country-names option[value="Colombia"]')).toHaveCount(1);
  await expect(page.locator('#country-names option[value="Kosovo"]')).toHaveCount(1);
  // So are the languages: all 186 of the list, each under a name of its own. Where the browser
  // has no name for one, or one name for two, the code is beside the name.
  const suggested = await expectEveryLanguageOnce(186);
  expect(suggested).toContain("Spanish");
  expect(suggested).toContain("Twi (tw)");
  expect(suggested.some((name) => /^Akan( \(ak\))?$/.test(name))).toBe(true);
  expect(suggested.some((name) => /^Tibetan( \(bo\))?$/.test(name))).toBe(true);
  expect(suggested.some((name) => /^Nahuatl( \(nah\))?$/.test(name))).toBe(true);

  // Text that is no country's name is not sent: the page says what to do, in the summary that
  // takes the focus and under the field, and the summary's link leads to the field.
  const choose = "Choose a country from the list, or leave the field empty.";
  await country.fill("Atlantis");
  await expect(save).toBeEnabled();
  await save.click();
  await expect(summary).toBeFocused();
  await summary.getByRole("link", { name: choose }).click();
  await expect(country).toBeFocused();
  await expect(country).toHaveValue("Atlantis");
  await expect(country).toHaveAccessibleDescription(
    `Start typing, then choose your country from the list. ${choose}`,
  );
  expect(sent).toEqual([]);

  // From here by keyboard alone. A name typed to its end counts as one picked, capitals or
  // not, and the field shows the country's name once it is left.
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.type("colombia");
  await page.keyboard.press("Tab");
  await expect(country).toHaveValue("Colombia");
  // The next field takes languages, one at a time. What is typed waits in the field, in sight:
  // typing adds nothing by itself. Enter adds it to the list under the field, saves nothing,
  // and the field is empty for the next one.
  await expect(add).toBeFocused();
  await page.keyboard.type("Spanish");
  await expect(add).toHaveValue("Spanish");
  await expect(chosen).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(add).toHaveValue("");
  await expect(chosen.locator("span")).toHaveText(["Spanish"]);
  await expect.poll(() => announcements(page)).toContain("Spanish is in your list.");
  expect(sent).toEqual([]);
  // A name that is complete is not left waiting when the field is left: it is added. The Add
  // button is next, named for what it does.
  await page.keyboard.type("Malay");
  await page.keyboard.press("Tab");
  await expect(addButton).toBeFocused();
  await expectTouchTarget(addButton);
  await expect(chosen.locator("span")).toHaveText(["Spanish", "Malay"]);
  // Picked from the suggestions, a name is added at once. What is chosen is no longer suggested.
  await pick(add, "Norwegian");
  await expect(chosen.locator("span")).toHaveText(["Spanish", "Malay", "Norwegian"]);
  await expect(page.locator('#language-names option[value="Norwegian"]')).toHaveCount(0);
  await expect(page.locator('#language-names option[value="Portuguese"]')).toHaveCount(1);
  // A code is a way in as well, with Enter or Add and never by typing alone: a code of the
  // list is its language, and a language that is in no list is entered by its code, and shown
  // by it. Akan and Twi, which the browser calls by one name, are two languages here.
  await add.fill("nah");
  await expect(add).toHaveValue("nah");
  await addButton.click();
  await expect(add).toBeFocused();
  await expect(chosen.locator("span").nth(3)).toHaveText(/^Nahuatl( \(nah\))?$/);
  await add.fill("quc");
  await expect(chosen.locator("span")).toHaveCount(4);
  // The next language is typed straight after the press on Add. It waits for Enter like any
  // typed text, however late this browser runs its timers (here: all of them, by 300ms, as on
  // a busy phone): nothing the press set going may take it for text that was left waiting,
  // add it unasked, and leave Enter an empty field to save the form from.
  await page.evaluate(() => {
    const real = window.setTimeout;
    const late = (run: TimerHandler, ms = 0, ...more: unknown[]) => real(run, ms + 300, ...more);
    Object.assign(window, { setTimeout: late, realSetTimeout: real });
  });
  await addButton.click();
  await add.fill("Twi");
  await page.waitForTimeout(600);
  await expect(add).toHaveValue("Twi");
  await expect(chosen.locator("span")).toHaveCount(5);
  await page.evaluate(() => {
    const { realSetTimeout } = window as unknown as { realSetTimeout: typeof window.setTimeout };
    Object.assign(window, { setTimeout: realSetTimeout });
  });
  await page.keyboard.press("Enter");
  await expect(chosen.locator("span")).toHaveText([
    "Spanish",
    "Malay",
    "Norwegian",
    /^Nahuatl( \(nah\))?$/,
    "quc",
    "Twi (tw)",
  ]);
  // Each language has a button that removes it, named for it. The focus goes on to the next
  // one's, so that nobody is left nowhere, and a screen reader is told what went.
  const removeMalay = chosen.getByRole("button", { name: "Remove Malay" });
  await removeMalay.focus();
  await expectTouchTarget(removeMalay);
  await page.keyboard.press("Enter");
  await expect(chosen.locator("span")).toHaveCount(5);
  await expect(chosen.getByRole("button", { name: "Remove Norwegian" })).toBeFocused();
  await expect.poll(() => announcements(page)).toContain("Malay is no longer in your list.");

  // Text that is neither a name nor a code is not added: the page says what the field takes.
  // Left waiting, it is said at the save too, and nothing is sent.
  const what =
    "Choose a language from the list, or type its name or its ISO 639 code and press Add. To add none, clear the field.";
  await add.fill("Klingon language");
  await addButton.click();
  await expect(summary).toBeFocused();
  await expect(summary.getByRole("link", { name: what })).toBeVisible();
  await expect(add).toHaveValue("Klingon language");
  await save.click();
  await expect(summary.getByRole("link", { name: what })).toBeVisible();
  expect(sent).toEqual([]);
  await add.fill("");

  // The save sends the country as its code and the languages as theirs, as it always did.
  // Then there is nothing to save again: the status line says that the profile was saved, the
  // button does nothing and has kept the focus.
  await save.focus();
  await page.keyboard.press("Enter");
  await expect(saved).toBeVisible();
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ country: "CO", languages: ["es", "no", "nah", "quc", "tw"] });
  await expect(save).toBeDisabled();
  await expect(save).toBeFocused();
  await expect(state).toHaveText(NOTHING);
  await expect(country).toHaveValue("Colombia");
  await expect(summary).toHaveCount(0);
  await expectAccessibleInBothThemes(page);
  await page.setViewportSize({ width: 360, height: 780 });
  await expectNoHorizontalScroll(page);
  await page.setViewportSize({ width: 390, height: 844 });
  // The next change enables the button, and "Profile saved." is no longer said. Text typed in
  // the languages' field is such a change, though it is not a language yet.
  await add.pressSequentially("Fre");
  await expect(save).toBeEnabled();
  await expect(saved).toHaveCount(0);
  // A complete name that waits is saved with the rest. On a screen tall enough to show the
  // field and the button together, the press on the button is not lost to the row that the
  // name becomes, which moves the button down: the row is added once the press is over.
  await add.pressSequentially("nch");
  await expect(add).toHaveValue("French");
  await page.setViewportSize({ width: 390, height: 2400 });
  await save.click();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(saved).toBeVisible();
  expect(sent[1]?.languages).toEqual(["es", "no", "nah", "quc", "tw", "fr"]);
  await expect(chosen.locator("span")).toHaveCount(6);
  await expect(save).toBeDisabled();

  // A profile takes ten languages. With ten the field takes no more and says so, until one
  // is removed.
  for (const name of ["Italian", "German", "Quechua"]) {
    await add.fill(name);
    await add.press("Enter");
  }
  await expect(add).toBeEditable();
  await add.fill("Guarani");
  await add.press("Enter");
  await expect(chosen.locator("span")).toHaveCount(10);
  await expect(add).not.toBeEditable();
  await expect(addButton).toBeDisabled();
  await expect(add).toHaveAccessibleDescription(
    "You have chosen 10 languages, the most a profile can have. Remove one to add another.",
  );
  await expectNoHorizontalScroll(page);
  for (const name of ["Italian", "German", "Quechua", "Guarani"]) {
    await chosen.getByRole("button", { name: `Remove ${name}` }).click();
  }
  await expect(add).toBeEditable();
  await expect(save).toBeDisabled();
  await expect.poll(() => unsavedKeys(page)).toEqual([]);

  // What the form before this one kept in the browser was one line of text: codes between
  // commas, on the saved line of text. It is read as what it was and put back like any other
  // kept change; what the server would not take ("EN") is left out.
  await page.evaluate(async () => {
    const { person } = await (await fetch("/api/me", { credentials: "same-origin" })).json();
    localStorage.setItem(
      `elochair:unsaved:1:${encodeURIComponent(person.id)}:profile`,
      JSON.stringify({
        version: null,
        at: Date.now(),
        values: { languages: `${person.languages.join(", ")}, pt EN` },
        bases: { languages: person.languages.join(", ") },
      }),
    );
  });
  await page.reload();
  await expect(page.getByText(RESTORED)).toBeVisible();
  await expect(chosen.locator("span")).toHaveCount(7);
  await expect(chosen.locator("span").last()).toHaveText("Portuguese");
  await expect(save).toBeEnabled();
  await expect(state).toHaveText(UNSAVED);
  // A country that was not saved is kept like any unsaved text, as its code: put back after a
  // reload, in whichever language the page is then. The names are in the language of the page.
  await country.fill("Brazil");
  await expect.poll(() => wholeStore(page)).toContain('\\"country\\":\\"BR\\"');
  await page.goto("/es/me");
  await expect(page.getByLabel("País")).toHaveValue("Brasil");
  await expect(
    page.getByRole("list", { name: "Idiomas que has elegido" }).locator("span"),
  ).toHaveText([
    "Español",
    "Noruego",
    /^Náhuatl( \(nah\))?$/,
    "quc",
    "Twi (tw)",
    "Francés",
    "Portugués",
  ]);
  await expectEveryLanguageOnce(180);
  await page.goto("/pt/me");
  await expect(page.getByLabel("País")).toHaveValue("Brasil");
  await expectEveryLanguageOnce(180);
  // Discarded, they are nothing to save.
  await page.goto("/en/me");
  await expect(country).toHaveValue("Brazil");
  await page.getByRole("button", { name: "Discard unsaved changes" }).click();
  await expect(country).toHaveValue("Colombia");
  await expect(chosen.locator("span")).toHaveCount(6);
  await expect(save).toBeDisabled();
  await expect.poll(() => unsavedKeys(page)).toEqual([]);
  expect(sent).toHaveLength(2);
  page.off("request", listen);
}

test("an unsaved bio survives a reload; signing out removes it, and another account never sees it", async ({
  page,
  request,
}) => {
  // Two sessions, and on the first of them the profile's fields as well (profileByName).
  test.slow();
  const ana = "e2e-unsaved-ana@example.org";
  const bruno = "e2e-unsaved-bruno@example.org";
  await listenForAnnouncements(page);
  await signIn(page, request, ana);
  await setName(page, "Ana Unsaved");
  await emptyProfile(page);
  await profileByName(page);
  const bio = page.getByLabel("Bio in English");
  const restored = page.getByText(RESTORED);

  await bio.fill("Ana writes poems for machines.");
  await page.getByLabel("Pronouns (optional)").fill("she");
  await page.reload();
  await expect(bio).toHaveValue("Ana writes poems for machines.");
  await expect(page.getByLabel("Pronouns (optional)")).toHaveValue("she");
  await expect(restored).toBeVisible();
  await expect.poll(() => announcements(page)).toContain(RESTORED);
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
  const discard = page.getByRole("button", { name: "Discard unsaved changes" });
  await expectTouchTarget(discard);
  await expectAccessibleInBothThemes(page);

  await discard.click();
  await expect(bio).toHaveValue("");
  await expect(page.getByLabel("Pronouns (optional)")).toHaveValue("");
  await expect(page.getByLabel("Your name, as it should appear")).toHaveValue("Ana Unsaved");
  await expect(page.getByText("Unsaved changes discarded.")).toBeFocused();
  await expect(restored).toHaveCount(0);
  await expect.poll(() => unsavedKeys(page)).toEqual([]);

  // Saving removes what was kept.
  await bio.fill("Ana writes poems for machines.");
  await expect.poll(() => unsavedKeys(page)).toHaveLength(1);
  await page.getByRole("button", { name: "Save profile" }).click();
  await expect(page.getByText("Profile saved.")).toBeVisible();
  await expect.poll(() => unsavedKeys(page)).toEqual([]);
  await page.reload();
  await expect(bio).toHaveValue("Ana writes poems for machines.");
  await expect(restored).toHaveCount(0);

  // Ana's session goes away without a sign-out (here: the browser forgets its cookies). Her
  // unsaved text stays in the browser, under her id: Bruno, signing in after her, sees his own
  // profile and nothing of hers.
  await bio.fill("Ana writes poems for machines, and for people.");
  await expect.poll(() => unsavedKeys(page)).toHaveLength(1);
  // She also left her profile open in a second tab, with the same unsaved text in it.
  const left = await page.context().newPage();
  await left.goto("/en/me");
  const leftBio = left.getByLabel("Bio in English");
  await expect(leftBio).toHaveValue("Ana writes poems for machines, and for people.");
  // She typed on in it, and the browser keeps that too.
  await leftBio.fill("Ana writes poems for machines, for people, and for herself.");
  await expect.poll(() => wholeStore(left)).toContain("and for herself.");
  const anaSession = await page.context().cookies();
  await page.context().clearCookies();
  await signIn(page, request, bruno);
  await expect(page.getByRole("button", { name: "Save profile" })).toBeVisible();
  await expect(bio).toHaveValue("");
  await expect(restored).toHaveCount(0);
  expect(await unsavedKeys(page)).toHaveLength(1);
  // The tab she left open hears that someone else is signed in now (spec 02, §1.13). It starts
  // again, for him: his account, and nothing of hers, neither her name nor her text.
  await expect(left.locator(".details")).toContainText(bruno);
  await expect(leftBio).toHaveValue("");
  await expect(left.getByText(RESTORED)).toHaveCount(0);
  await expect(left.locator("body")).not.toContainText("Ana Unsaved");
  await expect(left.locator("body")).not.toContainText(ana);
  await expect(left.locator("body")).not.toContainText("poems");
  await expect(left).toHaveURL(/\/en\/me$/);

  // Unsaved text does not wait in the browser for whoever uses it next: signing out removes
  // Bruno's, and only his.
  await bio.fill("Bruno builds reading machines.");
  await expect.poll(() => unsavedKeys(page)).toHaveLength(2);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/en\/$/);
  expect(await unsavedKeys(page)).toHaveLength(1);
  expect(await wholeStore(page)).not.toContain("Bruno builds");

  // The tab that was Ana's, and then his, has the sign-in form now, and nothing of his.
  await expect(left.getByText("Please sign in to see your account.")).toBeVisible();
  await expect(left.getByLabel("Email address")).toBeVisible();
  await expect(left.locator("body")).not.toContainText(bruno);
  // Bruno's sign-out was his alone. Ana never signed out, and what she typed in the tab she
  // left open is still kept for her, though that tab is no longer hers. (Changed with spec 02,
  // §1.13: this used to type on in that tab after Bruno's sign-out, to show that it went on
  // keeping her text. The tab now stops being hers when he signs in, so she types before.)
  expect(await wholeStore(left)).toContain("and for herself.");
  expect(await unsavedKeys(left)).toHaveLength(1);
  await left.close();

  // Ana is back on her session (it was forgotten, never ended; signing in again would be one
  // more of the sign-in links the server rations). Her text is restored and nothing of Bruno's
  // is, and her own sign-out leaves nothing in the browser.
  await page.context().addCookies(anaSession);
  await page.goto("/en/me");
  await expect(bio).toHaveValue("Ana writes poems for machines, for people, and for herself.");
  await expect(restored).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/en\/$/);
  expect(await unsavedKeys(page)).toEqual([]);
  // What stays after a sign-out is a random token for each of them: no word of theirs.
  const kept = await wholeStore(page);
  expect(kept).not.toContain("poems");
  expect(kept).not.toContain("machines");
});

const CONFLICT =
  "Your profile was saved somewhere else after you typed these changes on this device. The form shows the saved version. You can put your changes back on top of it, or discard them.";

/**
 * The same person saves another bio from another device. Here it goes straight to the server
 * from this session, so that nothing this browser keeps (apps/web/src/unsaved.ts) is touched.
 */
async function saveBioElsewhere(page: Page, bio: string) {
  const status = await page.evaluate(async (en) => {
    const { person } = await (await fetch("/api/me", { credentials: "same-origin" })).json();
    const { displayName, affiliation, country, languages, pronouns, orcid, bios } = person;
    const saved = await fetch("/api/me/profile", {
      method: "PUT",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        displayName,
        affiliation,
        country,
        languages,
        pronouns,
        orcid,
        bios: { ...bios, en },
      }),
    });
    return saved.status;
  }, bio);
  expect(status).toBe(200);
}

test("an unsaved bio never replaces newer saved text unasked, and a sign-out in another tab ends it", async ({
  page,
  request,
}) => {
  const dana = "e2e-unsaved-dana@example.org";
  await listenForAnnouncements(page);
  await signIn(page, request, dana);
  await setName(page, "Dana Unsaved");
  const bio = page.getByLabel("Bio in English");
  const pronouns = page.getByLabel("Pronouns (optional)");
  const conflict = page.getByText(CONFLICT);
  const save = page.getByRole("button", { name: "Save profile" });
  await bio.fill("Dana writes.");
  await save.click();
  await expect(page.getByText("Profile saved.")).toBeVisible();

  // Two devices. On this one she types and does not save; on another she saves a different bio.
  await bio.fill("Dana writes poems for machines.");
  await pronouns.fill("she");
  await expect.poll(() => unsavedKeys(page)).toHaveLength(1);
  await page.waitForTimeout(600);
  await saveBioElsewhere(page, "Dana builds reading machines.");
  await page.reload();

  // The form shows what is saved now. Her older text is offered, not laid over it; the change
  // made on a value that did not change elsewhere (the pronouns) is back as before.
  await expect(bio).toHaveValue("Dana builds reading machines.");
  await expect(pronouns).toHaveValue("she");
  await expect(conflict).toBeVisible();
  await expect(page.getByText("Dana writes poems for machines.")).toBeVisible();
  await expect(page.getByText(RESTORED)).toBeVisible();
  await expect.poll(() => announcements(page)).toContain(CONFLICT);
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
  const mine = page.getByRole("button", { name: "Put my changes back in the form" });
  const theirs = page.getByRole("button", {
    name: "Discard my changes and keep the saved version",
  });
  await expectTouchTarget(mine);
  await expectTouchTarget(theirs);
  // Nothing scrolls sideways at phone width, however long the text she is shown.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await expectAccessibleInBothThemes(page);

  // Saving before she has chosen sends none of the older text: the bio stays as saved elsewhere,
  // and the choice is still there after another reload.
  await save.click();
  await expect(page.getByText("Profile saved.")).toBeVisible();
  await page.waitForTimeout(600);
  await page.reload();
  await expect(bio).toHaveValue("Dana builds reading machines.");
  await expect(pronouns).toHaveValue("she");
  await expect(conflict).toBeVisible();
  await expect(page.getByText(RESTORED)).toHaveCount(0);

  // She chooses her own text: it goes into the form as an unsaved change, to review and save.
  await mine.click();
  await expect(bio).toHaveValue("Dana writes poems for machines.");
  await expect(
    page.getByText("Your changes are back in the form. Review them, then save."),
  ).toBeFocused();
  await expect(conflict).toHaveCount(0);
  await page.waitForTimeout(600);
  await page.reload();
  await expect(bio).toHaveValue("Dana writes poems for machines.");
  await expect(page.getByText(RESTORED)).toBeVisible();
  await expect(conflict).toHaveCount(0);

  // The other choice, after the profile is saved elsewhere once more: the saved version stays.
  await saveBioElsewhere(page, "Dana reads.");
  await page.reload();
  await expect(bio).toHaveValue("Dana reads.");
  await expect(conflict).toBeVisible();
  await theirs.click();
  await expect(bio).toHaveValue("Dana reads.");
  await expect(page.getByText("Unsaved changes discarded.")).toBeFocused();
  await expect(conflict).toHaveCount(0);
  await expect.poll(() => unsavedKeys(page)).toEqual([]);

  // Two tabs of one browser. This one has unsaved text; she signs out in the other.
  await bio.fill("Dana reads aloud.");
  await expect.poll(() => unsavedKeys(page)).toHaveLength(1);
  const other = await page.context().newPage();
  await other.goto("/en/me");
  await expect(other.getByLabel("Bio in English")).toHaveValue("Dana reads aloud.");
  // Both tabs have her name in the header.
  const hers = { name: "Your account: Dana Unsaved", exact: true };
  const header = page.locator(".site-header");
  await expect(header.getByRole("link", hers)).toBeVisible();
  await expect(other.locator(".site-header").getByRole("link", hers)).toBeVisible();

  // She signs in again in the other tab, as herself (made up: sayFromThisTab). This tab is
  // left as it is, with what she is typing in it: the very same field, not one that was put
  // back. Only its header asks the server again.
  await bio.fill("Dana reads aloud, to");
  await bio.evaluate((field) => field.setAttribute("data-same", "yes"));
  const asksAgain = page.waitForRequest("**/api/me/menu");
  await sayFromThisTab(other, dana);
  await asksAgain;
  await expect(bio).toHaveAttribute("data-same", "yes");
  await expect(bio).toHaveValue("Dana reads aloud, to");
  await expect(header.getByRole("link", hers)).toBeVisible();

  // A third tab is on the version of the app before this one, which knew two bare words on
  // that line and nothing else. Here it is a bare page of the site with that version's
  // listener on it, word for word, writing down what it would have done.
  const older = await page.context().newPage();
  await older.goto("/healthz");
  await older.evaluate(() => {
    const did: string[] = [];
    (window as unknown as { did: string[] }).did = did;
    const SESSION = "elochair:session";
    const MENU = "elochair:menu";
    const forget = () => did.push("forgets who its header showed, and asks");
    const ask = () => did.push("asks");
    const fromAnotherTab = (event: MessageEvent) => {
      if (event.data === SESSION) forget();
      else if (event.data === MENU) ask();
    };
    new BroadcastChannel(SESSION).addEventListener("message", fromAnotherTab);
  });
  const olderDid = () => older.evaluate(() => (window as unknown as { did: string[] }).did);

  // Then she signs out in the other tab (spec 02, §1.13). Whatever this tab asks the server
  // from now on is held back, to show that it does not wait for an answer.
  await bio.fill("Dana reads aloud, to machines.");
  let answer: () => void = () => {};
  const held = new Promise<void>((resolve) => {
    answer = resolve;
  });
  const ABOUT_HER = /\/api\/me(\/|$)/;
  await page.route(ABOUT_HER, async (route) => {
    await held;
    await route.continue();
  });
  await other.getByRole("button", { name: "Sign out" }).click();
  await expect(other).toHaveURL(/\/en\/$/);
  expect(await unsavedKeys(other)).toEqual([]);
  // The tab of the version before heard it in the word it knows, once: its header forgets.
  await expect.poll(olderDid).toEqual(["forgets who its header showed, and asks"]);
  await older.close();
  // This tab, which nobody touched, hears of it, and nothing of hers is on it any more: not
  // her name, her address or what she typed, in the header or in the page.
  await expect(bio).toHaveCount(0);
  await expect(page.locator("body")).not.toContainText("Dana");
  await expect(page.locator("body")).not.toContainText(dana);
  await expect(page.getByLabel("Email address")).toHaveCount(0);
  await expect(page).toHaveURL(/\/en\/me$/);
  // The server's answer is that nobody is signed in: the page has the sign-in form.
  answer();
  await expect(page.getByText("Please sign in to see your account.")).toBeVisible();
  await expect(page.getByLabel("Email address")).toHaveValue("");
  await expect(header.getByRole("link", { name: "Sign in" })).toBeVisible();
  await page.unroute(ABOUT_HER);
  // What she had typed here and not saved went with the page, and nothing of hers is put back
  // into the browser: not as the page went, not past the moment it would have been written,
  // and not when this tab leaves the page. (Changed with spec 02, §1.13: this tab used to go
  // on showing her text after the sign-out, and the test typed on in it. What it meant stays:
  // a sign-out in another tab ends the keeping of her text here.)
  await page.waitForTimeout(900);
  expect(await unsavedKeys(page)).toEqual([]);
  expect(await wholeStore(page)).not.toContain("Dana reads");
  await page.goto("/en/");
  await expect(page).toHaveURL(/\/en\/$/);
  expect(await unsavedKeys(page)).toEqual([]);
  await other.close();
});

test("a chair finds the submissions, opens one and downloads both CSV files", async ({
  page,
  request,
}) => {
  await signIn(page, request, "chair@example.org");
  await page.goto(`/en/c/${CALL}`);
  // The conference's page offers whoever manages it "Manage conference". (Changed with spec
  // 03, §1.9: the button read "Manage submissions", and led to one page that was the
  // overview and the list at once. The header now has an entry of the same name, so the
  // page's own is looked for in the page.)
  await page.getByRole("main").getByRole("link", { name: "Manage conference" }).click();
  await expect(page).toHaveURL(new RegExp(`/en/c/${CALL}/manage$`));
  await expect(page.getByRole("heading", { level: 1, name: "Manage conference" })).toBeVisible();
  // It is the overview: the conference's phase and the figures, and no list of proposals.
  await expect(page.getByRole("region", { name: "Conference phase" })).toBeVisible();
  await expect(page.getByText(/drafts in progress/)).toBeVisible();
  await expect(page.getByText(/^Showing \d+ of \d+/)).toHaveCount(0);
  await expect(page.locator("ul.cards")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Download proposals (CSV)" })).toHaveCount(0);
  await expectAccessible(page);
  // The list has a page of its own, "Submissions", which the menu of the conference's
  // management pages leads to. The page that is open is marked in it.
  const menu = page.getByRole("navigation", { name: "Conference management" });
  await expect(menu.getByRole("link", { name: "Manage conference" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expectTouchTarget(menu.getByRole("link", { name: "Submissions" }));
  await menu.getByRole("link", { name: "Submissions" }).click();
  await expect(page).toHaveURL(new RegExp(`/en/c/${CALL}/submissions$`));
  await expect(page.getByRole("heading", { level: 1, name: "Submissions" })).toBeFocused();
  await expect(menu.getByRole("link", { name: "Submissions" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(menu.getByRole("link", { name: "Manage conference" })).not.toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(page.getByText(/drafts in progress/)).toHaveCount(0);
  await expect(page.getByText(/^Showing \d+ of \d+/)).toBeVisible();
  await expectAccessible(page);
  await expectNoHorizontalScroll(page);

  // The proposals submitted by the tests above are listed, and open from the list.
  const titles = [
    "Poems that read their readers",
    "Panel on platforms",
    "A garden of forking links",
  ];
  for (const title of titles) await expect(page.getByRole("link", { name: title })).toBeVisible();

  // The filters fit the narrowest screen with the text at twice its size: each is as wide as
  // the page and no wider (the user tests of 2026-12-04, problem 7: the page was 481 pixels
  // wide in a window of 320, and "Apply filters" was cut off).
  const filters = page.getByRole("form", { name: "Filters" });
  const searchBox = filters.getByLabel("Search titles");
  const statusBox = filters.getByLabel("Status");
  const applyFilters = filters.getByRole("button", { name: "Apply filters" });
  await expectFitsLargeText(page);
  // They are kept in the page's address (problem 9): a filtered list can be reloaded,
  // bookmarked and sent to a co-chair. The search minds neither capitals nor accents.
  await statusBox.selectOption({ label: "All" });
  await searchBox.fill("PO\u00C9MS that");
  await applyFilters.click();
  await expect(page).toHaveURL(
    new RegExp(`/en/c/${CALL}/submissions\\?status=all&q=PO%C3%89MS\\+that$`),
  );
  // The same page, listing something else: the focus stays on the button that was pressed.
  await expect(applyFilters).toBeFocused();
  await expect(page.getByRole("link", { name: "Poems that read their readers" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Panel on platforms" })).toHaveCount(0);
  // The two exports are of what the address shows.
  await expect(page.getByRole("link", { name: "Download proposals (CSV)" })).toHaveAttribute(
    "href",
    /\/submissions\.csv\?q=PO%C3%89MS\+that$/,
  );
  // Loaded again, and opened in another tab as a co-chair would open a link they were sent:
  // the same list, with the controls saying what it is filtered by.
  await page.reload();
  await expect(page.getByRole("link", { name: "Poems that read their readers" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Panel on platforms" })).toHaveCount(0);
  await expect(searchBox).toHaveValue("PO\u00C9MS that");
  await expect(statusBox).toHaveValue("");
  await expectFitsLargeText(page);
  const coChairs = await page.context().newPage();
  await coChairs.goto(page.url());
  await expect(coChairs.getByRole("link", { name: "Poems that read their readers" })).toBeVisible();
  await expect(coChairs.getByRole("link", { name: "Panel on platforms" })).toHaveCount(0);
  await expect(coChairs.getByLabel("Search titles")).toHaveValue("PO\u00C9MS that");
  await coChairs.close();
  // An address that asks for what is no status and no format is the list as it opens.
  await page.goto(`/en/c/${CALL}/submissions?status=nonsense&type=Not%20A%20Key`);
  await expect(statusBox).toHaveValue("submitted");
  for (const title of titles) await expect(page.getByRole("link", { name: title })).toBeVisible();
  // Problems are named in the interface language, never as codes (the panel is a person short).
  const card = (title: string) =>
    page.locator("ul.cards > li").filter({ has: page.getByRole("link", { name: title }) });
  await expect(card("Panel in a new order").locator(".notice")).toHaveText(
    "Problems: Wrong number of people, Self-identification warning",
  );
  await expect(page.locator("ul.cards .notice").filter({ hasText: /_/ })).toHaveCount(0);
  await expectTouchTarget(page.getByRole("link", { name: "Panel on platforms" }));
  await page.getByRole("link", { name: "Panel on platforms" }).click();
  await expect(page).toHaveURL(/\/en\/s\/[0-9a-f-]+$/);
  await expect(page.getByRole("heading", { level: 1, name: "Panel on platforms" })).toBeVisible();
  // Chairs see the panelist who declined.
  await expect(page.getByText(/Panelist · Declined/)).toBeVisible();
  // The whole proposal is on the page, not only in the CSV files: the answers to the format's
  // own fields, when it was sent in, and how to reach its people.
  const proposal = page.locator("main");
  await expect(
    proposal.getByRole("heading", { name: "Abstract of each paper or talk (anonymized)" }),
  ).toBeVisible();
  await expect(proposal.getByRole("term").filter({ hasText: /^Submitted$/ })).toBeVisible();
  await expect(proposal.getByRole("term").filter({ hasText: /^Last changed$/ })).toBeVisible();
  await expect(proposal.getByText(/e2e-panel@example\.org/)).toBeVisible();
  // Under it, a chair finds who reviews it. This call is still open, so nobody can be
  // assigned yet, and the page says so (assigning is tried in settings.spec.ts).
  const reviewers = proposal.getByRole("region", { name: "Reviewers" });
  await expect(reviewers.getByText(/^Reviewers assigned: 0 of \d+\./)).toBeVisible();
  await expect(reviewers.getByText("No reviewer is assigned to this proposal.")).toBeVisible();
  await expect(
    reviewers.getByText(
      "No reviewer can be assigned yet: the call has not closed. Reviewers can be assigned once its closing date has passed, or once the conference is in review.",
    ),
  ).toBeVisible();
  // The proposal is for reading: nothing to type into, and while the call is open nothing to press.
  await expect(proposal.getByRole("textbox")).toHaveCount(0);
  await expect(proposal.getByRole("button")).toHaveCount(0);
  await expectAccessible(page);
  await expectNoHorizontalScroll(page);
  const back = proposal.getByRole("link", { name: "Back to the submissions" });
  await expectTouchTarget(back);
  await back.click();
  // (It led to "Manage submissions", which was the list too.)
  await expect(page).toHaveURL(new RegExp(`/en/c/${CALL}/submissions$`));
  await expect(page.getByRole("heading", { level: 1, name: "Submissions" })).toBeVisible();

  // What a proposal shows of its people is what it holds about them (spec 05, §1.4): the
  // name as it should appear, the affiliation, the bio and the link its owner keeps, with who
  // last saved each. The talk above ("the owner keeps each person's name, bio and link") is
  // read here by its chair. (A second attempt of that test leaves a second such talk.)
  await page.getByRole("link", { name: "Bios at length, revised" }).first().click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Bios at length, revised" }),
  ).toBeVisible();
  await expect(
    proposal.getByText(
      "This is what the program will print about each person: the proposal's owner keeps it, and someone who has confirmed can correct their own.",
    ),
  ).toBeVisible();
  const person = (name: string) =>
    proposal.locator(".people > li").filter({ has: page.locator("strong", { hasText: name }) });
  await expect(person("Leo Longbio").locator(".entry-bio")).toHaveText(
    "Leo writes long bios. This one is short.",
  );
  await expect(
    person("Leo Longbio").getByRole("link", { name: "https://leo.example/" }),
  ).toBeVisible();
  await expect(person("Leo Longbio").getByText(/^Last saved by Leo Longbio on /)).toBeVisible();
  await expect(person("Leo Longbio")).toContainText("e2e-bio-co@example.org");
  await expect(person("Bianca Bio Owner").locator(".word-count")).toHaveText(
    "300 of at most 300 words",
  );
  // A long bio shows its first lines to a chair too, and all of it when asked.
  const all = person("Bianca Bio Owner").getByRole("button", {
    name: "Show all: Bianca Bio Owner",
  });
  await expect(all).toHaveAttribute("aria-expanded", "false");
  await all.click();
  await expect(person("Bianca Bio Owner").locator(".entry-bio")).toHaveText(
    `${words(150)} ${words(150)}`,
  );
  await expect(person("Leo Longbio").getByRole("button", { name: /^Show / })).toHaveCount(0);
  await expect(person("Bianca Bio Owner")).toContainText("Institute of Longer Bios");
  // To read, not to change: an entry is its proposal's people's to keep.
  await expect(proposal.getByRole("button", { name: /^Edit name, bio and link/ })).toHaveCount(0);
  await expectAccessibleInBothThemes(page);
  await expectFitsBothWidths(page);
  await proposal.getByRole("link", { name: "Back to the submissions" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Submissions" })).toBeVisible();

  const csv = async (link: string) => {
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("link", { name: link }).click(),
    ]);
    return {
      name: download.suggestedFilename(),
      text: await readFile(await download.path(), "utf8"),
    };
  };
  const proposals = await csv("Download proposals (CSV)");
  expect(proposals.name).toBe(`${CALL}-submissions.csv`);
  for (const title of titles) expect(proposals.text).toContain(title);
  const people = await csv("Download people (CSV)");
  expect(people.name).toBe(`${CALL}-contributors.csv`);
  expect(people.text).toContain("Panelist Three");
  // The export has each person as the proposal has them, with the bio and the link.
  expect(people.text.split("\r\n")[0]).toContain('"has_bio","bio","link"');
  expect(people.text).toContain(
    '"Leo Longbio","e2e-bio-co@example.org","","","","yes","Leo writes long bios. This one is short.","https://leo.example/"',
  );

  // "Works for The NEXT" (spec 08, §3), from the menu: what the artists said of their works
  // in the archive's terms, to download under ELMS's own field names, and the terms someone
  // typed that are in no list.
  await menu.getByRole("link", { name: "Works for The NEXT" }).click();
  await expect(page).toHaveURL(new RegExp(`/en/c/${CALL}/works$`));
  await expect(page.getByRole("heading", { level: 1, name: "Works for The NEXT" })).toBeFocused();
  await expect(page.getByText(/^Works sent in: \d+\. Accepted: \d+\.$/)).toBeVisible();
  const reconcile = page.getByRole("region", { name: "Terms to reconcile" });
  const typed = reconcile.getByRole("region", { name: "Computer Languages" });
  await expect(typed.getByRole("heading", { level: 3 })).toHaveAttribute("lang", "en");
  await expect(typed.getByRole("listitem").filter({ hasText: "My Own Engine" })).toHaveText(
    "My Own Engine 1 work",
  );
  // A term of a list is not one to reconcile.
  await expect(reconcile).not.toContainText("JavaScript");
  for (const link of await page.locator(".works-downloads a").all()) await expectTouchTarget(link);
  await expectAccessibleInBothThemes(page);
  await expectFitsLargeText(page);
  const works = await csv("All works, as JSON");
  expect(works.name).toBe(`${CALL}-works-all.json`);
  const garden = (
    JSON.parse(works.text) as {
      works: {
        Title: string;
        version: Record<string, { term: string; source: string }[]>;
        entities: Record<string, unknown>[];
      }[];
    }
  ).works.find((work) => work.Title === "A garden of forking links");
  expect(garden?.version["Genre(s)"]).toEqual([{ term: "Poetry", source: "next" }]);
  expect(garden?.version["Digital Quality(ies)"]).toEqual([{ term: "2D", source: "elms" }]);
  expect(garden?.version["Computer Languages"]).toEqual([
    { term: "JavaScript", source: "next" },
    { term: "My Own Engine", source: "own" },
  ]);
  expect(garden?.entities).toEqual([
    {
      "Entity Name": "Ada Artist",
      "Entity Type": "Group",
      "Entity Country of Origin": "Colombia",
      "Role Pseudonym": "The Garden Collective",
      "Primary Role": true,
      roles: [
        { Role: "Author", "Role Abbreviation": "aut" },
        { Role: "Programmer", "Role Abbreviation": "prg" },
        { Role: "Choreographer", "Role Abbreviation": "chr" },
      ],
    },
  ]);
  const rows = await csv("All works, as CSV");
  expect(rows.name).toBe(`${CALL}-works-all.csv`);
  expect(rows.text.split("\r\n")[0]).toContain(
    '"Computer Languages","Computer Languages (artist\'s own terms)","Digital Quality(ies)"',
  );
  // One row for each role of each entity of a work.
  expect(
    rows.text.split("\r\n").filter((row) => row.includes("A garden of forking links")),
  ).toHaveLength(3);
  await page.goBack();
  await expect(page.getByRole("heading", { level: 1, name: "Submissions" })).toBeVisible();

  // Format names follow the interface language.
  await page.goto(`/es/c/${CALL}/submissions`);
  await expect(card("Panel on platforms").getByText(/^Panel · Enviada/)).toBeVisible();
  await expect(card("Panel in a new order").locator(".notice")).toHaveText(
    "Problemas: Número de personas incorrecto, Aviso de autoidentificación",
  );

  // A long list comes a page at a time.
  const LIST = "/api/conferences/sandbox/submissions";
  const isMore = (url: URL) => url.pathname === LIST && url.searchParams.has("cursor");
  const isSearch = (url: URL) => url.pathname === LIST && url.searchParams.has("q");
  const firstPage = page.waitForResponse((r) => {
    const url = new URL(r.url());
    return url.pathname === LIST && !url.searchParams.has("cursor");
  });
  // The overview counts what was sent in; only the list's status line says what is shown.
  await page.goto("/en/c/sandbox/manage");
  await expect(page.getByText(/^Proposals received: \d+$/)).toBeVisible();
  // The conference's short address, as its chairs can hand it out.
  await expect(page.getByText(/^Short address: http:\/\/localhost:\d+\/sbx$/)).toBeVisible();
  await expect(page.getByText(/\d+ shown$/)).toHaveCount(0);
  await page.goto("/en/c/sandbox/submissions");
  const listed = ((await (await firstPage).json()) as { items: { id: string }[] }).items;
  await expect(page.getByText(/^Proposals received: \d+$/)).toHaveCount(0);
  const status = page.getByText(/^Showing \d+ of \d+/);
  await expect(status).toHaveText(/^Showing 100 of \d+/);
  const total = Number(/of (\d+)/.exec((await status.textContent()) ?? "")?.[1]);
  expect(total).toBeGreaterThan(100);
  const cards = page.locator("ul.cards > li");
  const more = page.getByRole("button", { name: "Show more" });

  // A cursor the server refuses (sealed under a key it no longer has, after SECRET_KEY changed):
  // the list stays, and the page says it has changed.
  await page.route(isMore, (route) =>
    route.fulfill({
      status: 400,
      json: { error: "invalid", issues: [{ path: "cursor", message: "unknown cursor" }] },
    }),
  );
  await more.focus();
  await page.keyboard.press("Enter");
  await expect(
    page.getByText(
      "The list has changed since it was loaded. Reload the page to see it as it is now.",
    ),
  ).toBeVisible();
  await expect(cards).toHaveCount(100);
  await expect(more).toBeFocused();
  await page.unroute(isMore);

  // A page that repeats proposals already listed adds each proposal once.
  await page.route(isMore, async (route) => {
    const response = await route.fetch();
    const page2 = (await response.json()) as { items: unknown[] };
    await route.fulfill({
      response,
      json: { ...page2, items: [...listed.slice(-3), ...page2.items] },
    });
  });
  await page.keyboard.press("Enter");
  const shown = Math.min(200, total);
  await expect(status).toHaveText(new RegExp(`^Showing ${shown} of ${total}`));
  await expect(cards).toHaveCount(shown);
  const ids = await page.locator("ul.cards h2 a").evaluateAll((links) => links.map((a) => a.id));
  expect(new Set(ids).size).toBe(shown);
  await expect(cards.nth(100).getByRole("link")).toBeFocused();
  await page.unroute(isMore);

  // While a page is on its way, "Show more" keeps focus. If the filter changes before it
  // arrives, the page is dropped and focus stays with the chair, not on a row.
  await page.goto("/en/c/sandbox/submissions");
  await expect(status).toHaveText(/^Showing 100 of \d+/);
  let releaseMore = () => {};
  const moreHeld = new Promise<void>((resolve) => {
    releaseMore = resolve;
  });
  let nextTitle = "";
  await page.route(isMore, async (route) => {
    const response = await route.fetch();
    const page2 = (await response.json()) as { items: { title: string }[] };
    nextTitle = page2.items[0]?.title ?? "";
    await moreHeld;
    await route.fulfill({ response, json: page2 });
  });
  let releaseSearch = () => {};
  const searchHeld = new Promise<void>((resolve) => {
    releaseSearch = resolve;
  });
  await page.route(isSearch, async (route) => {
    await searchHeld;
    await route.continue();
  });
  await more.focus();
  await page.keyboard.press("Enter");
  await expect(more).toHaveAttribute("aria-disabled", "true");
  await expect(more).toBeFocused();
  await expect.poll(() => nextTitle).not.toBe("");
  await page.getByLabel("Search titles").fill(nextTitle);
  const apply = page.getByRole("button", { name: "Apply filters" });
  await apply.click();
  const stalePage = page.waitForResponse((r) => isMore(new URL(r.url())));
  releaseMore();
  await stalePage;
  releaseSearch();
  await expect(page.getByRole("link", { name: nextTitle }).first()).toBeVisible();
  await expect(status).toHaveText(/^Showing \d+ of \d+/);
  // Give a stray focus move time to happen before checking that none did.
  await page.waitForTimeout(300);
  await expect(apply).toBeFocused();
  await page.unroute(isMore);
  await page.unroute(isSearch);

  // A chair moves the phase from here, one step at a time, after a confirmation that says what
  // the phase does. Only the phase room is moved: an empty conference seeded in review for
  // this. Other tests depend on the phase of every other conference, the sandbox among them,
  // whose reviewers write their reviews beside this test (review.spec.ts), which they can only
  // while it is in review. The room is left "In review", as it was seeded.
  const ROOM = "phase-room";
  const PHASE = `/api/conferences/${ROOM}/phase`;
  const phaseNow = async () =>
    ((await (await page.request.get(`/api/conferences/${ROOM}`)).json()) as { phase: string })
      .phase;
  const sent: unknown[] = [];
  page.on("request", (r) => {
    if (r.method() === "PUT" && new URL(r.url()).pathname === PHASE) sent.push(r.postDataJSON());
  });
  await page.goto(`/en/c/${ROOM}/manage`);
  const phase = page.getByRole("region", { name: "Conference phase" });
  const shows = (name: string) =>
    expect(phase.getByText(`The conference is in the phase “${name}”.`)).toBeVisible();
  await shows("In review");
  const forward = phase.getByRole("button", { name: "Move to “Decisions in progress”" });
  const goBack = phase.getByRole("button", { name: "Go back to “Call for proposals open”" });
  await expectTouchTarget(forward);
  await expectTouchTarget(goBack);
  await expectAccessibleInBothThemes(page);
  await expectNoHorizontalScroll(page);

  // The button moves nothing. It asks, in its place, and says in a sentence what the phase does.
  const DECIDING =
    "The call is closed, and a submitted proposal can still be withdrawn. Reviews can no longer be written or changed: reviewers still read the proposals assigned to them and their own reviews. Chairs can record a decision on each proposal's page, and send the decisions from the Decisions page: sending tells the authors.";
  await forward.click();
  await expect(
    phase.getByRole("heading", { name: "Move the conference to “Decisions in progress”?" }),
  ).toBeFocused();
  await expect(phase.getByText(DECIDING)).toBeVisible();
  await expect(forward).toHaveCount(0);
  const yes = phase.getByRole("button", { name: "Yes, move it" });
  const cancel = phase.getByRole("button", { name: "Cancel" });
  // Someone who tabs straight to the button hears the sentence with it.
  await expect(yes).toHaveAccessibleDescription(DECIDING);
  await expectTouchTarget(yes);
  await expectTouchTarget(cancel);
  await expectAccessibleInBothThemes(page);
  await expectNoHorizontalScroll(page);
  await cancel.click();
  await expect(forward).toBeFocused();
  expect(sent).toEqual([]);
  expect(await phaseNow()).toBe("reviewing");

  // The move does not arrive: the page says so, and the confirmation stays to be tried again.
  const said = phase.getByRole("status");
  await page.route(`**${PHASE}`, (route) => route.abort());
  await forward.click();
  await yes.focus();
  await page.keyboard.press("Enter");
  await expect(said).toHaveText("The server did not confirm the move. Please try again.");
  await expect(yes).toBeFocused();
  await page.unroute(`**${PHASE}`);
  expect(await phaseNow()).toBe("reviewing");

  // Confirmed, the conference moves: the page says so there, and shows the phase as it is now.
  await page.keyboard.press("Enter");
  await expect(said).toHaveText("The conference is now in the phase “Decisions in progress”.");
  await expect(said).toBeFocused();
  await shows("Decisions in progress");
  await expect(
    phase.getByRole("button", { name: "Move to “Confirming participants”" }),
  ).toBeVisible();
  // The request names the phase the page showed, so the server moves only from it.
  expect(sent.at(-1)).toEqual({ phase: "deciding", from: "reviewing" });
  expect(await phaseNow()).toBe("deciding");

  // Going back asks for a reason, and is not sent without one that the server would take.
  const before = sent.length;
  await phase.getByRole("button", { name: "Go back to “In review”" }).click();
  await expect(
    phase.getByRole("heading", { name: "Take the conference back to “In review”?" }),
  ).toBeFocused();
  await expect(
    phase.getByText(
      "The call is closed whatever the dates say: nobody can start, edit or submit a proposal, or confirm an invitation, but a submitted proposal can still be withdrawn. Reviewers can open the proposals assigned to them, and are emailed about those already assigned, as often as each has chosen; they write, send and change their reviews in this phase. Chairs can record decisions, which tells nobody; decisions cannot be sent in this phase.",
    ),
  ).toBeVisible();
  const reason = phase.getByLabel("Reason for going back");
  const takeBack = phase.getByRole("button", { name: "Yes, take it back" });
  const NEEDED = "Write the reason in one line, with at least one letter or digit.";
  await expectTouchTarget(reason);
  await expectTouchTarget(takeBack);
  await expect(reason).toHaveAttribute("maxlength", "500");
  await takeBack.click();
  await expect(phase.getByText(NEEDED)).toBeVisible();
  await expect(reason).toBeFocused();
  await expect(reason).toHaveAttribute("aria-invalid", "true");
  await expect(reason).toHaveAccessibleDescription(new RegExp(`${NEEDED}$`));
  expect(sent).toHaveLength(before);
  await expectAccessibleInBothThemes(page);
  await expectNoHorizontalScroll(page);
  // Typing takes the message away; a reason with no letter or digit is the server's to refuse.
  await reason.fill("?!");
  await expect(phase.getByText(NEEDED)).toHaveCount(0);
  await takeBack.click();
  await expect(phase.getByText(NEEDED)).toBeVisible();
  await expect(reason).toBeFocused();
  expect(sent.at(-1)).toEqual({
    phase: "reviewing",
    from: "deciding",
    force: true,
    reason: "?!",
  });
  expect(await phaseNow()).toBe("deciding");
  // An invisible mark pasted along with the reason is not sent.
  await reason.fill(`${LRM}Moved by a browser test; back as it was `);
  await takeBack.click();
  await expect(said).toHaveText("The conference is now in the phase “In review”.");
  await expect(said).toBeFocused();
  await shows("In review");
  expect(sent.at(-1)).toEqual({
    phase: "reviewing",
    from: "deciding",
    force: true,
    reason: "Moved by a browser test; back as it was",
  });
  expect(await phaseNow()).toBe("reviewing");

  // Another chair moves the phase first (here, this chair's own session, behind the page): the
  // move asked for no longer applies, the page says so and shows the phase as it is now.
  const elsewhere = await page.request.put(PHASE, {
    headers: { origin: new URL(page.url()).origin },
    data: { phase: "deciding" },
  });
  expect(elsewhere.status()).toBe(200);
  await shows("In review");
  await forward.click();
  await yes.click();
  await expect(said).toHaveText(
    "The phase was not moved: it had already changed. It is shown here as it is now.",
  );
  await expect(said).toBeFocused();
  await shows("Decisions in progress");
  await expectAccessible(page);
  // And back, to leave the room as it was found.
  await phase.getByRole("button", { name: "Go back to “In review”" }).click();
  await reason.fill("Left as it was found");
  await takeBack.click();
  await expect(said).toHaveText("The conference is now in the phase “In review”.");
  await shows("In review");
  expect(await phaseNow()).toBe("reviewing");
});
