import AxeBuilder from "@axe-core/playwright";
import {
  type APIRequestContext,
  type Browser,
  expect,
  type Locator,
  type Page,
  type Request,
  type Response,
  type Route,
  test,
} from "@playwright/test";
import { notAPicture, pngOf, scriptedSvg } from "./pictures";

/*
 * Conference settings (spec 02, §1.9), as a chair uses them on a phone. The tests share one
 * server with the others and run beside them, so they change only what no other test reads
 * (the length of a reading or performance, the day decisions are sent, a pool's guidelines,
 * the label of one criterion, the end of the Spanish invitation and of the Spanish sentence
 * that introduces the formats, the Portuguese wording of the notice about a deleted draft,
 * and the wording and limits of one pool's review form with the day reviews are due) and
 * put it back. The tests that read the invitation on the front page, or that sentence on
 * the conference's page, read the Spanish one by its beginning. No blind mode is ever saved: other tests read who is shown to reviewers. Of the
 * emails, the others read the invitation, the receipt, the answer to the owner and the notice
 * to people invited to withdrawn work: those are reworded here only as far as the review step.
 * Nothing about an agreement is ever saved either: the others accept the call's agreements at
 * the versions they find, and a new version would refuse them.
 */

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];
const CALL = "elo2027-open";
const FORMAT = "Reading or performance";
const RESTORED = "Your unsaved changes were restored from this device. Review them, then save.";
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

async function expectNoHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

/**
 * Once the page has drawn what it makes of an answer: the answer has arrived whole, and two
 * frames have gone by. For saying that something is NOT on the page after a request that the
 * rest of the page does not wait for (the test proposals on "Submissions").
 */
async function drawnAfter(page: Page, answer: Promise<Response>) {
  await (await answer).finished();
  await page.evaluate(
    () =>
      new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
  );
}

/** House rule 8: anything people tap is at least 44px tall. */
async function expectTouchTarget(target: Locator) {
  await expect(target).toBeVisible();
  const box = await target.boundingBox();
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
}

async function newPhone(browser: Browser) {
  const context = await browser.newContext({
    baseURL: test.info().project.use.baseURL,
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    locale: "en-US",
    timezoneId: "Europe/Lisbon",
  });
  return context.newPage();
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

/**
 * Sign in on a chairs' page itself, with the code from the email (spec 02, §1.11): signed out,
 * "Manage conference" has the sign-in form on it, and once the code is typed it shows where
 * the conference stands, without a reload and without going anywhere. (The page was called
 * "Manage submissions" and held the list of them too, before spec 03, §1.9.)
 *
 * It takes the place of the sign-in on the sign-in page that this file made anyway: the server
 * rations them, and the suite is close to the limit.
 */
async function signInOnManage(page: Page, request: APIRequestContext, email: string) {
  const here = "/en/c/sandbox/manage";
  await page.goto(here);
  const heading = page.getByRole("heading", { level: 1, name: "Manage conference" });
  await expect(heading).toBeVisible();
  // Nobody is signed in: the page asks for that, and does not say "You do not chair".
  await expect(
    page.getByText("Sign in to open this page. It is for the chairs of this conference."),
  ).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.getByText(/^Proposals received: \d+$/)).toHaveCount(0);
  await expect(page.getByRole("navigation", { name: "Conference management" })).toHaveCount(0);
  await expect(
    page.locator(".site-header").getByRole("link", { name: "Manage conference" }),
  ).toHaveCount(0);
  await expectAccessibleInBothThemes(page);
  await expectNoHorizontalScroll(page);

  // The link in the email would lead back here: the request names this page.
  const asked = page.waitForRequest("**/api/auth/request-link");
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Email me a link" }).click();
  expect((await asked).postDataJSON()).toEqual({ email, lang: "en", next: here });
  await expect(page.getByText("Check your email.")).toBeVisible();
  // The sign-in email, by its kind: other email may reach the same address meanwhile.
  const mail = await request.get(
    `/api/_test/outbox/latest?kind=magic_link&to=${encodeURIComponent(email)}`,
  );
  const code = /\b(\d{4}) (\d{4})\b/.exec(((await mail.json()) as { text: string }).text);
  await page.getByLabel("Code from the email").fill(`${code?.[1]}${code?.[2]}`);
  await page.getByRole("button", { name: "Sign in with code" }).click();

  // Signed in, on the same page, which now shows what a chair comes for. Its heading takes
  // the focus, as after a navigation.
  await expect(page.getByText(/^Proposals received: \d+$/)).toBeVisible();
  await expect(page).toHaveURL(here);
  await expect(heading).toBeFocused();
  await expect(page.getByLabel("Email address")).toHaveCount(0);
  await expect(
    page
      .getByRole("navigation", { name: "Conference management" })
      .getByRole("link", { name: "Settings" }),
  ).toBeVisible();
}

/** What the app keeps unsaved in this browser (apps/web/src/unsaved.ts), by storage key. */
const unsavedKeys = (page: Page) =>
  page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("elochair:unsaved:")));

/** The values of the one buffer this browser keeps (the settings screen's), or null for none. */
const unsavedValues = (page: Page) =>
  page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.startsWith("elochair:unsaved:"));
    const kept = key ? localStorage.getItem(key) : null;
    return kept ? (JSON.parse(kept) as { values: Record<string, unknown> }).values : null;
  });

/** The collapsible section of one format on the settings screen. */
const formatSection = (page: Page) =>
  page.locator("details").filter({ has: page.locator("summary", { hasText: FORMAT }) });

/**
 * A collapsible section of the settings screen, by the name on it (a review pool, an email);
 * opened if it is closed.
 */
async function openPool(page: Page, name: string) {
  const summary = page.locator("summary", { hasText: name });
  const section = page.locator("details").filter({ has: summary });
  await expectTouchTarget(summary);
  if ((await section.getAttribute("open")) === null) await summary.click();
  return section;
}

/** What the tests read of a stored configuration, to change it and put it back whatever it says. */
type Stored = {
  token: string;
  config: {
    title: Record<string, string>;
    defaultLanguage: string;
    timezone: string;
    deadlines: {
      submissionsClose: string;
      notification: string;
      reviewsDue?: string;
    };
    rules: { reviewReminderDays?: number };
    distinction?: Record<string, string>;
    invitation?: Record<string, string>;
    formatsIntro?: Record<string, string>;
    contributionGroups: {
      key: string;
      name: Record<string, string>;
      summary: Record<string, string>;
      formats: string[];
    }[];
    messages?: Record<string, { subject?: Record<string, string>; body?: Record<string, string> }>;
    agreements: {
      key: string;
      title: Record<string, string>;
      text?: Record<string, string>;
      url?: string;
      version: string;
    }[];
    reviewPools: {
      key: string;
      name: Record<string, string>;
      blindMode: "double" | "single" | "open";
      reviewsPerSubmission: number;
      guidelines?: Record<string, string>;
      criteria: {
        key: string;
        label: Record<string, string>;
        description?: Record<string, string>;
        min: number;
        max: number;
      }[];
      form: {
        comments: { description?: Record<string, string>; minWords?: number; maxWords?: number };
        chairNote: { enabled: boolean; description?: Record<string, string> };
        recommendation: { enabled: boolean; description?: Record<string, string> };
      };
    }[];
    submissionTypes: {
      key: string;
      name: Record<string, string>;
      reviewPool: string;
      blindMode?: "double" | "single" | "open";
    }[];
  };
};

const stored = async (page: Page, call: string) =>
  (await (await page.request.get(`/api/conferences/${call}/settings`)).json()) as Stored;

/** How each blind mode is said to a chair. */
const SHOWN = {
  double:
    "Anonymized: reviewers do not see who the authors are, or the answers marked as identifying (such as a link to the work)",
  single: "Reviewers see the authors' names and affiliations",
  open: "Reviewers see the authors' names, affiliations, bios and links",
};

/**
 * The format's panel on the public page of the call. That page shows one format at a time, so
 * the format is chosen first.
 */
async function shownFormat(page: Page) {
  const chooser = page.getByRole("combobox", { name: "Format", exact: true });
  const key = await chooser.locator("option", { hasText: FORMAT }).getAttribute("value");
  await chooser.selectOption(key ?? "");
  const panel = page.locator(".format-panel");
  await expect(panel.getByRole("heading", { level: 3, name: FORMAT })).toBeVisible();
  return panel;
}

async function openSettings(page: Page) {
  await page.goto(`/en/c/${CALL}/manage`);
  // By the menu of the conference's management pages (it was a button, "Conference
  // settings", on "Manage submissions").
  await page
    .getByRole("navigation", { name: "Conference management" })
    .getByRole("link", { name: "Settings" })
    .click();
  await expect(page).toHaveURL(new RegExp(`/en/c/${CALL}/settings$`));
  // A new page: its heading takes focus.
  await expect(page.getByRole("heading", { level: 1, name: "Conference settings" })).toBeFocused();
}

/** Review what was typed and save it; the page says so and takes focus there. */
async function reviewAndSave(page: Page) {
  await page.getByRole("button", { name: "Review changes" }).click();
  await expect(page.getByRole("heading", { name: "Review your changes" })).toBeFocused();
  await page.getByRole("button", { name: "Save changes" }).click();
  const status = page.getByRole("status");
  await expect(status).toHaveText("Settings saved.");
  await expect(status).toBeFocused();
}

const shownInBogota = (iso: string) =>
  new Intl.DateTimeFormat("en", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "America/Bogota",
  }).format(new Date(iso));

test.describe("conference settings", () => {
  // One chair, signed in once, for all of them: sign-in links are rationed per address.
  test.describe.configure({ mode: "serial" });
  let chair: Page;

  test.beforeAll(async ({ browser, request }) => {
    chair = await newPhone(browser);
    // Changed with spec 02, §1.11: the chair used to sign in on the sign-in page, and land on
    // "Your account". They now sign in on a page of the conference they chair.
    await signInOnManage(chair, request, "chair@example.org");
  });
  test.afterAll(() => chair.context().close());

  /*
   * "Manage conference" (spec 03, §1.9): the entry in the header, the list of the conferences
   * a person manages, and the one menu across a conference's management pages. Here because
   * this file has a chair signed in, who manages several conferences, submits and reviews:
   * nobody signs in for it. A track chair's menu is in smoke.spec.ts, which has one signed in.
   */
  test("the header leads a chair to the conferences they manage, and one menu goes across a conference's management pages", async () => {
    const header = chair.locator(".site-header");
    const entry = header.getByRole("link", { name: "Manage conference" });
    const menu = chair.getByRole("navigation", { name: "Conference management" });
    const current = menu.locator('[aria-current="page"]');
    /** Where each of some links is, in the order of the page: how the keyboard reaches them. */
    const places = (links: Locator) =>
      links.evaluateAll((all) =>
        all.map((a) => {
          const box = a.getBoundingClientRect();
          return { top: box.top, bottom: box.bottom, left: box.left, right: box.right };
        }),
      );
    /** Each is to the right of the one before on its row, or on a row below: as it is read. */
    const asSeen = (found: Awaited<ReturnType<typeof places>>) =>
      found.every((at, i) => {
        const before = found[i - 1];
        if (!before) return true;
        const sameRow = at.top < before.bottom && at.bottom > before.top;
        return sameRow ? at.left >= before.right - 1 : at.top >= before.bottom - 1;
      });

    // The chair of this file has proposals, reviews and conferences to manage: the header has
    // all three entries, in that order, each tall enough to tap, in the order they are seen.
    await chair.goto("/en/c/sandbox/manage");
    await expect(
      header.getByRole("navigation", { name: "Main menu" }).getByRole("link"),
    ).toHaveText(["My submissions", "My reviews", "Manage conference"]);
    for (const width of [390, 360]) {
      await chair.setViewportSize({ width, height: 844 });
      for (const link of await header.getByRole("link").all()) await expectTouchTarget(link);
      expect(asSeen(await places(header.getByRole("link")))).toBe(true);
      await expectNoHorizontalScroll(chair);
    }
    await chair.setViewportSize({ width: 390, height: 844 });

    // They manage more than one conference, so the entry leads to the list of them: each with
    // its name, its phase in words, and the way to its "Manage conference". As the server
    // lists them, which is newest first.
    const told = (await (await chair.request.get("/api/me/menu")).json()) as {
      manages: { count: number; open: string | null };
    };
    expect(told.manages.count).toBeGreaterThan(1);
    expect(told.manages.open).toBeNull();
    const mine = (
      (await (await chair.request.get("/api/me/conferences")).json()) as {
        conferences: { slug: string; title: Record<string, string>; phase: string }[];
      }
    ).conferences;
    expect(mine).toHaveLength(told.manages.count);
    expect(mine.map((k) => k.slug)).toEqual(
      expect.arrayContaining([CALL, "sandbox", "decisions-room"]),
    );
    await expect(entry).toHaveAttribute("href", "/en/manage");
    await entry.click();
    await expect(chair).toHaveURL(/\/en\/manage$/);
    await expect(
      chair.getByRole("heading", { level: 1, name: "Conferences you manage" }),
    ).toBeFocused();
    await expect(entry).toHaveAttribute("aria-current", "page");
    const cards = chair.locator("ul.cards > li");
    await expect(cards.getByRole("link")).toHaveText(mine.map((k) => k.title.en ?? ""));
    expect(
      await cards.getByRole("link").evaluateAll((all) => all.map((a) => a.getAttribute("href"))),
    ).toEqual(mine.map((k) => `/en/c/${k.slug}/manage`));
    const open = cards.filter({ has: chair.locator(`a[href="/en/c/${CALL}/manage"]`) });
    await expect(open).toContainText("Call for proposals open");
    await expectTouchTarget(open.getByRole("link"));
    await expectAccessibleInBothThemes(chair);
    await expectNoHorizontalScroll(chair);

    // One of them, opened from the list: "Manage conference", at the address it always had.
    // It is the overview: the conference's name, its phase with the way to move it, and the
    // figures. The list of proposals is not on it.
    await open.getByRole("link").click();
    await expect(chair).toHaveURL(new RegExp(`/en/c/${CALL}/manage$`));
    await expect(chair.getByRole("heading", { level: 1, name: "Manage conference" })).toBeFocused();
    const phase = chair.getByRole("region", { name: "Conference phase" });
    await expect(
      phase.getByText("The conference is in the phase “Call for proposals open”."),
    ).toBeVisible();
    await expect(phase.getByRole("button", { name: "Move to “In review”" })).toBeVisible();
    await expect(chair.getByText(/^Proposals received: \d+$/)).toBeVisible();
    await expect(chair.getByText(/^Showing \d+ of \d+/)).toHaveCount(0);
    await expect(chair.locator("ul.cards")).toHaveCount(0);
    await expect(chair.getByRole("link", { name: /^Download/ })).toHaveCount(0);
    // The header's entry is for the list, which is not this page.
    await expect(entry).not.toHaveAttribute("aria-current", "page");

    // The menu, under the conference's name: ten pages and, for someone who manages more
    // than one conference, the way to the list. In the order they are seen, each tall enough.
    const PAGES = [
      ["Manage conference", "manage", "Manage conference"],
      ["Submissions", "submissions", "Submissions"],
      ["Assignments", "assignments", "Assignments"],
      ["Decisions", "decisions", "Decisions"],
      ["People", "people", "People"],
      ["Settings", "settings", "Conference settings"],
      // The conference's own page (spec 06), which has a test of its own below.
      ["Conference page", "page", "Conference page"],
      // How the conference's pages look (spec 06, step 3), with a test of its own below too.
      ["Look", "look", "Look"],
      // What the artists said of their works, for the archive (spec 08): tried in
      // submission.spec.ts, where an artist has said something.
      ["Works for The NEXT", "works", "Works for The NEXT"],
      // The conference's test people (spec 04), which has a test of its own below.
      ["Test users", "test-users", "Test users"],
    ] as const;
    await expect(menu.getByRole("link")).toHaveText([
      ...PAGES.map((p) => p[0]),
      "Your conferences",
    ]);
    await expect(menu.getByRole("list")).toHaveCount(1);
    for (const width of [390, 360]) {
      await chair.setViewportSize({ width, height: 844 });
      for (const link of await menu.getByRole("link").all()) await expectTouchTarget(link);
      expect(asSeen(await places(menu.getByRole("link")))).toBe(true);
      await expectNoHorizontalScroll(chair);
    }
    await chair.setViewportSize({ width: 390, height: 844 });
    await expectAccessibleInBothThemes(chair);

    // It goes across the conference's management pages: each has it, with that page marked
    // and no other; and none has a link "back to the submissions" any more.
    for (const [item, at, heading] of PAGES) {
      await menu.getByRole("link", { name: item, exact: true }).click();
      await expect(chair, item).toHaveURL(new RegExp(`/en/c/${CALL}/${at}$`));
      await expect(chair.getByRole("heading", { level: 1, name: heading }), item).toBeFocused();
      await expect(current, item).toHaveText([item]);
      await expect(menu.getByRole("link"), item).toHaveCount(PAGES.length + 1);
      await expect(chair.getByRole("link", { name: "Back to the submissions" })).toHaveCount(0);
      await expectNoHorizontalScroll(chair);
    }
    // "Submissions" is the list, with its filters and its two exports, and no figures.
    await menu.getByRole("link", { name: "Submissions", exact: true }).click();
    await expect(chair.getByRole("heading", { level: 1, name: "Submissions" })).toBeFocused();
    await expect(chair.getByText(/^Showing \d+ of \d+/)).toBeVisible();
    await expect(chair.getByRole("form", { name: "Filters" })).toBeVisible();
    await expect(chair.getByRole("link", { name: "Download proposals (CSV)" })).toBeVisible();
    await expect(chair.getByRole("link", { name: "Download people (CSV)" })).toBeVisible();
    await expect(chair.getByText(/^Proposals received: \d+$/)).toHaveCount(0);
    await expect(chair.getByRole("region", { name: "Conference phase" })).toHaveCount(0);
    await expectAccessibleInBothThemes(chair);
    // And back to the list of conferences, from the menu.
    await menu.getByRole("link", { name: "Your conferences" }).click();
    await expect(chair).toHaveURL(/\/en\/manage$/);
    await expect(
      chair.getByRole("heading", { level: 1, name: "Conferences you manage" }),
    ).toBeFocused();
  });

  /*
   * Test users (spec 04). Here because this file has a chair signed in: nobody signs in for
   * it, which is the point of the feature. It is tried in a conference of its own
   * ("test-room", in review: its call is closed for everyone but its test people), which
   * nothing else reads, and it leaves that conference as it found it.
   */
  test("a chair views the conference as a test author and as a test reviewer, decides the test proposal, sends the test decisions and reads what the author is told, all kept apart, and resets", async () => {
    test.setTimeout(240_000);
    const ROOM = "test-room";
    const TITLE = "A test paper about attention";
    const REVIEWER = "Test reviewer 1 (Scientific committee)";
    const REVIEWER_ADDRESS = `${ROOM}.reviewer1.scientific@testpeople.invalid`;
    const REVIEW = `A test review, written while viewing as a reviewer: ${words(30)}.`;
    const runJob = async () =>
      expect((await chair.request.get("/api/_test/notifications/run")).ok()).toBe(true);
    /*
     * While the bar shows it covers the top of the page, so nothing that takes focus may land
     * under it (WCAG 2.2, 2.4.11 Focus Not Obscured): the top of whatever has focus is at or
     * below the bar's lower edge, whether the keyboard moved there or the app focused it.
     * Checked at a narrow phone, at this suite's own size and at a short landscape window:
     * the rule does not depend on a size, and where it once failed was a narrow one (the
     * browser brings a text field's first line clear of the bar, not the field's top edge).
     */
    const BAR_SIZES = [
      { width: 360, height: 740 },
      { width: 390, height: 844 },
      { width: 740, height: 360 },
    ];
    const clearOfBar = async (what: string) => {
      const at = await chair.evaluate(() => {
        const bar = document.querySelector(".acting-bar");
        const el = document.activeElement;
        if (!bar || !el || el === document.body) return null;
        const box = el.getBoundingClientRect();
        return {
          inBar: bar.contains(el),
          barBottom: bar.getBoundingClientRect().bottom,
          top: box.top,
          name: `${el.tagName.toLowerCase()} "${(el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 40)}"`,
        };
      });
      if (!at) throw new Error(`${what}: nothing has focus`);
      expect(at.barBottom, `${what}: the bar is shown`).toBeGreaterThan(40);
      if (at.inBar) return true;
      expect(at.top, `${what}: ${at.name} is under the bar`).toBeGreaterThanOrEqual(
        at.barBottom - 0.01,
      );
      return false;
    };
    /** Shift+Tab from the last control of the page's content up to the bar, checking each stop. */
    const backUpThePage = async (what: string) => {
      await chair
        .locator("main")
        .locator(
          "button:visible, a[href]:visible, input:visible, textarea:visible, summary:visible",
        )
        .last()
        .focus();
      await clearOfBar(`${what}: its last control`);
      for (let step = 1; step <= 150; step++) {
        await chair.keyboard.press("Shift+Tab");
        if (!(await clearOfBar(`${what}: ${step} back from its last control`))) continue;
        // One more: the link that skips to the content is placed at the top of the window when
        // it has focus, where the bar is. It is drawn in front of the bar, not under it.
        await chair.keyboard.press("Shift+Tab");
        const skip = await chair.evaluate(() => {
          const el = document.activeElement;
          if (!el) return null;
          const box = el.getBoundingClientRect();
          const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
          return { link: el.classList.contains("skip-link"), inFront: top === el };
        });
        expect(skip, `${what}: the skip link`).toEqual({ link: true, inFront: true });
        return step;
      }
      throw new Error(`${what}: the top of the page was never reached`);
    };
    // The committee that reviews a talk, read while the chair is still themselves.
    const pool = (await stored(chair, ROOM)).config.reviewPools.find((p) => p.key === "scientific");
    if (!pool) throw new Error("test-room has no scientific committee");
    const header = chair.locator(".site-header");
    const bar = chair.locator(".acting-bar");
    const menu = chair.getByRole("navigation", { name: "Conference management" });
    const back = chair.getByRole("button", { name: "Return to yourself" });
    const headerHeight = async () => Math.round((await header.boundingBox())?.height ?? 0);

    // The page, by the menu of the conference's management pages.
    await chair.goto(`/en/c/${ROOM}/manage`);
    await menu.getByRole("link", { name: "Test users" }).click();
    await expect(chair).toHaveURL(new RegExp(`/en/c/${ROOM}/test-users$`));
    await expect(chair.getByRole("heading", { level: 1, name: "Test users" })).toBeFocused();
    await expect(menu.locator('[aria-current="page"]')).toHaveText(["Test users"]);
    // It says in plain words what test users are, and that nothing of theirs leaves.
    await expect(
      chair.getByText(/^Test users are people built into this conference/),
    ).toBeVisible();
    await expect(chair.getByText(/No email about it leaves the system/)).toBeVisible();
    const authors = chair.getByRole("region", { name: "Test authors" }).getByRole("listitem");
    await expect(authors).toHaveCount(2);
    await expect(authors.first()).toContainText("Test author 1");
    await expect(authors.first()).toContainText(`${ROOM}.author1@testpeople.invalid`);
    const viewAs = chair.getByRole("button", { name: "View as Test author 1" });
    await expectTouchTarget(viewAs);
    await expectTouchTarget(chair.getByRole("button", { name: "View as Test author 2" }));
    await expect(chair.getByText("No email has been kept yet.")).toBeVisible();
    // No bar yet: nobody is viewing as anyone.
    await expect(bar).toBeHidden();
    await expectAccessibleInBothThemes(chair);
    await expectNoHorizontalScroll(chair);
    await chair.setViewportSize({ width: 360, height: 740 });
    await expectNoHorizontalScroll(chair);
    await chair.setViewportSize({ width: 390, height: 844 });
    const rowsBefore = await headerHeight();

    // Another tab of the same browser is on the chairs' overview of the conference.
    const other = await chair.context().newPage();
    await other.goto(`/en/c/${ROOM}/manage`);
    await expect(other.getByText("Proposals received: 0")).toBeVisible();

    // "View as": no email, no second sign-in. The chair is the test author on every page,
    // and lands where an author begins. The conference is in review, so its call is closed
    // for everyone else; a test author starts all the same.
    await viewAs.click();
    await expect(chair).toHaveURL(new RegExp(`/en/c/${ROOM}/submit$`));
    await expect(chair.getByRole("heading", { level: 1, name: "Choose a format" })).toBeVisible();
    await expect(chair.getByText("This call is not open for submissions.")).toHaveCount(0);
    // One line at the top says who they are viewing as and where, with the way back. It is
    // announced when it appears, stays in view, and gives the header no more rows.
    await expect(bar).toHaveAttribute("role", "status");
    await expect(bar).toContainText("Viewing as Test author 1");
    await expect(bar).toContainText("Test room");
    await expectTouchTarget(back);
    expect((await bar.boundingBox())?.height ?? 99).toBeLessThanOrEqual(48);
    expect(await headerHeight()).toBeLessThanOrEqual(rowsBefore);
    await expect(
      header.getByRole("link", { name: "Your account: Test author 1", exact: true }),
    ).toBeVisible();
    // Nothing of the chair's: no "Manage conference" in the header, and the chairs' pages
    // say no.
    await expect(header.getByRole("link", { name: "Manage conference" })).toHaveCount(0);
    await expectAccessibleInBothThemes(chair);
    for (const width of [360, 390]) {
      await chair.setViewportSize({ width, height: 844 });
      await expectNoHorizontalScroll(chair);
      await expect(back).toBeInViewport({ ratio: 1 });
    }
    // The other tab went on showing nothing of the chair's (spec 02, §1.13): it started
    // again, as the test author, to whom the overview is refused.
    await expect(other.getByRole("alert")).toHaveText("You do not chair this conference.");
    await expect(other.getByText(/^Proposals received/)).toHaveCount(0);
    await expect(other.locator(".acting-bar")).toContainText("Viewing as Test author 1");
    await chair.goto(`/en/c/${ROOM}/test-users`);
    await expect(chair.getByRole("alert")).toHaveText(
      "Only the chairs of this conference can use its test users.",
    );
    await expect(bar).toContainText("Viewing as Test author 1");

    // The test author starts a talk and sends it in, while the bar shows.
    await chair.goto(`/en/c/${ROOM}/submit`);
    await chair
      .getByRole("list", { name: "Format" })
      .getByRole("button", { name: /^Individual talk · / })
      .click();
    await chair.getByRole("radio", { name: "In person" }).check();
    await chair.getByRole("button", { name: /^Start: / }).click();
    await expect(chair).toHaveURL(/\/en\/s\/[0-9a-f-]+$/);
    const proposal = new URL(chair.url()).pathname;
    // Nothing that takes focus is under the bar: the list of problems after a refused submit,
    // which the app focuses itself, and every control on the way back up with Shift+Tab.
    await expect(chair.getByRole("checkbox", { name: /^I accept:/ }).first()).toBeVisible();
    for (const box of await chair.getByRole("checkbox", { name: /^I accept:/ }).all()) {
      await box.check();
    }
    for (const size of BAR_SIZES) {
      const form = `the proposal's form at ${size.width} x ${size.height}`;
      await chair.setViewportSize(size);
      // Nothing is filled in yet: the submit is refused, and the list of problems takes focus.
      await chair.getByRole("button", { name: "Submit proposal" }).focus();
      await chair.getByRole("button", { name: "Submit proposal" }).click();
      await expect(chair.locator(".error-summary")).toBeFocused();
      await clearOfBar(`${form}: the list of problems`);
      expect(await backUpThePage(form)).toBeGreaterThan(5);
    }
    await chair.setViewportSize({ width: 390, height: 844 });
    await chair.getByLabel("Title").fill(TITLE);
    await chair.getByLabel("Abstract", { exact: false }).first().fill(words(260));
    await chair.getByRole("button", { name: "Save draft" }).click();
    await expect(chair.getByText("Saved.", { exact: true })).toBeVisible();
    for (const box of await chair.getByRole("checkbox", { name: /^I accept:/ }).all()) {
      await box.check();
    }
    await chair.getByRole("button", { name: "Submit proposal" }).click();
    await expect(chair.getByText("Submitted. A receipt is on its way")).toBeVisible();
    await expect(bar).toContainText("Viewing as Test author 1");
    // It is theirs, in "My submissions", which the header now offers them.
    await header.getByRole("link", { name: "My submissions" }).click();
    await expect(chair.getByRole("link", { name: TITLE })).toBeVisible();

    // "Return to yourself": the chair again, back where the test users are; the bar is gone.
    await back.click();
    await expect(chair).toHaveURL(new RegExp(`/en/c/${ROOM}/test-users$`));
    await expect(chair.getByRole("heading", { level: 1, name: "Test users" })).toBeVisible();
    await expect(bar).toBeHidden();
    await expect(header.getByRole("link", { name: "Manage conference" })).toBeVisible();
    // The other tab is the chair's again too, and its figures do not count the test proposal.
    await expect(other.getByText("Proposals received: 0")).toBeVisible();
    await expect(other.locator(".acting-bar")).toBeHidden();
    await other.close();

    // The receipt the test author was sent was kept, and never left: the chair reads it here,
    // exactly as an author would get it.
    const kept = chair.getByRole("region", { name: "Mail to test people" });
    const receipt = kept.getByRole("listitem").filter({ hasText: "proposal received" });
    await expect(receipt).toHaveCount(1);
    await expect(receipt).toContainText("To Test author 1");
    await receipt.locator("summary").click();
    await expect(receipt).toContainText(TITLE);
    await expectTouchTarget(receipt.locator("summary"));
    const sent = await chair.request.get(
      `/api/_test/outbox/latest?to=${encodeURIComponent(`${ROOM}.author1@testpeople.invalid`)}`,
    );
    // The mail system was handed nothing for that address.
    expect(sent.ok() ? await sent.json() : null).toBeNull();
    await expectAccessibleInBothThemes(chair);
    await expectNoHorizontalScroll(chair);

    // "Submissions" shows it without the chair pressing anything: in a group of its own above
    // the filters and the list, under a heading, with a sentence that says what it is, and
    // under its label. (Changed on purpose. The test proposals were behind a filter, a
    // checkbox "Test proposals" that had to be found and ticked, and then took the list's
    // place, without the exports. The page has no checkbox now.)
    await menu.getByRole("link", { name: "Submissions", exact: true }).click();
    await expect(chair.getByRole("heading", { level: 1, name: "Submissions" })).toBeFocused();
    const testGroup = chair.getByRole("region", { name: "Test proposals" });
    await expect(
      testGroup.getByRole("heading", { level: 2, name: "Test proposals" }),
    ).toBeVisible();
    await expect(
      testGroup.getByText(
        "These were sent in by this conference's test users. They are counted nowhere and are in no export. A test author's draft appears here once it is sent in.",
      ),
    ).toBeVisible();
    await expect(chair.getByRole("checkbox")).toHaveCount(0);
    const card = testGroup.getByRole("listitem");
    await expect(card).toHaveCount(1);
    await expect(card.getByRole("heading", { level: 3, name: TITLE })).toBeVisible();
    await expect(card.locator(".test-badge")).toHaveText("Test");
    await expect(card).toContainText("Individual talk · Submitted");
    await expect(card).toContainText("Test author 1");
    // Told apart by more than its colours: the heading, the label, and a dashed line around.
    expect(await testGroup.evaluate((el) => getComputedStyle(el).borderTopStyle)).toBe("dashed");
    // The list is as it was, of real proposals only, of which this conference has none: its
    // count, its two exports (which ask for no test proposal), and no card outside the group.
    const filters = chair.getByRole("form", { name: "Filters" });
    const showing = chair.getByText(/^Showing \d+ of \d+/);
    await expect(showing).toHaveText("Showing 0 of 0");
    await expect(chair.locator("ul.cards > li")).toHaveCount(1);
    for (const name of ["Download proposals (CSV)", "Download people (CSV)"]) {
      const file = chair.getByRole("link", { name });
      await expect(file).toBeVisible();
      expect(await file.getAttribute("href")).toMatch(/\.csv\?status=submitted$/);
    }
    expect(
      (
        (await (await chair.request.get(`/api/conferences/${ROOM}/overview`)).json()) as {
          total: number;
        }
      ).total,
    ).toBe(0);
    // The group is above the filters, which are not about it: whatever they are set to, it
    // shows every test proposal that was sent in.
    expect((await testGroup.boundingBox())?.y ?? 9999).toBeLessThan(
      (await filters.boundingBox())?.y ?? 0,
    );
    await filters.getByLabel("Status").selectOption({ label: "Withdrawn" });
    await filters.getByRole("button", { name: "Apply filters" }).click();
    await expect(chair.getByRole("link", { name: "Download proposals (CSV)" })).toHaveAttribute(
      "href",
      /\.csv\?status=withdrawn$/,
    );
    await expect(showing).toHaveText("Showing 0 of 0");
    await expect(card).toHaveCount(1);
    await expect(card).toContainText("Individual talk · Submitted");
    // The way to where they are removed is a link, big enough for a finger.
    const toReset = testGroup.getByRole("link", {
      name: "To remove them: “Reset test data”, on the page “Test users”",
    });
    await expectTouchTarget(toReset);
    await expect(toReset).toHaveAttribute("href", `/en/c/${ROOM}/test-users#test-reset`);
    await expectTouchTarget(card.getByRole("link", { name: TITLE }));
    await expectAccessibleInBothThemes(chair);
    for (const width of [360, 390]) {
      await chair.setViewportSize({ width, height: 844 });
      await expectNoHorizontalScroll(chair);
    }
    // Its page, for a chair: labelled, and said to be a test proposal.
    await card.getByRole("link", { name: TITLE }).click();
    await expect(chair).toHaveURL(new RegExp(`${proposal}$`));
    await expect(chair.getByRole("heading", { level: 1, name: TITLE })).toBeVisible();
    await expect(chair.locator("main .test-badge")).toHaveText("Test");
    await expect(chair.getByText(/^This is a test proposal, made by a test user\./)).toBeVisible();
    await expect(chair.getByRole("alert")).toHaveCount(0);
    // Its reviewers are assigned here, as a real proposal's are: the test reviewers of its
    // committee are offered, and nobody else. The section says what a test proposal's are.
    const reviewers = chair.getByRole("region", { name: "Reviewers" });
    await expect(
      reviewers.getByText(
        /^This is a test proposal: only the test reviewers of its committee can be assigned to it\./,
      ),
    ).toBeVisible();
    await expect(reviewers.getByText(/anonymized: without the authors' names/)).toBeVisible();
    const offered = reviewers
      .getByRole("list", { name: "Assign a reviewer" })
      .getByRole("listitem");
    await expect(offered).toHaveCount(2);
    await expect(offered.first()).toContainText(REVIEWER);
    await expect(offered.first()).toContainText(REVIEWER_ADDRESS);
    await expect(offered.nth(1)).toContainText("Test reviewer 2 (Scientific committee)");
    const assign = reviewers.getByRole("button", { name: `Assign ${REVIEWER} to this proposal` });
    await expectTouchTarget(assign);
    await expectAccessibleInBothThemes(chair);
    await expectNoHorizontalScroll(chair);
    await assign.click();
    await expect(reviewers.getByRole("status").first()).toHaveText(
      `${REVIEWER} is now a reviewer of this proposal.`,
    );
    await expect(offered).toHaveCount(1);

    // "View as" a test reviewer: listed under its committee, and it lands on "My reviews".
    await chair.goto(`/en/c/${ROOM}/test-users`);
    const testReviewers = chair.getByRole("region", { name: "Test reviewers" });
    await expect(testReviewers.getByRole("heading", { level: 3 })).toHaveText([
      "Scientific committee",
      "Artistic committee",
    ]);
    await expect(testReviewers.getByRole("listitem")).toHaveCount(4);
    await expect(
      testReviewers.getByRole("list", { name: "Scientific committee" }).getByRole("listitem"),
    ).toHaveText([new RegExp(`^${REVIEWER.replace(/[()]/g, "\\$&")}`), /^Test reviewer 2/]);
    const asReviewer = chair.getByRole("button", { name: `View as ${REVIEWER}` });
    await expectTouchTarget(asReviewer);
    await expectAccessibleInBothThemes(chair);
    for (const width of [360, 390]) {
      await chair.setViewportSize({ width, height: 844 });
      await expectNoHorizontalScroll(chair);
    }
    await asReviewer.click();
    await expect(chair).toHaveURL(/\/en\/reviews$/);
    await expect(chair.getByRole("heading", { level: 1, name: "My reviews" })).toBeVisible();
    // The bar is still one line with the longer name, the way back in view, at both widths.
    await expect(bar).toContainText(`Viewing as ${REVIEWER}`);
    for (const width of [360, 390]) {
      await chair.setViewportSize({ width, height: 844 });
      expect((await bar.boundingBox())?.height ?? 99).toBeLessThanOrEqual(48);
      await expect(back).toBeInViewport({ ratio: 1 });
      await expectNoHorizontalScroll(chair);
    }
    await expect(header.getByRole("link", { name: "Manage conference" })).toHaveCount(0);
    // Their own choice about emails, made while acting: an email for each new assignment.
    await chair.goto("/en/me");
    const emails = chair.getByRole("region", { name: "Emails about reviewing" });
    await emails
      .getByRole("group", { name: "When proposals are assigned to you" })
      .getByRole("radio", { name: "An email for each one" })
      .check();
    await emails.getByRole("button", { name: /^Save email choices for / }).click();
    await expect(emails.getByRole("status")).toHaveText(/^Your email choices for .* are saved\.$/);

    // The list has the test proposal, though no real reviewer could write a review of anything
    // differently: it is open, and says what is not started.
    await chair.goto("/en/reviews");
    const mine = chair.locator("li.card").filter({ hasText: TITLE });
    await expect(mine).toHaveCount(1);
    await expect(mine.locator(".badge")).toHaveText("Not started");
    await expectAccessibleInBothThemes(chair);
    await mine.getByRole("link").click();
    // Read as the scientific committee reads: anonymized. The title and the abstract, a line
    // that says why nobody is named, and no name or address of the test author.
    await expect(chair).toHaveURL(new RegExp(`${proposal}$`));
    await expect(chair.getByRole("heading", { level: 1, name: TITLE })).toBeVisible();
    await expect(
      chair.getByText(
        "You are reading this proposal as one of its reviewers. The review is anonymized: the authors' names are not shown.",
      ),
    ).toBeVisible();
    await expect(chair.getByRole("heading", { name: "People" })).toHaveCount(0);
    await expect(chair.locator("main")).not.toContainText("Test author");
    await expect(chair.locator("main")).not.toContainText("@testpeople.invalid");
    // The review: a draft first, then sent, and changed afterwards.
    const review = chair.getByRole("region", { name: "Your review" });
    const said = review.getByRole("status");
    const comments = review.getByLabel("Comments for the authors");
    // Here too nothing that takes focus is under the bar: the list of what a review still
    // needs, after a refused send, and every control on the way back up the page.
    for (const size of BAR_SIZES) {
      const form = `the review form at ${size.width} x ${size.height}`;
      await chair.setViewportSize(size);
      await review.getByRole("button", { name: "Send review" }).focus();
      await review.getByRole("button", { name: "Send review" }).click();
      await expect(review.getByRole("alert")).toBeFocused();
      await clearOfBar(`${form}: the list of problems`);
      expect(await backUpThePage(form)).toBeGreaterThan(5);
    }
    await chair.setViewportSize({ width: 390, height: 844 });
    await comments.fill(words(3));
    await review.getByRole("button", { name: "Save draft" }).click();
    await expect(said).toHaveText(/^Draft saved\./);
    for (const criterion of pool.criteria) {
      await review
        .getByRole("group", { name: criterion.label.en ?? "", exact: true })
        .getByRole("radio", { name: String(criterion.max), exact: true })
        .check();
    }
    await review
      .getByRole("group", { name: "Your recommendation" })
      .getByRole("radio", { name: "Accept" })
      .check();
    await comments.fill(REVIEW);
    await review.getByRole("button", { name: "Send review" }).click();
    await expect(said).toHaveText(/^Your review was sent\. The chairs can read it now\./);
    await expectTouchTarget(review.getByRole("button", { name: "Change my review" }));
    await expectAccessibleInBothThemes(chair);
    await expectNoHorizontalScroll(chair);
    await chair.goto("/en/reviews");
    await expect(mine.locator(".badge")).toHaveText("Sent");

    // Back to themselves. The chair reads the review on the test proposal's page, with who
    // wrote it, and the email the reviewer would have got among the kept mail.
    await back.click();
    await expect(chair).toHaveURL(new RegExp(`/en/c/${ROOM}/test-users$`));
    await expect(bar).toBeHidden();
    await runJob();
    await chair.reload();
    const assignment = kept.getByRole("listitem").filter({ hasText: "assigned to you for review" });
    await expect(assignment).toHaveCount(1);
    await expect(assignment).toContainText(`To ${REVIEWER}`);
    await assignment.locator("summary").click();
    await expect(assignment).toContainText("Newly assigned: 1");
    const handed = await chair.request.get(
      `/api/_test/outbox/latest?to=${encodeURIComponent(REVIEWER_ADDRESS)}`,
    );
    expect(handed.ok() ? await handed.json() : null).toBeNull();
    await chair.goto(`${proposal}#reviewers`);
    const theirs = reviewers
      .getByRole("list", { name: "Reviewers", exact: true })
      .getByRole("listitem")
      .filter({ hasText: REVIEWER });
    await expect(theirs).toHaveCount(1);
    await expect(theirs).toContainText(REVIEW);
    await expect(theirs).toContainText("Accept");
    // A sent review keeps its reviewer, as for any proposal.
    await expect(theirs.getByRole("button", { name: /^Remove from this proposal/ })).toHaveCount(0);
    await expectAccessibleInBothThemes(chair);
    await expectNoHorizontalScroll(chair);
    // Its decision is a test, recorded here as a real one is: the section says so, and how
    // it is sent. Recording it tells nobody.
    const decision = chair.getByRole("region", { name: "Decision" });
    await expect(
      decision.getByText(
        /^This is a test decision, on a test proposal\. Recording it here tells nobody\./,
      ),
    ).toBeVisible();
    await decision.getByRole("radio", { name: "Accept", exact: true }).check();
    const record = decision.getByRole("button", { name: "Record this decision" });
    await expectTouchTarget(record);
    await record.click();
    await expect(decision.getByRole("status").first()).toHaveText(
      "Recorded: accept. Nobody was told.",
    );
    await expect(
      decision.getByText("It is sent from the page “Test users”, with “Send the test decisions”.", {
        exact: false,
      }),
    ).toBeVisible();
    await expectAccessibleInBothThemes(chair);
    await expectNoHorizontalScroll(chair);
    // The real Decisions page knows nothing of it: nothing to decide, and nothing to send.
    await chair.goto(`/en/c/${ROOM}/decisions`);
    await expect(chair.getByRole("heading", { level: 1, name: "Decisions" })).toBeVisible();
    await expect(chair.locator("main")).not.toContainText(TITLE);
    const realSend = (await (
      await chair.request.get(`/api/conferences/${ROOM}/decisions/send`)
    ).json()) as { accepted: number; people: number; undecided: number };
    expect([realSend.accepted, realSend.people, realSend.undecided]).toEqual([0, 0, 0]);

    // "Send the test decisions", on "Test users": a step of its own. The page tells the whole
    // road in three steps; the link from the proposal's Decision section leads to the send.
    await chair.goto(`${proposal}#decision`);
    await decision.getByRole("link", { name: "Test users: send the test decisions" }).click();
    await expect(chair).toHaveURL(new RegExp(`/en/c/${ROOM}/test-users#send-decisions$`));
    await expect(
      chair
        .getByRole("region", { name: "Try the whole road, in three steps" })
        .getByRole("listitem"),
    ).toHaveCount(3);
    const send = chair.getByRole("region", { name: "Send the test decisions" });
    await expect(send.getByText(/Nothing leaves the system/)).toBeVisible();
    await expect(send.getByText(/No real proposal is counted, changed or told\./)).toBeVisible();
    const openSend = send.getByRole("button", { name: "Send the test decisions" });
    await expectTouchTarget(openSend);
    await openSend.click();
    // The confirmation, in its place: the numbers, and the three emails as they will read.
    await expect(send.getByRole("heading", { name: "Send these test decisions?" })).toBeFocused();
    await expect(send.getByText("Proposals that will be told “accepted”: 1")).toBeVisible();
    await expect(send.getByText("People who will be emailed: 1")).toBeVisible();
    await expect(
      send.getByText("These numbers count this conference's test proposals only.", {
        exact: false,
      }),
    ).toBeVisible();
    await expect(send.locator("figure.email-preview")).toHaveCount(3);
    const yesSend = send.getByRole("button", { name: "Yes, send the test decisions" });
    await expectTouchTarget(yesSend);
    await expectAccessibleInBothThemes(chair);
    for (const width of [360, 390]) {
      await chair.setViewportSize({ width, height: 844 });
      await expectNoHorizontalScroll(chair);
    }
    await yesSend.click();
    await expect(send.getByRole("status").first()).toHaveText(
      "The decisions were sent. Accepted: 1. On the waiting list: 0. Not accepted: 0. People emailed: 1.",
    );
    await expect(send.getByText(/^No test decision is waiting to be sent\./)).toBeVisible();
    // What the author is told was kept, with the reviewer's comments quoted as real ones are:
    // under a number, and with no name.
    const toldMail = kept.getByRole("listitem").filter({ hasText: "To Test author 1" }).first();
    await toldMail.locator("summary").click();
    await expect(toldMail).toContainText(TITLE);
    await expect(toldMail).toContainText("Reviewer 1");
    await expect(toldMail).toContainText(REVIEW);
    await expect(toldMail).not.toContainText("Test reviewer");
    const handedAuthor = await chair.request.get(
      `/api/_test/outbox/latest?kind=decision_accepted&to=${encodeURIComponent(`${ROOM}.author1@testpeople.invalid`)}`,
    );
    expect(handedAuthor.ok() ? await handedAuthor.json() : null).toBeNull();
    await expectAccessibleInBothThemes(chair);
    await expectNoHorizontalScroll(chair);
    // Viewing as the test author: the proposal's page shows the decision and the comments.
    await viewAs.click();
    await expect(chair).toHaveURL(new RegExp(`/en/c/${ROOM}/submit$`));
    await chair.goto(proposal);
    const told = chair.getByRole("region", { name: "Decision" });
    await expect(told.getByText("This proposal has been accepted.")).toBeVisible();
    await expect(
      told.getByRole("heading", { level: 3, name: "Comments from the reviewers" }),
    ).toBeVisible();
    await expect(told).toContainText(REVIEW);
    await expect(chair.locator("main")).not.toContainText("Test reviewer");
    await expectAccessibleInBothThemes(chair);
    await expectNoHorizontalScroll(chair);
    await back.click();
    await expect(chair).toHaveURL(new RegExp(`/en/c/${ROOM}/test-users$`));
    // And its reviewer learns nothing of the outcome: their list says what it said.
    await asReviewer.click();
    await expect(chair).toHaveURL(/\/en\/reviews$/);
    await expect(mine.locator(".badge")).toHaveText("Sent");
    await expect(chair.locator("main")).not.toContainText(/accepted/i);
    await back.click();
    await expect(chair).toHaveURL(new RegExp(`/en/c/${ROOM}/test-users$`));

    // The real pages know nothing of it: no proposal waits for reviewers, and nobody reviews.
    await chair.goto(`/en/c/${ROOM}/assignments`);
    await expect(chair.getByRole("heading", { level: 1, name: "Assignments" })).toBeVisible();
    await expect(chair.locator("main")).not.toContainText(TITLE);
    await expect(chair.locator("main")).not.toContainText("Test reviewer");
    await chair.goto(`/en/c/${ROOM}/people`);
    await expect(chair.getByRole("heading", { level: 1, name: "People" })).toBeVisible();
    await expect(chair.locator("main")).not.toContainText("Test reviewer");
    await expect(chair.locator("main")).not.toContainText("@testpeople.invalid");

    // "Submissions" still has the test proposal in its group, now that it is accepted: the
    // list's filter, which begins at "Submitted", is not about the group. Its link leads to
    // where test data is removed, and the part of the page it names takes the focus.
    await chair.goto(`/en/c/${ROOM}/submissions`);
    await expect(card).toHaveCount(1);
    await expect(card).toContainText("Individual talk · Accepted");
    await expect(chair.getByText(/^Showing \d+ of \d+/)).toHaveText("Showing 0 of 0");
    await toReset.click();
    await expect(chair).toHaveURL(new RegExp(`/en/c/${ROOM}/test-users#test-reset$`));
    await expect(chair.getByRole("heading", { level: 2, name: "Reset test data" })).toBeFocused();

    // "Reset test data" asks first, in its place, and says what will go.
    const reset = chair.getByRole("button", { name: "Reset test data" });
    await expectTouchTarget(reset);
    await reset.click();
    await expect(
      chair.getByRole("heading", { name: "Remove the test data of this conference?" }),
    ).toBeFocused();
    await expect(
      chair.getByText("Test proposals: 1. Kept emails: 3. They cannot be brought back."),
    ).toBeVisible();
    const yes = chair.getByRole("button", { name: "Yes, remove it" });
    await expectTouchTarget(yes);
    await expectAccessibleInBothThemes(chair);
    // Cancelling removes nothing, and gives the focus back to the button.
    await chair.getByRole("button", { name: "Cancel" }).click();
    await expect(reset).toBeFocused();
    await expect(kept.getByRole("listitem")).toHaveCount(3);
    await reset.click();
    await yes.click();
    const done = chair.getByText("Removed. Test proposals: 1. Kept emails: 3.");
    await expect(done).toBeFocused();
    await expect(chair.getByText("No email has been kept yet.")).toBeVisible();
    // The test people are still there, and the proposal is gone for good, with its review:
    // the test reviewer's list is empty again, and their choice about emails as it began.
    await expect(authors).toHaveCount(2);
    await expect(testReviewers.getByRole("listitem")).toHaveCount(4);
    await asReviewer.click();
    await expect(chair).toHaveURL(/\/en\/reviews$/);
    await expect(chair.locator("li.card")).toHaveCount(0);
    const choices = (await (await chair.request.get("/api/me/notifications")).json()) as {
      conferences: { reviewer: { assignments: string } | null }[];
    };
    expect(choices.conferences.map((k) => k.reviewer?.assignments)).toEqual(["daily"]);
    await back.click();
    await expect(chair).toHaveURL(new RegExp(`/en/c/${ROOM}/test-users$`));
    expect(
      (await chair.request.get(`/api${proposal.replace("/en/s/", "/submissions/")}`)).status(),
    ).toBe(404);
    await reset.click();
    await expect(chair.getByText("There is no test data to remove.")).toBeFocused();
    // And "Submissions" has no group of test proposals any more, only its list. (The list does
    // not wait for the test proposals, so this is said once their answer is in and drawn: the
    // server has none to give.)
    const noTests = chair.waitForResponse(
      (r) => new URL(r.url()).searchParams.get("test") === "true",
    );
    await menu.getByRole("link", { name: "Submissions", exact: true }).click();
    await expect(chair.getByText(/^Showing \d+ of \d+/)).toHaveText("Showing 0 of 0");
    expect(((await (await noTests).json()) as { items: unknown[] }).items).toEqual([]);
    await drawnAfter(chair, noTests);
    await expect(testGroup).toHaveCount(0);
    await expect(chair.getByRole("heading", { name: "Test proposals" })).toHaveCount(0);
    await expect(chair.locator(".test-badge")).toHaveCount(0);
    await expect(chair.getByRole("checkbox")).toHaveCount(0);
    await expectAccessibleInBothThemes(chair);
  });

  /*
   * A practice conference (spec 07). Here because this file has a chair signed in, who chairs
   * the open test call and so its practice copy (`elo2027-open-practice`, seeded as the
   * `copy-conference` command makes one): nobody signs in for it. What a visitor is shown
   * and is not is in page.spec.ts, where nobody is signed in at all.
   */
  test("a practice conference is shown to its chair, marked, among the conferences and among what they manage; every screen of it says that it is one, a proposal's form in each language too; and what is theirs in it is marked among their own", async ({
    browser,
  }) => {
    test.setTimeout(180_000);
    const PRACTICE = "elo2027-open-practice";
    const origin = new URL(chair.url()).origin;
    const SAYS =
      "This is a practice conference: nothing sent here is real, and nothing will be considered.";
    const banner = chair.getByRole("complementary", { name: "Practice conference" });
    type Listed = { conferences: { slug: string; practice?: boolean }[] };

    // The list of conferences this chair is given has it, marked, and marks no other.
    const list = (await (await chair.request.get("/api/conferences")).json()) as Listed;
    expect(list.conferences.filter((k) => k.practice).map((k) => k.slug)).toEqual([PRACTICE]);
    // The front page lists it among the others, marked, and features a real conference.
    await chair.goto("/en/");
    await expect(chair.getByRole("heading", { level: 1 })).toBeVisible();
    const listed = chair
      .locator("ul.cards > li")
      .filter({ has: chair.locator(`a[href="/en/c/${PRACTICE}"]`) });
    await expect(listed).toHaveCount(1);
    await expect(listed.locator(".practice-badge")).toHaveText("Practice");
    await expect(chair.locator(".practice-badge")).toHaveCount(1);
    // The front page is no screen of it: no banner there.
    await expect(banner).toHaveCount(0);

    // "Manage conference": in the list of what they manage, marked; no other is.
    await chair.goto("/en/manage");
    await expect(
      chair.getByRole("heading", { level: 1, name: "Conferences you manage" }),
    ).toBeVisible();
    const managed = chair
      .locator("ul.cards > li")
      .filter({ has: chair.locator(`a[href="/en/c/${PRACTICE}/manage"]`) });
    await expect(managed.locator(".practice-badge")).toHaveText("Practice");
    await expect(chair.locator(".practice-badge")).toHaveCount(1);
    await expect(banner).toHaveCount(0);
    await expectAccessibleInBothThemes(chair);

    // Every management screen of it begins with the banner, and its heading is described by it.
    await managed.getByRole("link").click();
    await expect(chair).toHaveURL(new RegExp(`/en/c/${PRACTICE}/manage$`));
    await expect(banner).toContainText(SAYS);
    await expect(banner.getByRole("link")).toHaveAttribute("href", `/en/c/${CALL}`);
    await expect(
      chair.getByRole("heading", { level: 1, name: "Manage conference" }),
    ).toHaveAccessibleDescription(new RegExp(`^${SAYS.replace(/[.]/g, "\\.")}`));
    for (const screen of [
      "submissions",
      "settings",
      "people",
      "page",
      "look",
      "works",
      "assignments",
      "decisions",
      "test-users",
      "submit",
    ]) {
      await chair.goto(`/en/c/${PRACTICE}/${screen}`);
      await expect(chair.getByRole("heading", { level: 1 }), screen).toBeVisible();
      await expect(banner, screen).toContainText(SAYS);
      await expect(chair.getByRole("heading", { level: 1 }), screen).toHaveAccessibleDescription(
        /^This is a practice conference/,
      );
    }
    // The same screens of the real conference have none.
    await chair.goto(`/en/c/${CALL}/settings`);
    await expect(chair.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(banner).toHaveCount(0);

    // The settings screen shows each email as it would be sent from here: with the mark.
    await chair.goto(`/en/c/${PRACTICE}/settings`);
    await expect(chair.getByRole("heading", { level: 1 })).toBeVisible();
    const subjects = chair.locator(".email-preview .email-subject");
    await expect(subjects.first()).toBeAttached();
    for (const [lang, mark] of [
      ["en", "[Practice] "],
      ["es", "[Práctica] "],
      ["pt", "[Treino] "],
    ] as const) {
      const shown = await chair
        .locator(`.email-preview .email-subject[lang="${lang}"]`)
        .allTextContents();
      expect(shown.length, lang).toBeGreaterThan(3);
      expect(
        shown.filter((subject) => !subject.startsWith(mark)),
        lang,
      ).toEqual([]);
    }

    // A proposal started there: its form is a screen of the practice conference, in each
    // language, though its address does not name the conference.
    const k = (await (await chair.request.get(`/api/conferences/${PRACTICE}`)).json()) as {
      practice?: boolean;
      config: { submissionTypes: { key: string }[] };
    };
    expect(k.practice).toBe(true);
    const started = await chair.request.post(`/api/conferences/${PRACTICE}/submissions`, {
      data: { typeKey: k.config.submissionTypes[0]?.key, language: "en" },
      headers: { origin },
    });
    expect(started.status(), await started.text()).toBe(201);
    const proposal = (await started.json()) as { id: string; version: number };
    try {
      for (const [lang, says] of [
        ["en", SAYS],
        [
          "es",
          "Este es un congreso de práctica: nada de lo que se envíe aquí es real, y nada será tenido en cuenta.",
        ],
        [
          "pt",
          "Este é um congresso de treino: nada do que for enviado aqui é real, e nada será considerado.",
        ],
      ] as const) {
        await chair.goto(`/${lang}/s/${proposal.id}`);
        await expect(chair.getByRole("heading", { level: 1 }), lang).toBeVisible();
        await expect(chair.locator(".practice-banner"), lang).toContainText(says);
        await expect(chair.locator(".practice-banner a"), lang).toHaveAttribute(
          "href",
          `/${lang}/c/${CALL}`,
        );
        await expect(chair.getByRole("heading", { level: 1 }), lang).toHaveAccessibleDescription(
          new RegExp(`^${says.replace(/[.]/g, "\\.")}`),
        );
      }
      await chair.goto(`/en/s/${proposal.id}`);
      await expect(banner).toContainText(SAYS);
      await expectAccessibleInBothThemes(chair);
      await expectNoHorizontalScroll(chair);
      // The narrowest phone, with the text at twice its size: the banner is there, and
      // nothing scrolls sideways.
      await chair.setViewportSize({ width: 320, height: 740 });
      await chair.evaluate(() => {
        document.documentElement.style.fontSize = "200%";
      });
      await expect(banner).toBeVisible();
      await expectNoHorizontalScroll(chair);
      await chair.evaluate(() => {
        document.documentElement.style.fontSize = "";
      });
      await chair.setViewportSize({ width: 390, height: 844 });

      // Among their own proposals it is marked, and no other is.
      // Someone invited to it reads the invitation by its link, signed in as nobody: the page
      // says that this is a practice conference, and goes on saying so once they have answered.
      const invited = `e2e-practice-invitee-${Date.now() % 100_000}@example.org`;
      const fresh = (await (await chair.request.get(`/api/submissions/${proposal.id}`)).json()) as {
        version: number;
      };
      const invitation = await chair.request.post(`/api/submissions/${proposal.id}/contributors`, {
        data: {
          version: fresh.version,
          email: invited,
          role: "coauthor",
          lang: "en",
          name: "Someone Invited For Practice",
        },
        headers: { origin },
      });
      expect(invitation.status(), await invitation.text()).toBe(201);
      const mail = (await (
        await chair.request.get(`/api/_test/outbox/latest?to=${encodeURIComponent(invited)}`)
      ).json()) as { subject: string; text: string };
      expect(mail.subject.startsWith("[Practice] ")).toBe(true);
      const link = /https?:\/\/\S+#token=\S+/.exec(mail.text)?.[0] ?? "";
      const invitee = await newPhone(browser);
      try {
        await invitee.goto(new URL(link).pathname + new URL(link).hash);
        const told = invitee.getByRole("complementary", { name: "Practice conference" });
        const heading = invitee.getByRole("heading", {
          level: 1,
          name: "Invitation to a proposal",
        });
        await expect(invitee.getByRole("button", { name: "Decline" })).toBeVisible({
          timeout: 20_000,
        });
        await expect(told).toContainText(SAYS);
        await expect(heading).toHaveAccessibleDescription(/^This is a practice conference/);
        await invitee.getByRole("button", { name: "Decline" }).click();
        await expect(
          invitee.getByText("You declined. You will not be listed on this proposal."),
        ).toBeVisible();
        // Answered: the page is still a screen of the practice conference.
        await expect(told).toContainText(SAYS);
        await expect(heading).toHaveAccessibleDescription(/^This is a practice conference/);
        await expectAccessibleInBothThemes(invitee);
      } finally {
        await invitee.context().close();
      }

      await chair.goto("/en/my");
      await expect(chair.getByRole("heading", { level: 1 })).toBeVisible();
      const mine = chair
        .locator("ul.cards > li")
        .filter({ has: chair.locator(`a[href="/en/s/${proposal.id}"]`) });
      await expect(mine.locator(".practice-badge")).toHaveText("Practice");
      await expect(chair.locator("ul.cards .practice-badge")).toHaveCount(1);
      await expect(banner).toHaveCount(0);
    } finally {
      // The chair's own lists are left as they were found.
      const now = (await (await chair.request.get(`/api/submissions/${proposal.id}`)).json()) as {
        version: number;
      };
      const gone = await chair.request.delete(`/api/submissions/${proposal.id}`, {
        data: { version: now.version },
        headers: { origin },
      });
      expect(gone.status()).toBeLessThan(300);
    }
  });

  /*
   * Pictures on a proposal (spec 05, §1.5). Here because this file has a chair signed in, and
   * nobody signs in for it: the chair views as a test author, who adds pictures to a proposal
   * whatever the call's dates say, and then as a test reviewer. It is tried in a conference of
   * its own ("files-room"), the made-up call with two made-up formats whose forms ask for
   * pictures: no real conference's configuration does. "Pictures of the work" says nothing
   * about anonymity, so reviewers under anonymized review are shown none of them; "A diagram
   * of the space" is a field the chairs said they may see. The room is left as it was found.
   */
  test("a test author adds pictures to a proposal, is refused what is no picture, and loses nothing typed; a chair sees them on the proposal's page, and a reviewer under anonymized review only what the chairs allowed", async () => {
    test.setTimeout(180_000);
    const ROOM = "files-room";
    const TITLE = "A room that listens";
    const PLAN = "A plan of the room: a table by the door and a lamp in the middle.";
    const STILL = "The table lit from above, gold on blue.";
    const origin = new URL(test.info().project.use.baseURL ?? "").origin;
    const post = (path: string) => chair.request.post(path, { headers: { origin }, data: {} });
    // A second attempt begins as the first one may have ended: as the chair, with no test data.
    await post("/api/me/acting/end");
    await post(`/api/conferences/${ROOM}/test-people/reset`);

    // The chairs' settings offer a files field's own two numbers, beside its label and its
    // help: how many files it takes, and how large each may be. Left empty, the app's ceiling.
    await chair.goto(`/en/c/${ROOM}/settings`);
    await expect(
      chair.getByRole("heading", { level: 1, name: "Conference settings" }),
    ).toBeVisible();
    await chair.locator("summary", { hasText: "Installation (anonymized review)" }).click();
    const pictures = chair.getByRole("group", { name: /Pictures of the work/ });
    await expect(pictures.getByLabel("Most files")).toHaveValue("3");
    await expect(pictures.getByLabel("Largest file, in megabytes")).toHaveValue("");
    const plan = chair.getByRole("group", { name: /A diagram of the space/ });
    await expect(plan.getByLabel("Most files")).toHaveValue("1");
    await expect(plan.getByLabel("Largest file, in megabytes")).toHaveValue("1");
    // A field that takes typed text has neither.
    await expect(
      chair.getByRole("group", { name: /Technical notes/ }).getByLabel("Most files"),
    ).toHaveCount(0);

    await chair.goto(`/en/c/${ROOM}/test-users`);
    await chair.getByRole("button", { name: "View as Test author 1" }).click();
    await expect(chair).toHaveURL(new RegExp(`/en/c/${ROOM}/submit$`));
    await chair
      .getByRole("list", { name: "Format" })
      .getByRole("button", { name: /^Installation \(anonymized review\) · / })
      .click();
    await chair.getByRole("radio", { name: "In person" }).check();
    await chair.getByRole("button", { name: /^Start: / }).click();
    await expect(chair).toHaveURL(/\/en\/s\/[0-9a-f-]+$/);
    const proposal = new URL(chair.url()).pathname;
    const api = `/api${proposal.replace("/en/s/", "/submissions/")}`;

    // The two fields say what is asked, the limits in words, and in one sentence what happens
    // to a picture and who will see it: differently for each, as the review will treat them.
    const images = chair.getByRole("group", { name: "Pictures of the work" });
    const diagram = chair.getByRole("group", { name: "A diagram of the space *" });
    await expect(
      images.getByText("Up to 3 pictures (JPEG, PNG or WebP), of up to 10 MB each."),
    ).toBeVisible();
    await expect(diagram.getByText("One picture (PNG or JPEG), of up to 1 MB.")).toBeVisible();
    await expect(
      images.getByText(
        /^Hidden details such as where a picture was taken are removed when you add it; .* the people on this proposal and the chairs will see it, but not the reviewers/,
      ),
    ).toBeVisible();
    await expect(
      diagram.getByText(
        /the chairs and the reviewers will see it: reviewers are not told who the authors are/,
      ),
    ).toBeVisible();
    await expect(images.getByText("No picture added yet.")).toBeVisible();
    const choose = images.getByLabel("Choose a picture");
    const says = images.getByLabel("What the picture shows");
    const add = images.getByRole("button", { name: "Add this picture" });
    await expect(choose).toHaveAttribute("accept", "image/jpeg,image/png,image/webp");
    await expect(diagram.getByLabel("Choose a picture")).toHaveAttribute(
      "accept",
      "image/png,image/jpeg",
    );
    for (const control of [choose, says, add]) await expectTouchTarget(control);
    await expectAccessibleInBothThemes(chair);
    for (const width of [360, 390]) {
      await chair.setViewportSize({ width, height: 844 });
      await expectNoHorizontalScroll(chair);
    }

    // Something is typed into the rest of the form first, and not saved.
    await chair.getByLabel("Title").fill(TITLE);
    await chair.getByLabel("Technical notes").fill("One socket, low light.");
    await expect(chair.getByText("You have unsaved changes.")).toBeVisible();

    // What the page can tell before anything is sent: no picture, nothing said of it.
    const uploads: string[] = [];
    /** Every picture the page fetched, by what its address asks for: "?size=small", or "". */
    const fetched: string[] = [];
    chair.on("request", (r) => {
      if (r.method() === "POST" && /\/fields\/[a-z_]+\/files/.test(r.url())) uploads.push(r.url());
      if (r.method() === "GET" && /\/api\/submissions\/[^/]+\/files\//.test(r.url())) {
        fetched.push(new URL(r.url()).search);
      }
    });
    /**
     * No sideways scrolling at 320 pixels with the text at twice its size: the page as the
     * proposal's owner has it, and the bar that says whom the chair is viewing as (spec 04),
     * which is part of the measure. (It used to be taken out of it: its button was wider
     * than the screen at this size in Spanish and Portuguese, and the words that say who
     * were pushed out of sight altogether; the user tests of 2026-12-04, problem 7.) The
     * words are in sight, cut short if they must be and whole for a screen reader, and so is
     * the whole of the way back.
     */
    const expectFitsLargeText = async (viewingAs: string | null = "Test author 1") => {
      await chair.setViewportSize({ width: 320, height: 740 });
      await chair.evaluate(() => {
        document.documentElement.style.fontSize = "200%";
      });
      await expectNoHorizontalScroll(chair);
      if (viewingAs) {
        const who = chair.locator(".acting-bar .acting-who");
        await expect(who).toBeInViewport();
        await expect(who).toContainText(viewingAs);
        // Twelve characters' room at the least, at this size of text.
        expect((await who.boundingBox())?.width ?? 0).toBeGreaterThanOrEqual(150);
        await expect(chair.locator(".acting-bar .acting-return")).toBeInViewport({ ratio: 1 });
      } else {
        await expect(chair.locator(".acting-bar")).toBeHidden();
      }
      await chair.evaluate(() => {
        document.documentElement.style.fontSize = "";
      });
      await chair.setViewportSize({ width: 390, height: 844 });
    };
    const removing = (says: string) =>
      `Remove the picture \u201c${says}\u201d from the proposal? It cannot be brought back: to have it again, you would add it again.`;
    await add.click();
    await expect(images.getByText("Choose a picture first.")).toBeVisible();
    await expect(choose).toBeFocused();
    await expect(choose).toHaveAttribute("aria-invalid", "true");
    await choose.setInputFiles({
      name: "IMG_0001.PNG",
      mimeType: "image/png",
      buffer: pngOf(64, 40, [34, 48, 120]),
    });
    await add.click();
    await expect(images.getByText("Say what the picture shows.")).toBeVisible();
    await expect(says).toBeFocused();
    expect(uploads).toEqual([]);
    // Enter in the description adds nothing and saves nothing: the button alone adds.
    await says.fill(STILL);
    await says.press("Enter");
    await expect(images.getByText("Picture added.")).toHaveCount(0);
    await expect(chair.getByText("Saved.", { exact: true })).toHaveCount(0);
    expect(uploads).toEqual([]);
    // By the keyboard: on to the button, and Enter.
    await says.press("Tab");
    await expect(add).toBeFocused();
    await chair.keyboard.press("Enter");
    const status = images.getByRole("status");
    await expect(status).toHaveText("Picture added.");
    await expect(status).toBeFocused();
    expect(uploads).toHaveLength(1);
    // The description is not in the address, which is logged on the way: it went in a header.
    expect(uploads[0]).toMatch(/\/fields\/images\/files\?version=\d+$/);
    // The picture is on the form: itself, what it is said to show, its size, a way to remove it.
    const first = images.getByRole("listitem");
    await expect(first).toHaveCount(1);
    const shown = first.getByRole("img", { name: STILL });
    await expect(shown).toBeVisible();
    await expect.poll(() => shown.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(64);
    await expect(first).toContainText(STILL);
    await expect(first).toContainText(/PNG, 64 × 40 pixels, \d+ KB/);
    await expectTouchTarget(first.getByRole("button", { name: `Remove: ${STILL}` }));
    await expect(images.getByText("1 of 3 added.")).toBeVisible();
    // It is shown small, from its small copy: the picture itself has not been fetched. One
    // button shows it larger in place and small again. It keeps the focus and says which of
    // the two it is, and only then is the picture itself fetched.
    await expect(shown).toHaveAttribute("src", /\/files\/[0-9a-f-]+\?size=small$/);
    expect(fetched.length).toBeGreaterThan(0);
    expect(fetched.filter((asked) => asked !== "?size=small")).toEqual([]);
    const larger = first.getByRole("button", { name: `Show larger: ${STILL}` });
    await expectTouchTarget(larger);
    await expect(larger).toHaveAttribute("aria-expanded", "false");
    await larger.focus();
    const whole = chair.waitForResponse(
      (r) => /\/files\/[0-9a-f-]+$/.test(r.url()) && r.status() === 200,
    );
    await chair.keyboard.press("Enter");
    await whole;
    const smaller = first.getByRole("button", { name: `Show smaller: ${STILL}` });
    await expect(smaller).toBeFocused();
    await expect(smaller).toHaveAttribute("aria-expanded", "true");
    await expect(shown).toHaveAttribute("src", /\/files\/[0-9a-f-]+$/);
    await expect(shown).toBeVisible();
    await expectNoHorizontalScroll(chair);
    await expectFitsLargeText();
    await chair.keyboard.press("Enter");
    await expect(larger).toBeFocused();
    await expect(larger).toHaveAttribute("aria-expanded", "false");
    await expect(shown).toHaveAttribute("src", /\?size=small$/);
    // The two controls are empty again, and what was typed in the rest of the form is there.
    await expect(says).toHaveValue("");
    await expect(choose).toHaveValue("");
    await expect(chair.getByLabel("Title")).toHaveValue(TITLE);
    await expect(chair.getByLabel("Technical notes")).toHaveValue("One socket, low light.");
    await expect(chair.getByText("You have unsaved changes.")).toBeVisible();

    // A letter under a picture's name, and an SVG: refused in words, under the control, which
    // takes the focus and is described by them. Nothing else on the form changes.
    for (const [name, mimeType, buffer] of [
      ["holiday.jpg", "image/jpeg", notAPicture()],
      ["drawing.png", "image/png", scriptedSvg()],
    ] as const) {
      await choose.setInputFiles({ name, mimeType, buffer });
      await says.fill("A photograph from the opening.");
      await add.click();
      const refusal = images.getByText(/^This is not a picture the app can read\./);
      await expect(refusal).toBeVisible();
      await expect(choose).toBeFocused();
      await expect(choose).toHaveAttribute("aria-invalid", "true");
      expect(await choose.getAttribute("aria-describedby")).toBe(await refusal.getAttribute("id"));
      await expect(first).toHaveCount(1);
      await expect(chair.getByLabel("Title")).toHaveValue(TITLE);
      await expect(says).toHaveValue("A photograph from the opening.");
    }
    await expectAccessibleInBothThemes(chair);
    await expectNoHorizontalScroll(chair);

    // A description longer than the field takes is not cut: the whole of what was pasted is
    // there, its length is shown against the limit, and words under the field say by how much
    // it is over. The button adds nothing until it fits.
    const long = "A long description of the table. ".repeat(16).trim();
    expect(long.length).toBeGreaterThan(500);
    await says.fill(long);
    await expect(says).toHaveValue(long);
    await expect(images.getByText(`${long.length} of 500 characters`)).toBeVisible();
    const tooLong = images.getByText(
      `This is too long by ${long.length - 500}: it has ${long.length} characters, and 500 is the most. Shorten it, then add the picture.`,
    );
    await expect(tooLong).toBeVisible();
    await expect(says).toHaveAttribute("aria-invalid", "true");
    expect(await says.getAttribute("aria-describedby")).toContain(await tooLong.getAttribute("id"));
    const sentLong = uploads.length;
    await add.click();
    await expect(says).toBeFocused();
    await expect(says).toHaveValue(long);
    expect(uploads).toHaveLength(sentLong);
    await expectAccessibleInBothThemes(chair);

    // What is written about a picture is unsaved writing like the rest of the form's: a
    // reload does not lose it. The picture that was chosen cannot be kept, and the page says so.
    const WRITTEN = "A photograph from the opening, to be removed.";
    await says.fill(WRITTEN);
    await expect(images.getByText(`${WRITTEN.length} of 500 characters`)).toBeVisible();
    await expect(tooLong).toHaveCount(0);
    await expect
      .poll(() =>
        chair.evaluate(
          (text) => Object.values({ ...window.localStorage }).some((kept) => kept.includes(text)),
          WRITTEN,
        ),
      )
      .toBe(true);
    await chair.reload();
    await expect(says).toHaveValue(WRITTEN);
    await expect(choose).toHaveValue("");
    await expect(
      images.getByText(
        "What you wrote here before was kept on this device. The picture itself was not: choose it again.",
      ),
    ).toBeVisible();
    await expect(chair.getByLabel("Title")).toHaveValue(TITLE);
    await expect(first).toHaveCount(1);

    // The session ends while the form is open: the picture is refused in the field's own
    // words, with the sign-in form under them, and never "something went wrong". The picture
    // that was chosen, what was written about it and the rest of the form stay as they are.
    await choose.setInputFiles({
      name: "c.png",
      mimeType: "image/png",
      buffer: pngOf(30, 30, [120, 30, 30]),
    });
    await chair.route(
      "**/fields/images/files?*",
      (route) =>
        route.fulfill({
          status: 401,
          contentType: "application/json",
          body: JSON.stringify({ error: "unauthenticated" }),
        }),
      { times: 1 },
    );
    await add.click();
    const signedOut = images.getByText(
      "You are no longer signed in, so nothing was done. Sign in again at the top of this page, with the code from the email: the picture you chose and everything you typed stay as they are. Then try again.",
    );
    await expect(signedOut).toBeVisible();
    expect(await choose.getAttribute("aria-describedby")).toBe(await signedOut.getAttribute("id"));
    await expect(chair.getByText("Something went wrong")).toHaveCount(0);
    // The sign-in form is above the proposal's form, and what it says has the focus.
    const again = chair.getByRole("region", {
      name: /^You are no longer signed in\. Sign in again here/,
    });
    await expect(
      again.getByText(/^You are no longer signed in\. Sign in again here/),
    ).toBeFocused();
    await expect(again.getByLabel("Email address")).toBeVisible();
    expect(await again.evaluate((section) => section.closest("form"))).toBeNull();
    await expectAccessibleInBothThemes(chair);
    await expectNoHorizontalScroll(chair);
    // Signed in again on the form itself, with the code from the email (the answer to the code
    // is stood in for here: the person never was signed out). The page is not started again.
    await chair.route(
      "**/api/auth/verify-code",
      (route) =>
        route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ person: null }),
        }),
      { times: 1 },
    );
    await again.getByLabel("Email address").fill("someone@example.org");
    await again.getByText("I already have a code").click();
    await again.getByLabel("Code from the email").fill("1234 5678");
    await again.getByRole("button", { name: "Sign in with code" }).click();
    await expect(status).toHaveText(
      "You are signed in again, and nothing was lost. Go on where you were.",
    );
    await expect(status).toBeFocused();
    await expect(signedOut).toHaveCount(0);
    await expect(again).toHaveCount(0);
    await expect(says).toHaveValue(WRITTEN);
    await expect(chair.getByLabel("Title")).toHaveValue(TITLE);
    // The picture that was chosen is still chosen: it is added without choosing it again.
    await add.click();
    await expect(status).toHaveText("Picture added.");
    await expect(first).toHaveCount(2);
    await expect(says).toHaveValue("");
    // Added, its description is no longer unsaved writing: nothing of it is kept.
    await expect
      .poll(() =>
        chair.evaluate(
          (text) => Object.values({ ...window.localStorage }).some((kept) => kept.includes(text)),
          WRITTEN,
        ),
      )
      .toBe(false);
    // Taking it off again asks first, by what the picture shows, and says there is no undo.
    chair.once("dialog", (dialog) => {
      expect(dialog.message()).toBe(removing(WRITTEN));
      void dialog.dismiss();
    });
    await images.getByRole("button", { name: `Remove: ${WRITTEN}` }).click();
    await expect(first).toHaveCount(2);
    chair.once("dialog", (dialog) => void dialog.accept());
    await images.getByRole("button", { name: `Remove: ${WRITTEN}` }).click();
    await expect(status).toHaveText("Picture removed.");
    await expect(first).toHaveCount(1);

    // A file over the field's size is said before it is sent, with both numbers.
    const sentBefore = uploads.length;
    await diagram.getByLabel("Choose a picture").setInputFiles({
      name: "plan.png",
      mimeType: "image/png",
      buffer: Buffer.concat([pngOf(8, 8, [0, 0, 0]), Buffer.alloc(1_300_000)]),
    });
    await diagram.getByLabel("What the picture shows").fill(PLAN);
    await diagram.getByRole("button", { name: "Add this picture" }).click();
    await expect(
      diagram.getByText("This file is 1.2 MB. A picture here can be 1 MB at most."),
    ).toBeVisible();
    expect(uploads).toHaveLength(sentBefore);

    // The rest of the form is saved after a picture was added: the page is not out of date.
    await chair.getByLabel("Description of the work").fill(`An installation: ${words(20)}.`);
    await chair.getByRole("button", { name: "Save draft" }).click();
    await expect(chair.getByText("Saved.", { exact: true })).toBeVisible();
    await expect(first).toHaveCount(1);
    // Submitting without the diagram is refused at the diagram, which is required.
    for (const box of await chair.getByRole("checkbox", { name: /^I accept:/ }).all()) {
      await box.check();
    }
    await chair.getByRole("button", { name: "Submit proposal" }).click();
    const problems = chair.locator(".error-summary");
    await expect(problems).toBeFocused();
    await problems.getByRole("link", { name: "This is required." }).click();
    await expect(diagram).toBeFocused();
    // The diagram: once it is there the field has what it takes, and offers no further one.
    await diagram.getByLabel("Choose a picture").setInputFiles({
      name: "plan.png",
      mimeType: "image/png",
      buffer: pngOf(90, 60, [200, 190, 150]),
    });
    await diagram.getByRole("button", { name: "Add this picture" }).click();
    await expect(diagram.getByRole("status")).toHaveText("Picture added.");
    await expect(diagram.getByRole("img", { name: PLAN })).toBeVisible();
    await expect(
      diagram.getByText("This field takes one picture. Remove it to add another."),
    ).toBeVisible();
    await expect(diagram.getByLabel("Choose a picture")).toHaveCount(0);
    // A server in front of the site refuses a picture before it reaches the site: a 413 with
    // a page of its own for an answer (stood in for here). The page says that, truthfully,
    // and not the field's own limit, which this picture is far within; the picture that was
    // chosen and what was written about it stay. (It said "This file is too large. A picture
    // here can be 10 MB at most." of a picture of 2 MB: the live pass of 2026-12-04.)
    const ON_ITS_WAY = /\/fields\/images\/files/;
    await chair.route(ON_ITS_WAY, (route) =>
      route.request().method() === "POST"
        ? route.fulfill({
            status: 413,
            contentType: "text/html",
            body: "<html><body><h1>413 Request Entity Too Large</h1></body></html>",
          })
        : route.continue(),
    );
    await choose.setInputFiles({
      name: "c.png",
      mimeType: "image/png",
      buffer: pngOf(30, 30, [10, 20, 30]),
    });
    await says.fill("Refused on the way.");
    await add.click();
    await expect(
      images.getByText(
        /^The server in front of the site refused this file before it reached the site, as too large for it\. Try a smaller picture, and tell \S+@\S+ what size it was\.$/,
      ),
    ).toBeVisible();
    await expect(images.getByText(/This file is too large/)).toHaveCount(0);
    await expect(says).toHaveValue("Refused on the way.");
    expect(await choose.evaluate((input: HTMLInputElement) => input.files?.length)).toBe(1);
    await expect(first).toHaveCount(1);
    await chair.unroute(ON_ITS_WAY);
    // A second picture of the work, and one taken off again: asked first, then said.
    await choose.setInputFiles({
      name: "b.png",
      mimeType: "image/png",
      buffer: pngOf(30, 30, [120, 30, 30]),
    });
    await says.fill("To be removed.");
    await add.click();
    await expect(first).toHaveCount(2);
    chair.once("dialog", (dialog) => {
      expect(dialog.message()).toBe(removing("To be removed."));
      void dialog.accept();
    });
    await images.getByRole("button", { name: "Remove: To be removed." }).click();
    await expect(status).toHaveText("Picture removed.");
    await expect(status).toBeFocused();
    await expect(first).toHaveCount(1);
    await expectAccessibleInBothThemes(chair);
    for (const width of [360, 390]) {
      await chair.setViewportSize({ width, height: 844 });
      await expectNoHorizontalScroll(chair);
    }
    // In Spanish the field says the same, in Spanish.
    await chair.goto(proposal.replace("/en/", "/es/"));
    const imagenes = chair.getByRole("group", { name: "Imágenes de la obra" });
    await expect(imagenes.getByText(/^Hasta 3 imágenes \(JPEG, PNG o WebP\)/)).toBeVisible();
    await expect(imagenes.getByRole("img", { name: STILL })).toBeVisible();
    await expect(imagenes.getByRole("button", { name: "Añadir esta imagen" })).toBeVisible();
    await expect(imagenes.getByRole("button", { name: `Ver más grande: ${STILL}` })).toBeVisible();
    await expectNoHorizontalScroll(chair);
    // With the text at twice its size on the narrowest screen, in each language: the words
    // go under the picture, and nothing scrolls sideways.
    await expectFitsLargeText();
    await chair.goto(proposal.replace("/en/", "/pt/"));
    await expect(chair.getByRole("button", { name: `Ver maior: ${STILL}` })).toBeVisible();
    await expectFitsLargeText();
    await chair.goto(proposal);
    await expect(images.getByRole("img", { name: STILL })).toBeVisible();
    await expectFitsLargeText();

    // Sent in. A submitted proposal keeps the picture it needs, and says how to change it.
    await expect(chair.getByRole("checkbox", { name: /^I accept:/ }).first()).toBeVisible();
    for (const box of await chair.getByRole("checkbox", { name: /^I accept:/ }).all()) {
      await box.check();
    }
    await chair.getByRole("button", { name: "Submit proposal" }).click();
    await expect(chair.getByText("Submitted. A receipt is on its way")).toBeVisible();
    chair.once("dialog", (dialog) => void dialog.accept());
    await diagram.getByRole("button", { name: `Remove: ${PLAN}` }).click();
    await expect(diagram.getByRole("status")).toHaveText(
      /^A submitted proposal has to keep a picture here\./,
    );
    await expect(diagram.getByRole("img", { name: PLAN })).toBeVisible();
    const mine = (await (await chair.request.get(api)).json()) as {
      files: { id: string; fieldKey: string }[];
    };
    const fileOf = (key: string) => mine.files.find((f) => f.fieldKey === key)?.id ?? "";
    expect(mine.files.map((f) => f.fieldKey).sort()).toEqual(["diagram", "images"]);

    // Someone else on the proposal (the user tests of 2026-12-04, problem 8: a panelist who
    // had confirmed could read the panel's rationale, and neither the answers to the
    // format's own questions nor the pictures). The owner adds the conference's other test
    // author, who answers in the app.
    const NOTES = "One socket, low light.";
    await chair.getByRole("button", { name: "Add a person" }).click();
    await chair.getByLabel("Email", { exact: true }).fill(`${ROOM}.author2@testpeople.invalid`);
    await chair.getByLabel("Name (optional)").fill("Second on the work");
    await chair.getByRole("button", { name: "Send invitation", exact: true }).click();
    await expect(chair.locator(".people > li")).toHaveCount(2);
    await chair.getByRole("button", { name: "Return to yourself" }).click();
    await expect(chair).toHaveURL(new RegExp(`/en/c/${ROOM}/test-users$`));
    await chair.getByRole("button", { name: "View as Test author 2" }).click();
    await expect(chair.locator(".acting-bar")).toContainText("Viewing as Test author 2");
    await chair.goto(proposal);
    // Only invited: what such a person was shown before, and no more. The abstract and the
    // people; nothing of the format's own questions.
    await expect(
      chair.getByText("You have been invited to take part in this proposal."),
    ).toBeVisible();
    await expect(chair.getByRole("heading", { level: 2, name: "People" })).toBeVisible();
    for (const heading of ["Technical notes", "Pictures of the work", "A diagram of the space"]) {
      await expect(chair.getByRole("heading", { level: 2, name: heading })).toHaveCount(0);
    }
    await expect(chair.getByText(NOTES)).toHaveCount(0);
    await expect(chair.locator("main img")).toHaveCount(0);
    for (const box of await chair.getByRole("checkbox", { name: /^I accept:/ }).all()) {
      await box.check();
    }
    await chair.getByRole("button", { name: "Confirm my participation" }).click();
    await expect(chair.getByText("You are confirmed. The owner has been told.")).toBeVisible();
    // Confirmed: everything the owner entered on the form, to read, as the abstract is. The
    // answer that was typed, and each picture under its question with what it is said to
    // show, a way to see it larger and a way to save it.
    await expect(chair.getByRole("heading", { level: 2, name: "Technical notes" })).toBeVisible();
    await expect(chair.getByText(NOTES)).toBeVisible();
    for (const [heading, alt] of [
      ["Pictures of the work", STILL],
      ["A diagram of the space", PLAN],
    ] as const) {
      await expect(chair.getByRole("heading", { level: 2, name: heading })).toBeVisible();
      await expect(chair.getByRole("img", { name: alt })).toBeVisible();
      await expectTouchTarget(chair.getByRole("link", { name: `Save this picture: ${alt}` }));
      await expectTouchTarget(chair.getByRole("button", { name: `Show larger: ${alt}` }));
    }
    await expect(chair.getByText("In person", { exact: true })).toBeVisible();
    // To read, and not to change: no field to type into but their own card's, no picture to
    // add or to remove.
    await expect(chair.getByLabel("Technical notes")).toHaveCount(0);
    await expect(chair.getByRole("button", { name: "Add this picture" })).toHaveCount(0);
    await expect(chair.getByRole("button", { name: /^Remove: / })).toHaveCount(0);
    await expect(chair.getByLabel("Choose a picture")).toHaveCount(0);
    await expect(chair.getByRole("button", { name: "Save draft" })).toHaveCount(0);
    await expect(chair.getByRole("button", { name: "Save changes" })).toHaveCount(0);
    await expectAccessibleInBothThemes(chair);
    await expectNoHorizontalScroll(chair);
    await expectFitsLargeText("Test author 2");

    // The chair, on the proposal's page: the pictures inside the page, under their fields,
    // each with what it is said to show, and a way to save one.
    await chair.getByRole("button", { name: "Return to yourself" }).click();
    await expect(chair).toHaveURL(new RegExp(`/en/c/${ROOM}/test-users$`));
    await chair.goto(proposal);
    await expect(chair.getByRole("heading", { level: 1, name: TITLE })).toBeVisible();
    for (const [heading, alt, width] of [
      ["Pictures of the work", STILL, 64],
      ["A diagram of the space", PLAN, 90],
    ] as const) {
      await expect(chair.getByRole("heading", { level: 2, name: heading })).toBeVisible();
      const picture = chair.getByRole("img", { name: alt });
      await picture.scrollIntoViewIfNeeded();
      await expect
        .poll(() => picture.evaluate((img: HTMLImageElement) => img.naturalWidth))
        .toBe(width);
      const save = chair.getByRole("link", { name: `Save this picture: ${alt}` });
      await expectTouchTarget(save);
      await expect(save).toHaveAttribute("download", "");
      // Small, from its small copy, with the same button to see it larger in place.
      await expect(picture).toHaveAttribute("src", /\?size=small$/);
      const larger = chair.getByRole("button", { name: `Show larger: ${alt}` });
      await expectTouchTarget(larger);
      await larger.click();
      const smaller = chair.getByRole("button", { name: `Show smaller: ${alt}` });
      await expect(smaller).toBeFocused();
      await expect(smaller).toHaveAttribute("aria-expanded", "true");
      await expect(picture).toHaveAttribute("src", /\/files\/[0-9a-f-]+$/);
      await expectNoHorizontalScroll(chair);
      await smaller.click();
      await expect(picture).toHaveAttribute("src", /\?size=small$/);
    }
    await expectAccessibleInBothThemes(chair);
    await expectNoHorizontalScroll(chair);
    // The chair as themselves: no bar.
    await expectFitsLargeText(null);
    // What comes from the address a picture is read from is a picture to show or to save,
    // and never a page: by what the answer says of itself.
    const sent = await chair.request.get(`${api}/files/${fileOf("images")}`);
    expect(sent.status()).toBe(200);
    expect(sent.headers()).toMatchObject({
      "content-type": "image/png",
      "x-content-type-options": "nosniff",
      "cache-control": "private, no-store",
      "cross-origin-resource-policy": "same-origin",
    });
    expect(sent.headers()["content-disposition"]).toMatch(
      /^attachment; filename="picture-[0-9a-f]{8}\.png"$/,
    );
    expect(sent.headers()["content-security-policy"]).toContain("default-src 'none'; sandbox");
    // Its small copy comes from the same address, and says the same of itself.
    const small = await chair.request.get(`${api}/files/${fileOf("images")}?size=small`);
    expect(small.status()).toBe(200);
    expect(small.headers()).toMatchObject({
      "content-type": "image/webp",
      "x-content-type-options": "nosniff",
      "cache-control": "private, no-store",
      "cross-origin-resource-policy": "same-origin",
    });
    expect(small.headers()["content-disposition"]).toMatch(
      /^attachment; filename="picture-[0-9a-f]{8}-small\.webp"$/,
    );

    // The chair assigns a test reviewer and views as them. The committee's review is
    // anonymized: the diagram, which the chairs said may be shown, is on the page; of the
    // pictures of the work there is nothing, not a heading, a picture or a number, and the
    // files themselves are refused to them.
    const reviewers = chair.getByRole("region", { name: "Reviewers" });
    await reviewers
      .getByRole("button", {
        name: "Assign Test reviewer 1 (Scientific committee) to this proposal",
      })
      .click();
    await expect(reviewers.getByRole("status").first()).toHaveText(
      "Test reviewer 1 (Scientific committee) is now a reviewer of this proposal.",
    );
    await chair.goto(`/en/c/${ROOM}/test-users`);
    await chair
      .getByRole("button", { name: "View as Test reviewer 1 (Scientific committee)" })
      .click();
    await expect(chair).toHaveURL(/\/en\/reviews$/);
    await chair.goto(proposal);
    await expect(chair.getByRole("heading", { level: 1, name: TITLE })).toBeVisible();
    await expect(
      chair.getByText("The review is anonymized: the authors' names are not shown."),
    ).toBeVisible();
    await expect(
      chair.getByRole("heading", { level: 2, name: "A diagram of the space" }),
    ).toBeVisible();
    await expect(chair.getByRole("img", { name: PLAN })).toBeVisible();
    await expect(
      chair.getByRole("heading", { level: 2, name: "Pictures of the work" }),
    ).toHaveCount(0);
    await expect(chair.getByText(STILL)).toHaveCount(0);
    await expect(chair.locator("main img")).toHaveCount(1);
    const theirs = await (await chair.request.get(api)).text();
    expect(theirs).toContain(fileOf("diagram"));
    for (const hidden of [fileOf("images"), STILL, '"images"', "fileCounts"]) {
      expect(theirs).not.toContain(hidden);
    }
    expect((await chair.request.get(`${api}/files/${fileOf("diagram")}`)).status()).toBe(200);
    const refused = await chair.request.get(`${api}/files/${fileOf("images")}`);
    expect(refused.status()).toBe(404);
    expect(refused.headers()["content-type"]).toContain("application/json");
    // The small copy of each is given to the same people as the picture, and to nobody else.
    for (const [key, sent] of [
      ["diagram", 200],
      ["images", 404],
    ] as const) {
      const small = await chair.request.get(`${api}/files/${fileOf(key)}?size=small`);
      expect([key, small.status()]).toEqual([key, sent]);
    }
    await expect(chair.getByRole("img", { name: PLAN })).toHaveAttribute("src", /\?size=small$/);
    await expect(chair.getByRole("button", { name: `Show larger: ${PLAN}` })).toBeVisible();
    await expectAccessibleInBothThemes(chair);
    await expectNoHorizontalScroll(chair);

    // Back to the chair, and the room as it was: the reset takes the proposal, and its
    // pictures are then nobody's to read.
    await chair.getByRole("button", { name: "Return to yourself" }).click();
    await expect(chair).toHaveURL(new RegExp(`/en/c/${ROOM}/test-users$`));
    expect((await post(`/api/conferences/${ROOM}/test-people/reset`)).ok()).toBe(true);
    expect((await chair.request.get(`${api}/files/${fileOf("diagram")}`)).status()).toBe(404);
  });

  /*
   * The group of test proposals again, where the flow above cannot take it without writing to
   * a conference other tests read: in the ELO 2027 look, with more test proposals than it
   * shows, for someone the server does not answer as a chair, with an answer that is slow, and
   * with answers that cannot be read to their end. The answer to the page's own question
   * (`test=true`) is made up here, in the page, and nothing reaches the server for it; the
   * list below the group is the server's own.
   */
  test("the group of test proposals shows the newest hundred and says how many there are, in the ELO 2027 look too; it takes no real proposal for a test one, never holds up the list, and ends whatever it is answered", async () => {
    const format = (await stored(chair, CALL)).config.submissionTypes[0];
    if (!format) throw new Error("the open call has no format");
    const row = (n: number, test: boolean) => ({
      view: "chair",
      id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
      title: `Made-up proposal ${n}`,
      typeKey: format.key,
      status: "submitted",
      ...(test ? { test: true } : {}),
      issueCodes: [],
      selfIdWarningCount: 0,
      contributors: [{ displayName: "Test author 1", invitedName: null, status: "confirmed" }],
    });
    const rows = (from: number, to: number) =>
      Array.from({ length: to - from + 1 }, (_, i) => row(from + i, true));
    const list = `/api/conferences/${CALL}/submissions`;
    const asksForTests = (url: URL) =>
      url.pathname === list && url.searchParams.get("test") === "true";
    const testGroup = chair.getByRole("region", { name: "Test proposals" });
    const card = testGroup.getByRole("listitem");
    const couldNotBeRead = testGroup.getByRole("alert");
    const showing = chair.getByText(/^Showing \d+ of \d+/);
    const filters = chair.getByRole("form", { name: "Filters" });
    /** What the page asked, each time: the cursor it sent, or "" for the first page. */
    const asked: string[] = [];
    /** What is answered: made up, and of any shape, as an answer that went wrong may be. */
    type Made = { items?: unknown; nextCursor?: unknown; status?: number };
    let answer: (cursor: string) => Made = () => ({ items: [], nextCursor: null });
    /** An answer waits for this: it is held back until the test lets it go. */
    let hold: Promise<void> = Promise.resolve();
    await chair.route(asksForTests, async (route) => {
      const cursor = new URL(route.request().url()).searchParams.get("cursor") ?? "";
      asked.push(cursor);
      const { items, nextCursor, status } = answer(cursor);
      await hold;
      await route.fulfill({
        status: status ?? 200,
        json: { items, total: 101, excludedCount: null, nextCursor },
      });
    });
    /**
     * The page again, with another answer to its question about the test proposals. It gives
     * back the first such answer, as it will arrive (inside an object: the page is not waited
     * on for it here).
     */
    const again = async (made: (cursor: string) => Made) => {
      answer = made;
      asked.length = 0;
      const taken = chair.waitForResponse((r) => asksForTests(new URL(r.url())));
      // Awaited only where a test needs it: elsewhere nobody is left to hear that it failed.
      taken.catch(() => {});
      await chair.reload();
      return { taken };
    };
    try {
      // 101 test proposals, oldest first as the server lists them, in two answers, the second
      // of which begins with the proposal the first ended with: the page follows them to the
      // end, shows the newest hundred, newest first, and no proposal twice.
      answer = (cursor) =>
        cursor
          ? { items: rows(60, 101), nextCursor: null }
          : { items: rows(1, 60), nextCursor: "more" };
      await chair.goto(`/en/c/${CALL}/submissions`);
      await expect(testGroup.getByText("Showing the newest 100 of 101.")).toBeVisible();
      expect(asked).toEqual(["", "more"]);
      await expect(card).toHaveCount(100);
      await expect(card.first()).toContainText("Made-up proposal 101");
      await expect(card.last()).toContainText("Made-up proposal 2");
      await expect(
        testGroup.getByRole("link", { name: "Made-up proposal 60", exact: true }),
      ).toHaveCount(1);
      await expect(testGroup.locator(".test-badge")).toHaveCount(100);
      // The list below is the server's, and holds none of them.
      await expect(showing).toBeVisible();
      await expect(chair.locator("ul.cards").last()).not.toContainText("Made-up proposal");

      // One test proposal, in the ELO 2027 look: light and dark, at both phone widths.
      await again(() => ({ items: [row(1, true)], nextCursor: null }));
      await expect(card).toHaveCount(1);
      await expect(testGroup.getByText(/^Showing the newest/)).toHaveCount(0);
      await expect(chair.locator(".shell")).toHaveAttribute("data-dressed", "elo2027");
      expect(await testGroup.evaluate((el) => getComputedStyle(el).borderTopStyle)).toBe("dashed");
      await expectTouchTarget(testGroup.getByRole("link", { name: /^To remove them: / }));
      await expectAccessibleInBothThemes(chair);
      for (const width of [360, 390]) {
        await chair.setViewportSize({ width, height: 844 });
        await expectNoHorizontalScroll(chair);
      }

      // The list never waits for the test proposals. Their answer is held back here, and the
      // page is in use all the same: the list with its count, a change of filter, and an
      // export that is given. Nothing stands in the group's place meanwhile.
      let letGo: () => void = () => {};
      hold = new Promise<void>((done) => {
        letGo = done;
      });
      await again(() => ({ items: [row(1, true)], nextCursor: null }));
      await expect(showing).toBeVisible();
      await expect.poll(() => asked).toEqual([""]);
      await expect(testGroup).toHaveCount(0);
      await expect(chair.locator("main").getByText("Loading")).toHaveCount(0);
      const listed = chair.waitForResponse((r) => {
        const url = new URL(r.url());
        return url.pathname === list && url.searchParams.get("status") === "withdrawn";
      });
      await filters.getByLabel("Status").selectOption({ label: "Withdrawn" });
      await filters.getByRole("button", { name: "Apply filters" }).click();
      // The count the page shows is of the answer it was given, for the filter it asked with.
      const given = (await (await listed).json()) as { items: unknown[]; total: number };
      await expect(showing).toHaveText(
        new RegExp(`^Showing ${given.items.length} of ${given.total}( · |$)`),
      );
      const file = chair.getByRole("link", { name: "Download proposals (CSV)" });
      await expect(file).toHaveAttribute("href", /\.csv\?status=withdrawn$/);
      const exported = await chair.request.get((await file.getAttribute("href")) as string);
      expect(exported.status()).toBe(200);
      expect(exported.headers()["content-type"]).toContain("text/csv");
      // Still held back: asked once, not answered, and no group.
      expect(asked).toEqual([""]);
      await expect(testGroup).toHaveCount(0);
      // Let go, the group takes its place above the filters, and the list is as it was left.
      letGo();
      await expect(card).toHaveCount(1);
      expect((await testGroup.boundingBox())?.y ?? 9999).toBeLessThan(
        (await filters.boundingBox())?.y ?? 0,
      );
      await expect(filters.getByLabel("Status")).toHaveValue("withdrawn");
      await expect(file).toHaveAttribute("href", /\.csv\?status=withdrawn$/);
      await expect(showing).toHaveText(/^Showing \d+ of \d+/);
      hold = Promise.resolve();

      // An answer that holds a proposal with no test mark is the real list: what the server
      // gives whoever it does not take for a chair of the conference, whatever they ask. No
      // group then, and nothing is labelled a test.
      const realList = await again(() => ({
        items: [row(1, true), row(2, false)],
        nextCursor: null,
      }));
      await expect(showing).toBeVisible();
      await drawnAfter(chair, realList.taken);
      await expect(testGroup).toHaveCount(0);
      await expect(chair.locator(".test-badge")).toHaveCount(0);
      await expect(chair.locator("main")).not.toContainText("Made-up proposal");

      // The question could not be answered: the group says so, in place of saying nothing.
      // And so for every answer that cannot be read to its end. The page follows an answer
      // page by page, and that ends whatever it is answered: it asks no further, shows none
      // of what it read (the oldest part, never the newest), and the list is there all the
      // same.
      const unreadable: [string, (cursor: string) => Made, string[] | number][] = [
        ["the server fails", () => ({ status: 500 }), [""]],
        [
          "a place to go on from that was asked before",
          () => ({ items: [row(asked.length, true)], nextCursor: "again" }),
          ["", "again"],
        ],
        [
          "a place to go on from that is not text",
          () => ({ items: [row(1, true)], nextCursor: 7 }),
          [""],
        ],
        [
          "no proposals, and yet a place to go on from",
          () => ({ items: [], nextCursor: "on" }),
          [""],
        ],
        [
          "a new place to go on from every time, without end",
          () => ({ items: [row(asked.length, true)], nextCursor: `on-${asked.length}` }),
          20,
        ],
        ["something that is no list", () => ({ items: "none", nextCursor: null }), [""]],
      ];
      for (const [what, made, asks] of unreadable) {
        await again(made);
        await expect(couldNotBeRead, what).toHaveText("Something went wrong. Please try again.");
        expect(typeof asks === "number" ? asked.length : asked, what).toEqual(asks);
        await expect(card, what).toHaveCount(0);
        await expect(showing, what).toBeVisible();
      }
    } finally {
      hold = Promise.resolve();
      await chair.unroute(asksForTests);
    }
  });

  test("a chair changes a word limit and a deadline, reviews them and saves", async () => {
    test.slow();
    await openSettings(chair);
    // Every chair is told the same thing about what this screen does not offer.
    await expect(
      chair.getByText(
        "Formats, fields, languages, review pools, criteria and agreements are added or removed by importing a configuration on the server, not here.",
      ),
    ).toBeVisible();
    await expectAccessibleInBothThemes(chair);
    await expectNoHorizontalScroll(chair);

    // A format's values are in its own section, closed until asked for.
    const summary = chair.locator("summary", { hasText: FORMAT });
    await expectTouchTarget(summary);
    await summary.click();
    const format = formatSection(chair);
    const most = format.getByLabel("Most words in the abstract");
    await expect(most).toHaveValue("300");
    await expectTouchTarget(most);
    await most.fill("320");

    // A deadline is a date, a time and an offset, each as stored: this one is written in the
    // conference's own offset. Changing the date leaves the other two alone, and the line below
    // says which instant it now is.
    const decisions = chair.getByRole("group", { name: "Decisions sent" });
    const date = decisions.getByLabel("Date");
    const before = await date.inputValue();
    const time = await decisions.getByLabel("Time").inputValue();
    const after = new Date(Date.parse(`${before}T00:00:00Z`) + 86_400_000)
      .toISOString()
      .slice(0, 10);
    await date.fill(after);
    await expect(decisions.getByLabel("Time")).toHaveValue(time);
    await expect(decisions.getByLabel("Offset from UTC")).toHaveValue("-05:00");
    await expect(decisions).toContainText(
      `${shownInBogota(`${after}T${time}:00-05:00`)} · Conference time (America/Bogota)`,
    );
    await expect(decisions).toContainText("Your time (Europe/Lisbon)");
    await expect(chair.getByText("Values changed and not saved yet: 2.")).toBeVisible();
    await expectAccessibleInBothThemes(chair);
    await chair.setViewportSize({ width: 360, height: 740 });
    await expectNoHorizontalScroll(chair);
    await chair.setViewportSize({ width: 390, height: 844 });

    // Nothing is saved before it has been reviewed.
    await expect(chair.getByRole("button", { name: "Save changes" })).toHaveCount(0);
    await chair.getByRole("button", { name: "Review changes" }).click();
    const review = chair.getByRole("region", { name: "Review your changes" });
    await expect(chair.getByRole("heading", { name: "Review your changes" })).toBeFocused();
    await expect(review.getByRole("listitem")).toHaveCount(2);
    await expect(review).toContainText("Decisions sent");
    await expect(review).toContainText(`${FORMAT} · Most words in the abstract`);
    await expect(review).toContainText("from “300” to “320”");
    await expectAccessibleInBothThemes(chair);
    await expectNoHorizontalScroll(chair);
    await expectTouchTarget(chair.getByRole("button", { name: "Save changes" }));
    // Editing again takes the review away: it was a review of something else.
    await most.fill("321");
    await expect(chair.getByRole("button", { name: "Save changes" })).toHaveCount(0);
    await most.fill("320");
    await expect(chair.getByRole("button", { name: "Save changes" })).toBeVisible();

    await chair.getByRole("button", { name: "Save changes" }).click();
    await expect(chair.getByRole("status")).toHaveText("Settings saved.");
    await expect(chair.getByRole("status")).toBeFocused();

    // The public page of the call shows the new values.
    await chair.goto(`/en/c/${CALL}`);
    await expect(await shownFormat(chair)).toContainText("320 words at most");
    await expect(chair.locator(".timeline")).toContainText(
      shownInBogota(`${after}T${time}:00-05:00`),
    );

    // Back as they were, for the tests that run beside this one.
    await openSettings(chair);
    await chair.locator("summary", { hasText: FORMAT }).click();
    await formatSection(chair).getByLabel("Most words in the abstract").fill("300");
    await chair.getByRole("group", { name: "Decisions sent" }).getByLabel("Date").fill(before);
    await reviewAndSave(chair);
    await chair.goto(`/en/c/${CALL}`);
    await expect(await shownFormat(chair)).toContainText("300 words at most");
  });

  test("a change that would make a submitted proposal invalid is refused, and says why", async ({
    page,
    request,
  }) => {
    test.slow();
    // Someone submits a reading with a 40-word abstract.
    await signIn(page, request, "e2e-settings-author@example.org");
    const name = page.getByLabel("Your name, as it should appear");
    // "Save profile" is there to press only when something changed: on the second attempt of
    // this test (CI tries twice) the name is saved already.
    if ((await name.inputValue()) !== "Rita Reader") {
      await name.fill("Rita Reader");
      await page.getByRole("button", { name: "Save profile" }).click();
      await expect(page.getByText("Profile saved.")).toBeVisible();
    }
    await page.goto(`/en/c/${CALL}`);
    await page.getByRole("link", { name: "Start a proposal" }).click();
    // The page asks for the format first: one row to a format, and pressing one chooses it.
    await page
      .getByRole("list", { name: "Format" })
      .getByRole("button", { name: new RegExp(`^${FORMAT} · `) })
      .click();
    await page.getByRole("radio", { name: "In person" }).check();
    await page.getByRole("button", { name: /^Start: / }).click();
    await expect(page).toHaveURL(/\/en\/s\/[0-9a-f-]+$/);
    await page.getByLabel("Title").fill("A reading for forty words");
    await page.getByLabel("Abstract", { exact: true }).fill(words(40));
    const boxes = page.getByRole("checkbox", { name: /^I accept:/ });
    await expect(boxes.first()).toBeVisible();
    for (const box of await boxes.all()) await box.check();
    await page.getByRole("button", { name: "Submit proposal" }).click();
    await expect(page.getByText("Submitted. A receipt is on its way")).toBeVisible();

    // They do not chair the conference: the settings are not theirs to open.
    await page.goto(`/en/c/${CALL}/settings`);
    await expect(
      page.getByRole("heading", { level: 1, name: "Conference settings" }),
    ).toBeVisible();
    await expect(page.getByRole("alert")).toHaveText(
      "Only the chairs of this conference can change its settings.",
    );
    await expect(page.getByRole("button", { name: "Review changes" })).toHaveCount(0);
    // Nor do they review anywhere: the main menu, which has asked by now, offers them no list
    // of reviews. (The chair of these tests also reviews, at `chair-reviews`, and is offered it.)
    expect(await (await page.request.get("/api/me/menu")).json()).toMatchObject({
      submissions: true,
      reviews: false,
    });
    await expect(
      page.locator(".site-header").getByRole("link", { name: "My submissions" }),
    ).toBeVisible();
    await expect(
      page.locator(".site-header").getByRole("link", { name: "My reviews" }),
    ).toHaveCount(0);

    // The chair tries a limit of 30 words: the review says it cannot be saved, and why.
    await openSettings(chair);
    await chair.locator("summary", { hasText: FORMAT }).click();
    const most = formatSection(chair).getByLabel("Most words in the abstract");
    await most.fill("30");
    await chair.getByRole("button", { name: "Review changes" }).click();
    const review = chair.getByRole("region", { name: "Review your changes" });
    const blocked = review.getByRole("alert");
    await expect(blocked).toContainText(
      "These changes cannot be saved. Submitted proposals that would no longer be valid: 1.",
    );
    await expect(blocked).toContainText("Too many words: 1");
    await expect(chair.getByRole("button", { name: "Save changes" })).toHaveCount(0);
    await expectTouchTarget(blocked.getByRole("link", { name: "Proposal 1" }));
    await expectAccessibleInBothThemes(chair);
    await expectNoHorizontalScroll(chair);

    // A value that cannot be right is said beside it, and nothing is offered to save.
    await most.fill("0");
    await chair.getByRole("button", { name: "Review changes" }).click();
    const summary = chair.getByRole("alert").filter({ hasText: "Please fix the following" });
    await expect(summary).toBeFocused();
    await expect(summary).toContainText(`${FORMAT} · Most words in the abstract: Enter 1 or more.`);
    await expect(formatSection(chair).locator(".field-error")).toHaveText("Enter 1 or more.");
    await expect(most).toHaveAttribute("aria-invalid", "true");
    await expect(chair.getByRole("button", { name: "Save changes" })).toHaveCount(0);
    await expectAccessibleInBothThemes(chair);

    // Taken back, there is nothing to save and nothing to lose by leaving.
    await most.fill("300");
    await chair.getByRole("button", { name: "Review changes" }).click();
    await expect(chair.getByRole("status")).toHaveText("Nothing has been changed.");
    await chair.goto(`/en/c/${CALL}`);
    await expect(await shownFormat(chair)).toContainText("300 words at most");
  });

  test("a whole-number field must keep a whole number between its smallest and largest", async () => {
    await openSettings(chair);
    // The format, by its whole name: "Workshops" is one of the ways to contribute further down.
    await chair.locator("summary", { hasText: /^Workshop$/ }).click();
    const workshop = chair
      .locator("details")
      .filter({ has: chair.locator("summary", { hasText: /^Workshop$/ }) });
    const smallest = workshop.getByLabel("Smallest number");
    const largest = workshop.getByLabel("Largest number");
    await expect(smallest).toHaveValue("15");
    await expect(largest).toHaveValue("30");

    // Whole numbers only, from 15.1 to 15.9: nobody could answer. It is said beside the value.
    await smallest.fill("15.1");
    await largest.fill("15.9");
    await chair.getByRole("button", { name: "Review changes" }).click();
    const summary = chair.getByRole("alert").filter({ hasText: "Please fix the following" });
    await expect(summary).toBeFocused();
    const explained =
      "There is no whole number between this and the largest value beside it, so nobody could answer.";
    await expect(summary).toContainText(explained);
    await expect(workshop.locator(".field-error")).toHaveText(explained);
    await expect(smallest).toHaveAttribute("aria-invalid", "true");
    await expect(chair.getByRole("button", { name: "Save changes" })).toHaveCount(0);
    await expectAccessibleInBothThemes(chair);
    await expectNoHorizontalScroll(chair);

    // With a whole number between them the change can be reviewed. Taken back, nothing changed.
    await largest.fill("16");
    await chair.getByRole("button", { name: "Review changes" }).click();
    await expect(chair.getByRole("heading", { name: "Review your changes" })).toBeFocused();
    await smallest.fill("15");
    await largest.fill("30");
    await chair.getByRole("button", { name: "Review changes" }).click();
    await expect(chair.getByRole("status")).toHaveText("Nothing has been changed.");
  });

  test("a deadline that is refused says why at each of its three inputs", async () => {
    await openSettings(chair);
    const decisions = chair.getByRole("group", { name: "Decisions sent" });
    const date = decisions.getByLabel("Date");
    const before = await date.inputValue();
    // Decisions cannot be sent before the call has closed.
    await date.fill("2001-01-01");
    await chair.getByRole("button", { name: "Review changes" }).click();
    const summary = chair.getByRole("alert").filter({ hasText: "Please fix the following" });
    await expect(summary).toBeFocused();
    const why = "This must not be before the deadline above it.";
    await expect(summary).toContainText(`Decisions sent: ${why}`);
    await expect(decisions.locator(".field-error")).toHaveText(why);
    // Someone who comes back from the summary to correct it hears the reason at each input,
    // after the instant it makes (and, at the offset, before what an offset is).
    const error = await decisions.locator(".field-error").getAttribute("id");
    expect(error).toBeTruthy();
    for (const name of ["Date", "Time", "Offset from UTC"]) {
      const input = decisions.getByLabel(name);
      await expect(input).toHaveAttribute("aria-invalid", "true");
      await expect(input).toHaveAttribute("aria-describedby", new RegExp(`(^| )${error}( |$)`));
      await expect(input).toHaveAccessibleDescription(new RegExp(`Conference time.*${why}`));
    }
    await expect(chair.getByRole("button", { name: "Save changes" })).toHaveCount(0);
    await expectAccessibleInBothThemes(chair);
    await expectNoHorizontalScroll(chair);

    // Taken back, nothing is wrong and nothing is described as wrong.
    await date.fill(before);
    await chair.getByRole("button", { name: "Review changes" }).click();
    await expect(chair.getByRole("status")).toHaveText("Nothing has been changed.");
    await expect(date).not.toHaveAttribute("aria-invalid", "true");
    await expect(date).not.toHaveAccessibleDescription(new RegExp(why));
  });

  test("what is typed while a save is on its way stays in the form, to be reviewed in its turn", async () => {
    test.slow();
    await openSettings(chair);
    await chair.locator("summary", { hasText: FORMAT }).click();
    const most = formatSection(chair).getByLabel("Most words in the abstract");
    const people = formatSection(chair).getByLabel("Most people");
    await most.fill("310");
    await people.fill("7");
    await chair.getByRole("button", { name: "Review changes" }).click();
    await expect(chair.getByRole("heading", { name: "Review your changes" })).toBeFocused();
    // Typed and not saved yet: this browser keeps it.
    const MOST = "submissionTypes.performance.abstract.maxWords";
    const PEOPLE = "submissionTypes.performance.team.max";
    const DAY = "deadlines.notification#date";
    await expect.poll(() => unsavedValues(chair)).toEqual({ [MOST]: "310", [PEOPLE]: "7" });

    // The save is held on its way to the server, as on a slow connection.
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let left = () => {};
    const leaving = new Promise<void>((resolve) => {
      left = resolve;
    });
    const saving = `**/api/conferences/${CALL}/config`;
    await chair.route(saving, async (route) => {
      if (route.request().method() === "PUT") {
        left();
        await held;
      }
      await route.continue();
    });
    await chair.getByRole("button", { name: "Save changes" }).click();
    await leaving;

    // Meanwhile the form is still open: one of the values is typed again, and another is changed.
    await most.fill("320");
    const decisions = chair.getByRole("group", { name: "Decisions sent" });
    const date = decisions.getByLabel("Date");
    const before = await date.inputValue();
    const after = new Date(Date.parse(`${before}T00:00:00Z`) + 86_400_000)
      .toISOString()
      .slice(0, 10);
    await date.fill(after);
    // The browser keeps what is in the form: what is being saved, and what was typed since.
    await expect
      .poll(() => unsavedValues(chair))
      .toEqual({ [MOST]: "320", [PEOPLE]: "7", [DAY]: after });
    release();

    // The page says what was saved and what was not, without taking the person out of the form.
    await expect(chair.getByRole("status")).toHaveText(
      "Settings saved. What you changed while they were being saved is still in the form, not saved yet.",
    );
    await expect(date).toBeFocused();
    await chair.unroute(saving);
    // What was reviewed is what was saved...
    const stored = (await (
      await chair.request.get(`/api/conferences/${CALL}/settings`)
    ).json()) as {
      config: {
        submissionTypes: { key: string; abstract: { maxWords: number }; team: { max: number } }[];
      };
    };
    const performance = stored.config.submissionTypes.find((type) => type.key === "performance");
    expect(performance?.abstract.maxWords).toBe(310);
    expect(performance?.team.max).toBe(7);
    // ...and what was typed since is still in the form, as changes to what was saved.
    await expect(most).toHaveValue("320");
    await expect(people).toHaveValue("7");
    await expect(date).toHaveValue(after);
    await expect(chair.getByText("Values changed and not saved yet: 2.")).toBeVisible();
    await expect(chair.getByRole("button", { name: "Save changes" })).toHaveCount(0);
    await chair.getByRole("button", { name: "Review changes" }).click();
    const review = chair.getByRole("region", { name: "Review your changes" });
    await expect(chair.getByRole("heading", { name: "Review your changes" })).toBeFocused();
    await expect(review.getByRole("listitem")).toHaveCount(2);
    await expect(review).toContainText("from “310” to “320”");
    await expect(review).toContainText("Decisions sent");
    // The browser now keeps only that: the value that was saved untouched is no longer in it.
    await expect.poll(() => unsavedValues(chair)).toEqual({ [MOST]: "320", [DAY]: after });
    // A reload brings exactly that back, on top of what was saved, and the page says so.
    await chair.reload();
    await expect(chair.getByText(RESTORED).first()).toBeVisible();
    await expect(most).toHaveValue("320");
    await expect(people).toHaveValue("7");
    await expect(date).toHaveValue(after);
    await chair.getByRole("button", { name: "Review changes" }).click();
    await expect(review.getByRole("listitem")).toHaveCount(2);
    await expect(review).toContainText("from “310” to “320”");

    // Back as they were, for the tests that run beside this one. With everything saved, the
    // browser keeps nothing.
    await most.fill("300");
    await people.fill("6");
    await date.fill(before);
    await reviewAndSave(chair);
    await expect.poll(() => unsavedValues(chair)).toBeNull();
    await chair.goto(`/en/c/${CALL}`);
    await expect(await shownFormat(chair)).toContainText("300 words at most");
  });

  test("settings that someone else changed meanwhile are reloaded, and what was typed stays", async () => {
    test.slow();
    await openSettings(chair);
    await chair.locator("summary", { hasText: FORMAT }).click();
    const most = formatSection(chair).getByLabel("Most words in the abstract");
    await most.fill("310");

    // Leaving with unsaved changes asks first; staying keeps them.
    let asked = "";
    chair.once("dialog", (dialog) => {
      asked = dialog.message();
      dialog.dismiss();
    });
    await chair.locator(".site-header").getByRole("link", { name: "Your account" }).click();
    await expect.poll(() => asked).toContain("unsaved changes");
    await expect(chair).toHaveURL(new RegExp(`/en/c/${CALL}/settings$`));
    await expect(most).toHaveValue("310");

    // Meanwhile the same conference is saved from somewhere else (here: this chair, by the API).
    const origin = new URL(chair.url()).origin;
    const elsewhere = async (teamMax: number) => {
      const got = await chair.request.get(`/api/conferences/${CALL}/settings`);
      const { config, token } = (await got.json()) as {
        token: string;
        config: { submissionTypes: { key: string; team: { max: number } }[] };
      };
      for (const type of config.submissionTypes) {
        if (type.key === "performance") type.team.max = teamMax;
      }
      const put = await chair.request.put(`/api/conferences/${CALL}/config`, {
        data: config,
        headers: { origin, "if-match": `"${token}"` },
      });
      expect(put.status()).toBe(200);
    };
    await elsewhere(7);

    await chair.getByRole("button", { name: "Review changes" }).click();
    const notice = chair.getByRole("alert").filter({ hasText: "Someone else has changed" });
    await expect(notice).toBeVisible();
    await expect(chair.getByRole("button", { name: "Save changes" })).toHaveCount(0);
    await expectAccessibleInBothThemes(chair);
    await expectTouchTarget(notice.getByRole("button", { name: "Reload the settings" }));
    await notice.getByRole("button", { name: "Reload the settings" }).click();
    const status = chair.getByRole("status");
    await expect(status).toHaveText("The settings were reloaded. Review your changes again.");
    await expect(status).toBeFocused();
    await expect(notice).toHaveCount(0);
    // The other person's value arrived, and this person's unsaved one is still in the form.
    await expect(formatSection(chair).getByLabel("Most people")).toHaveValue("7");
    await expect(most).toHaveValue("310");
    await chair.getByRole("button", { name: "Review changes" }).click();
    const review = chair.getByRole("region", { name: "Review your changes" });
    await expect(review.getByRole("listitem")).toHaveCount(1);
    await expect(review).toContainText("from “300” to “310”");
    await expect(chair.getByRole("button", { name: "Save changes" })).toBeVisible();

    // What is typed and not saved is kept in this browser, as in the proposal editor. After a
    // reload (or a tab the phone closed) it is back in the form, in a section that is open, and
    // the page says so.
    await expect.poll(() => unsavedKeys(chair)).toHaveLength(1);
    await chair.reload();
    // Said at the top of the page, and again down by "Review changes": after a reload the
    // browser comes back to where the person was, which on this long page is rarely the top
    // (the live pass of 2026-12-04, item 15: a typed change came back "with no line saying
    // so"). Each place offers to drop what was typed.
    await expect(chair.getByText(RESTORED)).toHaveCount(2);
    await expect(chair.getByText(RESTORED).first()).toBeVisible();
    await expect(most).toBeVisible();
    await expect(most).toHaveValue("310");
    await expect(chair.getByText("Values changed and not saved yet: 1.")).toBeVisible();
    const discards = chair.getByRole("button", { name: "Discard unsaved changes" });
    await expect(discards).toHaveCount(2);
    const discard = discards.first();
    await expectTouchTarget(discard);
    await expectTouchTarget(discards.last());
    await expectAccessibleInBothThemes(chair);
    await expectNoHorizontalScroll(chair);
    // It is still only typed: the review comes before any save, and shows it against what is stored.
    await chair.getByRole("button", { name: "Review changes" }).click();
    await expect(review.getByRole("listitem")).toHaveCount(1);
    await expect(review).toContainText("from “300” to “310”");
    // The review step says where the change came from too, and has three ways on: save, go
    // back to the form, or drop what was typed. (It had "Save changes" and nothing else.)
    await expect(review.getByText(RESTORED)).toBeVisible();
    await expect(review.getByRole("button")).toHaveText([
      "Save changes",
      "Back to editing",
      "Discard unsaved changes",
    ]);
    for (const button of await review.getByRole("button").all()) await expectTouchTarget(button);
    await expectAccessibleInBothThemes(chair);
    await expectNoHorizontalScroll(chair);
    // Dropping it from here asks first, since it stands beside "Save changes": "No" keeps it.
    chair.once("dialog", (dialog) => {
      expect(dialog.message()).toBe(
        "Discard everything typed here and not saved? The settings stay as they were last saved.",
      );
      void dialog.dismiss();
    });
    await review.getByRole("button", { name: "Discard unsaved changes" }).click();
    await expect(most).toHaveValue("310");
    await expect(review.getByRole("listitem")).toHaveCount(1);
    // Back to editing: the step goes, what was typed stays, and the focus is on the button
    // that opens the step again.
    await review.getByRole("button", { name: "Back to editing" }).click();
    await expect(review).toHaveCount(0);
    await expect(most).toHaveValue("310");
    await expect(chair.getByRole("button", { name: "Review changes" })).toBeFocused();
    await chair.getByRole("button", { name: "Review changes" }).click();
    await expect(review.getByRole("listitem")).toHaveCount(1);

    // Discarding puts the saved settings back and keeps nothing: the form is as it was, and so,
    // below, is the value changed elsewhere.
    await discard.click();
    await expect(chair.getByRole("status")).toHaveText("Unsaved changes discarded.");
    await expect(chair.getByRole("status")).toBeFocused();
    await expect(most).toHaveValue("300");
    await expect(chair.getByText(RESTORED)).toHaveCount(0);
    await expect.poll(() => unsavedKeys(chair)).toEqual([]);
    await chair.reload();
    await expect(
      chair.getByRole("heading", { level: 1, name: "Conference settings" }),
    ).toBeVisible();
    await expect(chair.getByText(RESTORED)).toHaveCount(0);
    await elsewhere(6);
  });

  test("a chair writes guidelines for a pool's reviewers and renames a criterion, and puts both back", async () => {
    test.slow();
    // Whatever the call says now: the test reads it, changes two texts and puts them back.
    const before = await stored(chair, CALL);
    const pool = before.config.reviewPools[0];
    const criterion = pool?.criteria[0];
    if (!pool || !criterion) throw new Error("the call has no review pool with a criterion");
    const poolName = pool.name.en ?? "";
    const label = criterion.label.en ?? "";
    const was = pool.guidelines?.en ?? "";
    const reviewed = before.config.submissionTypes.filter((type) => type.reviewPool === pool.key);

    await openSettings(chair);
    await expect(
      chair.getByRole("heading", { level: 2, name: "Review", exact: true }),
    ).toBeVisible();

    // A pool's values are in its own section, closed until asked for. Its first line says which
    // formats they apply to.
    await expect(chair.getByLabel("Guidelines for reviewers (English)").first()).toBeHidden();
    const section = await openPool(chair, poolName);
    await expect(section.locator("p.meta").first()).toContainText(
      `This pool reviews these formats: ${reviewed.map((type) => type.name.en).join(", ")}.`,
    );

    // How authors appear to reviewers is three sentences to choose from, the stored one chosen.
    // It is only read here.
    const modes = section.getByRole("group", { name: "How authors appear to reviewers" });
    await expect(modes.getByRole("radio")).toHaveCount(3);
    for (const sentence of Object.values(SHOWN)) {
      await expect(modes.getByRole("radio", { name: sentence, exact: true })).toBeVisible();
    }
    await expect(
      modes.getByRole("radio", { name: SHOWN[pool.blindMode], exact: true }),
    ).toBeChecked();
    await expectTouchTarget(modes.locator("label.choice").first());
    // The one thing about this choice that cannot be undone is said under it.
    await expect(modes).toContainText(
      "An anonymized review stays anonymized once a reviewer has been assigned, even if they are removed again: after that, it can no longer be changed to show the authors.",
    );
    await expect(section.getByLabel("Reviews per proposal")).toHaveValue(
      String(pool.reviewsPerSubmission),
    );

    // The guidelines: a hint says where the text will appear, and the box is described by it.
    const guidelines = section.getByLabel("Guidelines for reviewers (English)");
    await expect(guidelines).toHaveValue(was);
    await expect(guidelines).toHaveAccessibleDescription(
      /^Optional\. This pool's reviewers see this text above every proposal assigned to them/,
    );
    await expectTouchTarget(guidelines);
    const text = "Read the whole proposal before you score it.\n\nSay what would make it stronger.";
    await guidelines.fill(text);

    // A criterion: its label in each language, and the two ends of its scale.
    const group = section.getByRole("group", { name: `Criterion: ${label}` });
    const labelled = group.getByLabel("Label (English)");
    await expect(labelled).toHaveValue(label);
    await expect(group.getByLabel("Smallest score")).toHaveValue(String(criterion.min));
    await expect(group.getByLabel("Largest score")).toHaveValue(String(criterion.max));
    const renamed = `${label} (browser test)`;
    await labelled.fill(renamed);
    await expect(chair.getByText("Values changed and not saved yet: 2.")).toBeVisible();
    await expectAccessibleInBothThemes(chair);
    await expectNoHorizontalScroll(chair);
    await chair.setViewportSize({ width: 360, height: 740 });
    await expectNoHorizontalScroll(chair);
    await chair.setViewportSize({ width: 390, height: 844 });

    // Both are reviewed, by name, before anything is saved.
    await expect(chair.getByRole("button", { name: "Save changes" })).toHaveCount(0);
    await chair.getByRole("button", { name: "Review changes" }).click();
    const review = chair.getByRole("region", { name: "Review your changes" });
    await expect(chair.getByRole("heading", { name: "Review your changes" })).toBeFocused();
    await expect(review.getByRole("listitem")).toHaveCount(2);
    await expect(review).toContainText(`${poolName} · Guidelines for reviewers (English)`);
    await expect(review).toContainText("Read the whole proposal before you score it.");
    await expect(review).toContainText(`${poolName} · ${label} · Label (English)`);
    await expect(review).toContainText(`from “${label}” to “${renamed}”`);
    await expectAccessibleInBothThemes(chair);
    await expectNoHorizontalScroll(chair);
    await chair.getByRole("button", { name: "Save changes" }).click();
    await expect(chair.getByRole("status")).toHaveText("Settings saved.");
    await expect(chair.getByRole("status")).toBeFocused();

    // After a reload they are what the conference holds: nothing is left unsaved in the browser,
    // and the text has its line breaks.
    await chair.reload();
    await expect(
      chair.getByRole("heading", { level: 1, name: "Conference settings" }),
    ).toBeVisible();
    await expect(chair.getByText(RESTORED)).toHaveCount(0);
    await openPool(chair, poolName);
    await expect(guidelines).toHaveValue(text);
    await expect(
      section.getByRole("group", { name: `Criterion: ${renamed}` }).getByLabel("Label (English)"),
    ).toHaveValue(renamed);
    const saved = (await stored(chair, CALL)).config.reviewPools[0];
    expect(saved?.guidelines).toEqual({ ...pool.guidelines, en: text });
    expect(saved?.criteria[0]?.label.en).toBe(renamed);

    // Back exactly as they were, for the tests that run beside this one.
    await guidelines.fill(was);
    await labelled.fill(label);
    await reviewAndSave(chair);
    const after = await stored(chair, CALL);
    expect(after.config.reviewPools).toEqual(before.config.reviewPools);
    expect(after.token).toBe(before.token);
    await expect.poll(() => unsavedValues(chair)).toBeNull();
  });

  test("a chair adds to the invitation and to the sentence about the formats, the public pages say it, and it is put back", async () => {
    test.slow();
    // Whatever the call says now: the test reads it, adds a sentence to the end of the Spanish
    // invitation, and to the end of the Spanish sentence that introduces the formats, and takes
    // both away again.
    const before = await stored(chair, CALL);
    const english = before.config.invitation?.en ?? "";
    const was = before.config.invitation?.es ?? "";
    const way = before.config.contributionGroups[0];
    if (!english || !was || !way) throw new Error("the call has no invitation to reword");
    const added = `${was} (Frase de prueba.)`;
    const introEnglish = before.config.formatsIntro?.en ?? "";
    const introWas = before.config.formatsIntro?.es ?? "";
    if (!introEnglish || !introWas) throw new Error("the call has no sentence about its formats");
    const introAdded = `${introWas} (Otra frase de prueba.)`;

    await openSettings(chair);
    // The invitation's two texts are with the conference's own, in each of its languages. A
    // hint says where each appears, and the boxes are described by it.
    const invitation = chair.getByRole("group", { name: "Invitation", exact: true });
    const spanish = invitation.getByLabel("Invitation (Español)");
    await expect(invitation.getByLabel("Invitation (English)")).toHaveValue(english);
    await expect(spanish).toHaveValue(was);
    await expect(spanish).toHaveAccessibleDescription(
      /^Optional\. A short paragraph that says what work the call welcomes\. The front page and the conference page begin with it/,
    );
    await expectTouchTarget(spanish);
    const apart = chair.getByRole("group", { name: "What sets this edition apart", exact: true });
    const line = apart.getByLabel("What sets this edition apart (English)");
    await expect(line).toHaveValue(before.config.distinction?.en ?? "");
    await expect(line).toHaveAccessibleDescription(
      /^Optional\. One line, shown with the dates and the place/,
    );
    // The sentence that introduces the formats is beside them, with its own hint.
    const intro = chair.getByRole("group", { name: "Introduction to the formats", exact: true });
    const introSpanish = intro.getByLabel("Introduction to the formats (Español)");
    await expect(intro.getByLabel("Introduction to the formats (English)")).toHaveValue(
      introEnglish,
    );
    await expect(introSpanish).toHaveValue(introWas);
    await expect(introSpanish).toHaveAccessibleDescription(
      /^Optional\. A sentence or two, shown on the conference page above its submission formats/,
    );
    await expectTouchTarget(introSpanish);

    // The ways to contribute: each existing one in its own section, closed until asked for.
    // Its first line says which formats it leads to; which those are is not offered here.
    // These are only read.
    await expect(
      chair.getByRole("heading", { level: 2, name: "Ways to contribute", exact: true }),
    ).toBeVisible();
    await expect(
      chair.getByText(
        "The front page and the conference page list these under “Ways to contribute”, each with a link to its formats. Adding or removing one, or moving a format to another, is done by importing a configuration.",
      ),
    ).toBeVisible();
    const section = await openPool(chair, way.name.en ?? "");
    const formats = way.formats.flatMap((key) => {
      const format = before.config.submissionTypes.find((type) => type.key === key);
      return format?.name.en ? [format.name.en] : [];
    });
    await expect(section.locator("p.meta").first()).toHaveText(
      `It leads to these formats: ${formats.join(", ")}.`,
    );
    await expect(section.getByLabel("Name (English)")).toHaveValue(way.name.en ?? "");
    await expect(section.getByLabel("What it includes (Español)")).toHaveValue(
      way.summary.es ?? "",
    );
    // Its name and its line, each in every language a text can be shown in: the call's own
    // two, and Portuguese, which the site is also offered in (it was four boxes, the call's
    // languages only: the user tests of 2026-12-04, problem 2).
    await expect(section.getByRole("textbox")).toHaveCount(6);
    await expect(section.getByLabel("Name (Portugu\u00EAs)")).toBeVisible();

    await spanish.fill(added);
    await expect(chair.getByText("Values changed and not saved yet: 1.")).toBeVisible();
    await introSpanish.fill(introAdded);
    await expect(chair.getByText("Values changed and not saved yet: 2.")).toBeVisible();
    await expectAccessibleInBothThemes(chair);
    await expectNoHorizontalScroll(chair);
    await chair.setViewportSize({ width: 360, height: 740 });
    await expectNoHorizontalScroll(chair);
    await chair.setViewportSize({ width: 390, height: 844 });

    // Both are reviewed, by name, before anything is saved.
    await expect(chair.getByRole("button", { name: "Save changes" })).toHaveCount(0);
    await chair.getByRole("button", { name: "Review changes" }).click();
    const review = chair.getByRole("region", { name: "Review your changes" });
    await expect(chair.getByRole("heading", { name: "Review your changes" })).toBeFocused();
    await expect(review.getByRole("listitem")).toHaveCount(2);
    await expect(review).toContainText("Invitation (Español)");
    await expect(review).toContainText("(Frase de prueba.)");
    await expect(review).toContainText("Introduction to the formats (Español)");
    await expect(review).toContainText("(Otra frase de prueba.)");
    await chair.getByRole("button", { name: "Save changes" }).click();
    await expect(chair.getByRole("status")).toHaveText("Settings saved.");
    const saved = (await stored(chair, CALL)).config;
    expect(saved.invitation).toEqual({ ...before.config.invitation, es: added });
    expect(saved.formatsIntro).toEqual({ ...before.config.formatsIntro, es: introAdded });

    // The front page says it: in Spanish as the invitation, in English as its echo. The
    // English one is as it was.
    await chair.goto("/es/");
    await expect(chair.locator(".invitation-text")).toContainText(added);
    await expect(chair.locator(".invitation-text .echo")).toHaveText(english);
    await chair.goto("/en/");
    await expect(chair.locator(".invitation-text")).toContainText(english);
    await expect(chair.locator(".invitation-text .echo")).toHaveText(added);
    // The call's own page begins with the same invitation. Its chair has the way to the
    // submissions beside the main action there.
    await chair.goto(`/en/c/${CALL}`);
    await expect(chair.locator(".invitation-text .echo")).toHaveText(added);
    const actions = chair.locator(".invitation-lead .actions");
    await expect(actions.getByRole("link", { name: "Start a proposal" })).toBeVisible();
    // (The button read "Manage submissions" before spec 03, §1.9.)
    await expectTouchTarget(actions.getByRole("link", { name: "Manage conference" }));
    // Above its formats that page has the sentence about them: in English, and in Spanish as
    // its echo; and the other way round in Spanish.
    await expect(chair.locator(".formats-intro")).toContainText(introEnglish);
    await expect(chair.locator(".formats-intro .echo")).toHaveText(introAdded);
    await expectAccessibleInBothThemes(chair);
    await expectNoHorizontalScroll(chair);
    await chair.goto(`/es/c/${CALL}`);
    await expect(chair.locator(".formats-intro")).toContainText(introAdded);
    await expect(chair.locator(".formats-intro .echo")).toHaveText(introEnglish);

    // Checked here because this file has someone signed in, and the start page shows its form
    // only to them: "Start this proposal" in a format's panel begins the form with that format,
    // and the person may still choose another. Nothing is started. (Changed with the start
    // page: the format is no longer one of a group of radio buttons that are all on the page.
    // The form says which format it is for, and "Choose another format" brings the list.)
    const types = before.config.submissionTypes;
    const [firstFormat, lastFormat] = [types[0], types.at(-1)];
    if (!firstFormat || !lastFormat || firstFormat === lastFormat) {
      throw new Error("the call has fewer than two formats");
    }
    await chair.goto(`/en/c/${CALL}`);
    await chair.getByRole("combobox", { name: "Format", exact: true }).selectOption(lastFormat.key);
    const startThis = chair
      .locator(".format-panel")
      .getByRole("link", { name: "Start this proposal", exact: true });
    await expectTouchTarget(startThis);
    await startThis.click();
    await expect(chair).toHaveURL(new RegExp(`/en/c/${CALL}/submit\\?format=${lastFormat.key}$`));
    await expect(chair.getByRole("heading", { level: 1, name: "Start a proposal" })).toBeFocused();
    const chosen = chair.getByRole("group", { name: "Format" });
    const formatList = chair.getByRole("list", { name: "Format" });
    const called = (format: { name: Record<string, string> }) =>
      new RegExp(`^${(format.name.en ?? "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} · `);
    await expect(chosen.getByText(`Selected format: ${lastFormat.name.en}`)).toBeVisible();
    await expect(chair.getByRole("button", { name: `Start: ${lastFormat.name.en}` })).toBeVisible();
    await expect(formatList).toHaveCount(0);
    await chosen.getByRole("button", { name: "Choose another format" }).click();
    await expect(formatList.locator('[aria-current="true"]')).toHaveAccessibleName(
      called(lastFormat),
    );
    await formatList.getByRole("button", { name: called(firstFormat) }).click();
    await expect(chosen.getByText(`Selected format: ${firstFormat.name.en}`)).toBeFocused();
    await expect(
      chair.getByRole("button", { name: `Start: ${firstFormat.name.en}` }),
    ).toBeVisible();
    // An address that names no format of the call chooses none, and the page asks for one.
    // (It used to begin with the first.)
    await chair.goto(`/en/c/${CALL}/submit?format=no_such_format`);
    await expect(chair.getByRole("heading", { level: 1, name: "Choose a format" })).toBeVisible();
    await expect(formatList.getByRole("button")).toHaveCount(types.length);
    await expect(formatList.locator('[aria-current="true"]')).toHaveCount(0);
    await expect(chair.getByRole("button", { name: /^Start: / })).toHaveCount(0);

    // Back exactly as it was, for the tests that run beside this one.
    await openSettings(chair);
    await chair
      .getByRole("group", { name: "Invitation", exact: true })
      .getByLabel("Invitation (Español)")
      .fill(was);
    await chair
      .getByRole("group", { name: "Introduction to the formats", exact: true })
      .getByLabel("Introduction to the formats (Español)")
      .fill(introWas);
    await reviewAndSave(chair);
    const after = await stored(chair, CALL);
    expect(after.config.invitation).toEqual(before.config.invitation);
    expect(after.config.formatsIntro).toEqual(before.config.formatsIntro);
    expect(after.config.contributionGroups).toEqual(before.config.contributionGroups);
    expect(after.token).toBe(before.token);
    await expect.poll(() => unsavedValues(chair)).toBeNull();
    await chair.goto("/es/");
    await expect(chair.locator(".invitation-text")).toContainText(was);
    await expect(chair.locator(".invitation-text")).not.toContainText("(Frase de prueba.)");
  });

  test("a chair rewords an email, sees it as it would be sent, and goes back to the standard text", async () => {
    test.slow();
    // The email reworded and saved here is the Portuguese one. Emails are offered in English,
    // Spanish and Portuguese whatever the call's own languages are; the other tests invite in
    // English and Spanish only, and none reads this notice in any language.
    // The standard text and the sample name below are the app's own. Any wording the call has
    // of its own is read first: the test takes the call as it finds it and puts it back.
    const DELETED = "Notice to people invited to a deleted draft";
    const INVITATION = "Invitation to a proposal";
    const NAMES = { en: "English", es: "Español", pt: "Português" };
    const lang = "pt";
    const L = {
      name: NAMES[lang],
      subject: "{conference}: um convite foi cancelado",
      body: "Foi eliminado um rascunho de proposta para {conference} em que constava. Não precisa de fazer nada.",
      invitation: "{owner} incluiu-o com o papel de {role} numa proposta",
      owner: "Ana Exemplo",
      roles: "autoria principal · apresentação · coautoria · painelista · moderação",
    };
    const before = await stored(chair, CALL);
    const own = before.config.messages?.draft_deleted;
    const was = {
      subject: own?.subject?.[lang] ?? L.subject,
      body: own?.body?.[lang] ?? L.body,
    };
    /** A text as the review names it: one the app supplies is "the standard text". */
    const named = (text: string) =>
      text === L.subject || text === L.body ? "the standard text" : text;
    // The conference's title as mail in Portuguese gives it: in Portuguese where the call has
    // written one, otherwise in its main language.
    const title = before.config.title;
    const regional = Object.keys(title).find((key) => key.startsWith(`${lang}-`));
    const conference =
      title[lang] ?? (regional ? title[regional] : title[before.config.defaultLanguage]) ?? "";
    // The three languages, the call's main one first.
    const main = before.config.defaultLanguage.toLowerCase().split("-")[0];
    const order = (["en", "es", "pt"] as const)
      .filter((l) => l === main)
      .concat((["en", "es", "pt"] as const).filter((l) => l !== main));

    await openSettings(chair);
    await expect(
      chair.getByRole("heading", { level: 2, name: "Emails", exact: true }),
    ).toBeVisible();
    // What the section is for, which text a person gets, who can read it, and what is not
    // offered.
    await expect(
      chair.getByText(
        "Each box shows the text that is sent: the standard text, until you change it.",
      ),
    ).toBeVisible();
    await expect(
      chair.getByText(
        "All three languages are here, whichever of them the conference has, because each person gets the email in their own language: someone can be invited in Portuguese to a conference held in English and Spanish. A language you have not changed keeps the standard text. These texts are not private: like the rest of these settings, anyone who can see the conference can read them. The sign-in email is the same for everyone and cannot be changed here.",
      ),
    ).toBeVisible();

    // Each email is in its own section, closed until asked for. Its first line says when it
    // is sent and to whom, and a list says what its texts may name.
    await expect(chair.getByLabel(`Subject (${L.name})`).first()).toBeHidden();
    const section = await openPool(chair, DELETED);
    await expect(section.locator("p.meta").first()).toHaveText(
      "Sent to people who were invited to a draft and have not answered, when its owner deletes it. It cannot name the proposal: they have not agreed to anything.",
    );
    const names = section.locator(".placeholders");
    await expect(names.locator("dt")).toHaveText(["{conference}"]);
    await expect(names.locator("dd")).toHaveText(["the conference's title"]);

    // Every email has its three languages, each in a group of its own.
    await expect(section.locator("fieldset > legend")).toHaveText(order.map((l) => NAMES[l]));
    // The boxes show what is sent now: the standard text, unless the call has its own.
    const group = section.getByRole("group", { name: L.name });
    const subject = group.getByLabel(`Subject (${L.name})`);
    const body = group.getByLabel(`Text (${L.name})`);
    await expect(subject).toHaveValue(was.subject);
    await expect(body).toHaveValue(was.body);
    // Each box is described by the whole list: the sentence, and the words it lists.
    await expect(subject).toHaveAccessibleDescription(
      /^You can put these words, with their braces, in the subject and in the text\. Each is replaced when the email is sent:\s*\{conference\}\s*the conference's title$/,
    );
    await expectTouchTarget(subject);
    const useStandard = group.getByRole("button", { name: "Use the standard text" });
    await expectTouchTarget(useStandard);

    // The email as it would be sent is under the boxes, filled with made-up values, and
    // follows what is typed.
    const preview = group.getByRole("figure");
    await expect(preview).toContainText(
      "The email as it would be sent, with made-up names and titles:",
    );
    const reworded = {
      subject: "O seu convite para {conference} foi cancelado",
      body: "Olá:\n\no rascunho para {conference} para o qual foi convidado já não existe.\n\nNão precisa de fazer nada.",
    };
    // The subject arrives as a paste often does, with characters nobody can see: a byte-order
    // mark, and a mark that would make what follows read backwards. They are taken out: the
    // email shown under the boxes, the review and what is saved have the words only.
    await subject.fill(`\uFEFF${reworded.subject.replace("para", "\u202Epara")}`);
    await body.fill(reworded.body);
    await expect(preview.locator(".email-subject")).toHaveText(
      `O seu convite para ${conference} foi cancelado`,
    );
    await expect(preview.locator(".email-body")).toHaveText(
      reworded.body.replaceAll("{conference}", conference),
    );
    // Its line breaks are kept, as in the mail.
    await expect(preview.locator(".email-body")).toHaveCSS("white-space", "pre-wrap");
    await expect(group.getByText("This is not the standard text.")).toBeVisible();
    await expect(useStandard).not.toHaveAttribute("aria-disabled", "true");
    await expect(chair.getByText("Values changed and not saved yet: 2.")).toBeVisible();
    await expectAccessibleInBothThemes(chair);
    await expectNoHorizontalScroll(chair);
    await chair.setViewportSize({ width: 360, height: 740 });
    await expectNoHorizontalScroll(chair);
    await chair.setViewportSize({ width: 390, height: 844 });

    // The invitation is only tried, never saved: other tests read the one that is sent. Its
    // list says which words the app supplies, and what the text cannot do without.
    const invitation = await openPool(chair, INVITATION);
    const invited = invitation.locator(".placeholders");
    await expect(invited.locator("dt")).toHaveText([
      "{owner}",
      "{role}",
      "{format}",
      "{conference}",
      "{link}",
    ]);
    await expect(invited).toContainText(`${L.name}: ${L.roles}`);
    await expect(invited.locator("dd").first()).toContainText("It cannot go in the subject.");
    await expect(invited.locator("dd").first()).toContainText(
      "It has to be a word of its own: only brackets, quotation marks and the punctuation that ends a phrase may touch it.",
    );
    await expect(invited.locator("dd").last()).toContainText(
      "The text must contain it, and it cannot go in the subject.",
    );
    const tried = invitation.getByRole("group", { name: L.name });
    const itsSubject = tried.getByLabel(`Subject (${L.name})`);
    const itsBody = tried.getByLabel(`Text (${L.name})`);
    const itsWas = { subject: await itsSubject.inputValue(), body: await itsBody.inputValue() };
    await itsSubject.fill("Join {owner}: {link} {name}");
    await itsBody.fill("Please join us, {owner} says.");
    // What cannot be filled stays as it is written, in the preview as in the mail.
    await expect(tried.getByRole("figure").locator(".email-subject")).toHaveText(
      "Join {owner}: {link} {name}",
    );
    await expect(tried.getByRole("figure").locator(".email-body")).toHaveText(
      `Please join us, ${L.owner} says.`,
    );

    // The review says what is wrong with each text, in the summary and beside it.
    await chair.getByRole("button", { name: "Review changes" }).click();
    const summary = chair.getByRole("alert").filter({ hasText: "Please fix the following" });
    await expect(summary).toBeFocused();
    const unknown =
      "This email has nothing to put in place of {name}. Use only the words in braces listed above, or remove the braces.";
    const inSubject = "The subject cannot contain {owner}, {link}. Only the text can.";
    const missing = "The text must contain {link}.";
    await expect(summary.getByRole("listitem")).toHaveText([
      `${INVITATION} · Subject (${L.name}): ${unknown}`,
      `${INVITATION} · Subject (${L.name}): ${inSubject}`,
      `${INVITATION} · Text (${L.name}): ${missing}`,
    ]);
    await expect(tried.locator(".field-error")).toHaveText([`${unknown} ${inSubject}`, missing]);
    await expect(itsSubject).toHaveAttribute("aria-invalid", "true");
    await expect(itsBody).toHaveAttribute("aria-invalid", "true");
    await expect(itsBody).toHaveAccessibleDescription(/The text must contain \{link\}\.$/);
    await expect(chair.getByRole("button", { name: "Save changes" })).toHaveCount(0);
    await expectAccessibleInBothThemes(chair);
    await expectNoHorizontalScroll(chair);
    // The summary's link leads to the text.
    await summary.getByRole("link").last().click();
    await expect(itsBody).toBeFocused();

    // A text that would build a link around the owner's name is refused beside it: the name
    // has to stay a word of its own.
    await itsSubject.fill(itsWas.subject);
    await itsBody.fill("See https://{owner}.example\n\n{link}");
    await chair.getByRole("button", { name: "Review changes" }).click();
    await expect(summary).toBeFocused();
    const ownWord =
      "{owner} stands for a name a person typed, so it has to be a word of its own. Put a space before and after it. Only brackets, quotation marks and the punctuation that ends a phrase may touch it: anything else could turn the name into part of a link or an address.";
    await expect(summary.getByRole("listitem")).toHaveText([
      `${INVITATION} · Text (${L.name}): ${ownWord}`,
    ]);
    await expect(tried.locator(".field-error")).toHaveText(ownWord);

    // An emptied text is not quietly the standard text again: it is refused, and says how to
    // get the standard text back.
    await itsBody.fill("");
    await chair.getByRole("button", { name: "Review changes" }).click();
    await expect(summary).toBeFocused();
    await expect(summary.getByRole("listitem")).toHaveCount(1);
    await expect(tried.locator(".field-error")).toHaveText(
      "Write the text, or choose “Use the standard text”.",
    );
    // The button says which email and language it is for. It would lose what was typed here
    // and not saved, so it asks first; told no, it changes nothing.
    const backToStandard = tried.getByRole("button", {
      name: `Use the standard text: ${INVITATION}, ${L.name}`,
    });
    let asked = "";
    chair.once("dialog", (dialog) => {
      asked = dialog.message();
      dialog.dismiss();
    });
    await backToStandard.click();
    await expect
      .poll(() => asked)
      .toBe(
        "Replace what you typed with the standard text? What you typed in these two boxes and have not saved will be lost.",
      );
    await expect(itsBody).toHaveValue("");
    chair.once("dialog", (dialog) => dialog.accept());
    await backToStandard.click();
    // The button stays, with focus on it, and the boxes hold the standard text again.
    await expect(backToStandard).toBeFocused();
    await expect(backToStandard).toHaveAttribute("aria-disabled", "true");
    await expect(tried.getByText("This is the standard text.")).toBeVisible();
    expect(await itsBody.inputValue()).toContain(L.invitation);
    // (Had the call a wording of its own for the invitation, it goes back in, unchanged.)
    await itsSubject.fill(itsWas.subject);
    await itsBody.fill(itsWas.body);
    await expect(chair.getByText("Values changed and not saved yet: 2.")).toBeVisible();

    // Only the notice about a deleted draft is left to review: both texts, by name, from what
    // they were to the new ones, line breaks kept.
    await chair.getByRole("button", { name: "Review changes" }).click();
    const review = chair.getByRole("region", { name: "Review your changes" });
    await expect(chair.getByRole("heading", { name: "Review your changes" })).toBeFocused();
    await expect(review.getByRole("listitem")).toHaveText([
      `${DELETED} · Subject (${L.name})from “${named(was.subject)}” to “${reworded.subject}”`,
      `${DELETED} · Text (${L.name})from “${named(was.body)}” to “${reworded.body}”`,
    ]);
    await expect(review.getByRole("listitem").last()).toHaveCSS("white-space", "pre-wrap");
    await expectAccessibleInBothThemes(chair);
    await expectNoHorizontalScroll(chair);
    await chair.getByRole("button", { name: "Save changes" }).click();
    await expect(chair.getByRole("status")).toHaveText("Settings saved.");

    // The conference now holds those two texts, by path, and nothing else is new.
    const saved = await stored(chair, CALL);
    expect(saved.config.messages).toEqual({
      ...before.config.messages,
      draft_deleted: {
        ...own,
        subject: { ...own?.subject, [lang]: reworded.subject },
        body: { ...own?.body, [lang]: reworded.body },
      },
    });
    // After a reload they are in the boxes, and nothing is left unsaved in the browser.
    await chair.reload();
    await expect(
      chair.getByRole("heading", { level: 1, name: "Conference settings" }),
    ).toBeVisible();
    await expect(chair.getByText(RESTORED)).toHaveCount(0);
    await openPool(chair, DELETED);
    await expect(subject).toHaveValue(reworded.subject);
    await expect(body).toHaveValue(reworded.body);
    await expect(group.getByText("This is not the standard text.")).toBeVisible();

    // "Use the standard text" puts the standard text back in both boxes, and the email shown
    // under them is the standard one again. Nothing typed is lost by it (what it replaces is
    // saved), so it does not ask.
    await useStandard.click();
    await expect(useStandard).toBeFocused();
    await expect(subject).toHaveValue(L.subject);
    await expect(body).toHaveValue(L.body);
    await expect(group.getByText("This is the standard text.")).toBeVisible();
    await expect(preview.locator(".email-subject")).toHaveText(
      L.subject.replace("{conference}", conference),
    );
    // Saved, the conference's own text is gone. (Had the call held one before this test, that
    // one goes back instead.)
    await subject.fill(was.subject);
    await body.fill(was.body);
    await chair.getByRole("button", { name: "Review changes" }).click();
    await expect(chair.getByRole("heading", { name: "Review your changes" })).toBeFocused();
    await expect(review.getByRole("listitem")).toHaveText([
      `${DELETED} · Subject (${L.name})from “${reworded.subject}” to “${named(was.subject)}”`,
      `${DELETED} · Text (${L.name})from “${reworded.body}” to “${named(was.body)}”`,
    ]);
    await chair.getByRole("button", { name: "Save changes" }).click();
    await expect(chair.getByRole("status")).toHaveText("Settings saved.");
    await expect(chair.getByRole("status")).toBeFocused();

    // Exactly as it was, for the tests that run beside this one: no wording is left behind,
    // not even an empty place for one.
    const after = await stored(chair, CALL);
    expect(after.config).toEqual(before.config);
    expect(JSON.stringify(after.config)).toBe(JSON.stringify(before.config));
    expect(after.token).toBe(before.token);
    await expect.poll(() => unsavedValues(chair)).toBeNull();
  });

  test("an agreement's words change only with a new version, and the review says what that does", async () => {
    test.slow();
    // Nothing here is saved. Whatever the call's first agreement says is read first, changed
    // in the form as far as the review step, and taken back.
    const before = await stored(chair, CALL);
    const agreement = before.config.agreements[0];
    if (!agreement) throw new Error("the call has no agreement");
    const name = agreement.title.en ?? "";
    const was = { url: agreement.url ?? "", text: agreement.text?.en ?? "" };

    await openSettings(chair);
    await expect(
      chair.getByRole("heading", { level: 2, name: "Agreements", exact: true }),
    ).toBeVisible();
    await expect(
      chair.getByText(
        "People accept these when they submit a proposal or confirm an invitation. The app records which version of each agreement each person accepted.",
      ),
    ).toBeVisible();

    // Each agreement is in its own section, closed until asked for. Its first lines say what
    // a new version is for and what it does.
    const summary = chair
      .locator("summary")
      .filter({ hasText: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`) });
    await expectTouchTarget(summary);
    const section = chair.locator("details").filter({ has: summary });
    await expect(section.getByLabel("Version")).toBeHidden();
    await summary.click();
    await expect(section.locator("p.meta").first()).toHaveText(
      "If you change what this agreement says (its title, its text or its link), give it a new version. With a new version, everyone who submits a proposal or confirms an invitation from then on accepts the new one. What people have already accepted stays recorded against the old version. Nobody is emailed, and proposals already submitted are not affected.",
    );

    // Its title and its text in each language of the conference, its link and its version.
    const title = section.getByLabel("Title (English)");
    const text = section.getByRole("group", { name: "Text" }).getByLabel("Text (English)");
    const link = section.getByLabel("Link");
    const version = section.getByLabel("Version");
    await expect(title).toHaveValue(name);
    await expect(text).toHaveValue(was.text);
    await expect(text).toHaveAccessibleDescription(
      /^Optional if the agreement has a link\. People read this under the title when they accept/,
    );
    await expect(link).toHaveValue(was.url);
    await expect(link).toHaveAccessibleDescription(
      "Optional if the agreement has a text. A page people can open to read the agreement. It starts with https://",
    );
    await expect(version).toHaveValue(agreement.version);
    const versionHint =
      "This names what people accept. Change it whenever the title, the text or the link changes. Anything different from the saved version will do: a date such as 2026-12, or a number.";
    await expect(version).toHaveAccessibleDescription(versionHint);
    await expectTouchTarget(version);
    await expectAccessibleInBothThemes(chair);
    await expectNoHorizontalScroll(chair);
    await chair.setViewportSize({ width: 360, height: 740 });
    await expectNoHorizontalScroll(chair);
    await chair.setViewportSize({ width: 390, height: 844 });

    // The title is changed and the version is not: the review refuses it beside the version,
    // which is the value to change, and offers no save.
    const revised = `${name} (revised)`;
    await title.fill(revised);
    await expect(chair.getByText("Values changed and not saved yet: 1.")).toBeVisible();
    await chair.getByRole("button", { name: "Review changes" }).click();
    const problems = chair.getByRole("alert").filter({ hasText: "Please fix the following" });
    await expect(problems).toBeFocused();
    const why =
      "You changed what this agreement says. People accepted the old words under this version, so enter a new version.";
    await expect(problems.getByRole("listitem")).toHaveText([`${name} · Version: ${why}`]);
    await expect(section.locator(".field-error")).toHaveText(why);
    await expect(version).toHaveAttribute("aria-invalid", "true");
    await expect(version).toHaveAccessibleDescription(`${versionHint} ${why}`);
    await expect(title).not.toHaveAttribute("aria-invalid", "true");
    await expect(chair.getByRole("button", { name: "Save changes" })).toHaveCount(0);
    await expect(chair.getByRole("region", { name: "Review your changes" })).toHaveCount(0);
    await expectAccessibleInBothThemes(chair);
    await expectNoHorizontalScroll(chair);
    // The summary's link leads to the version.
    await problems.getByRole("link").click();
    await expect(version).toBeFocused();

    // A link has to be an https address, said beside it.
    const next = `${agreement.version}-next`;
    await version.fill(next);
    await link.fill("http://example.org/agreement");
    await chair.getByRole("button", { name: "Review changes" }).click();
    await expect(problems).toBeFocused();
    await expect(problems.getByRole("listitem")).toHaveText([
      `${name} · Link: Enter a web address that starts with https://`,
    ]);
    await link.fill(was.url);

    // With a new version the change can be reviewed: both values by name, and what a new
    // version does, before anything is saved. It is not saved here.
    await chair.getByRole("button", { name: "Review changes" }).click();
    const review = chair.getByRole("region", { name: "Review your changes" });
    await expect(chair.getByRole("heading", { name: "Review your changes" })).toBeFocused();
    await expect(review.getByRole("listitem")).toHaveText([
      `${name} · Title (English)from “${name}” to “${revised}”`,
      `${name} · Versionfrom “${agreement.version}” to “${next}”`,
    ]);
    await expect(review.locator("p.notice")).toHaveText(
      `New version of “${name}”. Everyone who submits a proposal or confirms an invitation from now on accepts the new version. What people have already accepted stays recorded against the old one. Nobody is emailed, and proposals already submitted are not affected. Someone who has a proposal or an invitation open right now has to reload the page before they can accept.`,
    );
    await expectTouchTarget(chair.getByRole("button", { name: "Save changes" }));
    await expectAccessibleInBothThemes(chair);
    await expectNoHorizontalScroll(chair);

    // A new version alone is a change too, and says the same.
    await title.fill(name);
    await chair.getByRole("button", { name: "Review changes" }).click();
    await expect(review.getByRole("listitem")).toHaveText([
      `${name} · Versionfrom “${agreement.version}” to “${next}”`,
    ]);
    await expect(review.locator("p.notice")).toContainText(`New version of “${name}”.`);

    // Taken back, nothing has changed, nothing is kept in the browser, and the call is as it
    // was for the tests that accept its agreements beside this one.
    await version.fill(agreement.version);
    await chair.getByRole("button", { name: "Review changes" }).click();
    await expect(chair.getByRole("status")).toHaveText("Nothing has been changed.");
    await expect.poll(() => unsavedKeys(chair)).toEqual([]);
    const after = await stored(chair, CALL);
    expect(after.token).toBe(before.token);
    expect(after.config.agreements).toEqual(before.config.agreements);
  });

  test("showing the authors of an anonymized review is refused beside the choice once reviewers are assigned", async () => {
    // The sandbox is in review, and its proposals have reviewers. Nothing here is saved: the
    // review refuses the change, and no save is offered.
    const SANDBOX = "sandbox";
    const before = await stored(chair, SANDBOX);
    const pool = before.config.reviewPools.find((x) => x.blindMode === "double");
    if (!pool) throw new Error("the sandbox has no pool reviewed anonymized");
    const poolName = pool.name.en ?? "";

    await chair.goto(`/en/c/${SANDBOX}/settings`);
    await expect(
      chair.getByRole("heading", { level: 1, name: "Conference settings" }),
    ).toBeVisible();

    // A pool whose format has a mode of its own says so, in the line under its name; and the
    // guidelines seeded for the sandbox are there to be read and changed.
    const own = before.config.submissionTypes.find((type) => type.blindMode === "double");
    const ownPool = before.config.reviewPools.find((x) => x.key === own?.reviewPool);
    if (!own || !ownPool) throw new Error("the sandbox has no format with a mode of its own");
    const other = await openPool(chair, ownPool.name.en ?? "");
    await expect(other.locator("p.meta").first()).toContainText(
      `${own.name.en} is always anonymized, whatever is chosen below.`,
    );
    const seeded = before.config.reviewPools.find((x) => x.guidelines);
    if (!seeded?.guidelines) throw new Error("the sandbox has no guidelines for reviewers");
    await expect(
      (await openPool(chair, seeded.name.en ?? "")).getByLabel(
        "Guidelines for reviewers (English)",
      ),
    ).toHaveValue(seeded.guidelines.en ?? "");

    const section = await openPool(chair, poolName);
    const modes = section.getByRole("group", { name: "How authors appear to reviewers" });
    const anonymized = modes.getByRole("radio", { name: SHOWN.double, exact: true });
    await expect(anonymized).toBeChecked();
    await modes.getByRole("radio", { name: SHOWN.single, exact: true }).check();
    await chair.getByRole("button", { name: "Review changes" }).click();

    // The reason is said in the summary, which takes focus, and beside the choice.
    const summary = chair.getByRole("alert").filter({ hasText: "Please fix the following" });
    await expect(summary).toBeFocused();
    const why =
      "Reviewers have already been assigned to proposals that are reviewed anonymized here. They and the authors were told that the review is anonymized, so the authors cannot be shown now.";
    await expect(summary).toContainText(`${poolName} · How authors appear to reviewers: ${why}`);
    await expect(modes.locator(".field-error")).toHaveText(why);
    for (const radio of await modes.getByRole("radio").all()) {
      await expect(radio).toHaveAttribute("aria-invalid", "true");
      // Each choice says the rule, then why this change is refused.
      await expect(radio).toHaveAccessibleDescription(
        `An anonymized review stays anonymized once a reviewer has been assigned, even if they are removed again: after that, it can no longer be changed to show the authors. ${why}`,
      );
    }
    await expect(chair.getByRole("button", { name: "Save changes" })).toHaveCount(0);
    await expect(chair.getByRole("region", { name: "Review your changes" })).toHaveCount(0);
    await expectAccessibleInBothThemes(chair);
    await expectNoHorizontalScroll(chair);
    // The summary's link leads to the choice.
    await summary.getByRole("link").click();
    await expect(modes).toBeFocused();

    // Taken back, nothing has changed, nothing is kept in the browser, and the sandbox is as it was.
    await anonymized.check();
    await chair.getByRole("button", { name: "Review changes" }).click();
    await expect(chair.getByRole("status")).toHaveText("Nothing has been changed.");
    await expect.poll(() => unsavedKeys(chair)).toEqual([]);
    expect((await stored(chair, SANDBOX)).token).toBe(before.token);
  });

  /*
   * People and invitations (spec 03, §1.2). They are here because this file has a chair signed
   * in: nobody signs in below. An invitee answers by the emailed link, which needs no account.
   * Each test invites addresses of its own, and leaves the call's roles as it found them.
   */

  /** The call's People page, reached as a chair reaches it. */
  async function openPeople(page: Page) {
    await page.goto(`/en/c/${CALL}/manage`);
    await page.getByRole("link", { name: "People", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/en/c/${CALL}/people$`));
    // A new page: its heading takes focus.
    await expect(page.getByRole("heading", { level: 1, name: "People" })).toBeFocused();
  }
  /** One part of the People page, by its heading. */
  const part = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
  /** The row of one invitation or one person, by the address on it. */
  const rowOf = (within: Locator, email: string) =>
    within.getByRole("listitem").filter({ hasText: email });
  /** The latest invitation to a role mailed to an address, and the link in it. */
  async function invitationMail(request: APIRequestContext, email: string) {
    const res = await request.get(`/api/_test/outbox/latest?to=${encodeURIComponent(email)}`);
    const mail = (await res.json()) as { subject: string; text: string };
    const link = /https?:\/\/\S+\/role-invitation#token=\S+/.exec(mail.text)?.[0] ?? "";
    expect(link).not.toBe("");
    return { ...mail, link };
  }
  /** Fill in the invitation form and send it. The role and the pools stay as they are. */
  async function sendInvitation(page: Page, email: string, name?: string) {
    await page.getByLabel("Email address *").fill(email);
    await page.getByLabel("Name (optional)").fill(name ?? "");
    await page.getByRole("button", { name: "Send the invitation" }).click();
  }

  test("a chair invites a reviewer by email, who accepts by the link; the chair sees them under the committee, and removes them", async ({
    browser,
    request,
  }) => {
    test.slow();
    const email = "e2e-people-reviewer@example.org";
    const typed = "Typed By The Chair";
    const own = "Rita Reviewer-Example";
    // The call's committees (its review pools) and its title, whatever they are called.
    const { config } = await stored(chair, CALL);
    const pool = config.reviewPools[0]?.name.en ?? "";
    const title = config.title.en ?? "";

    await openPeople(chair);
    // The page says what it is, and what each part of it is for.
    await expect(
      chair.getByText(
        "This page shows who holds a role at this conference, and the invitations that nobody has accepted. A person gets a role by accepting an invitation sent from here. You can take a role away again.",
      ),
    ).toBeVisible();
    const inviting = part(chair, "Invite someone");
    await expect(
      inviting.getByText(
        "The person gets an email with a link. Nothing changes until they open the link and accept: then the address you typed gets the role, whoever opened the link. The link works for 30 days. Invite one address here, or paste a list of reviewers.",
      ),
    ).toBeVisible();
    // The chair is listed as a chair, marked as themselves, with no way to remove their own role.
    const chairs = part(chair, "Chairs");
    const me = rowOf(chairs, "chair@example.org");
    await expect(me).toContainText("You");
    await expect(me.getByRole("button")).toHaveCount(0);
    await expect(
      chairs.getByText(
        "You cannot remove your own role, so that the conference always has a chair.",
      ),
    ).toBeVisible();
    await expect(rowOf(chairs, "admin@example.org").getByRole("button")).toHaveAccessibleName(
      /^Remove .+ as a chair$/,
    );
    // No track chair was ever given the role here: the page has no such part.
    await expect(part(chair, "Track chairs")).toHaveCount(0);
    await expectAccessibleInBothThemes(chair);
    await expectNoHorizontalScroll(chair);

    // Nothing typed: the form says what is missing, at the field.
    const send = chair.getByRole("button", { name: "Send the invitation" });
    await expectTouchTarget(send);
    await send.click();
    const address = chair.getByLabel("Email address *");
    await expect(address).toBeFocused();
    await expect(address).toHaveAccessibleDescription("Enter one valid email address.");
    // A reviewer needs a pool. (A call with one pool has it chosen already.)
    await address.fill(email);
    const pools = inviting.getByRole("group", { name: "Committees *" });
    for (const box of await pools.getByRole("checkbox").all()) await box.uncheck();
    await send.click();
    await expect(pools.getByText("Choose at least one committee.")).toBeVisible();
    await expect(pools.getByRole("checkbox").first()).toBeFocused();
    await pools.getByLabel(pool, { exact: true }).check();
    const asReviewer = inviting.getByRole("radio", { name: "Reviewer", exact: true });
    await expect(asReviewer).toBeChecked();
    await expect(asReviewer).toHaveAccessibleDescription(
      "Sees only the proposals the chairs assign to them, and writes a review of each.",
    );
    await expect(
      inviting.getByText(
        "Only chairs see this name, on this page. It is not put in the email, and the person gives their own name when they accept.",
      ),
    ).toBeVisible();
    await expectAccessibleInBothThemes(chair);

    await sendInvitation(chair, email, typed);
    const sent = inviting.getByRole("status");
    await expect(sent).toHaveText(`The invitation was sent to ${email}.`);
    await expect(sent).toBeFocused();
    // The form is ready for the next address; the role and the pool stay.
    await expect(address).toHaveValue("");
    await expect(pools.getByLabel(pool, { exact: true })).toBeChecked();

    // The invitation is listed as the chair typed it, with what can be done about it.
    const invitations = part(chair, "Invitations");
    const row = rowOf(invitations, email);
    await expect(row).toContainText(typed);
    await expect(row).toContainText(`Invited as a reviewer: ${pool}`);
    await expect(row).toContainText("Waiting for an answer");
    await expect(row).toContainText("The link works until");
    await expectTouchTarget(
      row.getByRole("button", { name: `Send again: invitation to ${email}` }),
    );
    await expectTouchTarget(row.getByRole("button", { name: `Cancel the invitation to ${email}` }));
    // The same address cannot be invited to the same role twice.
    await sendInvitation(chair, email);
    await expect(address).toBeFocused();
    await expect(address).toHaveAccessibleDescription(
      "An invitation to this address for this role is already waiting. You can send it again from the list of invitations.",
    );
    await address.fill("");
    await expectAccessibleInBothThemes(chair);
    await expectNoHorizontalScroll(chair);

    // The email: the conference, the committee and the link; no person, typed or real.
    const mail = await invitationMail(request, email);
    expect(mail.subject).toBe(`${title}: invitation to review proposals`);
    expect(mail.text).toContain(`invite you to be a reviewer (${pool})`);
    expect(`${mail.subject}\n${mail.text}`).not.toMatch(/Typed|Fictional|chair@example\.org/);
    expect(mail.link).toMatch(/\/en\/role-invitation#token=role_/);

    // The invitee opens the link on their own phone, with no account.
    const invitee = await newPhone(browser);
    await invitee.goto(mail.link);
    // The heading says what the invitation is to, and so does the name of the page.
    await expect(
      invitee.getByRole("heading", { level: 1, name: "You are invited to review", exact: true }),
    ).toBeVisible();
    await expect(invitee).toHaveTitle("You are invited to review – ELOchair");
    // The token leaves the address bar as soon as it is read.
    await expect(invitee).toHaveURL(/\/en\/role-invitation$/);
    // Under it, who invites: the conference, said once, and not the role again.
    await expect(
      invitee.getByText(`The invitation is from the chairs of ${title}.`, { exact: true }),
    ).toBeVisible();
    await expect(invitee.getByText(title)).toHaveCount(1);
    const details = invitee.locator("dl.details");
    await expect(details.locator("dt")).toHaveText(["Committees", "Invitation for"]);
    await expect(details.locator("dd")).toHaveText([pool, email]);
    await expect(
      invitee.getByText(
        "If you accept: the chairs will assign proposals to you; you read them and write a short review of each.",
      ),
    ).toBeVisible();
    await expect(
      invitee.getByText(
        `This invitation is for ${email}. If you accept, that address gets the role, whoever opens this link. Accepting does not sign you in.`,
      ),
    ).toBeVisible();
    // The name the chair typed is nowhere on the invitee's page, and their own name starts empty.
    await expect(invitee.getByText(typed)).toHaveCount(0);
    const name = invitee.getByLabel("Your name *");
    await expect(name).toHaveValue("");
    const accept = invitee.getByRole("button", { name: "Accept", exact: true });
    const decline = invitee.getByRole("button", { name: "Decline", exact: true });
    await expectTouchTarget(accept);
    await expectTouchTarget(decline);
    await expect(accept).toHaveAccessibleDescription(
      "If you accept: the chairs will assign proposals to you; you read them and write a short review of each.",
    );
    await expectAccessibleInBothThemes(invitee);
    await expectNoHorizontalScroll(invitee);

    // Accepting asks for the invitee's own name, the languages they review in and a number.
    const status = invitee.getByRole("status");
    await accept.click();
    await expect(name).toBeFocused();
    await expect(status).toHaveText("Enter your name to accept.");
    await name.fill(own);
    await accept.click();
    const languages = invitee.getByRole("group", { name: "Languages you can review in *" });
    await expect(languages.getByRole("checkbox").first()).toBeFocused();
    await expect(status).toHaveText("Choose at least one language to accept.");
    await languages.getByLabel("English").check();
    await languages.getByLabel("Español", { exact: true }).check();
    const load = invitee.getByLabel("The most proposals you are willing to review *");
    await expect(load).toHaveValue("8");
    await load.fill("31");
    await accept.click();
    await expect(load).toBeFocused();
    await expect(status).toHaveText("Enter a whole number from 1 to 30.");
    await expectAccessibleInBothThemes(invitee);
    await load.fill("5");
    await accept.click();
    await expect(status).toHaveText(
      `Thank you: ${email} is now a reviewer for ${title}. You can sign in with that address at any time.`,
    );
    await expect(status).toBeFocused();
    await expect(accept).toHaveCount(0);
    // The heading still says what was answered.
    await expect(
      invitee.getByRole("heading", { level: 1, name: "You are invited to review" }),
    ).toBeVisible();
    // Accepting signed nobody in. Changed with spec 02, §1.11: the page used to link to the
    // sign-in page, with the invited address handed over. It now has the sign-in form on it,
    // with that address filled in.
    expect((await invitee.request.get("/api/me")).status()).toBe(401);
    await expect(invitee.locator('main a[href$="/sign-in"]')).toHaveCount(0);
    await expect(invitee.getByLabel("Email address")).toHaveValue(email);
    const emailMe = invitee.getByRole("button", { name: "Email me a link" });
    await expectTouchTarget(emailMe);
    await expectAccessibleInBothThemes(invitee);
    await expectNoHorizontalScroll(invitee);
    // The link it asks for leads to "Your account", never back to this page, which is nothing
    // without its token: the request names no address, and nothing of the invitation's link.
    // Both requests are answered here, and reach no server.
    let asked: unknown;
    await invitee.route("**/api/auth/request-link", (route) => {
      asked = route.request().postDataJSON();
      return route.fulfill({ status: 202, json: { ok: true } });
    });
    await emailMe.click();
    await expect(invitee.getByText("Check your email.")).toBeVisible();
    expect(asked).toEqual({ email, lang: "en" });
    // With the code the person is signed in on this page, and it carries on: what was answered
    // stays, and the form gives way to a line that says who is signed in, which takes focus.
    await invitee.route("**/api/auth/verify-code", (route) =>
      route.fulfill({ status: 200, json: { person: { email } } }),
    );
    await invitee.getByLabel("Code from the email").fill("1234 5678");
    await invitee.getByRole("button", { name: "Sign in with code" }).click();
    const signedIn = invitee.getByText(`You are signed in as ${email}.`);
    await expect(signedIn).toBeFocused();
    await expect(invitee).toHaveURL(/\/en\/role-invitation$/);
    await expect(invitee.getByLabel("Email address")).toHaveCount(0);
    await expect(status).toHaveText(
      `Thank you: ${email} is now a reviewer for ${title}. You can sign in with that address at any time.`,
    );
    await expect(
      invitee.getByRole("heading", { level: 1, name: "You are invited to review" }),
    ).toBeVisible();
    await expectAccessibleInBothThemes(invitee);
    await invitee.unroute("**/api/auth/request-link");
    await invitee.unroute("**/api/auth/verify-code");

    // That line names a person. When another tab of the browser says that someone signed in
    // or out, the line goes and the form is as it first was (spec 02, §1.13). The page did not
    // start again, which would have lost its link's token and what was answered: it carries
    // on. Said here without a sign-out (nobody was signed in for it), and in the one bare word
    // that a tab on the version of the app before this one says: it names nobody, and is
    // taken to be about somebody else.
    const elsewhere = await invitee.context().newPage();
    await elsewhere.goto("/en/");
    await elsewhere.evaluate(() => {
      new BroadcastChannel("elochair:session").postMessage("elochair:session");
    });
    await expect(signedIn).toHaveCount(0);
    await expect(invitee.getByLabel("Email address")).toHaveValue(email);
    await expect(invitee.getByText("Check your email.")).toHaveCount(0);
    await expect(status).toHaveText(
      `Thank you: ${email} is now a reviewer for ${title}. You can sign in with that address at any time.`,
    );
    await elsewhere.close();

    // The link was used: opened again, it gives a plain page and nothing else, not even a role.
    // (From another page: the invitee is still on the invitation's, and the same address with
    // another fragment would not load it again.)
    await invitee.goto("/en/");
    await invitee.goto(mail.link);
    await expect(
      invitee.getByRole("heading", { level: 1, name: "Invitation", exact: true }),
    ).toBeVisible();
    await expect(invitee.getByRole("status")).toHaveText(
      "This invitation link no longer works: it has expired, was already answered, or was cancelled. If you were sent a newer email, use the link in that one. Otherwise, ask the conference's chairs to invite you again.",
    );
    await expect(invitee.getByRole("button", { name: "Accept", exact: true })).toHaveCount(0);
    await expectAccessibleInBothThemes(invitee);
    await invitee.context().close();

    // The chair's page: a reviewer under that pool, by their own name; the invitation is gone.
    await chair.reload();
    const reviewers = part(chair, "Reviewers");
    const reviewer = rowOf(reviewers, email);
    await expect(reviewer).toHaveCount(1);
    await expect(reviewer).toContainText(own);
    await expect(reviewer).not.toContainText(typed);
    await expect(reviewer).toContainText("No proposals assigned");
    await expect(reviewer).toContainText("Will take up to 5. Reviews in: English, Español.");
    // Under the pool they were invited to: its heading is the one just above their row.
    await expect(
      reviewers
        .locator("div")
        .filter({ has: chair.getByRole("heading", { level: 3, name: pool, exact: true }) })
        .getByText(email),
    ).toBeVisible();
    await expect(rowOf(part(chair, "Invitations"), email)).toHaveCount(0);
    await expectAccessibleInBothThemes(chair);
    await expectNoHorizontalScroll(chair);

    // Removing asks first, in place, and says what will happen.
    const removeButton = reviewer.getByRole("button", { name: `Remove ${own} as a reviewer` });
    await expectTouchTarget(removeButton);
    await removeButton.click();
    const question = reviewer.getByRole("heading", { name: `Remove ${own} as a reviewer?` });
    await expect(question).toBeFocused();
    await expect(
      reviewer.getByText(
        `${own} will no longer be a reviewer at this conference, in any committee, and will no longer see the proposals assigned to them. They are not told by email. To make them a reviewer again, invite them again.`,
      ),
    ).toBeVisible();
    await expect(
      reviewer.getByText("None of the proposals you manage is assigned to them."),
    ).toBeVisible();
    await expectAccessibleInBothThemes(chair);
    await expectNoHorizontalScroll(chair);
    // "No" changes nothing, and gives focus back to the button that asked.
    await reviewer.getByRole("button", { name: "No, go back" }).click();
    await expect(question).toHaveCount(0);
    await expect(removeButton).toBeFocused();
    await removeButton.click();
    await expectTouchTarget(reviewer.getByRole("button", { name: "Yes, remove" }));
    await reviewer.getByRole("button", { name: "Yes, remove" }).click();
    const removed = reviewers.getByRole("status").first();
    await expect(removed).toHaveText(`${own} is no longer a reviewer at this conference.`);
    await expect(removed).toBeFocused();
    await expect(rowOf(reviewers, email)).toHaveCount(0);
    await chair.reload();
    await expect(rowOf(part(chair, "Reviewers"), email)).toHaveCount(0);
  });

  test("an invitee declines by the link, and the chair sees it on the People page", async ({
    browser,
    request,
  }) => {
    test.slow();
    const email = "e2e-people-declines@example.org";
    const { config } = await stored(chair, CALL);
    const pool = config.reviewPools[0]?.name.en ?? "";
    await openPeople(chair);
    const pools = part(chair, "Invite someone").getByRole("group", { name: "Committees *" });
    await pools.getByLabel(pool, { exact: true }).check();
    await sendInvitation(chair, email, "Declines Typed");
    await expect(part(chair, "Invite someone").getByRole("status")).toHaveText(
      `The invitation was sent to ${email}.`,
    );

    const invitee = await newPhone(browser);
    await invitee.goto((await invitationMail(request, email)).link);
    const decline = invitee.getByRole("button", { name: "Decline", exact: true });
    await expect(decline).toHaveAccessibleDescription(
      "Declining needs nothing more. The chairs will see that you declined; nobody is emailed.",
    );
    // Declining needs nothing: no name, no language, no number.
    await decline.click();
    const status = invitee.getByRole("status");
    await expect(status).toHaveText(
      "You declined. No role was given, and the chairs will see your answer.",
    );
    await expect(status).toBeFocused();
    // Someone who declined is offered no sign-in (the form, where it used to be a link). The
    // page offers none, that is: "Sign in" in the header is there for whoever is signed out.
    await expect(invitee.getByLabel("Email address")).toHaveCount(0);
    await expect(invitee.getByRole("main").getByRole("link", { name: /Sign in/ })).toHaveCount(0);
    await expect(
      invitee.locator(".site-header").getByRole("link", { name: "Sign in" }),
    ).toBeVisible();
    await expectAccessibleInBothThemes(invitee);
    await invitee.context().close();

    // The chair is not emailed: the list is where the answer shows.
    await chair.reload();
    const invitations = part(chair, "Invitations");
    const row = rowOf(invitations, email);
    await expect(row).toContainText("Declined");
    await expect(row).toContainText("Declines Typed");
    await expect(rowOf(part(chair, "Reviewers"), email)).toHaveCount(0);
    // A declined invitation cannot be sent again. It can be taken off the list, which asks first.
    await expect(row.getByRole("button", { name: /^Send again/ })).toHaveCount(0);
    const off = row.getByRole("button", { name: `Take off this list: invitation to ${email}` });
    await expectTouchTarget(off);
    await expectAccessibleInBothThemes(chair);
    await off.click();
    await expect(
      row.getByRole("heading", { name: `Take the invitation to ${email} off this list?` }),
    ).toBeFocused();
    await expect(
      row.getByText("Nothing else changes, and nobody is told. You can invite this address again."),
    ).toBeVisible();
    await row.getByRole("button", { name: "Yes, take it off" }).click();
    const said = invitations.getByRole("status").first();
    await expect(said).toHaveText(`The invitation to ${email} was taken off the list.`);
    await expect(said).toBeFocused();
    await expect(rowOf(invitations, email)).toHaveCount(0);
  });

  test("an invitation to be a chair says what a chair can do, in the language chosen; cancelled, its link stops working", async ({
    browser,
    request,
  }) => {
    test.slow();
    const email = "e2e-people-cochair@example.org";
    const { config } = await stored(chair, CALL);
    const title = config.title.es ?? config.title[config.defaultLanguage] ?? "";
    await openPeople(chair);
    const inviting = part(chair, "Invite someone");
    // Choosing "Chair" says what a chair can do, and takes the pools away.
    const asChair = inviting.getByRole("radio", { name: "Chair", exact: true });
    await asChair.check();
    await expect(asChair).toHaveAccessibleDescription(
      "Can do everything you can: see every proposal and everyone on it, change the conference's settings, invite and remove people, and move the conference from one phase to the next.",
    );
    await expect(inviting.getByRole("group", { name: "Committees *" })).toHaveCount(0);
    await chair.getByLabel("Language of the email").selectOption({ label: "Español" });
    await expectAccessibleInBothThemes(chair);
    await sendInvitation(chair, email);
    await expect(inviting.getByRole("status")).toHaveText(`The invitation was sent to ${email}.`);
    const invitations = part(chair, "Invitations");
    const row = rowOf(invitations, email);
    await expect(row).toContainText("Invited as a chair");

    // The email and the page are in Spanish, as the chair chose.
    const mail = await invitationMail(request, email);
    expect(mail.subject).toBe(`${title}: invitación para presidir el congreso`);
    expect(mail.link).toMatch(/\/es\/role-invitation#token=role_/);
    const invitee = await newPhone(browser);
    await invitee.goto(mail.link);
    await expect(
      invitee.getByRole("heading", {
        level: 1,
        name: "Te invitan a formar parte de la presidencia",
        exact: true,
      }),
    ).toBeVisible();
    await expect(invitee).toHaveTitle("Te invitan a formar parte de la presidencia – ELOchair");
    await expect(
      invitee.getByText(`La invitación es de quienes presiden ${title}.`, { exact: true }),
    ).toBeVisible();
    await expect(
      invitee.getByText(
        "Si aceptas: podrás ver todas las propuestas y a todas las personas que figuran en ellas, cambiar la configuración del congreso, invitar a personas y pasar el congreso de una fase a la siguiente.",
      ),
    ).toBeVisible();
    // A chair has no committees: the address invited is all there is to list.
    await expect(invitee.locator("dl.details dt")).toHaveText(["Invitación para"]);
    await expect(invitee.locator("dl.details dd")).toHaveText([email]);
    // A chair is asked for no languages and no number: only for a name, having none yet.
    await expect(invitee.getByRole("group")).toHaveCount(0);
    await expect(invitee.getByRole("spinbutton")).toHaveCount(0);
    await expect(invitee.getByLabel("Tu nombre *")).toHaveValue("");
    await expectTouchTarget(invitee.getByRole("button", { name: "Aceptar", exact: true }));
    await expectAccessibleInBothThemes(invitee);
    await expectNoHorizontalScroll(invitee);
    // The same page in Portuguese, by the language links.
    await invitee.getByRole("link", { name: /Português/ }).click();
    await expect(invitee).toHaveURL(/\/pt\/role-invitation$/);
    await expect(
      invitee.getByRole("heading", {
        level: 1,
        name: "Tem um convite para integrar a presidência",
        exact: true,
      }),
    ).toBeVisible();

    // The chair cancels the invitation, which asks first. Nobody became a chair.
    const cancel = row.getByRole("button", { name: `Cancel the invitation to ${email}` });
    await cancel.click();
    await expect(
      row.getByRole("heading", { name: `Cancel the invitation to ${email}?` }),
    ).toBeFocused();
    await expect(
      row.getByText(
        "The link in the email stops working, and the invitation leaves this list. Nobody is told.",
      ),
    ).toBeVisible();
    await expectAccessibleInBothThemes(chair);
    await row.getByRole("button", { name: "Yes, cancel it" }).click();
    const said = invitations.getByRole("status").first();
    await expect(said).toHaveText(
      `The invitation to ${email} was cancelled. Its link no longer works.`,
    );
    await expect(said).toBeFocused();
    await expect(rowOf(invitations, email)).toHaveCount(0);
    await expect(rowOf(part(chair, "Chairs"), email)).toHaveCount(0);

    // The link now gives the plain page, in the invitee's language. It names no role: a link
    // that no longer works says nothing of what it was for.
    await invitee.goto(mail.link);
    await expect(
      invitee.getByRole("heading", { level: 1, name: "Invitación", exact: true }),
    ).toBeVisible();
    await expect(invitee.getByRole("status")).toHaveText(
      "Este enlace de invitación ya no funciona: caducó, ya se respondió o se canceló. Si te enviaron un correo más reciente, usa el enlace de ese correo. Si no, pide a quienes presiden el congreso que te inviten de nuevo.",
    );
    await expect(invitee.getByRole("button", { name: "Aceptar", exact: true })).toHaveCount(0);
    await invitee.context().close();
  });

  /*
   * Reviewers brought in as a list (spec 05, §1.7). Nobody signs in for it: the chair of this
   * file pastes the list, and an invitee answers by the emailed link.
   */
  test("a chair pastes a list of reviewers, corrects what was understood, and invites them all in one step", async ({
    browser,
    request,
  }) => {
    test.slow();
    // Addresses of this attempt's own: a second attempt must not find the first one's invitations.
    const tag = `e2e-list-${test.info().retry}`;
    const mail = (who: string) => `${tag}-${who}@example.org`;
    const { config } = await stored(chair, CALL);
    const pool = config.reviewPools[0]?.name.en ?? "";
    const poolKey = config.reviewPools[0]?.key ?? "";
    const listUrl = `/api/conferences/${CALL}/people/invitations/list`;
    const isList = (r: Request) => r.method() === "POST" && r.url().endsWith(listUrl);
    type ListBody = { id: string; pool: string; rows: Record<string, unknown>[] };
    /** The next request that sends a list, as it leaves the page. */
    const nextList = async () => (await chair.waitForRequest(isList)).postDataJSON() as ListBody;
    /** An answer made up here, so that nothing is sent: every row of the request was sent. */
    const allSent = (route: Route) => {
      const rows = (route.request().postDataJSON() as ListBody).rows;
      return route.fulfill({
        json: {
          view: "invited_list",
          results: rows.map(() => ({ outcome: "sent" })),
          sent: rows.length,
          invitationsLeft: 9,
        },
      });
    };
    const AN_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

    await openPeople(chair);
    const inviting = part(chair, "Invite someone");
    const open = inviting.getByRole("button", { name: "Paste a list" });
    // Closed until it is asked for: the top of the page is as short as it was.
    await expectTouchTarget(open);
    await expect(open).toHaveAttribute("aria-expanded", "false");
    await expect(inviting.getByLabel("The list")).toHaveCount(0);
    await expect(inviting.getByLabel("Email address *")).toBeVisible();

    await open.click();
    await expect(open).toHaveAttribute("aria-expanded", "true");
    const box = inviting.getByLabel("The list");
    await expect(box).toBeFocused();
    // The form for one address gives way to the one for a list.
    await expect(inviting.getByLabel("Email address *")).toHaveCount(0);
    // One guideline says what to paste, and that nothing is sent until it is confirmed.
    await expect(
      inviting.getByText(
        "Paste rows copied from a spreadsheet, or put one person on each line: an email address and, if you have them, a name, an affiliation, a country and the languages they work in. Nothing is sent, and nothing leaves this page, until you have checked what was understood and confirmed.",
      ),
    ).toBeVisible();
    await expect(box).toHaveAccessibleDescription(/Nothing is sent, and nothing leaves this page/);
    await expectAccessibleInBothThemes(chair);
    await expectNoHorizontalScroll(chair);

    // From here until the chair confirms, the page asks the server for nothing at all.
    const asked: string[] = [];
    const listen = (r: Request) => asked.push(`${r.method()} ${new URL(r.url()).pathname}`);
    chair.on("request", listen);

    const read = inviting.getByRole("button", { name: "Read the list" });
    await expectTouchTarget(read);
    await read.click();
    await expect(box).toBeFocused();
    await expect(box).toHaveAccessibleDescription(/Paste or type a list first\.$/);

    await box.fill(
      [
        "Name\tEmail\tAffiliation\tCountry\tLanguages",
        `Ana Listed\t${mail("ana")}\tUniversidad Inventada del Norte\tColombia\tSpanish; English`,
        `"Listado, João"\t${mail("joao").toUpperCase()}\tUniversidade Inventada\tPortugal\tPortuguês (Brasil)`,
        `Kim Listed\t${mail("kim")}\tExample College\tAtlantis\tEnglish, Klingon`,
        `<b>Bold</b>\t${mail("bold")}\t=1+1\tBrasil\tfr`,
        "No Address\t\tNowhere\tPeru\tSpanish",
        `Ana Again\t${mail("ana")}\t\t\t`,
        `Test Person\t${CALL}.author1@testpeople.invalid\t\t\t`,
        `Leaves The List\t${mail("leaves")}\t\t\t`,
        "",
      ].join("\n"),
    );
    await read.click();

    // What was understood is said once: the line that sums it up takes the focus.
    const summary = inviting.getByText(/^Rows read: \d+\./);
    await expect(summary).toBeFocused();
    await expect(summary).toHaveText(
      "Rows read: 8. People who can be invited: 5. Rows that cannot be used: 3.",
    );
    await expect(
      inviting.getByText(
        "The first row was read as headings. It says what the columns are, and is not invited.",
      ),
    ).toBeVisible();
    await expect(
      inviting.getByText(
        "Rows with a country or a language that was not understood: 2. Each says so below. What is not understood is left out, never guessed.",
      ),
    ).toBeVisible();

    // Each column with what it was taken for, in a plain select.
    const columns = inviting.getByRole("group", { name: "Columns" });
    const taken = {
      "Column 1: “Name”": "name",
      "Column 2: “Email”": "email",
      "Column 3: “Affiliation”": "affiliation",
      "Column 4: “Country”": "country",
      "Column 5: “Languages”": "languages",
    };
    for (const [label, role] of Object.entries(taken)) {
      await expect(columns.getByLabel(label)).toHaveValue(role);
      await expectTouchTarget(columns.getByLabel(label));
    }

    // Each row as it will be sent.
    await expect(
      inviting.getByRole("heading", { name: "People who will be invited: 5" }),
    ).toBeVisible();
    const usable = inviting.getByRole("list", { name: /^People who will be invited: \d+$/ });
    await expect(usable.getByRole("listitem")).toHaveCount(5);
    const ana = rowOf(usable, mail("ana"));
    // Each detail is said by its name, in words, so that a mix-up shows on any one row.
    await expect(
      ana.getByText(
        "Name: Ana Listed · Affiliation: Universidad Inventada del Norte · Country: Colombia · Languages: Spanish, English",
        { exact: true },
      ),
    ).toBeVisible();
    // A name written family name first is turned round, and an address is kept in small letters.
    await expect(rowOf(usable, mail("joao"))).toContainText("Name: João Listado");
    await expect(rowOf(usable, mail("joao"))).toContainText("Languages: Portuguese");
    // The language is taken, and what stood in brackets after it is said as left out.
    await expect(rowOf(usable, mail("joao"))).toContainText(
      "Not understood as a language, and left out: “(Brasil)”.",
    );
    // What is pasted is text and nothing else: a tag is shown as it was typed, and is no tag.
    const bold = rowOf(usable, mail("bold"));
    await expect(bold).toContainText("Name: <b>Bold</b> · Affiliation: =1+1");
    await expect(bold.locator("b")).toHaveCount(0);
    // What was not understood is said at its row, in words.
    const kim = rowOf(usable, mail("kim"));
    await expect(kim).toContainText(
      "Country not understood: “Atlantis”. It is left out unless you correct it.",
    );
    await expect(kim).toContainText("Not understood as a language, and left out: “Klingon”.");
    await expect(kim).toContainText("Languages: English");

    // Apart from them, the rows that cannot be used, each with its line and why.
    await expect(
      inviting.getByRole("heading", { name: "Rows that cannot be used: 3" }),
    ).toBeVisible();
    const unusable = inviting.getByRole("list", { name: /^Rows that cannot be used: \d+$/ });
    await expect(unusable.getByRole("listitem")).toHaveText([
      /Line 6\. This row has no email address\./,
      /Line 7\. This address is in the list twice\. The first row with it is used\./,
      /Line 8\. This is a test person's address\. Nobody can be invited at one\./,
    ]);
    await expectAccessibleInBothThemes(chair);
    await expectNoHorizontalScroll(chair);
    // On the narrowest phone too, nothing is wider than the page; and a row is a line or two
    // under its address, not a card: five people take less than a screen and a half.
    await chair.setViewportSize({ width: 360, height: 740 });
    await expectNoHorizontalScroll(chair);
    const place = async (part: Locator) =>
      (await part.boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 };
    const tall = async (part: Locator) => Math.round((await place(part)).height);
    expect(await tall(ana)).toBeLessThan(140);
    expect(await tall(usable)).toBeLessThan(5 * 140 + 120);
    // "Edit" and "Remove" are small, beside the address, and still large enough for a finger.
    const anaEdit = ana.getByRole("button", { name: `Edit the row for ${mail("ana")}` });
    await expectTouchTarget(anaEdit);
    await expectTouchTarget(ana.getByRole("button", { name: `Remove the row for ${mail("ana")}` }));
    expect((await place(anaEdit)).width).toBeLessThan(80);
    // A row is its address, with the buttons on that line, and its details: nothing else is
    // as tall as a line (no card's padding, no row of buttons under the text).
    const whole = await place(ana);
    const address = await place(ana.getByText(mail("ana"), { exact: true }));
    const details = await place(ana.getByText(/^Name: Ana Listed · /));
    const button = await place(anaEdit);
    expect(button.y - whole.y).toBeLessThan(8);
    expect(address.y - whole.y).toBeLessThan(16);
    expect(whole.height).toBeLessThanOrEqual(
      Math.max(address.height, button.height) + details.height + 16,
    );
    // What is wrong with a row is on the row, with nothing to open.
    await expect(
      rowOf(usable, mail("kim")).getByText(
        "Country not understood: “Atlantis”. It is left out unless you correct it.",
      ),
    ).toBeVisible();
    await chair.setViewportSize({ width: 390, height: 844 });

    // A column taken for the wrong thing is changed, and the rows follow.
    const third = columns.getByLabel("Column 3: “Affiliation”");
    await third.selectOption("none");
    await expect(ana).not.toContainText("Universidad Inventada del Norte");
    await third.selectOption("affiliation");
    await expect(ana).toContainText("Universidad Inventada del Norte");

    // A row is corrected in place: the focus goes into its form, and back to its button.
    const edit = kim.getByRole("button", { name: `Edit the row for ${mail("kim")}` });
    await expectTouchTarget(edit);
    // What is wrong with a row is said with the button that puts it right.
    await expect(edit).toHaveAccessibleDescription(
      "Country not understood: “Atlantis”. It is left out unless you correct it. Not understood as a language, and left out: “Klingon”.",
    );
    await edit.click();
    await expect(usable.getByLabel("Email address")).toBeFocused();
    await expect(usable.getByLabel("Email address")).toHaveValue(mail("kim"));
    await expect(usable.getByLabel("Country")).toHaveValue("Atlantis");
    await expect(usable.getByLabel("Languages")).toHaveAccessibleDescription(
      "Their names or codes, with commas between them.",
    );
    await usable.getByLabel("Country").fill("brasil");
    await usable.getByLabel("Languages").fill("English, português");
    await expectAccessibleInBothThemes(chair);
    await usable.getByRole("button", { name: "Done" }).click();
    await expect(edit).toBeFocused();
    await expect(kim).toContainText("Country: Brazil");
    await expect(kim).toContainText("Languages: English, Portuguese");
    await expect(kim).not.toContainText("not understood");

    // A row is removed: the focus goes to its neighbour, and what happened is said.
    const leaves = rowOf(usable, mail("leaves"));
    await expectTouchTarget(leaves.getByRole("button", { name: /^Remove the row for/ }));
    await leaves.getByRole("button", { name: `Remove the row for ${mail("leaves")}` }).click();
    await expect(bold.getByRole("button", { name: /^Remove the row for/ })).toBeFocused();
    await expect(
      inviting.getByRole("status").filter({ hasText: "was removed from the list" }),
    ).toHaveText(
      `The row for ${mail("leaves")} was removed from the list. Rows read: 7. People who can be invited: 4. Rows that cannot be used: 3.`,
    );
    // A row that could not be used is corrected, and can be.
    const noAddress = unusable
      .getByRole("listitem")
      .filter({ hasText: "No Address" })
      .getByRole("button", { name: /^Edit the row for/ });
    await expect(noAddress).toHaveAccessibleDescription("Line 6. This row has no email address.");
    await noAddress.click();
    await unusable.getByLabel("Email address").fill(mail("found"));
    await unusable.getByRole("button", { name: "Done" }).click();
    await expect(summary).toHaveText(
      "Rows read: 7. People who can be invited: 5. Rows that cannot be used: 2.",
    );
    await expect(
      rowOf(usable, mail("found")).getByRole("button", { name: /^Edit the row for/ }),
    ).toBeFocused();

    // One committee for the whole list: it has to be chosen.
    const send = inviting.getByRole("button", { name: "Send 5 invitations" });
    await expectTouchTarget(send);
    await expect(send).toHaveAccessibleDescription(
      /^You can send \d+ more invitations today, of 200 a day\.$/,
    );
    await send.click();
    const committee = inviting.getByRole("group", { name: "Committee *" });
    await expect(committee.getByText("Choose a committee.")).toBeVisible();
    await expect(committee.getByRole("radio").first()).toBeFocused();
    await committee.getByLabel(pool, { exact: true }).check();
    // The language of the emails is chosen once; or each person's own, where the list gives one.
    await inviting.getByLabel("Language of the emails").selectOption("es");
    const own = inviting.getByRole("checkbox", {
      name: "Write to each person in their own language, where the list says they work in English, Spanish or Portuguese",
    });
    await expect(own).toHaveAccessibleDescription(
      "The first of the three that a row names is used. Everyone else gets the language chosen above.",
    );
    await own.check();
    await expect(ana).toContainText("Email in: Español");
    await expect(rowOf(usable, mail("joao"))).toContainText("Email in: Português");
    await expect(kim).toContainText("Email in: English");
    await expect(bold).toContainText("Email in: Español");
    await expectAccessibleInBothThemes(chair);
    await expectNoHorizontalScroll(chair);

    // Nothing has left the browser.
    expect(asked).toEqual([]);

    // The confirmation says what will go out, and "No" changes nothing.
    await send.click();
    const question = inviting.getByRole("heading", { name: "Send 5 invitations now?" });
    await expect(question).toBeFocused();
    await expect(
      inviting.getByText(
        `Each person gets an email with a link, inviting them to review for ${pool}. Nothing changes until they open the link and accept. What you typed about them is for the chairs only: it is not in the email, and they are not shown it.`,
      ),
    ).toBeVisible();
    await expect(
      inviting.getByText(
        "Each email is in the person's own language where the list gives one, and in Español otherwise.",
      ),
    ).toBeVisible();
    await expectAccessibleInBothThemes(chair);
    await inviting.getByRole("button", { name: "No, go back" }).click();
    await expect(question).toHaveCount(0);
    await expect(send).toBeFocused();
    expect(asked).toEqual([]);

    // Confirmed: one request, with the rows the chair confirmed and no others.
    await send.click();
    const posted = nextList();
    const yes = inviting.getByRole("button", { name: "Yes, send 5" });
    await expectTouchTarget(yes);
    await yes.click();
    // It carries an id of its own, made for this confirmation.
    const firstId = (await posted).id;
    expect(firstId).toMatch(AN_ID);
    expect(await posted).toEqual({
      id: firstId,
      pool: poolKey,
      rows: [
        {
          email: mail("ana"),
          name: "Ana Listed",
          affiliation: "Universidad Inventada del Norte",
          country: "CO",
          languages: ["es", "en"],
          lang: "es",
        },
        {
          email: mail("joao"),
          name: "João Listado",
          affiliation: "Universidade Inventada",
          country: "PT",
          languages: ["pt"],
          lang: "pt",
        },
        {
          email: mail("kim"),
          name: "Kim Listed",
          affiliation: "Example College",
          country: "BR",
          languages: ["en", "pt"],
          lang: "en",
        },
        {
          email: mail("bold"),
          name: "<b>Bold</b>",
          affiliation: "=1+1",
          country: "BR",
          languages: ["fr"],
          lang: "es",
        },
        {
          email: mail("found"),
          name: "No Address",
          affiliation: "Nowhere",
          country: "PE",
          languages: ["es"],
          lang: "es",
        },
      ],
    });
    const sent = inviting.getByText("Invitations sent: 5.");
    await expect(sent).toBeFocused();
    chair.off("request", listen);
    // The first thing the page asked the server, since the list was pasted, was to send it.
    expect(asked[0]).toBe(`POST ${listUrl}`);
    expect(asked.filter((a) => a.startsWith("POST"))).toHaveLength(1);
    await expect(
      inviting.getByText(
        "The emails leave over the next few minutes. Each invitation is in the list of invitations below.",
      ),
    ).toBeVisible();
    await expectAccessibleInBothThemes(chair);
    await expectNoHorizontalScroll(chair);

    // Each is listed as the chair typed it, and what was pasted is still only text.
    const invitations = part(chair, "Invitations");
    const listedAna = rowOf(invitations, mail("ana"));
    for (const said of [
      "Ana Listed",
      "Universidad Inventada del Norte",
      "Country: Colombia",
      "Works in: Spanish, English",
      `Invited as a reviewer: ${pool}`,
      "Waiting for an answer",
    ]) {
      await expect(listedAna).toContainText(said);
    }
    await expect(rowOf(invitations, mail("bold"))).toContainText("<b>Bold</b>");
    await expect(rowOf(invitations, mail("bold")).locator("b")).toHaveCount(0);
    await expect(rowOf(invitations, mail("leaves"))).toHaveCount(0);

    // Each email is the invitation any reviewer gets, in its person's language, and holds
    // nothing the chair typed.
    const toAna = await invitationMail(request, mail("ana"));
    expect(toAna.link).toMatch(/\/es\/role-invitation#token=role_/);
    expect(`${toAna.subject}\n${toAna.text}`).not.toMatch(/Listed|Inventada|Colombia/);
    expect((await invitationMail(request, mail("joao"))).link).toMatch(/\/pt\/role-invitation#/);
    const toKim = await invitationMail(request, mail("kim"));
    expect(toKim.link).toMatch(/\/en\/role-invitation#token=role_/);
    expect(toKim.text).toContain(`invite you to be a reviewer (${pool})`);
    expect(`${toKim.subject}\n${toKim.text}`).not.toMatch(/Listed|College|Brazil|Portuguese/);
    expect((await invitationMail(request, mail("bold"))).text).not.toMatch(/Bold|=1\+1/);

    // The same people pasted again: each is set apart, and nothing can be sent twice.
    await inviting.getByRole("button", { name: "Paste another list" }).click();
    await expect(box).toBeFocused();
    await expect(box).toHaveValue("");
    await box.fill(`${mail("ana")}\nJoão Listado <${mail("joao")}>`);
    await read.click();
    await expect(summary).toHaveText(
      "Rows read: 2. People who can be invited: 0. Rows that cannot be used: 2.",
    );
    await expect(unusable.getByRole("listitem")).toHaveText([
      /Line 1\. An invitation to review is already waiting for this address\./,
      /Line 2\. An invitation to review is already waiting for this address\./,
    ]);
    const none = inviting.getByRole("button", { name: "Send 0 invitations" });
    await expect(none).toHaveAttribute("aria-disabled", "true");
    // Pressed all the same, it asks nothing and sends nothing.
    await none.click({ force: true });
    await expect(inviting.getByRole("heading", { name: /now\?$/ })).toHaveCount(0);

    // A list of 500 rows is read at once; the first fifty are shown, and the rest on asking.
    await inviting.getByRole("button", { name: "Start again from the text" }).click();
    await expect(box).toBeFocused();
    await box.fill(
      Array.from(
        { length: 500 },
        (_, i) => `Person ${i}\t${tag}-many-${i}@example.org\tUniversidad Inventada\tColombia\tes`,
      ).join("\n"),
    );
    const before = Date.now();
    await read.click();
    await expect(summary).toHaveText(
      "Rows read: 500. People who can be invited: 500. Rows that cannot be used: 0.",
    );
    expect(Date.now() - before).toBeLessThan(3000);
    await expect(
      inviting.getByRole("heading", { name: "People who will be invited: 500" }),
    ).toBeVisible();
    await expect(usable.getByRole("listitem")).toHaveCount(50);
    await inviting.getByRole("button", { name: "Show 50 more" }).click();
    await expect(usable.getByRole("listitem")).toHaveCount(100);
    // More than the day allows: the page says how many go out now, and what becomes of the rest.
    await expect(
      inviting.getByText(
        /^This list has 500 people\. The first \d+ will be sent now\. The other \d+ are over today's limit: they are not sent and not kept\. You get those rows back as text, to paste again tomorrow\.$/,
      ),
    ).toBeVisible();
    await expectNoHorizontalScroll(chair);
    // "Start again from the text" goes back to what was pasted, which is still there.
    await inviting.getByRole("button", { name: "Start again from the text" }).click();
    await expect(box).toBeFocused();
    await expect(box).toHaveValue(/^Person 0\t/);

    // What the server may answer about a row that the page took for a good one, and no answer
    // at all. These answers are made up here, so that nothing is sent for them.
    const four = [1, 2, 3, 4].map((i) => mail(`answered-${i}`));
    await box.fill(four.join("\n"));
    await read.click();
    const sendFour = inviting.getByRole("button", { name: "Send 4 invitations" });
    await chair.route(`**${listUrl}`, (route) => route.fulfill({ status: 500, json: {} }));
    const unanswered = nextList();
    await sendFour.click();
    await inviting.getByRole("button", { name: "Yes, send 4" }).click();
    // No answer the page can read: it says so, where the focus goes, and the list stays.
    const unconfirmed = inviting.getByText(
      "The server did not confirm this. The list of invitations below shows what was sent, if anything was. Rows that were sent now say that an invitation is waiting.",
    );
    await expect(unconfirmed).toBeFocused();
    await expect(inviting.getByRole("heading", { name: /now\?$/ })).toHaveCount(0);
    await expect(usable.getByRole("listitem")).toHaveCount(4);
    await expectAccessibleInBothThemes(chair);
    const unansweredId = (await unanswered).id;
    expect(unansweredId).toMatch(AN_ID);
    expect(unansweredId).not.toBe(firstId);
    // Confirmed again, the list that got no answer is the same sending, and says so by its id:
    // the server then answers what happened the first time, and sends nothing twice.
    const asked2 = nextList();
    await sendFour.click();
    await inviting.getByRole("button", { name: "Yes, send 4" }).click();
    expect(await asked2).toEqual(await unanswered);
    await expect(unconfirmed).toBeFocused();
    await chair.unroute(`**${listUrl}`);
    await chair.route(`**${listUrl}`, (route) =>
      route.fulfill({
        json: {
          view: "invited_list",
          results: [
            { outcome: "already_has_role" },
            { outcome: "already_invited" },
            { outcome: "refused", reason: "cannot_be_invited" },
            { outcome: "over_limit" },
          ],
          sent: 0,
          invitationsLeft: 9,
        },
      }),
    );
    const asked3 = nextList();
    await sendFour.click();
    await inviting.getByRole("button", { name: "Yes, send 4" }).click();
    // Still the confirmation that got no answer: the same id, the same rows.
    expect(await asked3).toEqual(await unanswered);
    await expect(inviting.getByText("Invitations sent: 0.")).toBeFocused();
    const answers = inviting.locator(".plain-list");
    await expect(
      inviting.getByText("Already a reviewer here, and not invited again:"),
    ).toBeVisible();
    await expect(answers.nth(0)).toHaveText(mail("answered-1"));
    await expect(inviting.getByText("Already invited, and not written to again:")).toBeVisible();
    await expect(answers.nth(1)).toHaveText(mail("answered-2"));
    await expect(inviting.getByText("Not taken by the server, and not sent:")).toBeVisible();
    await expect(answers.nth(2)).toHaveText(
      `${mail("answered-3")}: nobody can be invited at this address`,
    );
    // What is given back is text that a spreadsheet cannot run: every cell in quotes.
    await expect(inviting.getByLabel("Rows to paste again")).toHaveValue(
      `Email,Name,Affiliation,Country,Languages\n"${mail("answered-4")}","","","",""`,
    );
    await expectAccessibleInBothThemes(chair);
    await chair.unroute(`**${listUrl}`);

    // Once an answer has come, that confirmation is over. The same people pasted and confirmed
    // again are a new sending, with a new id; and so is a list the chair changed after no
    // answer came.
    await chair.route(`**${listUrl}`, (route) => route.fulfill({ status: 500, json: {} }));
    await inviting.getByRole("button", { name: "Paste another list" }).click();
    await box.fill(four.join("\n"));
    await read.click();
    const asked4 = nextList();
    await sendFour.click();
    await inviting.getByRole("button", { name: "Yes, send 4" }).click();
    await expect(unconfirmed).toBeFocused();
    expect((await asked4).rows).toEqual((await unanswered).rows);
    expect((await asked4).id).toMatch(AN_ID);
    expect((await asked4).id).not.toBe(unansweredId);
    await rowOf(usable, mail("answered-4"))
      .getByRole("button", { name: /^Remove the row for/ })
      .click();
    const asked5 = nextList();
    await inviting.getByRole("button", { name: "Send 3 invitations" }).click();
    await inviting.getByRole("button", { name: "Yes, send 3" }).click();
    await expect(unconfirmed).toBeFocused();
    expect((await asked5).rows.map((r) => r.email)).toEqual(four.slice(0, 3));
    expect((await asked5).id).toMatch(AN_ID);
    expect([unansweredId, (await asked4).id]).not.toContain((await asked5).id);
    await chair.unroute(`**${listUrl}`);

    // What is sent is what is shown. A row is removed, another's address is corrected, and then
    // a column is said to hold nothing the page uses: no row keeps anything from that column,
    // the corrected row among them, and the corrected address stays.
    await inviting.getByRole("button", { name: "Start again from the text" }).click();
    await box.fill(
      [
        "Name\tEmail\tAffiliation",
        `Row One\t${mail("shown-1")}\tInstitute One`,
        `Row Two\t${mail("shown-2")}\tInstitute Two`,
        `Row Three\t${mail("shown-3")}\tInstitute Three`,
      ].join("\n"),
    );
    await read.click();
    await rowOf(usable, mail("shown-3"))
      .getByRole("button", { name: /^Remove the row for/ })
      .click();
    await rowOf(usable, mail("shown-2"))
      .getByRole("button", { name: /^Edit the row for/ })
      .click();
    await expect(usable.getByLabel("Affiliation")).toHaveValue("Institute Two");
    await usable.getByLabel("Email address").fill(mail("shown-2-corrected"));
    await usable.getByRole("button", { name: "Done" }).click();
    const corrected = rowOf(usable, mail("shown-2-corrected"));
    await expect(corrected).toContainText("Name: Row Two · Affiliation: Institute Two");
    await columns.getByLabel("Column 3: “Affiliation”").selectOption("none");
    await expect(
      corrected.getByText("Name: Row Two · Email in: Español", { exact: true }),
    ).toBeVisible();
    await expect(usable).not.toContainText("Institute");
    await expect(usable.getByRole("listitem")).toHaveCount(2);
    await chair.route(`**${listUrl}`, allSent);
    const shownSent = nextList();
    await inviting.getByRole("button", { name: "Send 2 invitations" }).click();
    await inviting.getByRole("button", { name: "Yes, send 2" }).click();
    expect((await shownSent).rows).toEqual([
      { email: mail("shown-1"), name: "Row One", languages: [], lang: "es" },
      { email: mail("shown-2-corrected"), name: "Row Two", languages: [], lang: "es" },
    ]);
    await expect(inviting.getByText("Invitations sent: 2.")).toBeFocused();

    // Without headings, two columns of text could each be the name. They are taken in the
    // usual order, and the page says so at the columns, in a line that names them. A name that
    // fits more than one country is not looked up: the chair is asked which is meant.
    await inviting.getByRole("button", { name: "Paste another list" }).click();
    await box.fill(
      [
        `Tinderbox Arts,Ana Unsure,${mail("unsure-1")},Congo`,
        `Babel Ink,João Unsure,${mail("unsure-2")},Colombia`,
        `Paper Lantern,Kim Unsure,${mail("unsure-3")},congo`,
      ].join("\n"),
    );
    await read.click();
    const notTold =
      "We could not tell which column is the name: check Columns 1 and 2. They were taken in the usual order, the name first and the affiliation after it.";
    await expect(columns.getByText(notTold)).toBeVisible();
    const first = columns.getByLabel("Column 1: “Tinderbox Arts”");
    const second = columns.getByLabel("Column 2: “Ana Unsure”");
    await expect(first).toHaveValue("name");
    await expect(second).toHaveValue("affiliation");
    // The line is said with each of the two selects it is about, and with no other.
    await expect(first).toHaveAccessibleDescription(notTold);
    await expect(second).toHaveAccessibleDescription(notTold);
    await expect(columns.getByLabel(/^Column 3: /)).toHaveAccessibleDescription("");
    // On any one row, what was taken for what is in words.
    const unsure1 = rowOf(usable, mail("unsure-1"));
    await expect(unsure1).toContainText("Name: Tinderbox Arts · Affiliation: Ana Unsure");
    await expectAccessibleInBothThemes(chair);
    await expectNoHorizontalScroll(chair);
    // The chair says which is which, and the line has nothing more to ask.
    await second.selectOption("name");
    await expect(columns.getByText(notTold)).toHaveCount(0);
    await first.selectOption("affiliation");
    await expect(unsure1).toContainText("Name: Ana Unsure · Affiliation: Tinderbox Arts");
    // "Congo" is two countries: the rows that say it have none, and say why.
    await expect(
      unsure1.getByText(
        "“Congo” fits more than one country (Congo - Kinshasa, Congo - Brazzaville). Say which is meant under “Which country?”, above. Until then it is left out.",
      ),
    ).toBeVisible();
    await expect(unsure1).not.toContainText("Country:");
    await expect(rowOf(usable, mail("unsure-2"))).toContainText("Country: Colombia");
    const which = inviting.getByRole("group", { name: "Which country?" });
    await expect(
      which.getByText(
        "A name that fits more than one country is not guessed. What you choose here is used for every row that says that name.",
      ),
    ).toBeVisible();
    const congo = which.getByLabel(
      "“Congo” fits more than one country. Which one do the rows that say it mean? (Rows: 2)",
    );
    await expectTouchTarget(congo);
    await expect(congo).toHaveValue("");
    await expect(congo.getByRole("option")).toHaveText([
      "Not chosen: the country is left out",
      "Congo - Kinshasa",
      "Congo - Brazzaville",
    ]);
    await expectAccessibleInBothThemes(chair);
    await congo.selectOption("CG");
    await expect(unsure1).toContainText("Country: Congo - Brazzaville");
    await expect(rowOf(usable, mail("unsure-3"))).toContainText("Country: Congo - Brazzaville");
    await expect(usable).not.toContainText("fits more than one country");
    // The question stays, so that the answer can be changed.
    await expect(congo).toHaveValue("CG");
    const unsureSent = nextList();
    await inviting.getByRole("button", { name: "Send 3 invitations" }).click();
    await inviting.getByRole("button", { name: "Yes, send 3" }).click();
    expect((await unsureSent).rows).toEqual([
      {
        email: mail("unsure-1"),
        name: "Ana Unsure",
        affiliation: "Tinderbox Arts",
        country: "CG",
        languages: [],
        lang: "es",
      },
      {
        email: mail("unsure-2"),
        name: "João Unsure",
        affiliation: "Babel Ink",
        country: "CO",
        languages: [],
        lang: "es",
      },
      {
        email: mail("unsure-3"),
        name: "Kim Unsure",
        affiliation: "Paper Lantern",
        country: "CG",
        languages: [],
        lang: "es",
      },
    ]);
    await expect(inviting.getByText("Invitations sent: 3.")).toBeFocused();
    await chair.unroute(`**${listUrl}`);

    // What is no list is refused at once, before anything is built from it: one endless piece
    // of text, and ten times the rows a list may have. Nothing of either is put on the page.
    await inviting.getByRole("button", { name: "Paste another list" }).click();
    const pageHeight = () => chair.evaluate(() => document.documentElement.scrollHeight);
    const heightBefore = await pageHeight();
    let began = Date.now();
    await box.fill(`${"a".repeat(299_980)}@example.org`);
    await read.click();
    await expect(box).toHaveAccessibleDescription(
      /One piece of this text is 299992 characters long\. Nothing about a person is longer than 1000, so this is not read as a list\. Put one person on each line, with commas or tabs between their details\.$/,
    );
    expect(Date.now() - began).toBeLessThan(3000);
    await expect(box).toBeFocused();
    expect(Math.abs((await pageHeight()) - heightBefore)).toBeLessThan(300);
    began = Date.now();
    await box.fill(
      Array.from(
        { length: 5000 },
        (_, i) => `Person ${i}\t${tag}-far-${i}@example.org\tUniversidad Inventada\tColombia\tes`,
      ).join("\n"),
    );
    await read.click();
    await expect(box).toHaveAccessibleDescription(
      /This list has 5000 rows\. A list can have at most 500: paste it in parts\.$/,
    );
    expect(Date.now() - began).toBeLessThan(3000);
    expect(Math.abs((await pageHeight()) - heightBefore)).toBeLessThan(300);
    // Text that cannot be used, where a row does show it, is shown by its beginning: in the
    // page, and in the name of the row's buttons alike.
    const endless = `${"n".repeat(400)}@@example.org`;
    await box.fill(`Name\tEmail\n${"N".repeat(900)}\t${endless}`);
    await read.click();
    const cut = unusable.getByRole("listitem");
    await expect(cut).toHaveCount(1);
    await expect(cut.getByText(`${"n".repeat(79)}…`, { exact: true })).toBeVisible();
    await expect(cut.getByText(`Name: ${"N".repeat(119)}…`, { exact: true })).toBeVisible();
    await expect(
      cut.getByRole("button", { name: `Edit the row for ${"n".repeat(79)}…`, exact: true }),
    ).toBeVisible();
    await expect(cut).not.toContainText("n".repeat(81));
    await expectNoHorizontalScroll(chair);
    await inviting.getByRole("button", { name: "Start again from the text" }).click();
    await box.fill("");

    // Over the day's limit. The page is told that two invitations are left (the answer about
    // the People page is changed on its way); the server is the real one, and is sent two rows.
    const peoplePath = `**/api/conferences/${CALL}/people`;
    const leaving = (left: number) =>
      chair.route(peoplePath, async (route) => {
        if (route.request().method() !== "GET") return route.fallback();
        const answer = await route.fetch();
        await route.fulfill({
          response: answer,
          json: { ...(await answer.json()), invitationsLeft: left },
        });
      });
    await leaving(2);
    await chair.reload();
    await part(chair, "Invite someone").getByRole("button", { name: "Paste a list" }).click();
    await box.fill(
      [
        "Email, Name, Country",
        ...[1, 2, 3, 4].map((i) => `${mail(`over-${i}`)}, Over Limit ${i}, Colombia`),
        // A name that a spreadsheet would run as a formula.
        `${mail("over-5")}, =SUM(A1:A9), Colombia`,
      ].join("\n"),
    );
    await read.click();
    await expect(
      inviting.getByText(
        "This list has 5 people. The first 2 will be sent now. The other 3 are over today's limit: they are not sent and not kept. You get those rows back as text, to paste again tomorrow.",
      ),
    ).toBeVisible();
    await committee.getByLabel(pool, { exact: true }).check();
    const sendTwo = inviting.getByRole("button", { name: "Send 2 invitations" });
    await sendTwo.click();
    await expect(inviting.getByRole("heading", { name: "Send 2 invitations now?" })).toBeFocused();
    await expect(
      inviting.getByText(
        "Over today's limit, and not sent: 3. You get those rows back as text, to paste again tomorrow.",
      ),
    ).toBeVisible();
    await expectAccessibleInBothThemes(chair);
    await expectNoHorizontalScroll(chair);
    const two = nextList();
    await inviting.getByRole("button", { name: "Yes, send 2" }).click();
    expect((await two).rows.map((r) => r.email)).toEqual([mail("over-1"), mail("over-2")]);
    await expect(inviting.getByText("Invitations sent: 2.")).toBeFocused();
    await expect(
      inviting.getByRole("heading", { name: "Not sent because of today's limit: 3" }),
    ).toBeVisible();
    await expect(
      inviting.getByText(
        "These were not sent and are not kept anywhere. Copy this text, and paste it here again tomorrow.",
      ),
    ).toBeVisible();
    // The rows come back as text that the page reads again as the same rows; in a spreadsheet,
    // no cell of it can run as a formula (the apostrophe is what the app's exports put there).
    const back = inviting.getByLabel("Rows to paste again");
    const given = [
      "Email,Name,Affiliation,Country,Languages",
      ...[3, 4].map((i) => `"${mail(`over-${i}`)}","Over Limit ${i}","","Colombia",""`),
      `"${mail("over-5")}","'=SUM(A1:A9)","","Colombia",""`,
    ].join("\n");
    await expect(back).toHaveValue(given);
    await expectTouchTarget(inviting.getByRole("button", { name: "Copy the text" }));
    await inviting.getByRole("button", { name: "Copy the text" }).click();
    await expect(
      inviting.getByRole("status").filter({ hasText: /Copied\.|The text is selected\. Copy it\./ }),
    ).toBeVisible();
    await expectAccessibleInBothThemes(chair);
    await expectNoHorizontalScroll(chair);
    for (const i of [3, 4, 5]) await expect(rowOf(invitations, mail(`over-${i}`))).toHaveCount(0);
    await expect(rowOf(invitations, mail("over-2"))).toContainText("Over Limit 2");

    // With nothing left of the day, nothing can be sent: the rows are given back at once.
    await chair.unroute(peoplePath);
    await leaving(0);
    await chair.reload();
    await part(chair, "Invite someone").getByRole("button", { name: "Paste a list" }).click();
    // Pasted here again, the text that was given back is the same rows: the formula is the
    // name it was typed as, without the apostrophe that kept a spreadsheet from running it.
    await box.fill(given);
    await read.click();
    await expect(rowOf(usable, mail("over-5"))).toContainText(
      "Name: =SUM(A1:A9) · Country: Colombia",
    );
    await expect(rowOf(usable, mail("over-4"))).toContainText(
      "Name: Over Limit 4 · Country: Colombia",
    );
    await expect(back).toHaveValue(given);
    await inviting.getByRole("button", { name: "Start again from the text" }).click();
    await box.fill(`${mail("tomorrow")}, Tomorrow Person, Brasil`);
    await read.click();
    await expect(
      inviting.getByText(
        "You have sent 200 invitations today, so none of this list can be sent now. Nothing is kept. Here are its rows as text, with your corrections: paste them again tomorrow.",
      ),
    ).toBeVisible();
    await expect(back).toHaveValue(
      `Email,Name,Affiliation,Country,Languages\n"${mail("tomorrow")}","Tomorrow Person","","Brazil",""`,
    );
    await expect(inviting.getByRole("button", { name: "Send 0 invitations" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    await expectAccessibleInBothThemes(chair);
    await chair.unroute(peoplePath);
    // "Close" brings the form for one address back, and gives the focus to what opened this one.
    await inviting.getByRole("button", { name: "Close" }).click();
    await expect(open).toBeFocused();
    await expect(open).toHaveAttribute("aria-expanded", "false");
    await expect(inviting.getByLabel("Email address *")).toBeVisible();

    // An invitee answers by the link, and is shown nothing the chairs typed about them.
    const invitee = await newPhone(browser);
    await invitee.goto(toKim.link);
    await expect(
      invitee.getByRole("heading", { level: 1, name: "You are invited to review", exact: true }),
    ).toBeVisible();
    await expect(invitee.locator("main")).not.toContainText(/Kim Listed|Example College|Brazil/);
    await expect(invitee.getByLabel("Your name *")).toHaveValue("");
    await invitee.getByLabel("Your name *").fill("Kim Ownname");
    await invitee
      .getByRole("group", { name: "Languages you can review in *" })
      .getByLabel("English")
      .check();
    await invitee.getByRole("button", { name: "Accept", exact: true }).click();
    await expect(invitee.getByRole("status")).toContainText(`${mail("kim")} is now a reviewer`);
    await expect(invitee.locator("main")).not.toContainText(/Kim Listed|Example College|Brazil/);
    await invitee.context().close();

    // The chairs see the reviewer by their own name. What their profile does not say yet is
    // what the chairs typed, marked as theirs.
    await chair.reload();
    const reviewers = part(chair, "Reviewers");
    const reviewer = rowOf(reviewers, mail("kim"));
    await expect(reviewer).toContainText("Kim Ownname");
    await expect(reviewer).not.toContainText("Kim Listed");
    await expect(reviewer.getByText("Affiliation: Example College")).toContainText(
      "Typed by the chairs",
    );
    await expect(reviewer.getByText("Country: Brazil")).toContainText("Typed by the chairs");
    await expect(reviewer.getByText("Works in: English, Portuguese")).toContainText(
      "Typed by the chairs",
    );
    await expect(reviewer).toContainText("Will take up to 8. Reviews in: English.");
    await expect(
      reviewers.getByText(
        "“Typed by the chairs” marks what a chair typed when inviting the person. It is shown until their own profile says something else, and only to chairs.",
      ),
    ).toBeVisible();
    await expectAccessibleInBothThemes(chair);
    await expectNoHorizontalScroll(chair);

    // Put back as it was found: the reviewer is removed, and what still waits is cancelled.
    await reviewer.getByRole("button", { name: "Remove Kim Ownname as a reviewer" }).click();
    await reviewer.getByRole("button", { name: "Yes, remove" }).click();
    await expect(reviewers.getByRole("status").first()).toHaveText(
      "Kim Ownname is no longer a reviewer at this conference.",
    );
    const waiting = await chair.evaluate(
      async ({ call, mine }) => {
        const page = (await (await fetch(`/api/conferences/${call}/people`)).json()) as {
          invitations: { id: string; email: string }[];
        };
        const own = page.invitations.filter((i) => i.email.startsWith(mine));
        for (const inv of own) {
          await fetch(`/api/conferences/${call}/people/invitations/${inv.id}/cancel`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: "{}",
          });
        }
        return own.length;
      },
      { call: CALL, mine: tag },
    );
    // Ana, João, the two that are text and nothing else, and the two that were under the limit.
    expect(waiting).toBe(6);
    await chair.reload();
    await expect(part(chair, "Invitations").getByText(tag)).toHaveCount(0);
  });

  test("the two invitations to a role are among the emails a chair can reword, in each language", async () => {
    test.slow();
    const { config } = await stored(chair, CALL);
    const names = (lang: string) =>
      config.reviewPools.map((p) => p.name[lang] ?? p.name[config.defaultLanguage]).join(", ");
    await openSettings(chair);
    await expect(
      chair.getByText(
        "The app sends these emails to the people on a proposal, to the people a chair invites as reviewers or chairs, to reviewers and chairs while proposals are reviewed, and to a proposal's authors when the chairs send the decisions.",
        { exact: false },
      ),
    ).toBeVisible();
    // The invitation to review: when it goes and to whom, and what its texts may name.
    const reviewer = await openPool(chair, "Invitation to be a reviewer");
    await expect(reviewer.locator("p.meta").first()).toHaveText(
      "Sent to a person when a chair invites them, on the People page, to be a reviewer, and again if a chair sends the invitation again. That person has not agreed to anything yet, so the email names no person: neither the chair who invites, nor the name that chair typed for them.",
    );
    await expect(reviewer.locator(".placeholders dt")).toHaveText([
      "{committees}",
      "{conference}",
      "{link}",
    ]);
    await expect(reviewer.locator(".placeholders dd")).toHaveText([
      "the names of the review pools the person is invited to, with commas between them",
      "the conference's title",
      "the link where the person reads the invitation and accepts or declinesThe text must contain it, and it cannot go in the subject.",
    ]);
    // The standard text is in the boxes, and the preview names the call's own pools.
    const english = reviewer.getByRole("group", { name: "English" });
    await expect(english.getByLabel("Subject (English)")).toHaveValue(
      "{conference}: invitation to review proposals",
    );
    await expect(english.locator(".email-body")).toContainText(
      `invite you to be a reviewer (${names("en")}).`,
    );
    await expect(english.locator(".email-body")).toContainText("/en/role-invitation#token=…");
    await expect(english.getByText("This is the standard text.")).toBeVisible();
    // A text that names a person is refused where it is typed: this email has no such value.
    const body = english.getByLabel("Text (English)");
    const standard = await body.inputValue();
    await body.fill("{owner} invites you.\n\n{link}");
    await chair.getByRole("button", { name: "Review changes" }).click();
    await expect(english.locator(".field-error")).toContainText(
      "This email has nothing to put in place of {owner}.",
    );
    await body.fill(standard);
    await expect(english.getByText("This is the standard text.")).toBeVisible();
    await expectAccessibleInBothThemes(chair);
    await expectNoHorizontalScroll(chair);

    // The invitation to be a chair names the conference and the link, and nothing else.
    const chairs = await openPool(chair, "Invitation to be a chair");
    await expect(chairs.locator("p.meta").first()).toContainText(
      "to be a chair, and again if a chair sends the invitation again.",
    );
    await expect(chairs.locator(".placeholders dt")).toHaveText(["{conference}", "{link}"]);
    // Nothing was changed: nothing is kept in this browser.
    await chair.getByRole("button", { name: "Review changes" }).click();
    await expect(chair.getByRole("status")).toHaveText("Nothing has been changed.");
    await expect.poll(() => unsavedKeys(chair)).toEqual([]);

    // In Spanish and in Portuguese, each has its name, its line and its placeholders' meanings.
    for (const [lang, name, line, committees] of [
      [
        "es",
        "Invitación para revisar",
        "Se envía a una persona cuando alguien de la presidencia la invita, en la página Personas, a revisar",
        "los nombres de los grupos de revisión a los que se invita a la persona, separados por comas",
      ],
      [
        "pt",
        "Convite para rever",
        "É enviado a uma pessoa quando alguém da presidência a convida, na página Pessoas, para rever",
        "os nomes dos grupos de revisão para os quais a pessoa é convidada, separados por vírgulas",
      ],
    ] as const) {
      await chair.goto(`/${lang}/c/${CALL}/settings`);
      const section = chair
        .locator("details")
        .filter({ has: chair.locator("summary", { hasText: name }) });
      await section.locator("summary").click();
      await expect(section.locator("p.meta").first()).toContainText(line);
      await expect(section.locator(".placeholders dd").first()).toHaveText(committees);
      // The email in that language, previewed with the call's pools as that language names them.
      await expect(section.locator(`.email-body[lang="${lang}"]`)).toContainText(
        `(${names(lang)})`,
      );
      await expect(section.locator(`.email-body[lang="${lang}"]`)).toContainText(
        `/${lang}/role-invitation#token=…`,
      );
    }
    await expect.poll(() => unsavedKeys(chair)).toEqual([]);
  });

  /*
   * The four emails of the review phase (spec 03, §1.7) are messages like the others: the
   * Emails section offers each, with when it is sent and to whom. Nothing is saved here.
   */
  test("the emails of the review phase are among the emails a chair can reword, each with when it is sent and to whom", async () => {
    test.slow();
    await openSettings(chair);
    const often =
      "an email for each one, one summary a day (from 8:00 in the conference's time zone), or none";
    for (const [name, when, placeholders] of [
      [
        "New assignments, to a reviewer",
        `Sent to a reviewer when a chair assigns proposals to them while the conference is in review, and for proposals assigned earlier once it is: ${often}, as that reviewer chose under “Your account”. It says how many proposals and never which: it names no proposal and no author.`,
        ["{count}", "{conference}", "{due}", "{link}", "{choices}"],
      ],
      [
        "Reminder before reviews are due, to a reviewer",
        "Sent to each reviewer who has reviews that are not sent, from 8:00 in the conference's time zone, some days before the day reviews are due: 3 days, unless you set another number among the deadlines. Sent once for the day you set. Not sent while no day is set, and not to a reviewer who turned reminders off under “Your account”.",
        ["{count}", "{conference}", "{due}", "{link}", "{choices}"],
      ],
      [
        "A reviewer cannot review a proposal, to the chairs",
        `Sent to the conference's chairs when a reviewer says they cannot review a proposal and gives it back: ${often}, as each chair chose under “Your account”. It names no proposal and no reviewer: who gave it back is on the proposal's page. A chair gets none about their own proposal or one they have a conflict with.`,
        ["{count}", "{reason}", "{conference}", "{link}", "{choices}"],
      ],
      [
        "A proposal has all its reviews, to the chairs",
        `Sent to the conference's chairs when a proposal has as many sent reviews as its committee asks for: ${often}, as each chair chose under “Your account”. It names no proposal. A chair gets none about their own proposal or one they have a conflict with.`,
        ["{count}", "{conference}", "{link}", "{choices}"],
      ],
    ] as const) {
      const section = await openPool(chair, name);
      await expect(section.locator("p.meta").first()).toHaveText(when);
      await expect(section.locator(".placeholders dt")).toHaveText([...placeholders]);
      // Both links must be in a text, and neither can go in a subject.
      for (const link of ["{link}", "{choices}"]) {
        await expect(
          section
            .locator(".placeholders dl > div")
            .filter({ has: chair.locator("dt", { hasText: link }) })
            .locator("strong"),
        ).toHaveText("The text must contain it, and it cannot go in the subject.");
      }
    }

    // New assignments: the standard text is in the boxes, and the preview is the email as it
    // would be sent, with a number, the real addresses, and what it says of the day reviews are
    // due (the call has none set).
    const assigned = await openPool(chair, "New assignments, to a reviewer");
    await expect(assigned.locator(".placeholders dd")).toHaveText([
      "how many proposals were newly assigned to the reviewer",
      "the conference's title",
      "a sentence that says when reviews are due, or that the chairs have set no day",
      "the link to the reviewer's list, “My reviews”The text must contain it, and it cannot go in the subject.",
      "the link to the person's own choices about these emails, under “Your account”The text must contain it, and it cannot go in the subject.",
    ]);
    const english = assigned.getByRole("group", { name: "English" });
    await expect(english.getByLabel("Subject (English)")).toHaveValue(
      "{conference}: proposals assigned to you for review",
    );
    const origin = new URL(chair.url()).origin;
    await expect(english.locator(".email-body")).toContainText(
      `Newly assigned: 3\nThe chairs have not set a day when reviews are due.\n\nYour list is here, with each proposal and its review form:\n\n${origin}/en/reviews\n\n`,
    );
    await expect(english.locator(".email-body")).toContainText(
      /You are getting this email because you review for .+\. To get these emails less often, or not at all, change your choices under "Your account":\n\nhttp[^\n]+\/en\/me#emails$/,
    );
    await expect(english.getByText("This is the standard text.")).toBeVisible();
    // A text that leaves out the link to the reader's choices, or names a proposal's title, is
    // refused where it is typed.
    const body = english.getByLabel("Text (English)");
    const standard = await body.inputValue();
    await body.fill("{count} new proposals:\n\n{link}");
    await chair.getByRole("button", { name: "Review changes" }).click();
    await expect(english.locator(".field-error")).toContainText("The text must contain {choices}.");
    await body.fill("{title}\n\n{link}\n\n{choices}");
    await chair.getByRole("button", { name: "Review changes" }).click();
    await expect(english.locator(".field-error")).toContainText(
      "This email has nothing to put in place of {title}.",
    );
    await body.fill(standard);
    await expect(english.getByText("This is the standard text.")).toBeVisible();
    await expectAccessibleInBothThemes(chair);
    await expectNoHorizontalScroll(chair);

    // A proposal given back: the reasons are the app's own words, listed for whoever rewords.
    const declined = await openPool(chair, "A reviewer cannot review a proposal, to the chairs");
    const reason = declined
      .locator(".placeholders dl > div")
      .filter({ has: chair.locator("dt", { hasText: "{reason}" }) });
    await expect(reason.locator("dd")).toContainText(
      "why the reviewer cannot review it; in a summary, each reason that was given",
    );
    await expect(reason.locator("dd")).toContainText(
      "English: a conflict of interest · outside what they can judge · no time",
    );
    await expect(
      declined.getByRole("group", { name: "English" }).locator(".email-body"),
    ).toContainText(`Reason given: no time\n`);
    await expect(
      declined.getByRole("group", { name: "English" }).locator(".email-body"),
    ).toContainText(`${origin}/en/c/${CALL}/assignments\n`);
    // Nothing was changed: nothing is kept in this browser.
    await chair.getByRole("button", { name: "Review changes" }).click();
    await expect(chair.getByRole("status")).toHaveText("Nothing has been changed.");
    await expect.poll(() => unsavedKeys(chair)).toEqual([]);

    // In Spanish and in Portuguese, each has its name and its line.
    for (const [lang, names, line] of [
      [
        "es",
        [
          "Nuevas asignaciones, para quien revisa",
          "Recordatorio antes de la entrega de las revisiones, para quien revisa",
          "Alguien no puede revisar una propuesta, para la presidencia",
          "Una propuesta tiene todas sus revisiones, para la presidencia",
        ],
        "Se envía a quien revisa cuando alguien de la presidencia le asigna propuestas",
      ],
      [
        "pt",
        [
          "Novas atribuições, para quem revê",
          "Lembrete antes da entrega das revisões, para quem revê",
          "Alguém não pode rever uma proposta, para a presidência",
          "Uma proposta tem todas as revisões, para a presidência",
        ],
        "É enviado a quem revê quando alguém da presidência lhe atribui propostas",
      ],
    ] as const) {
      await chair.goto(`/${lang}/c/${CALL}/settings`);
      for (const name of names) {
        await expect(chair.locator("summary", { hasText: name })).toHaveCount(1);
      }
      const section = chair
        .locator("details")
        .filter({ has: chair.locator("summary", { hasText: names[0] }) });
      await section.locator("summary").click();
      await expect(section.locator("p.meta").first()).toContainText(line);
      await expect(section.locator(`.email-body[lang="${lang}"]`)).toContainText(
        `${origin}/${lang}/me#emails`,
      );
      await expectNoHorizontalScroll(chair);
    }
    await expect.poll(() => unsavedKeys(chair)).toEqual([]);
  });

  /*
   * Assignments (spec 03, §1.3). They are here because this file has a chair signed in, who
   * chairs the sandbox too: nobody signs in below, and no conference's phase is moved.
   *
   * The sandbox is in review, and other tests read what two of its reviewers are assigned
   * (reviewer-1 in smoke.spec.ts, reviewer-30 in review.spec.ts). This test keeps clear of both,
   * by rule and not by luck:
   * - of each committee it takes the first proposal on the Assignments list that neither of the
   *   two reviews, and on that proposal's page the first reviewer offered who is neither of them;
   * - a reviewer who is offered is not on the proposal, so the only assignment this test ever
   *   removes is the one it has just made. No seeded assignment is released.
   * Every proposal it touches therefore ends with the reviewers it had (checked at the end),
   * each of the two reviewers taken has the number of proposals they had, and what the other
   * tests read (a reviewer's own list, the guard on anonymity) never changes. The one trace is a
   * released row for each pair, which counts nowhere; both formats had reviewers already.
   *
   * Reviewer-30 writes beside this test (review.spec.ts): reviews of their own proposals, one of
   * which they give back. That changes those proposals on the Assignments list (who reviews
   * them, how many reviews were sent, whether they are short), the totals above them, and
   * reviewer-30's own number of proposals, at a moment this test cannot know. So this test
   * compares nothing that reviewer-30 can change:
   * - what the page shows is held to the answer the page itself was given, not to one asked for
   *   a moment earlier;
   * - "as it was found" is said of the proposals that neither of the two reviewed when this
   *   test began (the only ones it could touch), and of the people offered other than the two.
   */
  test("a chair sees where reviewers are missing, assigns one on the proposal's page, and removes them again", async () => {
    test.slow();
    const SANDBOX = "sandbox";
    const KEPT = ["reviewer-1@example.org", "reviewer-30@example.org"];
    type Holder = { personId: string; displayName: string | null; email: string };
    type Listed = {
      key: string;
      needed: number;
      proposals: number;
      short: number;
      waiting: number;
      items: { id: string; title: string; reviewers: Holder[]; short: boolean; sent: number }[];
      nextCursor: string | null;
    };
    type Section = {
      needed: number;
      assigned: Holder[];
      takes: string;
      candidates: (Holder & { assigned: number; maxLoad: number | null; full: boolean })[];
    };
    const got = async <T>(path: string) => (await (await chair.request.get(path)).json()) as T;
    const sectionOf = (slug: string, id: string) =>
      got<Section>(`/api/conferences/${slug}/assignments/submissions/${id}`);
    const loadOf = async (personId: string) =>
      (
        await got<{ reviewers: { personId: string; assigned: number }[] }>(
          `/api/conferences/${SANDBOX}/people`,
        )
      ).reviewers.find((r) => r.personId === personId)?.assigned;
    /** One of the page's widths: nothing scrolls sideways at either. */
    const atBothWidths = async (check: () => Promise<void>) => {
      await check();
      await chair.setViewportSize({ width: 360, height: 800 });
      await check();
      await chair.setViewportSize({ width: 390, height: 844 });
    };

    // The open call first: its closing date has not passed, so nobody can be assigned yet. The
    // page says so, and lists what was submitted, each proposal still short of reviewers.
    await chair.goto(`/en/c/${CALL}/manage`);
    const link = chair.getByRole("link", { name: "Assignments", exact: true });
    await expectTouchTarget(link);
    await link.click();
    await expect(chair).toHaveURL(new RegExp(`/en/c/${CALL}/assignments$`));
    // A new page: its heading takes focus.
    await expect(chair.getByRole("heading", { level: 1, name: "Assignments" })).toBeFocused();
    await expect(
      chair.getByText(
        "Every proposal that can be given reviewers, under the committee that reviews it. Those that still need reviewers come first, then those still waiting for reviews. To assign or remove a reviewer, or to read the reviews that were sent, open the proposal. Nothing is assigned automatically.",
      ),
    ).toBeVisible();
    await expect(
      chair.getByText(
        "The call has not closed yet, so no reviewer can be assigned. The proposals submitted so far are listed.",
      ),
    ).toBeVisible();
    // The reading sent in by the test above: nobody reviews it, and it says how many it needs.
    const waiting = chair
      .locator("ul.cards > li")
      .filter({ has: chair.getByRole("link", { name: "A reading for forty words" }) });
    await expect(waiting.locator(".badge")).toHaveText(/^Needs (1|\d+) more$/);
    await expect(waiting.getByText(/^Reviewers: 0 of \d+$/)).toBeVisible();
    // No review of it was sent: nobody reviews it yet.
    await expect(waiting.getByText("Reviews sent: 0", { exact: true })).toBeVisible();
    await expect(waiting.getByText("No reviewer yet")).toBeVisible();
    await expectTouchTarget(waiting.getByRole("link"));
    await expectAccessibleInBothThemes(chair);
    await atBothWidths(() => expectNoHorizontalScroll(chair));
    // Its own page says the same where a reviewer would be assigned, and offers nobody.
    await waiting.getByRole("link").click();
    await expect(chair).toHaveURL(/\/en\/s\/[0-9a-f-]+#reviewers$/);
    const early = chair.getByRole("region", { name: "Reviewers" });
    await expect(early.getByRole("heading", { level: 2, name: "Reviewers" })).toBeFocused();
    await expect(
      early.getByText(
        "No reviewer can be assigned yet: the call has not closed. Reviewers can be assigned once its closing date has passed, or once the conference is in review.",
      ),
    ).toBeVisible();
    await expect(
      early.getByText(
        /will be able to read this proposal once the conference is in review, .+\. They are told by email once it is, as often as they have chosen\. Nobody is emailed when you remove one\.$/,
      ),
    ).toBeVisible();
    await expect(early.getByRole("button")).toHaveCount(0);

    // The sandbox: its call closed long ago, and it is in review. Which proposals and reviewers
    // this test takes is decided by the rule above, from what the server lists.
    const listed = await got<{ excluded: number; callClosed: boolean; pools: Listed[] }>(
      `/api/conferences/${SANDBOX}/assignments?limit=200`,
    );
    expect(listed.callClosed).toBe(true);
    const names = (await stored(chair, SANDBOX)).config.reviewPools;
    const taken: {
      committee: string;
      proposal: Listed["items"][number];
      reviewer: Section["candidates"][number];
      before: Section;
      load: number;
    }[] = [];
    for (const pool of listed.pools) {
      for (const proposal of pool.items) {
        if (proposal.reviewers.some((r) => KEPT.includes(r.email))) continue;
        const before = await sectionOf(SANDBOX, proposal.id);
        const reviewer = before.candidates.find((c) => !KEPT.includes(c.email));
        if (!reviewer) continue;
        taken.push({
          committee: names.find((x) => x.key === pool.key)?.name.en ?? "",
          proposal,
          reviewer,
          before,
          load: (await loadOf(reviewer.personId)) ?? -1,
        });
        break;
      }
    }
    expect(taken.map((x) => x.committee)).toEqual(names.map((x) => x.name.en));
    // Between them the two show both ways of assigning: someone who has reached the number of
    // proposals they said they would take is asked about first, anyone else is one press.
    expect(taken.map((x) => x.reviewer.full).sort()).toEqual([false, true]);

    await chair.goto(`/en/c/${SANDBOX}/manage`);
    // What the page is given is what it is held to (see above: the list may change meanwhile).
    const given = chair.waitForResponse(
      (r) => new URL(r.url()).pathname === `/api/conferences/${SANDBOX}/assignments`,
    );
    await chair.getByRole("link", { name: "Assignments", exact: true }).click();
    const shownPools = ((await (await given).json()) as { pools: Listed[] }).pools;
    await expect(chair.getByRole("heading", { level: 1, name: "Assignments" })).toBeFocused();
    await expect(chair.getByText("The call has not closed yet")).toHaveCount(0);
    for (const [i, pool] of shownPools.entries()) {
      const part = chair.getByRole("region", { name: names[i]?.name.en ?? "", exact: true });
      // How many proposals, how many still short, and what the committee asks for.
      const short =
        pool.short === 0
          ? "None still needs reviewers."
          : pool.short === 1
            ? "1 still needs reviewers."
            : `${pool.short} still need reviewers.`;
      await expect(part.locator("p").first()).toHaveText(
        `${pool.proposals} proposals. ${short} This committee asks for ${pool.needed} reviewers for each proposal.`,
      );
      // A long list comes a page at a time.
      const shown = Math.min(50, pool.proposals);
      await expect(part.locator("ul.cards > li")).toHaveCount(shown);
      if (pool.proposals > 50) {
        await expect(part.getByText(`Showing 50 of ${pool.proposals}`)).toBeVisible();
        const more = part.getByRole("button", { name: "Show more" });
        await expectTouchTarget(more);
        await more.focus();
        await chair.keyboard.press("Enter");
        const next = Math.min(100, pool.proposals);
        await expect(part.getByText(`Showing ${next} of ${pool.proposals}`)).toBeVisible();
        await expect(part.locator("ul.cards > li")).toHaveCount(next);
        // The first new proposal takes focus, so the keyboard goes on from there.
        await expect(part.locator("ul.cards > li").nth(50).getByRole("link")).toBeFocused();
      }
      // Each proposal says how many reviewers it has of those it needs, and who they are.
      const first = pool.items[0];
      if (!first) throw new Error("a committee of the sandbox has no proposal");
      const card = part.locator("ul.cards > li").first();
      await expect(card.getByRole("link")).toHaveText(first.title);
      await expect(
        card.getByText(`Reviewers: ${first.reviewers.length} of ${pool.needed}`),
      ).toBeVisible();
      // Beside it, how many reviews of the proposal were sent.
      await expect(card.getByText(`Reviews sent: ${first.sent}`, { exact: true })).toBeVisible();
      await expect(card.locator(".badge")).toHaveText(
        first.short ? /^Needs \d+ more$/ : "Has its reviewers",
      );
      await expect(card.locator("p.meta").last()).toHaveText(
        first.reviewers.map((r) => r.displayName ?? r.email).join(", ") || "No reviewer yet",
      );
    }
    // The committees are a list of links at the top, each to its own part of the page.
    const jump = chair.getByRole("navigation", { name: "Committees" });
    const second = names[1]?.name.en ?? "";
    await expectTouchTarget(jump.getByRole("link", { name: second }));
    await jump.getByRole("link", { name: second }).click();
    await expect(chair.getByRole("heading", { level: 2, name: second })).toBeFocused();
    await expectAccessibleInBothThemes(chair);
    await atBothWidths(() => expectNoHorizontalScroll(chair));

    for (const { committee, proposal, reviewer, before } of taken) {
      const name = reviewer.displayName ?? reviewer.email;
      // From the list to the proposal's page, at the part where its reviewers are.
      await chair.goto(`/en/c/${SANDBOX}/assignments`);
      const part = chair.getByRole("region", { name: committee, exact: true });
      // (By the link's own id: two of the sandbox's made-up titles may be alike.)
      const open = chair.locator(`[id="proposal-${proposal.id}"]`);
      while ((await open.count()) === 0) {
        const shown = await part.locator("ul.cards > li").count();
        await part.getByRole("button", { name: "Show more" }).click();
        await expect(part.locator("ul.cards > li")).not.toHaveCount(shown);
      }
      await expect(open).toHaveText(proposal.title);
      await open.click();
      await expect(chair).toHaveURL(new RegExp(`/en/s/${proposal.id}#reviewers$`));
      const section = chair.getByRole("region", { name: "Reviewers" });
      await expect(section.getByRole("heading", { level: 2, name: "Reviewers" })).toBeFocused();
      // What assigning does, in a sentence, and who is told of it by email.
      await expect(
        section.getByText(
          /^A reviewer you assign here can read this proposal from then on, (anonymized: without the authors' names|with the authors' names and affiliations)\. They are told by email, as often as they have chosen\. Nobody is emailed when you remove one\.$/,
        ),
      ).toBeVisible();
      await expect(
        section.getByText(
          `Reviewers assigned: ${before.assigned.length} of ${before.needed}. Committee: ${committee}. It asks for ${before.needed} reviewers for each proposal.`,
        ),
      ).toBeVisible();
      const said = section.getByRole("status").first();
      await expect(said).toHaveText("");
      const reviewing = section.getByRole("list", { name: "Reviewers", exact: true });
      await expect(reviewing.getByRole("listitem")).toHaveCount(before.assigned.length);

      // A long list of reviewers has a box to find one by name: accents and capitals aside.
      const offered = section.getByRole("list", { name: "Assign a reviewer" });
      const find = section.getByLabel("Find a reviewer by name or email address");
      if (before.candidates.length > 8) {
        await expectTouchTarget(find);
        await find.fill(name.normalize("NFD").replace(/\p{M}/gu, "").toUpperCase());
        await expect(
          offered.getByRole("listitem").filter({ hasText: reviewer.email }),
        ).toBeVisible();
        await expect(section.getByText(/^Showing \d+ of \d+$/)).toBeVisible();
        await find.fill("zzzz no such person");
        await expect(section.getByText("No reviewer matches what you typed.")).toBeVisible();
        await expect(offered.getByRole("listitem")).toHaveCount(0);
        await find.fill(reviewer.email);
        await expect(offered.getByRole("listitem")).toHaveCount(1);
      } else {
        await expect(find).toHaveCount(0);
      }
      const row = offered.getByRole("listitem").filter({ hasText: reviewer.email });
      // Their load beside the most they said they would take, and the languages they review in.
      await expect(
        row.getByText(
          new RegExp(`^${reviewer.assigned} assigned of ${reviewer.maxLoad} · Reviews in: `),
        ),
      ).toBeVisible();
      const assign = row.getByRole("button", { name: `Assign ${name} to this proposal` });
      await expectTouchTarget(assign);
      await expectAccessibleInBothThemes(chair);
      await atBothWidths(() => expectNoHorizontalScroll(chair));

      if (reviewer.full) {
        // They have reached their number: the page says so in a line, and asks before assigning.
        await expect(
          row.getByText("Has reached the number of proposals they said they would take."),
        ).toBeVisible();
        await assign.click();
        const question = row.getByRole("heading", { name: `Assign ${name} all the same?` });
        await expect(question).toBeFocused();
        await expect(
          row.getByText(
            `${name} said they would take at most ${reviewer.maxLoad} proposals, and has ${reviewer.assigned}. That number is what they offered, not a limit: you can still assign them.`,
          ),
        ).toBeVisible();
        await expect(assign).toHaveCount(0);
        const yes = row.getByRole("button", { name: "Yes, assign" });
        await expectTouchTarget(yes);
        await expectAccessibleInBothThemes(chair);
        await atBothWidths(() => expectNoHorizontalScroll(chair));
        // "No" changes nothing, and gives focus back to the button that asked.
        await row.getByRole("button", { name: "No, go back" }).click();
        await expect(assign).toBeFocused();
        expect((await sectionOf(SANDBOX, proposal.id)).assigned).toEqual(before.assigned);
        // The request does not arrive: the question stays, and says so.
        await chair.route("**/assignments/submissions/*/reviewers", (route) => route.abort());
        await assign.click();
        await yes.click();
        await expect(row.getByRole("status")).toHaveText(
          "The server did not confirm this. Please try again.",
        );
        await chair.unroute("**/assignments/submissions/*/reviewers");
        await yes.click();
      } else {
        await expect(row.getByText("Has reached the number of proposals")).toHaveCount(0);
        await assign.click();
      }
      // Done: the page says so where it was done, and the line takes focus.
      await expect(said).toHaveText(`${name} is now a reviewer of this proposal.`);
      await expect(said).toBeFocused();
      await expect(
        section.getByText(
          `Reviewers assigned: ${before.assigned.length + 1} of ${before.needed}.`,
          { exact: false },
        ),
      ).toBeVisible();
      const mine = reviewing.getByRole("listitem").filter({ hasText: reviewer.email });
      await expect(mine.getByText(/^Assigned /)).toBeVisible();
      // No longer offered: they are on it.
      await expect(
        section.getByRole("button", { name: `Assign ${name} to this proposal` }),
      ).toHaveCount(0);
      expect(await loadOf(reviewer.personId)).toBe(reviewer.assigned + 1);

      // Removing asks first, in place, and says what will happen.
      const remove = mine.getByRole("button", { name: `Remove from this proposal: ${name}` });
      await expect(remove).toHaveText("Remove from this proposal");
      await expectTouchTarget(remove);
      await remove.click();
      await expect(
        mine.getByRole("heading", { name: `Remove ${name} from this proposal?` }),
      ).toBeFocused();
      await expect(
        mine.getByText(
          `${name} will no longer be able to read this proposal, and it will no longer count as one of theirs. They are not told by email. You can assign them again later.`,
        ),
      ).toBeVisible();
      await expectAccessibleInBothThemes(chair);
      await atBothWidths(() => expectNoHorizontalScroll(chair));
      await mine.getByRole("button", { name: "No, go back" }).click();
      await expect(remove).toBeFocused();
      expect((await sectionOf(SANDBOX, proposal.id)).assigned).toHaveLength(
        before.assigned.length + 1,
      );
      await remove.click();
      await mine.getByRole("button", { name: "Yes, remove" }).click();
      await expect(said).toHaveText(`${name} was removed from this proposal. Nobody was emailed.`);
      await expect(said).toBeFocused();
      await expect(reviewing.getByRole("listitem")).toHaveCount(before.assigned.length);
      // They can be assigned again: offered once more, with the number they had.
      await expect(
        section.getByRole("button", { name: `Assign ${name} to this proposal` }),
      ).toBeVisible();

      // As it was found: the proposal has the reviewers it had, and the reviewer their number.
      const after = await sectionOf(SANDBOX, proposal.id);
      expect(after.assigned).toEqual(before.assigned);
      // (The two reviewers other tests read are left out: one of them gives a proposal back
      // beside this test, and their number of proposals changes with it.)
      const others = (x: Section) => x.candidates.filter((c) => !KEPT.includes(c.email));
      expect(others(after)).toEqual(others(before));
      expect(await loadOf(reviewer.personId)).toBe(reviewer.assigned);
    }

    // In Spanish and in Portuguese the section is in that language, and says "committee".
    const [{ proposal, committee }] = taken as [(typeof taken)[number], ...unknown[]];
    for (const [lang, title, does, asks] of [
      [
        "es",
        "Quienes revisan",
        "Quien asignes aquí podrá leer esta propuesta desde ese momento",
        `Comité: ${committee}. Pide`,
      ],
      [
        "pt",
        "Quem revê",
        "Quem atribuir aqui poderá ler esta proposta a partir desse momento",
        `Comissão: ${committee}. Pede`,
      ],
    ] as const) {
      await chair.goto(`/${lang}/s/${proposal.id}`);
      const section = chair.getByRole("region", { name: title });
      await expect(section.getByText(does, { exact: false })).toBeVisible();
      await expect(section.getByText(asks, { exact: false })).toBeVisible();
      await expectNoHorizontalScroll(chair);
    }
    await chair.goto(`/es/c/${SANDBOX}/assignments`);
    await expect(chair.getByRole("heading", { level: 1, name: "Asignaciones" })).toBeVisible();
    await chair.goto(`/pt/c/${SANDBOX}/assignments`);
    await expect(chair.getByRole("heading", { level: 1, name: "Atribuições" })).toBeVisible();
    await expectNoHorizontalScroll(chair);

    // The list is as it was found: every proposal that neither of the two reviewed when this
    // test began (the only ones it could touch) has the reviewers and the reviews it had, in
    // the order they were in.
    const untouched = (pools: Listed[]) =>
      pools.map((pool) => ({
        key: pool.key,
        items: pool.items.filter((item) => !theirs.has(item.id)),
      }));
    const theirs = new Set(
      listed.pools.flatMap((pool) =>
        pool.items
          .filter((item) => item.reviewers.some((r) => KEPT.includes(r.email)))
          .map((item) => item.id),
      ),
    );
    const now = await got<{ pools: Listed[] }>(`/api/conferences/${SANDBOX}/assignments?limit=200`);
    expect(untouched(now.pools)).toEqual(untouched(listed.pools));
  });

  /*
   * A chair may also review (spec 03, §1.4). The chair of these tests holds both roles at a
   * small conference seeded for this, `chair-reviews`, with three talks assigned to them:
   * nothing here touches the sandbox, and no other test reads that conference. The talk written
   * to is the first on the chair's own list that has no review yet, so a second attempt of this
   * test takes the next one.
   */
  test("a chair who also reviews writes their review on the proposal's page, above its reviewers", async () => {
    const ROOM = "chair-reviews";
    const TEXT = "Browser test, a chair's own review: clear, and well made.";
    type Row = { submissionId: string; title: string; status: string };
    const mine = async () => {
      const all = (await (await chair.request.get("/api/me/reviews")).json()) as {
        conferences: { conference: { slug: string }; proposals: Row[] }[];
      };
      return all.conferences.find((k) => k.conference.slug === ROOM)?.proposals ?? [];
    };
    const target = (await mine()).find((p) => p.status === "not_started");
    if (!target) throw new Error("no talk without a review is left at chair-reviews");
    const committee = (await stored(chair, ROOM)).config.reviewPools[0];
    if (!committee) throw new Error("chair-reviews has no committee");

    // The main menu offers a chair who reviews their list, and the talk is on it.
    await chair.goto("/en/reviews");
    await expect(chair.getByRole("heading", { level: 1, name: "My reviews" })).toBeVisible();
    await expect(
      chair.locator(".site-header").getByRole("link", { name: "My reviews" }),
    ).toBeVisible();
    await chair.locator(`a[href="/en/s/${target.submissionId}"]`).click();
    await expect(chair.getByRole("heading", { level: 1, name: target.title })).toBeFocused();
    // They read it as a chair: its people are named, although this committee reviews
    // anonymized. Their own review is on the page all the same, above the proposal's reviewers.
    await expect(chair.getByRole("heading", { level: 2, name: "People" })).toBeVisible();
    await expect(chair.locator("main")).toContainText("Fictional Author");
    const review = chair.getByRole("region", { name: "Your review" });
    const reviewers = chair.getByRole("region", { name: "Reviewers" });
    const send = review.getByRole("button", { name: "Send review" });
    await expectTouchTarget(send);
    await expect(reviewers.getByRole("heading", { level: 2, name: "Reviewers" })).toBeVisible();
    const top = async (part: Locator) => (await part.boundingBox())?.y ?? 0;
    expect(await top(review)).toBeLessThan(await top(reviewers));
    await expectAccessibleInBothThemes(chair);
    await expectNoHorizontalScroll(chair);
    await chair.setViewportSize({ width: 360, height: 740 });
    await expectNoHorizontalScroll(chair);
    await chair.setViewportSize({ width: 390, height: 844 });

    // Filled in and sent, like any reviewer's.
    for (const criterion of committee.criteria) {
      await review
        .getByRole("group", { name: criterion.label.en ?? "", exact: true })
        .getByRole("radio", { name: "4", exact: true })
        .check();
    }
    await review.getByLabel("Comments for the authors").fill(TEXT);
    await review
      .getByRole("group", { name: "Your recommendation" })
      .getByRole("radio", { name: "Accept" })
      .check();
    await send.click();
    await expect(review.getByRole("status")).toHaveText(
      "Your review was sent. The chairs can read it now. You can change it while the conference is in review.",
    );
    await expect(review.getByRole("button", { name: "Change my review" })).toBeVisible();
    await expect.poll(() => unsavedKeys(chair)).toEqual([]);
    expect((await mine()).find((p) => p.submissionId === target.submissionId)?.status).toBe("sent");

    // Opened again, the Reviewers section shows it as every chair of the conference reads it,
    // under their name; and its reviewer is no longer removed from the proposal.
    await chair.reload();
    const theirs = reviewers
      .getByRole("list", { name: "Reviewers", exact: true })
      .locator("> li")
      .filter({ hasText: "chair@example.org" });
    await expect(theirs.getByRole("group", { name: "Review by Fictional Chair" })).toContainText(
      TEXT,
    );
    await expect(theirs.getByRole("button")).toHaveCount(0);
    await expect(review.getByText(TEXT)).toBeVisible();
    await expectAccessibleInBothThemes(chair);
    await expectNoHorizontalScroll(chair);
  });

  /*
   * The review form is the chairs' to word (spec 03, §1.8): every limit and every description a
   * reviewer meets on it is a setting, with the same change, review and save as the rest. Done
   * on the open call, where nobody reviews yet and no other test reads these values, and put
   * back as it was found.
   */
  test("a chair words the review form, sets its limits, the day reviews are due and the days before the reminder, and puts it all back", async () => {
    test.slow();
    const before = await stored(chair, CALL);
    const pool = before.config.reviewPools[0];
    const criterion = pool?.criteria[0];
    if (!pool || !criterion) throw new Error("the call has no review pool with a criterion");
    const poolName = pool.name.en ?? "";
    const label = criterion.label.en ?? "";
    // What this test reads and writes is not set on the call as it is seeded.
    expect(before.config.deadlines).not.toHaveProperty("reviewsDue");
    expect(criterion).not.toHaveProperty("description");
    expect(pool.form).toEqual({
      comments: {},
      chairNote: { enabled: true },
      recommendation: { enabled: true },
    });
    const { submissionsClose, notification } = before.config.deadlines;
    const offset = /(Z|[+-]\d{2}:\d{2})$/.exec(notification)?.[1] ?? "";
    // A day ten days after the call closes: before decisions are sent, thirty days after it.
    const day = new Date(Date.parse(submissionsClose) + 10 * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
    const due = `${day}T23:59:00${offset}`;
    expect(Date.parse(due)).toBeGreaterThan(Date.parse(submissionsClose));
    expect(Date.parse(due)).toBeLessThan(Date.parse(notification));

    await openSettings(chair);
    // The day reviews are due: optional, with a line that says what it does and does not do.
    const dueGroup = chair.getByRole("group", { name: "Reviews due" });
    await expect(
      dueGroup.getByText(
        "Optional. Reviewers are shown this day on their list. It locks nothing: reviews can be sent and changed for as long as the conference is in review. For no day, leave the date empty.",
      ),
    ).toBeVisible();
    await expect(dueGroup.getByLabel("Date")).toHaveValue("");
    // The end of the day, on the clock the day decisions are sent is written on: shown, so that
    // typing a date is enough, and what is saved is what is shown.
    await expect(dueGroup.getByLabel("Time")).toHaveValue("23:59");
    await expect(dueGroup.getByLabel("Offset from UTC")).toHaveValue(
      offset === "Z" ? "+00:00" : offset,
    );
    await expect(dueGroup.getByText("No day is set.")).toBeVisible();
    await expect(dueGroup.getByLabel("Date")).toHaveAccessibleDescription(/No day is set\.$/);
    await dueGroup.getByLabel("Date").fill(day);
    await expect(dueGroup.getByText(/Conference time/)).toBeVisible();
    await expect(dueGroup.getByText("No day is set.")).toHaveCount(0);
    // Right after it, how many days before that day reviewers are reminded: three, unless the
    // chairs set another number.
    expect(before.config.rules).not.toHaveProperty("reviewReminderDays");
    const remind = chair.getByLabel("Reminder to reviewers: days before reviews are due");
    await expect(remind).toHaveValue("");
    await expect(remind).toHaveAccessibleDescription(
      "Optional. Left empty, it is 3 days. That many days before the day reviews are due, from 8:00 in the conference's time zone, each reviewer who still has reviews to send gets one email, unless they turned it off. No reminder is sent while no day is set. If you move the day afterwards, reviewers are reminded again before the new one, unless the reminder for that day has already gone out.",
    );
    await expectTouchTarget(remind);
    // Between the day reviews are due and the day decisions are sent.
    expect(
      await remind.evaluate((el) => {
        const after = (id: string) =>
          Boolean(
            (document.getElementById(id)?.compareDocumentPosition(el) ?? 0) &
              Node.DOCUMENT_POSITION_FOLLOWING,
          );
        return [after("field-deadlines-reviewsDue"), after("field-deadlines-notification")];
      }),
    ).toEqual([true, false]);
    await remind.fill("5");

    // The form's settings are in the committee's own section.
    const section = await openPool(chair, poolName);
    const one = section.getByRole("group", { name: `Criterion: ${label}` });
    const described = one.getByLabel("Description (English)");
    await expect(described).toHaveValue("");
    await expect(described).toHaveAccessibleDescription(
      "Optional. What this criterion asks, or what its lowest and highest scores mean. Reviewers read it under the criterion's name on the review form.",
    );
    const explained = "1 is far from the theme; 5 is at the heart of it.";
    await described.fill(explained);

    const form = section.getByRole("group", { name: "The review form" });
    await expect(
      form.getByText(
        "Under the scores, this committee's review form has comments for the authors, a note for the chairs only, and an overall recommendation. Their names are the app's own. What is written under each, the limits on the comments, and whether the form has the note and the recommendation, are yours to set.",
      ),
    ).toBeVisible();
    const under = form.getByLabel(
      "Comments for the authors: what is written under the field (English)",
    );
    // Left empty, reviewers read the standard sentence, which the hint quotes.
    await expect(under).toHaveValue("");
    await expect(under).toHaveAccessibleDescription(
      "Optional. Left empty, reviewers read the standard sentence: “The authors receive this with the decision. Say what is strong, what is unclear, and what would improve it.”",
    );
    const fewest = form.getByLabel("Comments for the authors: fewest words");
    const most = form.getByLabel("Comments for the authors: most words");
    const hasNote = form.getByLabel("The form has a note for the chairs only");
    const asksRecommendation = form.getByLabel(
      "The form asks for an overall recommendation: accept, unsure or reject",
    );
    await expect(fewest).toHaveValue("");
    await expect(most).toHaveValue("");
    await expect(hasNote).toBeChecked();
    await expect(asksRecommendation).toBeChecked();
    await expect(
      form.getByLabel("Note for the chairs only: what is written under the field (English)"),
    ).toHaveAccessibleDescription(
      "Optional. Left empty, reviewers read the standard sentence: “The authors never see this.”",
    );
    await expect(
      form.getByLabel("Recommendation: what is written under its name (English)"),
    ).toHaveAccessibleDescription("Optional. Left empty, nothing is written there.");
    await expectTouchTarget(under);
    await expectTouchTarget(fewest);
    await expectTouchTarget(form.locator("label.choice").first());
    const worded = "Write to the authors as you would want to be written to.";
    await under.fill(worded);
    await fewest.fill("20");
    await most.fill("10");
    await hasNote.uncheck();
    await expect(chair.getByText("Values changed and not saved yet: 7.")).toBeVisible();
    await expectAccessibleInBothThemes(chair);
    await expectNoHorizontalScroll(chair);
    await chair.setViewportSize({ width: 360, height: 740 });
    await expectNoHorizontalScroll(chair);
    await chair.setViewportSize({ width: 390, height: 844 });

    // More words asked for than allowed: refused in the review, beside the fewest.
    await chair.getByRole("button", { name: "Review changes" }).click();
    const summary = chair.getByRole("alert").filter({ hasText: "Please fix the following" });
    await expect(summary).toBeFocused();
    const why = "This must not be more than the largest value beside it.";
    await expect(summary).toContainText(
      `${poolName} · Comments for the authors: fewest words: ${why}`,
    );
    await expect(fewest).toHaveAttribute("aria-invalid", "true");
    await expect(fewest).toHaveAccessibleDescription(new RegExp(`${why}$`));
    await expect(chair.getByRole("button", { name: "Save changes" })).toHaveCount(0);
    await fewest.fill("5");
    await most.fill("400");

    // Every change is reviewed, by name, before anything is saved.
    await chair.getByRole("button", { name: "Review changes" }).click();
    const review = chair.getByRole("region", { name: "Review your changes" });
    await expect(chair.getByRole("heading", { name: "Review your changes" })).toBeFocused();
    await expect(review.getByRole("listitem")).toHaveCount(7);
    /** One change in the review: the value by its full name, what it was and what it becomes. */
    const changed = (name: string, from: string, to: string) =>
      expect(review.getByRole("listitem").filter({ hasText: name })).toContainText(
        `from “${from}” to “${to}”`,
      );
    await changed(
      "Reviews due",
      "empty",
      `${shownInBogota(due)} (${before.config.timezone}), stored as ${due}`,
    );
    await changed("Reminder to reviewers: days before reviews are due", "empty", "5");
    await changed(`${poolName} · ${label} · Description (English)`, "empty", explained);
    await changed(
      `${poolName} · Comments for the authors: what is written under the field (English)`,
      "empty",
      worded,
    );
    await changed(`${poolName} · Comments for the authors: fewest words`, "empty", "5");
    await changed(`${poolName} · Comments for the authors: most words`, "empty", "400");
    await changed(`${poolName} · The form has a note for the chairs only`, "yes", "no");
    await expectAccessibleInBothThemes(chair);
    await expectNoHorizontalScroll(chair);
    await chair.getByRole("button", { name: "Save changes" }).click();
    await expect(chair.getByRole("status")).toHaveText("Settings saved.");

    // It is what the conference holds now, and so what the next reviewer's form is made from.
    const saved = (await stored(chair, CALL)).config;
    expect(saved.deadlines.reviewsDue).toBe(due);
    expect(saved.rules.reviewReminderDays).toBe(5);
    expect(saved.reviewPools[0]?.criteria[0]?.description).toEqual({ en: explained });
    expect(saved.reviewPools[0]?.form).toEqual({
      comments: { description: { en: worded }, minWords: 5, maxWords: 400 },
      chairNote: { enabled: false },
      recommendation: { enabled: true },
    });
    // The other committee's form is as it was.
    expect(saved.reviewPools.slice(1)).toEqual(before.config.reviewPools.slice(1));
    await chair.reload();
    await expect(
      chair.getByRole("heading", { level: 1, name: "Conference settings" }),
    ).toBeVisible();
    await expect(chair.getByText(RESTORED)).toHaveCount(0);
    await expect(dueGroup.getByLabel("Date")).toHaveValue(day);
    await expect(remind).toHaveValue("5");
    await openPool(chair, poolName);
    await expect(described).toHaveValue(explained);
    await expect(fewest).toHaveValue("5");
    await expect(most).toHaveValue("400");
    await expect(hasNote).not.toBeChecked();

    // Back exactly as it was, for the tests that run beside this one: an emptied date takes
    // the day away, an emptied box its limit or its text.
    await dueGroup.getByLabel("Date").fill("");
    await expect(dueGroup.getByText("No day is set.")).toBeVisible();
    await remind.fill("");
    await described.fill("");
    await under.fill("");
    await fewest.fill("");
    await most.fill("");
    await hasNote.check();
    await reviewAndSave(chair);
    const after = await stored(chair, CALL);
    expect(after.config.deadlines).toEqual(before.config.deadlines);
    expect(after.config.rules).toEqual(before.config.rules);
    expect(after.config.reviewPools).toEqual(before.config.reviewPools);
    expect(after.token).toBe(before.token);
    await expect.poll(() => unsavedValues(chair)).toBeNull();
  });

  /*
   * The emails of the review phase, as a chair chooses them (spec 03, §1.7). The chair of these
   * tests chairs seven conferences and reviews at one of them, `chair-reviews`: each part of the
   * choices is shown only where its role is held. What is changed is the chair's own choice at
   * `phase-room`, an empty conference where nothing ever happens to be told of, so that no
   * email follows from it. A second attempt finds what the first one left: the page is held
   * to what the server says, and the test chooses another.
   */
  test("a chair chooses how often they are told of what happens in the review, on Your account", async () => {
    type Choices = {
      conference: { slug: string; title: Record<string, string> };
      reviewer: { assignments: string; reminder: boolean; reminderDays: number } | null;
      chair: { notices: "each" | "daily" | "none" } | null;
    };
    const mine = async () =>
      (
        (await (await chair.request.get("/api/me/notifications")).json()) as {
          conferences: Choices[];
        }
      ).conferences;
    const before = await mine();
    const at = (list: Choices[], slug: string) => {
      const found = list.find((k) => k.conference.slug === slug);
      if (!found) throw new Error(`the chair has no email choices at ${slug}`);
      return found;
    };
    // A reviewer's choices only where the chair reviews; a chair's wherever they chair.
    expect(before.filter((k) => k.reviewer).map((k) => k.conference.slug)).toEqual([
      "chair-reviews",
    ]);
    for (const slug of ["chair-reviews", "decisions-room", CALL, "phase-room", "sandbox"]) {
      expect(at(before, slug).chair, slug).not.toBeNull();
    }
    const room = at(before, "phase-room");
    const both = at(before, "chair-reviews");
    const LABELS = {
      each: "An email for each one",
      daily: "One summary a day",
      none: "No email",
    } as const;

    await chair.goto("/en/me");
    await expect(chair.getByRole("heading", { level: 1, name: "Your account" })).toBeVisible();
    const emails = chair.getByRole("region", { name: "Emails about reviewing" });
    const formOf = (k: Choices) =>
      emails.locator("form").filter({
        has: chair.getByRole("heading", {
          level: 3,
          name: k.conference.title.en ?? "",
          exact: true,
        }),
      });
    // Where they also review: the reviewer's two choices, then the chair's.
    const reviews = formOf(both);
    await expect(
      reviews.getByRole("group", { name: "When proposals are assigned to you" }).getByRole("radio"),
    ).toHaveCount(3);
    await expect(reviews.getByRole("checkbox")).toHaveAccessibleName(
      "Remind me 3 days before reviews are due",
    );
    await expect(
      reviews.getByRole("group", { name: "As a chair: notices about reviewing" }),
    ).toBeVisible();
    // Where they only chair: the chair's choice, and nothing about assignments or a reminder.
    const form = formOf(room);
    const notices = form.getByRole("group", { name: "As a chair: notices about reviewing" });
    await expect(
      notices.getByText(
        "When a reviewer cannot review a proposal, and when a proposal has all its reviews. A summary is one email for each of the two.",
      ),
    ).toBeVisible();
    await expect(notices.locator("label")).toHaveText([LABELS.each, LABELS.daily, LABELS.none]);
    await expect(
      notices.getByRole("radio", { name: LABELS[room.chair?.notices ?? "daily"] }),
    ).toBeChecked();
    await expect(
      form.getByRole("group", { name: "When proposals are assigned to you" }),
    ).toHaveCount(0);
    await expect(form.getByRole("checkbox")).toHaveCount(0);
    // What cannot be turned off is said once, under the heading: not again for each of the
    // eight conferences this chair has. (Five, before the conference that test users are tried
    // in was seeded: spec 04. Six, before the one that pictures are tried in: spec 05. Seven,
    // before the open call's practice copy: spec 07.)
    const always = emails.getByText(
      "Invitations, sign-in emails and the decisions about your own proposals are always sent: without them you could not take part.",
    );
    await expect(always).toHaveCount(1);
    await expect(always).toBeVisible();
    await expect(emails.locator("form")).toHaveCount(8);
    // The practice conference's choices are marked as its own, and no other's are.
    await expect(emails.locator("form .practice-badge")).toHaveText(["Practice"]);
    await expect(
      emails
        .locator("form")
        .filter({ has: chair.locator(".practice-badge") })
        .locator("h3"),
    ).toContainText("ELO 2027 (open test call) (practice)");
    await expect(emails.locator("> *").nth(1)).toHaveText(
      "Invitations, sign-in emails and the decisions about your own proposals are always sent: without them you could not take part.",
    );
    await expect(form.getByText("Invitations, sign-in emails")).toHaveCount(0);
    const title = room.conference.title.en ?? "";
    const save = form.getByRole("button", { name: `Save email choices for ${title}` });
    for (const label of await notices.locator("label").all()) await expectTouchTarget(label);
    await expectTouchTarget(save);
    await expectAccessibleInBothThemes(chair);
    await expectNoHorizontalScroll(chair);
    await chair.setViewportSize({ width: 360, height: 740 });
    await expectNoHorizontalScroll(chair);
    await chair.setViewportSize({ width: 390, height: 844 });

    // Another choice, saved: the page says so in that conference's own part, and it is kept.
    const next = room.chair?.notices === "each" ? "none" : "each";
    await notices.getByRole("radio", { name: LABELS[next] }).check();
    await save.click();
    await expect(form.getByRole("status")).toHaveText(`Your email choices for ${title} are saved.`);
    await expect(form.getByRole("status")).toBeFocused();
    const after = await mine();
    expect(at(after, "phase-room").chair).toEqual({ notices: next });
    // The others are as they were: each conference is saved by itself.
    for (const slug of ["chair-reviews", "decisions-room", CALL, "sandbox"]) {
      expect(at(after, slug), slug).toEqual(at(before, slug));
    }
    await chair.reload();
    await expect(notices.getByRole("radio", { name: LABELS[next] })).toBeChecked();

    // In Spanish and in Portuguese, the chair's part is in that language.
    for (const [lang, heading, legend] of [
      ["es", "Correos sobre la revisión", "Como parte de la presidencia: avisos sobre la revisión"],
      ["pt", "Emails sobre a revisão", "Como membro da presidência: avisos sobre a revisão"],
    ] as const) {
      await chair.goto(`/${lang}/me`);
      const part = chair.getByRole("region", { name: heading });
      // One for each conference this chair has: eight, with the open call's practice copy,
      // which is marked in that language too.
      await expect(part.getByRole("group", { name: legend })).toHaveCount(8);
      await expect(part.locator(".practice-badge")).toHaveText([
        lang === "es" ? "Práctica" : "Treino",
      ]);
      await expectNoHorizontalScroll(chair);
    }
  });

  /*
   * A new assignment is announced by email, as often as the reviewer chose (spec 03, §1.7).
   * `chair-reviews` is seeded with a second reviewer who asked for an email for each one and
   * has nothing assigned: nobody signs in as them, and no other test reads their mail or
   * assigns them anything. The chair assigns them one of that conference's talks, the job that
   * makes these emails is run at once (the test server has an address for that, so that nothing
   * waits for its timer), and the email is read from the test outbox. They are removed again:
   * the talk ends with the reviewers it had.
   */
  test("a chair assigns a proposal to a reviewer who wants an email for each one, and the email says how many and where", async () => {
    const ROOM = "chair-reviews";
    const REVIEWER = "chair-reviews-reviewer@example.org";
    const NAME = "Fictional Reviewer";
    type Holder = { personId: string; displayName: string | null; email: string };
    type Section = { assigned: Holder[]; candidates: Holder[] };
    const origin = new URL(chair.url()).origin;
    const sectionOf = async (id: string) =>
      (await (
        await chair.request.get(`/api/conferences/${ROOM}/assignments/submissions/${id}`)
      ).json()) as Section;
    const runJob = async () => {
      const res = await chair.request.get("/api/_test/notifications/run");
      expect(res.ok()).toBe(true);
      return (await res.json()) as { emails: number; reminders: number; dropped: number };
    };
    const latest = async () => {
      const res = await chair.request.get(
        `/api/_test/outbox/latest?kind=new_assignments&to=${encodeURIComponent(REVIEWER)}`,
      );
      return res.ok() ? ((await res.json()) as { subject: string; text: string }) : null;
    };
    // The last of the chair's own talks there, by id: whichever of them another test writes a
    // review of, nothing here changes it.
    const talks = (
      (await (await chair.request.get("/api/me/reviews")).json()) as {
        conferences: {
          conference: { slug: string };
          proposals: { submissionId: string; title: string }[];
        }[];
      }
    ).conferences.find((k) => k.conference.slug === ROOM)?.proposals;
    const talk = [...(talks ?? [])]
      .sort((a, b) => a.submissionId.localeCompare(b.submissionId))
      .at(-1);
    if (!talk) throw new Error("chair-reviews has no talk");
    let before = await sectionOf(talk.submissionId);
    // An earlier attempt of this test may have stopped with them still on the talk.
    const left = before.assigned.find((a) => a.email === REVIEWER);
    if (left) {
      await chair.request.delete(
        `/api/conferences/${ROOM}/assignments/submissions/${talk.submissionId}/reviewers/${left.personId}`,
        { headers: { origin }, data: {} },
      );
      before = await sectionOf(talk.submissionId);
    }
    if (!before.candidates.some((c) => c.email === REVIEWER)) {
      throw new Error("the second reviewer of chair-reviews is not offered");
    }
    // Whatever waited before this test is answered first: what follows is this assignment's.
    await runJob();
    const earlier = await latest();
    if (test.info().retry === 0) expect(earlier).toBeNull();

    await chair.goto(`/en/s/${talk.submissionId}#reviewers`);
    const section = chair.getByRole("region", { name: "Reviewers" });
    await expect(section.getByRole("heading", { level: 2, name: "Reviewers" })).toBeFocused();
    // The page says who is told by email, before anyone is assigned.
    await expect(
      section.getByText(
        "They are told by email, as often as they have chosen. Nobody is emailed when you remove one.",
        { exact: false },
      ),
    ).toBeVisible();
    const row = section
      .getByRole("list", { name: "Assign a reviewer" })
      .getByRole("listitem")
      .filter({ hasText: REVIEWER });
    await row.getByRole("button", { name: `Assign ${NAME} to this proposal` }).click();
    const said = section.getByRole("status").first();
    await expect(said).toHaveText(`${NAME} is now a reviewer of this proposal.`);
    // The job makes the email, at once for someone who chose one for each. (The server's own
    // timer may have made it a moment ago: either way it is in the outbox after this run.)
    await runJob();
    const mail = await latest();
    const conference = (await stored(chair, ROOM)).config.title.en ?? "";
    expect(mail?.subject).toBe(`${conference}: proposals assigned to you for review`);
    expect(mail?.text).toBe(
      [
        `The chairs of ${conference} have assigned proposals to you for review.`,
        "",
        "Newly assigned: 1",
        "The chairs have not set a day when reviews are due.",
        "",
        "Your list is here, with each proposal and its review form:",
        "",
        `${origin}/en/reviews`,
        "",
        `You are getting this email because you review for ${conference}. To get these emails less often, or not at all, change your choices under "Your account":`,
        "",
        `${origin}/en/me#emails`,
      ].join("\n"),
    );
    // It names no proposal and no person: not the talk, its author, or the chair.
    for (const hidden of [talk.title, "Fictional Author", "Fictional Chair", "chair@example.org"]) {
      expect(mail?.text).not.toContain(hidden);
    }

    // Removed again: the talk has the reviewers it had, and no email is made of a removal.
    const theirs = section
      .getByRole("list", { name: "Reviewers", exact: true })
      .getByRole("listitem")
      .filter({ hasText: REVIEWER });
    await theirs.getByRole("button", { name: `Remove from this proposal: ${NAME}` }).click();
    await theirs.getByRole("button", { name: "Yes, remove" }).click();
    await expect(said).toHaveText(`${NAME} was removed from this proposal. Nobody was emailed.`);
    await runJob();
    expect(await latest()).toEqual(mail);
    expect((await sectionOf(talk.submissionId)).assigned).toEqual(before.assigned);
  });

  /*
   * What the chairs are shown of a review (spec 03, §1.4). This file has the chair, and
   * review.spec.ts the reviewer, signed in once each: nobody signs in here.
   *
   * It is the one test that depends on another file. Reviewer-30 sends a review beside this
   * file, and the last thing they write is that review with the words of FINAL as its comments
   * (the rule is at the top of review.spec.ts). This test waits for exactly that, wherever it
   * was written, so that it reads a review nobody is still changing; before it, reviewer-30
   * has given one proposal back, with the note GIVEN_BACK. Only the two tests of decisions
   * follow it: run without review.spec.ts, nothing sends that review, this test fails for want
   * of it, and those two are not run.
   *
   * It changes nothing: the one value it types in the sandbox's settings is refused in the
   * review step, as it has to be, and is taken back.
   */
  test("a chair reads the review a reviewer sent, on the proposal's page, and sees who could not review", async () => {
    test.setTimeout(240_000);
    const SANDBOX = "sandbox";
    const REVIEWER = "reviewer-30@example.org";
    /** The comments of the review as review.spec.ts last sends it: the same words as there. */
    const FINAL =
      "Browser test, final version: the piece holds together, and the plan to show it online is clear enough to stage.";
    /** The note reviewer-30 leaves when they give a proposal back: the same words as there. */
    const GIVEN_BACK = "Browser test: away from the desk until the reviews are due.";
    type Holder = { personId: string; displayName: string | null; email: string };
    type Sent = {
      scores: Record<string, number>;
      comments: string;
      chairNote: string;
      recommendation: string | null;
      sentAt: string;
      changedAt: string | null;
    };
    type Section = {
      needed: number;
      assigned: (Holder & { review: Sent | null })[];
      declined: (Holder & { reason: string; note: string | null })[];
      candidates: Holder[];
    };
    type Listed = {
      key: string;
      needed: number;
      items: { id: string; title: string; reviewers: Holder[]; sent: number }[];
    };
    const got = async <T>(path: string) => (await (await chair.request.get(path)).json()) as T;
    const sectionOf = (id: string) =>
      got<Section>(`/api/conferences/${SANDBOX}/assignments/submissions/${id}`);
    const listed = () =>
      got<{ pools: Listed[] }>(`/api/conferences/${SANDBOX}/assignments?limit=200`);
    /** The proposal reviewer-30 has sent their last review of, once they have. */
    const reviewed = async () => {
      for (const pool of (await listed()).pools) {
        for (const item of pool.items) {
          if (item.sent < 1 || !item.reviewers.some((r) => r.email === REVIEWER)) continue;
          const section = await sectionOf(item.id);
          const theirs = section.assigned.find((a) => a.email === REVIEWER);
          if (theirs?.review?.comments === FINAL) return { pool, item, section, theirs };
        }
      }
      return null;
    };
    await expect
      .poll(async () => (await reviewed()) !== null, {
        message: "reviewer-30's last review, which review.spec.ts sends beside this file",
        timeout: 120_000,
        intervals: [1000, 2000, 3000],
      })
      .toBe(true);
    const found = await reviewed();
    if (!found?.theirs.review) throw new Error("the review is gone again");
    const { pool, item, section, theirs } = found;
    const sent = theirs.review as Sent;
    const committee = (await stored(chair, SANDBOX)).config.reviewPools.find(
      (x) => x.key === pool.key,
    );
    if (!committee) throw new Error("the sandbox has no such committee");
    const name = theirs.displayName ?? theirs.email;

    await chair.goto(`/en/c/${SANDBOX}/assignments`);
    await expect(chair.getByRole("heading", { level: 1, name: "Assignments" })).toBeVisible();
    // The Assignments page says how many reviews of the proposal were sent, beside its reviewers.
    const part = chair.getByRole("region", { name: committee.name.en ?? "", exact: true });
    const open = chair.locator(`[id="proposal-${item.id}"]`);
    while ((await open.count()) === 0) {
      const shown = await part.locator("ul.cards > li").count();
      await part.getByRole("button", { name: "Show more" }).click();
      await expect(part.locator("ul.cards > li")).not.toHaveCount(shown);
    }
    const card = part.locator("ul.cards > li").filter({ has: open });
    await expect(card.getByText(`Reviews sent: ${item.sent}`, { exact: true })).toBeVisible();
    await expect(
      card.getByText(`Reviewers: ${item.reviewers.length} of ${pool.needed}`, { exact: true }),
    ).toBeVisible();
    await expectAccessibleInBothThemes(chair);

    // On the proposal's page: who reviews it, whether each review is sent and when, and each
    // sent review in full.
    await open.click();
    await expect(chair).toHaveURL(new RegExp(`/en/s/${item.id}#reviewers$`));
    const reviewers = chair.getByRole("region", { name: "Reviewers" });
    await expect(reviewers.getByRole("heading", { level: 2, name: "Reviewers" })).toBeFocused();
    await expect(
      reviewers.getByText(
        "A review appears here once its reviewer has sent it, with who wrote it. The authors are never told who reviewed.",
      ),
    ).toBeVisible();
    const reviewing = reviewers.getByRole("list", { name: "Reviewers", exact: true });
    await expect(reviewing.locator("> li")).toHaveCount(section.assigned.length);
    const mine = reviewing.locator("> li").filter({ hasText: REVIEWER });
    // It was sent, and changed since: the page says both, with the times.
    expect(sent.changedAt, "the review was changed after it was first sent").toBeTruthy();
    await expect(mine.getByText(/^Review sent .+, last changed .+\.$/)).toBeVisible();
    const read = mine.getByRole("group", { name: `Review by ${name}` });
    const row = (label: string) =>
      read.locator("dl > div").filter({ hasText: label }).locator("dd");
    for (const criterion of committee.criteria) {
      await expect(row(criterion.label.en ?? "")).toHaveText(
        `${sent.scores[criterion.key]} of ${criterion.max}`,
      );
    }
    // As review.spec.ts left it: the first criterion at the top of its scale, accepted, with
    // the final comments and no note for the chairs.
    const top = committee.criteria[0];
    if (!top) throw new Error("the committee has no criterion");
    expect(sent.scores[top.key]).toBe(top.max);
    await expect(row("Recommendation")).toHaveText("Accept");
    await expect(row("Comments for the authors")).toHaveText(FINAL);
    await expect(row("Note for the chairs only")).toHaveText("None.");
    // A sent review is part of the proposal's record: its reviewer is not removed, and the
    // page says why in place of the button. The server refuses it all the same.
    await expect(
      mine.getByText(
        "Cannot be removed from this proposal: their review was sent, and a sent review is part of the proposal's record.",
      ),
    ).toBeVisible();
    await expect(mine.getByRole("button")).toHaveCount(0);
    const refused = await chair.request.delete(
      `/api/conferences/${SANDBOX}/assignments/submissions/${item.id}/reviewers/${theirs.personId}`,
      { headers: { origin: new URL(chair.url()).origin }, data: {} },
    );
    expect(refused.status()).toBe(409);
    expect(await refused.json()).toEqual({ error: "review_sent" });
    // Whoever has sent nothing is shown so, whether or not they have begun, and can be removed.
    for (const other of section.assigned.filter((a) => a.email !== REVIEWER && !a.review)) {
      const theirRow = reviewing.locator("> li").filter({ hasText: other.email });
      await expect(theirRow.getByText("No review sent yet.")).toBeVisible();
      await expectTouchTarget(
        theirRow.getByRole("button", {
          name: `Remove from this proposal: ${other.displayName ?? other.email}`,
        }),
      );
    }
    await expectAccessibleInBothThemes(chair);
    await expectNoHorizontalScroll(chair);
    await chair.setViewportSize({ width: 360, height: 740 });
    await expectNoHorizontalScroll(chair);
    await chair.setViewportSize({ width: 390, height: 844 });

    // The proposal reviewer-30 gave back: its page lists them among those who said they could
    // not review it, with their reason and their note. It is found by that note: it is no
    // longer theirs, so nothing else points to it.
    let back: { id: string; section: Section } | null = null;
    for (const candidate of (await listed()).pools.find((x) => x.key === pool.key)?.items ?? []) {
      if (candidate.reviewers.some((r) => r.email === REVIEWER)) continue;
      const its = await sectionOf(candidate.id);
      if (its.declined.some((d) => d.email === REVIEWER && d.note === GIVEN_BACK)) {
        back = { id: candidate.id, section: its };
        break;
      }
    }
    if (!back) throw new Error("no proposal that reviewer-30 gave back with that note");
    // No time is no conflict: they can be assigned to it again.
    expect(back.section.candidates.map((c) => c.email)).toContain(REVIEWER);
    await chair.goto(`/en/s/${back.id}#reviewers`);
    const could = chair
      .getByRole("region", { name: "Reviewers" })
      .getByRole("list", { name: "Said they could not review it" });
    const said = could.locator("> li").filter({ hasText: REVIEWER });
    await expect(said).toContainText(name);
    await expect(said.getByText(/^They do not have the time\. Said so .+\.$/)).toBeVisible();
    await expect(said.getByText(`Their note for the chairs: ${GIVEN_BACK}`)).toBeVisible();
    await expectAccessibleInBothThemes(chair);
    await expectNoHorizontalScroll(chair);

    // Sent reviews stay valid: a largest score below one already given is refused in the
    // review of the changes, beside the value, with how many reviews it would leave outside
    // the scale. Nothing is saved, and the value is taken back.
    await chair.goto(`/en/c/${SANDBOX}/settings`);
    await expect(
      chair.getByRole("heading", { level: 1, name: "Conference settings" }),
    ).toBeVisible();
    const settings = await openPool(chair, committee.name.en ?? "");
    const largest = settings
      .getByRole("group", { name: `Criterion: ${top.label.en}` })
      .getByLabel("Largest score");
    await expect(largest).toHaveValue(String(top.max));
    await largest.fill(String(top.max - 1));
    await chair.getByRole("button", { name: "Review changes" }).click();
    const summary = chair.getByRole("alert").filter({ hasText: "Please fix the following" });
    await expect(summary).toBeFocused();
    // How many reviews that is, the chair can count on the proposals' pages: every sent review
    // of this committee that gives the criterion its largest score. Reviewer-30's is one of
    // them; an attempt of review.spec.ts that was run again leaves a second.
    let above = 0;
    for (const candidate of (await listed()).pools.find((x) => x.key === pool.key)?.items ?? []) {
      if (candidate.sent < 1) continue;
      for (const reviewer of (await sectionOf(candidate.id)).assigned) {
        if (reviewer.review?.scores[top.key] === top.max) above += 1;
      }
    }
    expect(above).toBeGreaterThanOrEqual(1);
    const why = `Reviews already sent that give a higher score than this: ${above}. A review that was sent stays valid, so the largest score cannot go below a score already given.`;
    await expect(summary).toContainText(
      `${committee.name.en} · ${top.label.en} · Largest score: ${why}`,
    );
    await expect(largest).toHaveAttribute("aria-invalid", "true");
    await expect(largest).toHaveAccessibleDescription(new RegExp(`${why.replace(/[.]/g, "\\.")}$`));
    await expect(chair.getByRole("button", { name: "Save changes" })).toHaveCount(0);
    await expectAccessibleInBothThemes(chair);
    await expectNoHorizontalScroll(chair);
    await largest.fill(String(top.max));
    await expect(chair.getByText(/^Values changed and not saved yet/)).toHaveCount(0);
    await expect.poll(() => unsavedValues(chair)).toBeNull();
    expect(
      (await stored(chair, SANDBOX)).config.reviewPools.find((x) => x.key === pool.key)?.criteria[0]
        ?.max,
    ).toBe(top.max);
  });

  /*
   * Decisions (spec 03, §1.6). They are here because this file has a chair signed in, who
   * chairs `decisions-room` too: a small conference seeded in "Decisions in progress" for
   * these two tests, with five talks whose reviews were sent. Nobody signs in below, no
   * conference's phase is moved, and no other test reads that conference's proposals or the
   * mail of its made-up authors and reviewers.
   *
   * One of the five is the chair's own. It is kept from them as a chair: it is not on the
   * Decisions page, and a co-chair (seeded, nobody signs in as them) has recorded its decision.
   * It is counted when the decisions are sent, and once they are, the chair reads its decision
   * as its author: that is the author's page these tests look at, with the session the file has.
   *
   * The first test puts back everything it changes. The second sends decisions, which cannot
   * be undone: it is the last test of the file, so that a second attempt of an earlier test
   * (in a serial file all of them run again) never finds the decisions sent already.
   */
  const ROOM = "decisions-room";
  const TALKS = {
    two: "Decisions room: a talk with two reviews",
    one: "Decisions room: a talk with one review",
    waits: "Decisions room: a talk for the waiting list",
    none: "Decisions room: a talk nobody has reviewed",
    own: "Decisions room: the chair's own talk",
  };
  const AUTHORS = {
    first: "decisions-room-author-1@example.org",
    second: "decisions-room-author-2@example.org",
  };
  type Outcome = "accepted" | "waitlisted" | "rejected";
  type Waiting = Record<Outcome | "people" | "undecided" | "dropped", number> & {
    canSend: boolean;
    token: string;
  };
  type DecisionsList = {
    canRecord: boolean;
    canSend: boolean;
    excluded: number;
    pools: {
      key: string;
      proposals: number;
      undecided: number;
      items: { id: string; title: string; waitlisted: boolean; recorded: Outcome | null }[];
    }[];
  };
  const decisionsOf = async () =>
    (await (await chair.request.get(`/api/conferences/${ROOM}/decisions`)).json()) as DecisionsList;
  const waitingAt = async () =>
    (await (await chair.request.get(`/api/conferences/${ROOM}/decisions/send`)).json()) as Waiting;
  /** The id of one of the seeded talks the chair manages, by its title. */
  const talkId = async (title: string) => {
    const found = (await decisionsOf()).pools
      .flatMap((p) => p.items)
      .find((item) => item.title === title);
    if (!found) throw new Error(`${ROOM} does not list “${title}”`);
    return found.id;
  };
  /** The latest email of one kind to an address, or null: read from the test outbox. */
  const mailOf = async (kind: string, to: string) => {
    const res = await chair.request.get(
      `/api/_test/outbox/latest?kind=${kind}&to=${encodeURIComponent(to)}`,
    );
    return res.ok() ? ((await res.json()) as { subject: string; text: string }) : null;
  };
  /** One of the page's widths: nothing scrolls sideways at either. */
  const atBothWidths = async (check: () => Promise<void>) => {
    await check();
    await chair.setViewportSize({ width: 360, height: 800 });
    await check();
    await chair.setViewportSize({ width: 390, height: 844 });
  };
  /** Record a decision on a proposal's page, as a chair does: choose, press, read what it says. */
  const recordOnPage = async (id: string, choice: string, said: string) => {
    await chair.goto(`/en/s/${id}#decision`);
    const section = chair.getByRole("region", { name: "Decision" });
    await expect(section.getByRole("heading", { level: 2, name: "Decision" })).toBeFocused();
    await section.getByRole("radio", { name: choice, exact: true }).check();
    await section
      .getByRole("button", { name: /^(Record this decision|Change the decision)$/ })
      .click();
    await expect(section.getByRole("status")).toHaveText(said);
    return section;
  };

  /*
   * The editor of a conference's own page (spec 06, step 2), on `files-room`: the chair of
   * this file chairs it, the server keeps files there, and no other test reads its public
   * page. The test leaves the conference without a page of its own, as it found it, and
   * begins by emptying whatever an earlier attempt left.
   */
  test("a chair builds the conference's own page: adds sections with marks and a picture, moves them, previews the draft, publishes with a summary, and brings back the page before", async ({
    browser,
  }) => {
    // A long walk: every step of the editor once, with axe at four of them.
    test.setTimeout(300_000);
    const ROOM = "files-room";
    const at = `/api/conferences/${ROOM}/page`;
    const origin = new URL(chair.url()).origin;
    const attempt = Date.now() % 100_000;
    const CALL_HEADING = `A call for work ${attempt}`;
    type Draft = {
      version: number;
      draft: { sections: { kind: string; anchor: string; heading?: Record<string, string> }[] };
      published: { sections: unknown[] } | null;
      draftIsPublished: boolean;
    };
    const draftNow = async () => (await (await chair.request.get(`${at}/draft`)).json()) as Draft;
    const shown = async () =>
      (await (await chair.request.get(at)).json()) as {
        page: { sections: { anchor: string; heading?: Record<string, string> }[] } | null;
      };
    const write = (path: string, method: "PUT" | "POST", data: unknown) =>
      chair.request.fetch(`${at}/${path}`, { method, data, headers: { origin } });

    // Whatever an earlier attempt left is emptied, in the draft and for the public.
    const left = await draftNow();
    if (left.draft.sections.length > 0) {
      expect(
        (await write("draft", "PUT", { version: left.version, page: { sections: [] } })).status(),
      ).toBe(200);
    }
    const emptied = await draftNow();
    if (emptied.published && emptied.published.sections.length > 0) {
      expect((await write("publish", "POST", { version: emptied.version })).status()).toBe(200);
    }

    // The way in: "Conference page", in the menu of the conference's management pages.
    await chair.goto(`/en/c/${ROOM}/manage`);
    await chair
      .getByRole("navigation", { name: "Conference management" })
      .getByRole("link", { name: "Conference page" })
      .click();
    await expect(chair).toHaveURL(new RegExp(`/en/c/${ROOM}/page$`));
    await expect(chair.getByRole("heading", { level: 1, name: "Conference page" })).toBeVisible();
    // One sentence says what this is, and that nothing is public until "Publish".
    await expect(
      chair.getByText(
        "This is the conference’s public page: the call itself, in sections. Change a section, move it or add one. Nothing you do here is public until you press “Publish”.",
      ),
    ).toBeVisible();
    await expect(chair.getByRole("button", { name: "Publish", exact: true })).toBeDisabled();
    await expectAccessibleInBothThemes(chair);
    await expectNoHorizontalScroll(chair);

    const status = chair.locator(".page-editor > .status-line");
    const sections = chair.locator(".page-sections > li");
    const add = async (kind: RegExp) => {
      await chair.getByLabel("Kind of section").selectOption({ label: await kindLabel(kind) });
      await chair.getByRole("button", { name: "Add this section" }).click();
    };
    const kindLabel = async (kind: RegExp) => {
      const labels = await chair.getByLabel("Kind of section").locator("option").allTextContents();
      const found = labels.find((label) => kind.test(label));
      if (!found) throw new Error(`no kind of section like ${kind}`);
      return found;
    };
    const form = chair.locator(".page-form");
    const boxes = (legend: string) => form.getByRole("group", { name: legend, exact: true });
    const save = () => form.getByRole("button", { name: "Save this section in the draft" }).click();
    const SAVED = "Saved in the draft. It is not public until you publish.";

    // The kinds are offered in plain words, each once where a page has it once.
    await expect(chair.getByLabel("Kind of section").locator("option")).toHaveCount(11);

    // A text: a heading in two languages, and a body with marks that the buttons type.
    await add(/^Text: a heading and paragraphs$/);
    await expect(form).toBeVisible();
    await expect(boxes("Heading").getByLabel(/^English/)).toBeFocused();
    await boxes("Heading")
      .getByLabel(/^English/)
      .fill(CALL_HEADING);
    await boxes("Heading").getByLabel("Español", { exact: true }).fill("Una convocatoria");
    const body = boxes("Text").getByLabel(/^English/);
    await body.fill("We welcome work of every kind.");
    // "Bold" with nothing chosen puts the marks in, with a word to type over.
    await body.press("End");
    await form
      .getByRole("group", { name: "Marks for the text in English" })
      .getByRole("button", { name: "Bold" })
      .click();
    await expect(body).toHaveValue("We welcome work of every kind.**words**");
    await expect(body).toBeFocused();
    await body.fill(
      "We welcome **work** of *every* kind, and say [where to read more](https://example.org/more).\n\n- one\n- two",
    );
    // A link that cannot be one is said at its box, and nothing is saved.
    await boxes("Text")
      .getByLabel("Español", { exact: true })
      .fill("Lee [más](javascript:alert(1)).");
    await save();
    await expect(form.locator(".field-error").filter({ hasText: "cannot be a link" })).toHaveText(
      "“javascript:alert(1)” cannot be a link. A link is a whole address that begins with https://, or mailto: and an email address.",
    );
    await expect(boxes("Text").getByLabel("Español", { exact: true })).toBeFocused();
    await expect(boxes("Text").getByLabel("Español", { exact: true })).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect((await draftNow()).draft.sections).toHaveLength(0);
    await expectAccessibleInBothThemes(chair);
    await expectNoHorizontalScroll(chair);
    for (const button of await form.getByRole("button").all()) await expectTouchTarget(button);
    await boxes("Text")
      .getByLabel("Español", { exact: true })
      .fill("Damos la bienvenida a obras de todo tipo.");
    await save();
    await expect(status).toHaveText(SAVED);
    await expect(sections).toHaveCount(1);
    await expect(sections.first().getByRole("heading", { level: 3 })).toContainText(CALL_HEADING);
    // Saved in the draft, and not public. (An earlier attempt may have left an empty page.)
    expect((await shown()).page?.sections ?? []).toEqual([]);
    expect((await draftNow()).draft.sections[0]).toMatchObject({
      kind: "text",
      anchor: "text",
      heading: { en: CALL_HEADING, es: "Una convocatoria" },
    });

    // A picture with what it shows, chosen from the device.
    await add(/^Picture with text$/);
    await form.getByLabel(/^Or add a picture from this device/).setInputFiles({
      name: "anything.png",
      mimeType: "image/png",
      buffer: pngOf(48, 32, [40, 110, 80]),
    });
    await form.getByLabel("What the new picture shows").fill("A hall, seen from its door");
    // The upload takes a while here, and the chair goes on writing meanwhile: what is
    // written while it is on its way is still there when the picture arrives.
    const slowUpload = `**/api/conferences/${ROOM}/page/images`;
    await chair.route(slowUpload, async (route) => {
      await new Promise((done) => setTimeout(done, 1500));
      await route.continue();
    });
    await form.getByRole("button", { name: "Add the picture" }).click();
    await boxes("Heading")
      .getByLabel(/^English/)
      .fill("Where it is held");
    const chosen = form.locator(".page-picture-chosen img");
    await expect(chosen).toHaveAttribute("alt", "A hall, seen from its door");
    await chair.unroute(slowUpload);
    await expect
      .poll(() => chosen.evaluate((img: HTMLImageElement) => img.naturalWidth))
      .toBeGreaterThan(0);
    await expect(boxes("Heading").getByLabel(/^English/)).toHaveValue("Where it is held");
    // What was written of it is where its text alternative begins.
    await expect(boxes("What the picture shows").getByLabel(/^English/)).toHaveValue(
      "A hall, seen from its door",
    );
    await save();
    await expect(status).toHaveText(SAVED);
    await expect(sections).toHaveCount(2);

    // The top of the page goes to the top, wherever it is added from.
    await add(/^Top of the page/);
    await save();
    await expect(sections).toHaveCount(3);
    expect((await draftNow()).draft.sections.map((s) => s.kind)).toEqual([
      "hero",
      "text",
      "picture",
    ]);

    // Moving: by buttons, said aloud, and the button keeps the focus to be pressed again.
    const up = chair.getByRole("button", { name: "Move up: Where it is held" });
    await up.click();
    await expect(status).toHaveText("Where it is held is now number 2 of 3.");
    // It can go no higher (the top of the page stays at the top): the button for the other
    // way has the focus, and this one is not offered.
    await expect(up).toBeDisabled();
    await expect(chair.getByRole("button", { name: "Move down: Where it is held" })).toBeFocused();
    // Down again and up again: the button that was pressed keeps the focus while it can.
    await chair.getByRole("button", { name: "Move down: Where it is held" }).click();
    await expect(status).toHaveText("Where it is held is now number 3 of 3.");
    await expect(up).toBeFocused();
    await up.click();
    await expect(status).toHaveText("Where it is held is now number 2 of 3.");
    expect((await draftNow()).draft.sections.map((s) => s.kind)).toEqual([
      "hero",
      "picture",
      "text",
    ]);
    await expect(chair.getByRole("button", { name: /^Move up: Top of the page/ })).toBeDisabled();
    await expect(chair.getByRole("button", { name: /^Move down: Top of the page/ })).toBeDisabled();

    // What is typed for shared links stays while a section is moved: it is not the page's
    // to take back.
    const share = chair.locator(".page-share-form");
    const sentence = share
      .getByRole("group", { name: "One sentence about the conference" })
      .getByLabel(/^English/);
    const SENTENCE = "A gathering about writing with machines.";
    await sentence.fill(SENTENCE);
    await chair.getByRole("button", { name: "Move down: Where it is held" }).click();
    await expect(status).toHaveText("Where it is held is now number 3 of 3.");
    await expect(sentence).toHaveValue(SENTENCE);
    await up.click();
    await expect(status).toHaveText("Where it is held is now number 2 of 3.");
    await expect(sentence).toHaveValue(SENTENCE);

    // What is typed and not saved is kept, and put back with a line that says so.
    await chair.getByRole("button", { name: `Edit: ${CALL_HEADING}` }).click();
    await boxes("Heading")
      .getByLabel("Português", { exact: true })
      .fill("Uma chamada, por guardar");
    await chair.reload();
    // So is what was typed for shared links, where it was typed.
    await expect(sentence).toHaveValue(SENTENCE);
    await expect(
      share.getByText("What you typed here and did not save was put back from this device."),
    ).toBeVisible();
    await chair.getByRole("button", { name: `Edit: ${CALL_HEADING}` }).click();
    await expect(
      form.getByText("What you typed here and did not save was put back from this device."),
    ).toBeVisible();
    await expect(boxes("Heading").getByLabel("Português", { exact: true })).toHaveValue(
      "Uma chamada, por guardar",
    );
    await form.getByRole("button", { name: "Discard unsaved changes" }).click();
    await expect(boxes("Heading").getByLabel("Português", { exact: true })).toHaveValue("");

    // Another chair changes the page meanwhile: nothing of theirs is overwritten.
    const theirs = await draftNow();
    const reordered = {
      sections: [theirs.draft.sections[0], theirs.draft.sections[2], theirs.draft.sections[1]],
    };
    expect(
      (await write("draft", "PUT", { version: theirs.version, page: reordered })).status(),
    ).toBe(200);
    await boxes("Heading").getByLabel("Português", { exact: true }).fill("Uma chamada");
    await save();
    await expect(
      chair.getByRole("alert").filter({ hasText: "Someone else changed the page" }),
    ).toBeVisible();
    expect((await draftNow()).draft.sections.map((s) => s.kind)).toEqual([
      "hero",
      "text",
      "picture",
    ]);
    await chair.getByRole("button", { name: "Load the page as it is now" }).click();
    await expect(chair.getByText("Someone else changed the page")).toHaveCount(0);
    await expect(status).toHaveText("The page is as it is now.");
    await expect(status).toBeFocused();
    // The page is as the other chair left it, and the form is still with its section, with
    // what was typed in it. This section is as it was: there is nothing to choose, and it
    // is saved on the page as it is now.
    await expect(sections.nth(1).getByRole("heading", { level: 3 })).toContainText(CALL_HEADING);
    await expect(boxes("Heading").getByLabel("Português", { exact: true })).toHaveValue(
      "Uma chamada",
    );
    const underneath = chair.getByRole("region", {
      name: "Someone else saved this while you were editing it",
    });
    await expect(underneath).toHaveCount(0);
    await save();
    await expect(status).toHaveText(SAVED);
    expect((await draftNow()).draft.sections[1]?.heading).toMatchObject({ pt: "Uma chamada" });
    // What was typed for shared links is still there after a section was saved.
    await expect(sentence).toHaveValue(SENTENCE);

    // The other chair saves this very section while its form is open with text in it. Once
    // the page is loaded as it is now, the chair is shown both, box by box, and nothing is
    // replaced until they have chosen.
    const theirHeading = async (es: string) => {
      const now = await draftNow();
      const page = {
        ...now.draft,
        sections: now.draft.sections.map((section) =>
          section.anchor === "text" ? { ...section, heading: { ...section.heading, es } } : section,
        ),
      };
      expect((await write("draft", "PUT", { version: now.version, page })).status()).toBe(200);
    };
    const saveButton = form.getByRole("button", { name: "Save this section in the draft" });
    await chair.getByRole("button", { name: `Edit: ${CALL_HEADING}` }).click();
    await boxes("Heading").getByLabel("Português", { exact: true }).fill("Uma chamada aberta");
    await theirHeading("Convocatoria de la otra persona");
    await save();
    await expect(
      chair.getByRole("alert").filter({ hasText: "Someone else changed the page" }),
    ).toBeVisible();
    await chair.getByRole("button", { name: "Load the page as it is now" }).click();
    await expect(underneath).toBeVisible();
    await expect(underneath.getByRole("heading")).toBeFocused();
    await expect(underneath.locator("li > strong")).toHaveText([
      "Heading \u00b7 Español",
      "Heading \u00b7 Português",
    ]);
    await expect(underneath.locator("dt")).toHaveText([
      "Saved now",
      "What you typed",
      "Saved now",
      "What you typed",
    ]);
    await expect(underneath.locator("dd")).toHaveText([
      "Convocatoria de la otra persona",
      "Una convocatoria",
      "Uma chamada",
      "Uma chamada aberta",
    ]);
    // Nothing can be saved over theirs meanwhile, and nothing was.
    await expect(saveButton).toBeDisabled();
    expect((await draftNow()).draft.sections[1]?.heading).toMatchObject({
      es: "Convocatoria de la otra persona",
      pt: "Uma chamada",
    });
    await expectAccessibleInBothThemes(chair);
    await expectNoHorizontalScroll(chair);
    for (const button of await underneath.getByRole("button").all())
      await expectTouchTarget(button);
    // "Use what is saved now": the boxes hold what the other chair saved.
    await underneath.getByRole("button", { name: "Use what is saved now" }).click();
    await expect(underneath).toHaveCount(0);
    await expect(form.getByRole("status")).toHaveText("The boxes now hold what is saved.");
    await expect(form.getByRole("status")).toBeFocused();
    await expect(boxes("Heading").getByLabel("Español", { exact: true })).toHaveValue(
      "Convocatoria de la otra persona",
    );
    await expect(boxes("Heading").getByLabel("Português", { exact: true })).toHaveValue(
      "Uma chamada",
    );
    await expect(saveButton).toBeEnabled();

    // Once more, and this time the chair goes on with their own text: saving then replaces
    // what the other chair saved, which they have seen.
    await boxes("Heading").getByLabel("Português", { exact: true }).fill("Uma chamada aberta");
    await theirHeading("Otra vez");
    await save();
    await chair.getByRole("button", { name: "Load the page as it is now" }).click();
    await expect(underneath.locator("dd")).toHaveText([
      "Otra vez",
      "Convocatoria de la otra persona",
      "Uma chamada",
      "Uma chamada aberta",
    ]);
    await underneath.getByRole("button", { name: "Go on with what I typed" }).click();
    await expect(form.getByRole("status")).toHaveText(
      "You go on with what you typed. Nothing is replaced until you save.",
    );
    expect((await draftNow()).draft.sections[1]?.heading).toMatchObject({ es: "Otra vez" });
    await save();
    await expect(status).toHaveText(SAVED);
    expect((await draftNow()).draft.sections[1]?.heading).toMatchObject({
      en: CALL_HEADING,
      es: "Convocatoria de la otra persona",
      pt: "Uma chamada aberta",
    });

    // The sentence for shared links, saved at last: it was there all along.
    await expect(sentence).toHaveValue(SENTENCE);
    await share.getByRole("button", { name: "Save in the draft" }).click();
    await expect(status).toHaveText(SAVED);
    expect(
      ((await draftNow()).draft as { description?: Record<string, string> }).description,
    ).toEqual({ en: SENTENCE });

    // The preview: the draft as a visitor will see it, at a phone's width or a wide
    // screen's, in each language. On a wide screen here, so that the two widths differ.
    await chair.setViewportSize({ width: 1280, height: 900 });
    const frame = chair.frameLocator('iframe[title="Preview of the draft"]');
    await expect(frame.getByRole("heading", { level: 2, name: CALL_HEADING })).toBeVisible();
    await expect(frame.getByText("Preview of the draft. This is not public.")).toBeVisible();
    await expect(frame.getByRole("link", { name: "where to read more" })).toHaveAttribute(
      "href",
      "https://example.org/more",
    );
    await expect(frame.locator("#text strong")).toHaveText("work");
    await expect(frame.locator("#text em")).toHaveText("every");
    await expect(frame.locator("#text li")).toHaveText(["one", "two"]);
    const box = chair.locator(".page-preview-frame");
    await expect(chair.getByRole("button", { name: "Phone" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect((await box.boundingBox())?.width).toBeLessThanOrEqual(392);
    await chair.getByRole("button", { name: "Wide screen" }).click();
    expect((await box.boundingBox())?.width).toBeGreaterThan(900);
    await chair.getByRole("button", { name: "Español" }).click();
    await expect(
      frame.getByRole("heading", { level: 2, name: "Convocatoria de la otra persona" }),
    ).toBeVisible();
    await expectAccessibleInBothThemes(chair);
    await chair.setViewportSize({ width: 390, height: 844 });
    await expectNoHorizontalScroll(chair);

    // Publish: the conference has no page yet, and the page says what publishing does.
    await chair.getByRole("button", { name: "Publish", exact: true }).click();
    await expect(
      chair.getByText("Publishing makes this draft the conference’s page."),
    ).toBeVisible();
    // What a call usually shows and this page does not is said in a plain line each, and
    // is the chairs' to decide: the page is published all the same.
    await expect(chair.locator(".page-publish-note")).toHaveText([
      "This page does not show the deadlines.",
      "This page does not show how to write to the organizers.",
    ]);
    await expect(chair.getByRole("button", { name: "Publish these changes" })).toBeFocused();
    await chair.getByRole("button", { name: "Publish these changes" }).click();
    await expect(status).toHaveText("Published. The public page is now this draft.");
    await expect(
      chair.getByText("The public page is this draft. There is nothing to publish."),
    ).toBeVisible();
    expect((await shown()).page?.sections.map((s) => s.anchor)).toEqual(["top", "text", "picture"]);

    // Someone who has never signed in reads it, picture and all.
    const visitor = await newPhone(browser);
    await visitor.goto(`/en/c/${ROOM}`);
    await expect(visitor.getByRole("heading", { level: 2, name: CALL_HEADING })).toBeVisible({
      timeout: 20_000,
    });
    const picture = visitor.locator("#picture img");
    await picture.scrollIntoViewIfNeeded();
    await expect(picture).toHaveAttribute("alt", "A hall, seen from its door");
    await expect
      .poll(() => picture.evaluate((img: HTMLImageElement) => img.naturalWidth))
      .toBeGreaterThan(0);
    await expect(visitor.getByRole("link", { name: "where to read more" })).toHaveAttribute(
      "rel",
      "noopener noreferrer",
    );
    await expectAccessibleInBothThemes(visitor);

    // A change, and what publishing it would change, by section.
    await chair.getByRole("button", { name: `Edit: ${CALL_HEADING}` }).click();
    await boxes("Heading")
      .getByLabel(/^English/)
      .fill(`${CALL_HEADING}, reworded`);
    await save();
    await expect(status).toHaveText(SAVED);
    await expect(chair.getByText("The draft has changes that are not public yet.")).toBeVisible();
    await chair.getByRole("button", { name: "Publish", exact: true }).click();
    await expect(chair.locator(".page-changes li")).toHaveText([
      `Changed: ${CALL_HEADING}, reworded`,
    ]);
    await chair.getByRole("button", { name: "Publish these changes" }).click();
    await expect(status).toHaveText("Published. The public page is now this draft.");
    await visitor.reload();
    await expect(
      visitor.getByRole("heading", { level: 2, name: `${CALL_HEADING}, reworded` }),
    ).toBeVisible();

    // "Bring back the previous page": the page that was public before is public again.
    await chair.getByRole("button", { name: "Bring back the previous page" }).click();
    await chair.getByRole("button", { name: "Yes, bring it back" }).click();
    await expect(status).toHaveText("The previous page is public again.");
    await visitor.reload();
    await expect(
      visitor.getByRole("heading", { level: 2, name: CALL_HEADING, exact: true }),
    ).toBeVisible();
    await visitor.context().close();

    // A section that a button leads to cannot be removed: the editor says which button, in
    // which section, and what to do, and sends nothing. (The draft is as it was before the
    // page before was brought back: its heading is the reworded one.)
    const REWORDED = `${CALL_HEADING}, reworded`;
    await add(/^Button$/);
    await form.getByLabel("Where the button leads").selectOption({
      label: "To another section of this page",
    });
    await form
      .getByLabel("Section", { exact: true })
      .selectOption({ label: `${REWORDED} (#text)` });
    await boxes("Words on the button")
      .getByLabel(/^English/)
      .fill("Read the call");
    await save();
    await expect(status).toHaveText(SAVED);
    await expect(sections).toHaveCount(4);
    const beforeRemoving = (await draftNow()).version;
    const refusedSaves: string[] = [];
    const watch = (request: { method(): string; url(): string }) => {
      if (request.method() === "PUT" && request.url().endsWith("/page/draft")) {
        refusedSaves.push(request.url());
      }
    };
    chair.on("request", watch);
    await chair.getByRole("button", { name: `Remove: ${REWORDED}` }).click();
    const led = sections.nth(1).locator(".notice");
    await expect(led).toContainText(
      `“${REWORDED}” cannot be removed yet: a button of the page leads to it.`,
    );
    await expect(led.locator("li")).toHaveText([
      "The button “Read the call”, in “Button (#button)”.",
    ]);
    await expect(led).toContainText(
      "Change where that button leads, or remove the button, and then remove this section.",
    );
    await expect(led.getByRole("button", { name: "Yes, remove it" })).toHaveCount(0);
    await expect(led.getByRole("button", { name: "Edit “Button (#button)”" })).toBeFocused();
    await expectAccessibleInBothThemes(chair);
    await led.getByRole("button", { name: "Close" }).click();
    await expect(chair.getByRole("button", { name: `Remove: ${REWORDED}` })).toBeFocused();
    chair.off("request", watch);
    expect(refusedSaves).toEqual([]);
    expect((await draftNow()).version).toBe(beforeRemoving);

    // The other chair removes a section while its form is open with text in it. What was
    // typed is not lost: it is the beginning of a new section, which saving puts back.
    await chair.getByRole("button", { name: "Edit: Where it is held" }).click();
    await boxes("Caption under the picture")
      .getByLabel(/^English/)
      .fill("A caption that was typed");
    const withIt = await draftNow();
    expect(
      (
        await write("draft", "PUT", {
          version: withIt.version,
          // The rest of the draft as it is: the sentence for shared links stays.
          page: {
            ...withIt.draft,
            sections: withIt.draft.sections.filter((s) => s.anchor !== "picture"),
          },
        })
      ).status(),
    ).toBe(200);
    await save();
    await chair.getByRole("button", { name: "Load the page as it is now" }).click();
    await expect(status).toHaveText(
      "“Where it is held” was removed from the page by someone else while you were editing it. What you typed is below, as a new section: save it to put the section back, at the end of the page.",
    );
    await expect(sections).toHaveCount(3);
    await expect(boxes("Caption under the picture").getByLabel(/^English/)).toHaveValue(
      "A caption that was typed",
    );
    await expect(boxes("Heading").getByLabel(/^English/)).toHaveValue("Where it is held");
    await save();
    await expect(status).toHaveText(SAVED);
    expect((await draftNow()).draft.sections.map((s) => s.anchor)).toEqual([
      "top",
      "text",
      "button",
      "picture",
    ]);

    // The conference is left without a page of its own: every section removed, and that
    // published. A conference with nothing on its page is shown as it always was.
    await chair.getByRole("button", { name: "Remove: Button (#button)" }).click();
    await chair.getByRole("button", { name: "Yes, remove it" }).click();
    await expect(sections).toHaveCount(3);
    for (let left = 3; left > 0; left--) {
      await sections
        .first()
        .getByRole("button", { name: /^Remove: / })
        .click();
      await chair.getByRole("button", { name: "Yes, remove it" }).click();
      await expect(sections).toHaveCount(left - 1);
      if (left === 3) {
        // Without its top, and with it the only way to start a proposal, the page cannot
        // be published: one sentence says what to add, and nothing is sent.
        await chair.getByRole("button", { name: "Publish", exact: true }).click();
        const incomplete = chair.locator(".page-state .notice");
        await expect(incomplete).toContainText(
          "This page cannot be published yet: add the section “Top of the page”, and a way to start a proposal (the section “Formats”, or a button that leads to the start of a proposal).",
        );
        await expect(chair.getByRole("button", { name: "Publish these changes" })).toHaveCount(0);
        await incomplete.getByRole("button", { name: "Close" }).click();
        await expect(chair.getByRole("button", { name: "Publish", exact: true })).toBeFocused();
        expect((await shown()).page?.sections.map((s) => s.anchor)).toEqual([
          "top",
          "text",
          "picture",
        ]);
      }
    }
    await chair.getByRole("button", { name: "Publish", exact: true }).click();
    await expect(chair.locator(".page-changes li")).toHaveCount(3);
    await chair.getByRole("button", { name: "Publish these changes" }).click();
    await expect(status).toHaveText("Published. The public page is now this draft.");
    expect((await shown()).page?.sections).toEqual([]);
    // Nothing that was typed and then saved, dropped or carried over to another form is
    // still kept in this browser.
    await expect.poll(() => unsavedKeys(chair)).toEqual([]);
    await chair.goto(`/en/c/${ROOM}`);
    await expect(chair.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(chair.locator(".own-page")).toHaveCount(0);
  });

  /*
   * The look of a conference (spec 06, step 3), on `files-room`, like the editor of its page
   * above: the chair chooses an accent, fonts, and sees them before saving; a colour that
   * would be hard to read is not saved, and the page says which pair fails and by how much.
   * The test leaves the conference with the look it always had.
   */
  test("a chair gives the conference a look of its own: an accent that is refused where it cannot be read, fonts from the app's list, a preview in both themes, and the way back", async ({
    browser,
  }) => {
    test.setTimeout(180_000);
    const ROOM = "files-room";
    const at = `/api/conferences/${ROOM}/look`;
    const origin = new URL(chair.url()).origin;
    type Look = { version: number; look: Record<string, unknown> };
    const lookNow = async () => (await (await chair.request.get(at)).json()) as Look;
    // Whatever an earlier attempt left is put back.
    const left = await lookNow();
    if (Object.keys(left.look).length > 0) {
      const put = await chair.request.put(at, {
        data: { version: left.version, look: {} },
        headers: { origin },
      });
      expect(put.status()).toBe(200);
    }

    await chair.goto(`/en/c/${ROOM}/manage`);
    await chair
      .getByRole("navigation", { name: "Conference management" })
      .getByRole("link", { name: "Look", exact: true })
      .click();
    await expect(chair.getByRole("heading", { level: 1, name: "Look" })).toBeVisible();
    await expect(
      chair.getByText(
        "How the conference’s pages look: an accent colour, a pair of fonts and a logo. A colour that would make text hard to read is not taken. Nothing changes until you save.",
      ),
    ).toBeVisible();
    await expectAccessibleInBothThemes(chair);
    await expectNoHorizontalScroll(chair);

    const status = chair.locator(".look-page > .status-line");
    const light = chair.getByLabel("Accent in the light theme");
    const dark = chair.getByLabel("Accent in the dark theme");
    const sample = (theme: "light" | "dark") =>
      chair.locator(`.look-sample[data-theme="${theme}"]`);
    const rgb = (el: Locator, property: "backgroundColor" | "color" | "fontFamily") =>
      el.evaluate((node, name) => getComputedStyle(node)[name], property);

    // Before anything is chosen, the sample shows the fonts the conference has: its heading
    // in the font of headings, and its text in the font of text.
    const fonts = chair.getByLabel("Fonts for headings and for text");
    await expect(fonts.locator("option").first()).toHaveText("The fonts the conference always had");
    await expect(fonts).toHaveValue("");
    const headingFont = await rgb(sample("light").locator(".look-sample-heading"), "fontFamily");
    expect(headingFont).toBe("system-ui, sans-serif");
    expect(await rgb(sample("light"), "fontFamily")).toContain("Segoe UI");
    expect(await rgb(sample("dark").locator(".look-sample-heading"), "fontFamily")).toBe(
      headingFont,
    );
    // Beside the button that saves, before anything is saved: a look has no draft.
    const saveLook = chair.getByRole("button", { name: "Save the look" });
    await expect(saveLook).toHaveAccessibleDescription(
      "A look has no draft: once saved, everyone sees it at once.",
    );
    await expect(chair.locator("#look-save-note")).toBeVisible();

    // A pale yellow cannot be read as a link on the light grounds: said, pair by pair, with
    // what it measures and what text needs; and not saved.
    await chair.getByLabel("Use an accent colour of the conference’s own").check();
    await light.fill("#ffe98a");
    await dark.fill("#f2b8dc");
    const problems = chair.locator(".look-problems li");
    await expect(problems).toHaveText([
      /^Light theme: links and numbers in this colour on the page’s background have a contrast of 1\.\d to 1\. Text needs 4\.5 to 1\.$/,
      /^Light theme: links and numbers in this colour on a card have a contrast of 1\.\d to 1\. Text needs 4\.5 to 1\.$/,
      /^Light theme: links and numbers in this colour on a shaded panel have a contrast of 1\.\d to 1\. Text needs 4\.5 to 1\.$/,
    ]);
    // The preview shows it all the same: that is what it is for.
    expect(await rgb(sample("light").locator(".look-sample-button"), "backgroundColor")).toBe(
      "rgb(255, 233, 138)",
    );
    await chair.getByRole("button", { name: "Save the look" }).click();
    // What is wrong takes the focus, and nothing was sent.
    const refusal = chair.locator(".look-page form > [role=alert]");
    await expect(refusal).toBeFocused();
    await expect(refusal).toContainText("This colour cannot be saved yet");
    expect((await lookNow()).look).toEqual({});
    await expectAccessibleInBothThemes(chair);

    // A logo is added from the device, and its upload takes a while. The chair goes on
    // choosing meanwhile: a colour that can be read in both themes, and fonts from the
    // app's own list. When the logo arrives, what was chosen meanwhile is still chosen.
    const slowUpload = `**/api/conferences/${ROOM}/page/images`;
    await chair.route(slowUpload, async (route) => {
      await new Promise((done) => setTimeout(done, 1500));
      await route.continue();
    });
    const logoField = chair.getByRole("group", { name: "Logo in the header" });
    await logoField.getByLabel(/^Or add a picture from this device/).setInputFiles({
      name: "mark.png",
      mimeType: "image/png",
      buffer: pngOf(64, 24, [122, 31, 92]),
    });
    await logoField.getByLabel("What the new picture shows").fill("The mark of a made-up meeting");
    await logoField.getByRole("button", { name: "Add the picture" }).click();
    await light.fill("#7a1f5c");
    await expect(problems).toHaveCount(0);
    await fonts.selectOption({ label: "Brygada 1918 for headings, Schibsted Grotesk for text" });
    await expect(sample("light").locator("img.conference-logo")).toHaveAttribute(
      "alt",
      "The mark of a made-up meeting",
    );
    await chair.unroute(slowUpload);
    await expect(fonts).toHaveValue("serif");
    await expect(light).toHaveValue("#7a1f5c");
    await expect(problems).toHaveCount(0);
    expect(await rgb(sample("light").locator(".look-sample-button"), "backgroundColor")).toBe(
      "rgb(122, 31, 92)",
    );
    expect(await rgb(sample("dark").locator(".look-sample-button"), "backgroundColor")).toBe(
      "rgb(242, 184, 220)",
    );
    expect(await rgb(sample("light").locator(".look-sample-heading"), "fontFamily")).toContain(
      "Brygada 1918",
    );
    // Not saved yet: the page itself still wears what it wore.
    const saveButton = chair.getByRole("button", { name: "Save the look" });
    expect(await rgb(saveButton, "backgroundColor")).not.toBe("rgb(122, 31, 92)");
    await saveButton.click();
    await expect(status).toHaveText("Saved. The conference’s pages wear this look now.");
    await expect(status).toBeFocused();
    expect((await lookNow()).look).toEqual({
      accent: { light: "#7a1f5c", dark: "#f2b8dc" },
      fonts: "serif",
      logo: expect.stringMatching(/^[0-9a-f-]{36}$/),
    });
    // The frame wears it at once: its buttons, and its headings.
    await expect.poll(() => rgb(saveButton, "backgroundColor")).toBe("rgb(122, 31, 92)");
    expect(await rgb(chair.getByRole("heading", { level: 1 }), "fontFamily")).toContain(
      "Brygada 1918",
    );
    await expectAccessibleInBothThemes(chair);

    // Everyone sees it, on the conference's pages, in the theme their device asks for; no
    // font comes from anywhere but the app.
    const visitor = await newPhone(browser);
    const elsewhere: string[] = [];
    visitor.on("request", (request) => {
      if (new URL(request.url()).origin !== origin) elsewhere.push(request.url());
    });
    await visitor.goto(`/en/c/${ROOM}`);
    const heading = visitor.getByRole("heading", { level: 1 });
    await expect(heading).toBeVisible({ timeout: 20_000 });
    const accent = () =>
      visitor.evaluate(() =>
        getComputedStyle(document.querySelector(".shell") as Element)
          .getPropertyValue("--accent")
          .trim(),
      );
    await expect.poll(accent).toBe("#7a1f5c");
    expect(await rgb(heading, "fontFamily")).toContain("Brygada 1918");
    await visitor.emulateMedia({ colorScheme: "dark" });
    await expect.poll(accent).toBe("#f2b8dc");
    await visitor.emulateMedia({ colorScheme: "light" });
    await expectAccessibleInBothThemes(visitor);
    expect(elsewhere).toEqual([]);
    // A conference that chose nothing looks as it did.
    await visitor.goto(`/en/c/${CALL}`);
    await expect(visitor.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(visitor.locator(".shell")).not.toHaveAttribute("data-look");
    await visitor.context().close();

    // And back to the look the conference had.
    await chair.getByRole("button", { name: "Go back to the look the conference had" }).click();
    await expect(status).toHaveText("The conference’s pages look as they did before.");
    expect((await lookNow()).look).toEqual({});
    await expect(chair.locator(".shell")).not.toHaveAttribute("data-look");
  });

  test("a chair sees what awaits a decision, records one on the proposal's page, changes it and takes it back", async () => {
    test.slow();
    const origin = new URL(chair.url()).origin;
    const before = await decisionsOf();
    const waitingBefore = await waitingAt();
    // As it was seeded (or as a first attempt of this test left it): nothing recorded for the
    // four talks this chair manages, and the co-chair's decision for the chair's own.
    expect(before.pools[0]?.items.map((x) => [x.title, x.recorded])).toEqual([
      [TALKS.two, null],
      [TALKS.one, null],
      [TALKS.waits, null],
      [TALKS.none, null],
    ]);
    expect(waitingBefore).toMatchObject({ canSend: true, accepted: 1, waitlisted: 0, rejected: 0 });

    // From "Manage conference" to the Decisions page, by the menu.
    await chair.goto(`/en/c/${ROOM}/manage`);
    const link = chair.getByRole("link", { name: "Decisions", exact: true });
    await expectTouchTarget(link);
    await link.click();
    await expect(chair).toHaveURL(new RegExp(`/en/c/${ROOM}/decisions$`));
    // A new page: its heading takes focus.
    await expect(chair.getByRole("heading", { level: 1, name: "Decisions" })).toBeFocused();
    await expect(
      chair.getByText(
        "Every proposal that still awaits a decision, under the committee that reviews it. Those with no decision yet come first. To record a decision, open the proposal: its reviews are on the same page. Recording tells nobody. A proposal that was told “accepted” or “not accepted” is no longer listed here: find it on “Submissions”, by its status.",
      ),
    ).toBeVisible();
    // The chair's own talk is not listed, and the page says that one is not.
    await expect(
      chair.getByText("1 proposal is not listed: it is your own, or you have a conflict with it."),
    ).toBeVisible();
    await expect(chair.getByText(TALKS.own)).toHaveCount(0);

    // What waits to be sent is said at the top, with the step that sends it. It counts the
    // decision a co-chair recorded for the chair's own talk, and names nothing.
    const sending = chair.getByRole("region", { name: "Send the decisions" });
    await expect(
      sending.getByText(
        "Sending tells the authors. Every decision that is recorded and not sent yet goes out, for the whole conference: the proposal gets its new status, and its owner and confirmed co-authors get an email with the outcome and the reviewers' comments for the authors.",
      ),
    ).toBeVisible();
    await expect(
      sending.getByText("Waiting to be sent: 1 accepted, 0 for the waiting list, 0 not accepted."),
    ).toBeVisible();
    const open = sending.getByRole("button", { name: "Send the decisions" });
    await expectTouchTarget(open);

    // By committee: each proposal with its format, its reviews and what they recommend.
    const scientific = chair.getByRole("region", { name: "Scientific committee" });
    await expect(
      scientific.getByText("4 proposals await a decision. 4 have no decision yet."),
    ).toBeVisible();
    const cards = scientific.locator(".cards > li");
    await expect(cards.locator("h3")).toHaveText([TALKS.two, TALKS.one, TALKS.waits, TALKS.none]);
    const card = (title: string) => cards.filter({ hasText: title });
    await expect(card(TALKS.two)).toContainText("Individual talk");
    await expect(card(TALKS.two)).toContainText("No decision yet");
    await expect(card(TALKS.two)).toContainText("Reviews sent: 2 of 3 · 1 accept, 1 unsure");
    await expect(card(TALKS.one)).toContainText("Reviews sent: 1 of 3 · 1 reject");
    await expect(card(TALKS.none)).toContainText("No review was sent.");
    await expect(
      chair
        .getByRole("region", { name: "Artistic committee" })
        .getByText("No proposal of this committee awaits a decision."),
    ).toBeVisible();
    // No reviewer is named here, and nothing a reviewer wrote: that is on the proposal's page.
    await expect(chair.locator("main")).not.toContainText("Fictional First Reviewer");
    await expect(chair.locator("main")).not.toContainText("Made-up comments");
    await expectTouchTarget(card(TALKS.two).getByRole("link", { name: TALKS.two }));
    await expectAccessibleInBothThemes(chair);
    await atBothWidths(() => expectNoHorizontalScroll(chair));

    // The proposal's page: the decision above its reviewers, with what they recommend.
    const id = await talkId(TALKS.two);
    await card(TALKS.two).getByRole("link", { name: TALKS.two }).click();
    await expect(chair).toHaveURL(new RegExp(`/en/s/${id}#decision$`));
    const section = chair.getByRole("region", { name: "Decision" });
    await expect(section.getByRole("heading", { level: 2, name: "Decision" })).toBeFocused();
    await expect(
      section.getByText(
        "Recording a decision here tells nobody. The authors are told when the chairs send the decisions, on the Decisions page. Until then you can change it or take it back.",
      ),
    ).toBeVisible();
    await expect(
      section.getByText(
        "Reviews sent: 2 of 3. Recommendations: 1 accept, 1 unsure. The reviews themselves are under “Reviewers”, below.",
      ),
    ).toBeVisible();
    await expect(section.getByText("No decision is recorded for this proposal.")).toBeVisible();
    const choices = section.getByRole("group", { name: "Decision for this proposal" });
    await expect(choices.locator("label")).toHaveText([
      "Accept",
      "Put on the waiting list",
      "Reject",
    ]);
    for (const label of await choices.locator("label").all()) await expectTouchTarget(label);
    const record = section.getByRole("button", { name: "Record this decision" });
    await expectTouchTarget(record);
    await expect(section.getByRole("button", { name: "Take the decision back" })).toHaveCount(0);
    // The reviews are beside it, as they were: each one in full, under who wrote it.
    const reviewers = chair.getByRole("region", { name: "Reviewers" });
    await expect(
      reviewers.getByRole("group", { name: "Review by Fictional First Reviewer" }),
    ).toContainText("Made-up comments for the authors, number one.");
    await expectAccessibleInBothThemes(chair);
    await atBothWidths(() => expectNoHorizontalScroll(chair));

    // Nothing chosen: nothing is recorded, and the page says what to do.
    const said = section.getByRole("status");
    await record.click();
    await expect(said).toHaveText("Choose one of the decisions first.");
    await expect(said).toBeFocused();
    // Recorded: the page says so there, and that nobody was told.
    await choices.getByRole("radio", { name: "Reject" }).check();
    await record.click();
    await expect(said).toHaveText("Recorded: reject. Nobody was told.");
    await expect(said).toBeFocused();
    await expect(
      section.getByText(
        "Recorded, and not sent yet: reject. It is sent with the others, on the Decisions page.",
      ),
    ).toBeVisible();
    await expect(choices.getByRole("radio", { name: "Reject" })).toBeChecked();
    // Nobody was told indeed: the proposal reads "Submitted" as before, and no email was made.
    await expect(chair.locator("article .badge").first()).toHaveText("Submitted");
    for (const kind of ["decision_accepted", "decision_waitlisted", "decision_rejected"]) {
      expect(await mailOf(kind, AUTHORS.first), kind).toBeNull();
    }
    // Changed, by the same form.
    const change = section.getByRole("button", { name: "Change the decision" });
    const takeBack = section.getByRole("button", { name: "Take the decision back" });
    await expectTouchTarget(change);
    await expectTouchTarget(takeBack);
    await choices.getByRole("radio", { name: "Accept" }).check();
    await change.click();
    await expect(said).toHaveText("Recorded: accept. Nobody was told.");
    await expect(
      section.getByText("Recorded, and not sent yet: accept.", { exact: false }),
    ).toBeVisible();
    await expectAccessibleInBothThemes(chair);

    // Back on the Decisions page it is listed after those with no decision, and counted.
    await section.getByRole("link", { name: "All decisions" }).click();
    await expect(chair.getByRole("heading", { level: 1, name: "Decisions" })).toBeFocused();
    await expect(
      scientific.getByText("4 proposals await a decision. 3 have no decision yet."),
    ).toBeVisible();
    await expect(cards.locator("h3")).toHaveText([TALKS.one, TALKS.waits, TALKS.none, TALKS.two]);
    await expect(card(TALKS.two)).toContainText("Recorded: accept");
    await expect(card(TALKS.two)).toContainText("Not sent yet.");
    await expect(
      sending.getByText("Waiting to be sent: 2 accepted, 0 for the waiting list, 0 not accepted."),
    ).toBeVisible();

    // "Send the decisions" sends nothing: it asks, in its place, with the numbers and the
    // email for each outcome as it will be sent.
    await open.click();
    await expect(
      sending.getByRole("heading", { level: 3, name: "Send these decisions?" }),
    ).toBeFocused();
    await expect(open).toHaveCount(0);
    await expect(sending.locator(".send-numbers li")).toHaveText([
      "Proposals that will be told “accepted”: 2",
      "Proposals that will be told “on the waiting list”: 0",
      "Proposals that will be told “not accepted”: 0",
      // The two authors of the talk with two reviews, and the chair, whose own talk it counts.
      "People who will be emailed: 3",
      "Proposals with no decision yet, which will be told nothing: 3",
    ]);
    await expect(
      sending.getByText(
        "These numbers count every decision recorded at the conference, also for proposals you are not shown because they are your own or you have a conflict with them.",
      ),
    ).toBeVisible();
    await expect(
      sending.getByText(
        "A sent “accepted” or “not accepted” is final: it cannot be changed here afterwards. A proposal on the waiting list can be given a new decision later.",
      ),
    ).toBeVisible();
    await expect(
      sending.getByText(
        "These are the emails, with a made-up title and made-up comments. Each person gets theirs in their own language; this is the English text.",
      ),
    ).toBeVisible();
    const previews = sending.locator("figure.email-preview");
    await expect(previews.locator("figcaption")).toHaveText([
      "The email for “accepted”",
      "The email for “on the waiting list”",
      "The email for “not accepted”",
    ]);
    const settings = (await stored(chair, ROOM)).config;
    const conference = settings.title.en ?? "";
    // A preview's made-up proposal has the conference's first format, as on the settings screen.
    const format = settings.submissionTypes[0]?.name.en ?? "";
    await expect(previews.locator(".email-subject")).toHaveText([
      `${conference}: your proposal has been accepted`,
      `${conference}: your proposal is on the waiting list`,
      `${conference}: your proposal was not accepted`,
    ]);
    await expect(previews.nth(0).locator(".email-body")).toHaveText(
      [
        `The chairs of ${conference} have accepted your proposal "A made-up title" (${format}).`,
        // Every line of a reviewer's comment is quoted, and the line above them says so.
        "The lines that begin with > are comments from the reviewers, in the words they wrote:",
        "Reviewer 1:\n> A made-up comment: the argument is clear, and the examples carry it.",
        "Reviewer 2:\n> Another made-up comment, in two paragraphs.\n>\n> The second one asks for a word about the method.",
        "You can also read this on the proposal's page:",
        `${origin}/en/s/…`,
      ].join("\n\n"),
      { useInnerText: true },
    );
    const yes = sending.getByRole("button", { name: "Yes, send them" });
    const no = sending.getByRole("button", { name: "No, go back" });
    await expectTouchTarget(yes);
    await expectTouchTarget(no);
    await expectAccessibleInBothThemes(chair);
    await atBothWidths(() => expectNoHorizontalScroll(chair));
    // "No, go back": nothing was sent, and the button has the focus again.
    await no.click();
    await expect(open).toBeFocused();
    expect((await waitingAt()).accepted).toBe(2);
    expect(await mailOf("decision_accepted", AUTHORS.first)).toBeNull();

    // Taken back on the proposal's page: it is as if none had been recorded.
    await chair.goto(`/en/s/${id}#decision`);
    await expect(section.getByRole("heading", { level: 2, name: "Decision" })).toBeFocused();
    await takeBack.click();
    await expect(said).toHaveText("The decision was taken back. Nobody was told.");
    await expect(said).toBeFocused();
    await expect(section.getByText("No decision is recorded for this proposal.")).toBeVisible();
    await expect(takeBack).toHaveCount(0);
    await expect(choices.getByRole("radio", { checked: true })).toHaveCount(0);
    // All of it is as it was found.
    expect(await decisionsOf()).toEqual(before);
    expect(await waitingAt()).toEqual(waitingBefore);

    // The three emails are among those a chair can reword, each with when it is sent, what it
    // may name, and the email as it would be sent. Nothing is saved here.
    await chair.goto(`/en/c/${ROOM}/settings`);
    await expect(
      chair.getByRole("heading", { level: 1, name: "Conference settings" }),
    ).toBeVisible();
    for (const [name, when] of [
      [
        "Decision: accepted, to the authors",
        "Sent to the owner and to every confirmed co-author of a proposal when the chairs send the decisions and the proposal is accepted. Nobody can turn this email off. In its standard text it carries the reviewers' comments for the authors. It never carries a reviewer's name, a score, a recommendation or a note for the chairs.",
      ],
      [
        "Decision: on the waiting list, to the authors",
        "Sent to the owner and to every confirmed co-author of a proposal when the chairs send the decisions and the proposal is put on the waiting list. Nobody can turn this email off. When a new decision is sent for that proposal later, they get the email for that outcome.",
      ],
      [
        "Decision: not accepted, to the authors",
        "Sent to the owner and to every confirmed co-author of a proposal when the chairs send the decisions and the proposal is not accepted. Nobody can turn this email off. In its standard text it carries the reviewers' comments for the authors. It never carries a reviewer's name, a score, a recommendation or a note for the chairs.",
      ],
    ] as const) {
      const email = await openPool(chair, name);
      await expect(email.locator("p.meta").first()).toHaveText(when);
      await expect(email.locator(".placeholders dt")).toHaveText([
        "{title}",
        "{format}",
        "{conference}",
        "{comments}",
        "{link}",
      ]);
    }
    const accepted = await openPool(chair, "Decision: accepted, to the authors");
    await expect(accepted.locator(".placeholders dd")).toHaveText([
      "the proposal's title",
      "the proposal's format",
      "the conference's title",
      "the reviewers' comments for the authors, each under “Reviewer 1”, “Reviewer 2” and so on, with “>” before every line to mark it as their words, and without names or scores; where there are none, one sentence that says so. You can leave it out: the proposal's page shows them too.It cannot go in the subject.",
      "the link to the proposalThe text must contain it, and it cannot go in the subject.",
    ]);
    const english = accepted.getByRole("group", { name: "English" });
    await expect(english.getByLabel("Subject (English)")).toHaveValue(
      "{conference}: your proposal has been accepted",
    );
    await expect(english.locator(".email-body")).toContainText(
      "Reviewer 1:\n> A made-up comment: the argument is clear, and the examples carry it.\n\nReviewer 2:\n> ",
    );
    await expect(english.getByText("This is the standard text.")).toBeVisible();
    // A text without the link, and a subject with the comments, are refused where they are typed.
    const subject = english.getByLabel("Subject (English)");
    const body = english.getByLabel("Text (English)");
    const standard = { subject: await subject.inputValue(), body: await body.inputValue() };
    await body.fill("Yes: {title}.\n\n{comments}");
    await subject.fill("{conference}: {comments}");
    await chair.getByRole("button", { name: "Review changes" }).click();
    await expect(english.locator(".field-error")).toContainText([
      "The subject cannot contain {comments}. Only the text can.",
      "The text must contain {link}.",
    ]);
    // Without the comments it is taken: the preview shows the email as it would then be sent.
    await subject.fill(standard.subject);
    await body.fill("Yes: {title}.\n\n{link}");
    await expect(english.locator(".email-body")).toHaveText(
      `Yes: A made-up title.\n\n${origin}/en/s/…`,
      { useInnerText: true },
    );
    await body.fill(standard.body);
    await expect(english.getByText("This is the standard text.")).toBeVisible();
    await expectAccessibleInBothThemes(chair);
    await expectNoHorizontalScroll(chair);
    await chair.getByRole("button", { name: "Review changes" }).click();
    await expect(chair.getByRole("status")).toHaveText("Nothing has been changed.");
    await expect.poll(() => unsavedKeys(chair)).toEqual([]);

    // In Spanish and in Portuguese: the page, the section of a proposal, and the emails' names.
    for (const [lang, title, sendTitle, decision, names] of [
      [
        "es",
        "Decisiones",
        "Enviar las decisiones",
        "Decisión",
        [
          "Decisión: aceptada, para las personas autoras",
          "Decisión: en lista de espera, para las personas autoras",
          "Decisión: no aceptada, para las personas autoras",
        ],
      ],
      [
        "pt",
        "Decisões",
        "Enviar as decisões",
        "Decisão",
        [
          "Decisão: aceite, para as pessoas autoras",
          "Decisão: em lista de espera, para as pessoas autoras",
          "Decisão: não aceite, para as pessoas autoras",
        ],
      ],
    ] as const) {
      await chair.goto(`/${lang}/c/${ROOM}/decisions`);
      await expect(chair.getByRole("heading", { level: 1, name: title })).toBeVisible();
      const part = chair.getByRole("region", { name: sendTitle });
      await part.getByRole("button", { name: sendTitle }).click();
      await expect(part.locator("figure.email-preview")).toHaveCount(3);
      await expect(part.locator(".email-body").first()).toContainText(
        lang === "es" ? "Revisión 1:" : "Revisão 1:",
      );
      await atBothWidths(() => expectNoHorizontalScroll(chair));
      await chair.goto(`/${lang}/s/${id}#decision`);
      await expect(chair.getByRole("region", { name: decision }).getByRole("radio")).toHaveCount(3);
      await atBothWidths(() => expectNoHorizontalScroll(chair));
      await chair.goto(`/${lang}/c/${ROOM}/settings`);
      for (const name of names) {
        await expect(chair.locator("summary", { hasText: name })).toHaveCount(1);
      }
    }
    expect(await decisionsOf()).toEqual(before);
  });

  test("a chair sends the decisions after a confirmation; the authors get them with the reviewers' comments, and a waitlisted proposal is accepted afterwards", async () => {
    test.slow();
    const origin = new URL(chair.url()).origin;
    const post = (path: string, method: "PUT" | "POST", data: unknown) =>
      chair.request.fetch(path, { method, headers: { origin }, data });
    const ids = {
      two: await talkId(TALKS.two),
      one: await talkId(TALKS.one),
      waits: await talkId(TALKS.waits),
      none: await talkId(TALKS.none),
    };
    const conference = (await stored(chair, ROOM)).config.title.en ?? "";
    const format = (await stored(chair, ROOM)).config.submissionTypes[0]?.name.en ?? "";

    // Two decisions, each recorded on its proposal's page.
    await recordOnPage(ids.two, "Accept", "Recorded: accept. Nobody was told.");
    await recordOnPage(ids.one, "Reject", "Recorded: reject. Nobody was told.");

    await chair.goto(`/en/c/${ROOM}/decisions`);
    const sending = chair.getByRole("region", { name: "Send the decisions" });
    // (The second "accepted" is the chair's own talk, which a co-chair decided: counted here,
    // and never listed or named.)
    await expect(
      sending.getByText("Waiting to be sent: 2 accepted, 0 for the waiting list, 1 not accepted."),
    ).toBeVisible();

    // Behind the page, as another chair would: a third decision is recorded, and the email for
    // "not accepted" is reworded. (No other test reads this conference's emails.) The fourth
    // talk gets no decision.
    const REWORDED =
      "[Reworded by a browser test] {title} ({format}) was not accepted.\n\n{comments}\n\n{link}";
    const settings = await stored(chair, ROOM);
    const worded = await chair.request.put(`/api/conferences/${ROOM}/config`, {
      headers: { origin, "if-match": `"${settings.token}"` },
      data: {
        ...settings.config,
        messages: { ...settings.config.messages, decision_rejected: { body: { en: REWORDED } } },
      },
    });
    expect(worded.status()).toBe(200);
    const third = `/api/conferences/${ROOM}/decisions/submissions/${ids.waits}`;
    expect((await post(third, "PUT", { outcome: "waitlisted" })).status()).toBe(204);

    // The button reads the page again: the confirmation says what waits now, and shows the
    // email as it is worded now, not what the page read when it was opened.
    const open = sending.getByRole("button", { name: "Send the decisions" });
    await open.click();
    await expect(
      sending.getByRole("heading", { level: 3, name: "Send these decisions?" }),
    ).toBeFocused();
    const numbers = sending.locator(".send-numbers li");
    await expect(numbers).toHaveText([
      "Proposals that will be told “accepted”: 2",
      "Proposals that will be told “on the waiting list”: 1",
      "Proposals that will be told “not accepted”: 1",
      "People who will be emailed: 3",
      "Proposals with no decision yet, which will be told nothing: 1",
    ]);
    // The email that was reworded meanwhile is previewed as it will be sent.
    await expect(sending.locator("figure.email-preview .email-body").nth(2)).toContainText(
      `[Reworded by a browser test] A made-up title (${format}) was not accepted.\n\nThe lines that begin with > are comments from the reviewers, in the words they wrote:\n\nReviewer 1:\n> A made-up comment`,
    );

    // Another chair changes a decision meanwhile (here, this chair's own session, behind the
    // page): what would be sent is no longer what the confirmation shows. Nothing is sent, and
    // the confirmation shows what waits now, to be read again.
    const elsewhere = `/api/conferences/${ROOM}/decisions/submissions/${ids.one}`;
    expect((await post(elsewhere, "PUT", { outcome: "accepted" })).status()).toBe(204);
    const yes = sending.getByRole("button", { name: "Yes, send them" });
    await yes.click();
    const note = sending.locator("form.confirm").getByRole("status");
    await expect(note).toHaveText(
      "Nothing was sent: what is waiting is no longer what this confirmation showed. It now shows what is waiting. Read it again, then send.",
    );
    await expect(numbers.nth(0)).toHaveText("Proposals that will be told “accepted”: 3");
    await expect(numbers.nth(2)).toHaveText("Proposals that will be told “not accepted”: 0");
    for (const kind of ["decision_accepted", "decision_waitlisted", "decision_rejected"]) {
      expect(await mailOf(kind, AUTHORS.first), kind).toBeNull();
    }
    await expectAccessibleInBothThemes(chair);
    // Put back, and confirmed again as it is now: once more the page had the older numbers.
    expect((await post(elsewhere, "PUT", { outcome: "rejected" })).status()).toBe(204);
    await yes.click();
    await expect(numbers.nth(0)).toHaveText("Proposals that will be told “accepted”: 2");
    await expect(numbers.nth(2)).toHaveText("Proposals that will be told “not accepted”: 1");

    // Confirmed with the numbers as they are: sent. The page says what was sent, there.
    await yes.click();
    const said = sending.locator("> .status-line");
    await expect(said).toHaveText(
      "The decisions were sent. Accepted: 2. On the waiting list: 1. Not accepted: 1. People emailed: 3.",
    );
    await expect(said).toBeFocused();
    await expect(sending.getByText("No decision is waiting to be sent.")).toBeVisible();
    await expect(sending.getByRole("button", { name: "Send the decisions" })).toHaveCount(0);
    // What still awaits a decision: the talk nobody reviewed, and the one on the waiting list.
    const scientific = chair.getByRole("region", { name: "Scientific committee" });
    await expect(
      scientific.getByText("2 proposals await a decision. 1 has no decision yet."),
    ).toBeVisible();
    const cards = scientific.locator(".cards > li");
    await expect(cards.locator("h3")).toHaveText([TALKS.none, TALKS.waits]);
    await expect(cards.nth(1)).toContainText("On the waiting list");
    await expect(cards.nth(1)).toContainText("The authors were told.");
    await expectAccessibleInBothThemes(chair);
    await atBothWidths(() => expectNoHorizontalScroll(chair));

    // The emails, read from the test outbox. The first author owns the accepted talk and the
    // one that was not accepted; the second is the co-author of the first and owns the one on
    // the waiting list.
    const acceptedMail = await mailOf("decision_accepted", AUTHORS.first);
    expect(acceptedMail?.subject).toBe(`${conference}: your proposal has been accepted`);
    const text = acceptedMail?.text ?? "";
    expect(
      text.startsWith(
        `The chairs of ${conference} have accepted your proposal "${TALKS.two}" (Individual talk).\n\nThe lines that begin with > are comments from the reviewers, in the words they wrote:\n\nReviewer 1:\n> Made-up comments for the authors, number `,
      ),
    ).toBe(true);
    // Both reviewers' comments, each under a number, every line quoted, with their line breaks.
    for (const said of ["number one.", "number two."]) {
      expect(text).toContain(
        `> Made-up comments for the authors, ${said}\n>\n> A second paragraph of them, to show that line breaks are kept.`,
      );
    }
    expect(text).toContain("\n\nReviewer 2:\n> Made-up comments for the authors, number ");
    expect(
      text.endsWith(
        `\n\nYou can also read this on the proposal's page:\n\n${origin}/en/s/${ids.two}`,
      ),
    ).toBe(true);
    // Never who reviewed, what they scored or recommended, or what they told the chairs.
    for (const hidden of [
      "Fictional First Reviewer",
      "Fictional Second Reviewer",
      "decisions-room-reviewer",
      "note for the chairs",
      "Recommendation",
      "unsure",
      "Clarity",
      "of 5",
    ]) {
      expect(text, hidden).not.toContain(hidden);
    }
    // The co-author who confirmed gets the same email.
    expect((await mailOf("decision_accepted", AUTHORS.second))?.text).toBe(text);
    // Not accepted, in the chairs' own words, with that talk's one review.
    const rejectedMail = await mailOf("decision_rejected", AUTHORS.first);
    expect(rejectedMail?.subject).toBe(`${conference}: your proposal was not accepted`);
    expect(rejectedMail?.text).toBe(
      [
        `[Reworded by a browser test] ${TALKS.one} (Individual talk) was not accepted.`,
        "The lines that begin with > are comments from the reviewers, in the words they wrote:",
        "Reviewer 1:\n> Made-up comments for the authors, number three.\n>\n> A second paragraph of them, to show that line breaks are kept.",
        `${origin}/en/s/${ids.one}`,
      ].join("\n\n"),
    );
    const waitlistedMail = await mailOf("decision_waitlisted", AUTHORS.second);
    expect(waitlistedMail?.subject).toBe(`${conference}: your proposal is on the waiting list`);
    expect(waitlistedMail?.text).toContain(
      `have put your proposal "${TALKS.waits}" (Individual talk) on the waiting list. It is not accepted so far, and it may still be: you will get another email when they decide.`,
    );
    expect(waitlistedMail?.text).toContain("number four.");
    // No reviewer is told anything, and the author of the undecided talk only of the others.
    for (const kind of ["decision_accepted", "decision_waitlisted", "decision_rejected"]) {
      for (const reviewer of ["decisions-room-reviewer-1", "decisions-room-reviewer-2"]) {
        expect(await mailOf(kind, `${reviewer}@example.org`), `${kind} ${reviewer}`).toBeNull();
      }
    }
    expect(await mailOf("decision_rejected", AUTHORS.second)).toBeNull();

    // What an author reads from then on. The chair is the author of their own talk, whose
    // decision a co-chair recorded and this send sent: on its page they are its owner, and
    // read the decision and the comments, and nothing of who reviewed.
    const ownMail = await mailOf("decision_accepted", "chair@example.org");
    // (It comes in the first language of the chair's profile, whichever that is.)
    const own = /\/(?:en|es|pt)\/s\/([0-9a-f-]{36})$/.exec(ownMail?.text ?? "")?.[1] ?? "";
    expect(ownMail?.text).toContain(TALKS.own);
    expect(ownMail?.text).toContain("Made-up comments for the authors, number five.");
    await chair.goto(`/en/s/${own}`);
    await expect(chair.getByRole("heading", { level: 1, name: TALKS.own })).toBeVisible();
    await expect(chair.locator("article .badge").first()).toHaveText("Accepted");
    await expect(
      chair.getByText("A decision on this proposal was sent: it can no longer be edited."),
    ).toBeVisible();
    const decided = chair.getByRole("region", { name: "Decision" });
    await expect(decided.getByText("This proposal has been accepted.")).toBeVisible();
    await expect(decided.getByText(/^The chairs sent this decision on .+\.$/)).toBeVisible();
    await expect(
      decided.getByRole("heading", { level: 3, name: "Comments from the reviewers" }),
    ).toBeVisible();
    await expect(
      decided.getByText(
        "The reviewers wrote these comments for the authors. Reviewers are not named.",
      ),
    ).toBeVisible();
    await expect(decided.getByRole("heading", { level: 4 })).toHaveText(["Reviewer 1"]);
    await expect(decided.locator(".review-text")).toHaveText(
      "Made-up comments for the authors, number five.\n\nA second paragraph of them, to show that line breaks are kept.",
      { useInnerText: true },
    );
    // No reviewer, no score, no note, and nothing a chair has: no reviewers, nothing to record.
    const page = chair.locator("main");
    for (const hidden of ["Fictional First Reviewer", "note for the chairs", "Recommendation"]) {
      await expect(page).not.toContainText(hidden);
    }
    await expect(chair.getByRole("region", { name: "Reviewers" })).toHaveCount(0);
    await expect(chair.getByRole("radio", { name: "Accept" })).toHaveCount(0);
    // An accepted proposal is withdrawn by writing to the conference.
    await expect(
      chair.getByText(/^This proposal can no longer be withdrawn here\. To withdraw it, write to /),
    ).toBeVisible();
    await expectAccessibleInBothThemes(chair);
    await atBothWidths(() => expectNoHorizontalScroll(chair));
    // "My submissions" says it too.
    await chair.goto("/en/my");
    await expect(
      chair.locator(".card").filter({ hasText: TALKS.own }).locator(".badge"),
    ).toHaveText("Accepted");

    // For the chairs, a sent accept is final: the page says what the authors were told, and
    // offers nothing more to record. The proposal takes no new reviewer either.
    await chair.goto(`/en/s/${ids.two}#decision`);
    const section = chair.getByRole("region", { name: "Decision" });
    await expect(
      section.getByText(
        /^The authors were told on .+: “Accepted”\. That is final here: no other decision can be recorded for this proposal\.$/,
      ),
    ).toBeVisible();
    await expect(section.getByRole("radio")).toHaveCount(0);
    await expect(section.getByRole("button")).toHaveCount(0);
    // Nothing is said there of what no longer applies.
    await expect(section.getByText("Recording a decision here tells nobody.")).toHaveCount(0);
    await expect(section.getByText("No decision is recorded for this proposal.")).toHaveCount(0);
    await expect(
      chair
        .getByRole("region", { name: "Reviewers" })
        .getByText(
          "This proposal takes no new reviewers: it was withdrawn, or its decision was sent to the authors. You can still remove a reviewer it has.",
        ),
    ).toBeVisible();
    await expectAccessibleInBothThemes(chair);
    // The export says what is decided, whether it was sent, and how many reviews were sent.
    const csv = await (
      await chair.request.get(
        `/api/conferences/${ROOM}/submissions.csv?status=submitted,accepted,waitlisted,rejected`,
      )
    ).text();
    expect(csv.split("\r\n")[0]).toContain('"status","decision","decision_sent","reviews_sent"');
    expect(csv).toContain(`"${ids.two}","accepted","accepted","yes","2"`);
    expect(csv).toContain(`"${ids.one}","rejected","rejected","yes","1"`);
    expect(csv).toContain(`"${ids.waits}","waitlisted","waitlisted","yes","1"`);
    expect(csv).toContain(`"${ids.none}","submitted","","","0"`);

    // A proposal on the waiting list is given the decision that ends it, by the same two
    // steps: recorded on its page, where only an accept or a reject is offered, and then sent.
    await chair.goto(`/en/s/${ids.waits}#decision`);
    await expect(
      section.getByText(
        /^The authors were told on .+: “On the waiting list”\. You can record the decision that ends the waiting list, accept or reject\. It is sent like the first one\.$/,
      ),
    ).toBeVisible();
    await expect(
      section.getByRole("group", { name: "Decision for this proposal" }).locator("label"),
    ).toHaveText(["Accept", "Reject"]);
    // One was sent: the page does not say that none is recorded.
    await expect(section.getByText("No decision is recorded for this proposal.")).toHaveCount(0);
    await expectAccessibleInBothThemes(chair);
    await recordOnPage(ids.waits, "Accept", "Recorded: accept. Nobody was told.");
    // Until it is sent, its author was told "waiting list" and nothing else.
    expect((await mailOf("decision_accepted", AUTHORS.second))?.text).toBe(text);
    await chair.goto(`/en/c/${ROOM}/decisions`);
    await expect(cards.filter({ hasText: TALKS.waits })).toContainText("On the waiting list");
    await expect(cards.filter({ hasText: TALKS.waits })).toContainText("Recorded: accept");
    await open.click();
    await expect(numbers).toHaveText([
      "Proposals that will be told “accepted”: 1",
      "Proposals that will be told “on the waiting list”: 0",
      "Proposals that will be told “not accepted”: 0",
      "People who will be emailed: 1",
      "Proposals with no decision yet, which will be told nothing: 1",
    ]);
    await yes.click();
    await expect(said).toHaveText(
      "The decisions were sent. Accepted: 1. On the waiting list: 0. Not accepted: 0. People emailed: 1.",
    );
    await expect(said).toBeFocused();
    const later = await mailOf("decision_accepted", AUTHORS.second);
    expect(later?.text).toContain(
      `have accepted your proposal "${TALKS.waits}" (Individual talk).`,
    );
    expect(later?.text).toContain("number four.");
    // One talk is left to decide: the others are listed where their status says.
    const left = await decisionsOf();
    expect(left.pools[0]?.items.map((x) => [x.title, x.waitlisted, x.recorded])).toEqual([
      [TALKS.none, false, null],
    ]);
    const acceptedNow = (await (
      await chair.request.get(`/api/conferences/${ROOM}/submissions?status=accepted`)
    ).json()) as { items: { id: string }[] };
    // (The chair's own talk is in that list as its author is given it, and it is accepted too.)
    expect(acceptedNow.items.map((x) => x.id).sort()).toEqual([ids.two, ids.waits, own].sort());
  });
});
