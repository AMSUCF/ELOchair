# Spec 04: Test people

Status: step 1 is built (test people, "View as", test authors and their proposals, kept mail, reset). Steps 2 and 3 are written here and not built.

## Why

A chair wants to see the conference as an author and as a reviewer see it, without making up a second email address. The owner decided that the test people live in the real conference, and that chairs and admins alike can remove what they made. So test data sits among the real data, and this spec is about keeping the two apart.

## One rule

**What a test person makes is test data. Test data is counted nowhere, shown only under its label, mailed to nobody, and removed in one step.**

## 1. Rules

### 1.1 Test people

- Each conference has built-in **test people** that nobody else can be: two test authors (step 1), and two test reviewers for each review committee (step 2).
- They are rows of `people`, marked with the conference they belong to (`test_of_conference_id`) and which of its test people they are (`test_key`: `author1`, `author2`).
- Their addresses are in a domain no mail system delivers to: `<conference>.<key>@testpeople.invalid` (`.invalid` is reserved). `isTestAddress()` in `packages/schema` is the one test of it, and every guard below reads it.
- They begin with plain names in the conference's default language ("Test author 1").
- They come into being when a chair first opens the page "Test users", not at a migration. Making them is audited (§1.6).

### 1.2 View as

- On the page **"Test users"**, in the menu of the conference's management pages (spec 03, §1.9), a chair presses "View as" beside a test person. The chair's own session then acts as that person on every page, until they press "Return to yourself" in a banner that is on every page while it lasts. No email, no second sign-in.
- **Who may.** Only a person, in person, never an agent's token, who is in the chair group of the conference at that moment (chair, conference admin, site admin: `isConferenceChair`). `mayActAsTestPerson()` in `packages/policy` says so.
- **Checked on every request.** The session stores which test person it acts as (`sessions.acting_as_person_id`) and stays its own person's. On each request the server reads the chair again: if they are no longer in the conference's chair group, or the test person is gone, the acting ends there (in the session and in the audit log) and the request is the chair's own.
- **Acting is being, not adding.** While acting, the session has exactly what the test person has and nothing of the chair's: no management pages, no chair's data. The one thing extra is "Return to yourself" (`POST /api/me/acting/end`). `GET /api/me` and `GET /api/me/menu` answer as the test person, and say that this is an acting session and at which conference.
- **Signing out while acting signs out entirely.** The session is gone and the acting with it.
- **Other tabs.** Beginning and ending to act change who the browser is signed in as. Both are said to the other tabs as a sign-in is (spec 02, §1.13), so none goes on showing the page of whoever was there.

### 1.3 A test person is nobody else

- **A test person cannot sign in.** No sign-in link or code is made for a test person's address: the request is answered as always and nothing is written or sent. No session is opened for one, whatever token is presented.
- **Nor is anyone a test person by an emailed link.** The link in an invitation to a test proposal leads nowhere, for whoever holds it: to that link the proposal does not exist. The mail is kept where the chairs read it, links and all, and a chair who was since removed must not be the test person with it. A test co-author answers in the app, with a chair viewing as them.
- **A test person exists only in its conference.** It cannot start, read or join anything at another conference.
- **It runs nothing.** It is no site admin, chair, admin or track chair, whatever a row says (`loadPersonViewer`, `isConferenceChair`). The People page cannot invite its address to a role, and the command line refuses to grant it one or to make it a site admin.
- **A real proposal cannot invite a test person's address.** The refusal says that the address cannot be invited, and no more: whether a conference has test people is its chairs' to know.

### 1.4 Test proposals

- A proposal started by a test author is a **test proposal**, for good: `submissions.test`, set at creation and never changed.
- **Its people are test people of its conference only.** Inviting any other address from it is refused, in a plain sentence. Its invitations reach no mailbox, and are not held to the day's limits on invitations, which guard real ones: neither the first one nor one sent again. Sending the same invitation again is held to once an hour, for a test proposal as for a real one: that is part of what a chair is trying out.
- **It is never public, and no agent of either tier is given it.** Its people have it as authors have theirs; the conference's chairs read it once it was sent in, under a "Test" label. Nobody else is given anything of it (`testSubmissionAccess`): a real person or a test person of another conference is not one of its people, whatever a row says.
- **And the reverse: a test person is given of a real proposal what the public is,** whatever a row says of them (`submissionAccess`). Both are held by a generated property over every kind of viewer and every status (`packages/policy/src/blindness.test.ts`).
- **It is counted nowhere.** `loadSubmissionRecords` and `loadSubmission` (`apps/server/src/repo.ts`) give real proposals unless the reader asks otherwise (`Which`), also when one proposal is asked for by its id. So a test proposal is not in the figures on "Manage conference", not in either export, not in the presenter cap, not in what a settings save checks, not in the assignments, the reviews, the decisions, the review emails or the People page's counts, and not in what an agent reads.
- **The readers that ask:** a proposal's own page and every change its people make to it; an invitation's answer in the app; "My submissions" of a test person; and "Submissions" when a chair turns on the filter "Test proposals", which then lists only those, each labelled. Asked by anyone but a chair of the conference, that filter changes nothing, not even a count.
- **The call does not bind it.** A test author starts, edits, submits, takes back to draft, withdraws and deletes whatever the phase and whatever the dates say, and a test co-author confirms. `timingAllows()` in `packages/policy` takes the test mark as an input; a real proposal is bound exactly as before.
- Until step 2, nothing of the review reaches a test proposal: it takes no reviewer and no decision, and those routes answer that it does not exist.

### 1.5 Mail

- **Mail to a test person is kept and never sent.** The delivery pass skips every row addressed to the test domain, and refuses to hand one to the transport whatever claimed it. The row is as it was written, the links in it too.
- **Chairs read it** on "Test users", under "Mail to test people", newest first, twenty at a time: exactly what an author would get.
- **Nothing about test data is written to a real person.** A test proposal's people are test people, and every email about a proposal goes to its people.

### 1.6 Audit

- Every write by an acting session records the real person as the actor and, in the details, the test person it acted as (`actingAs`).
- Beginning to act and ending it are audited (`test_person.acting_began`, `test_person.acting_ended` with the reason: returned, signed out, no longer allowed, or the test person was removed).
- Making the test people is one row (`test_people.created`), written in the transaction that makes them, with the chair who opened the page as its actor and how many it made, and which. A visit that makes nobody writes none. Two chairs who open the page at once make each person once, so there is one row; in general each row counts what its own request made, and the rows add up to the people there are.
- A reset is one row with counts (`test_data.reset`). IDs and enum values only.

### 1.7 Reset

- **"Reset test data"** on "Test users", for the chair group, read again under the roles lock in the transaction that removes (as beginning to act is): it removes every test proposal of the conference with all that hangs on it, the mail kept for its test people, and their rows in the ledger of invitations (`invitation_sends`), which names a proposal without a foreign key and so does not go with it: the rows that name one of those proposals and the rows a test person sent or was sent, those of test drafts deleted earlier among them. After it no table names a test proposal of the conference, except the audit log, which is never deleted from and holds ids only. The real ledger is not touched. The test people stay as they began: their profiles are cleared and what they agreed to is forgotten. A confirmation in its place says how many proposals and emails will go.
- It takes the rows of the test proposals first, as every write to a proposal takes its row (the one lock order, spec 02, §1.9), so a test author's write runs wholly before it or wholly after it, and two resets at once remove everything once between them. A test proposal started at the very moment of a reset may outlive it.
- **The command line** has `reset-test-data <slug>`, which removes the test people as well. Run it before rolling the app back to a version that does not know test people. That version takes what is left for real: it counts and lists and exports the test proposals, hands the kept mail to the mail system (which cannot deliver it), and would make a sign-in link for a test address. After the command it finds nothing of the feature but four unused columns. The test people go too, because a version that does not know them would let someone invite one of their addresses or give it a role; they are made again when a chair next opens "Test users".

## 2. Contracts

| Route | Who | Notes |
| --- | --- | --- |
| `GET /api/conferences/:slug/test-people` | a chair of the conference, in person | makes the test people on the first visit; `{people, counts: {proposals, mail}, mail}` |
| `GET /api/conferences/:slug/test-people/mail?offset=` | the same | a page of the kept mail, newest first |
| `POST /api/conferences/:slug/test-people/:personId/act` | the same | the session acts as that test person; 404 for anyone who is not a test person of this conference |
| `POST /api/conferences/:slug/test-people/reset` | the same | `{proposals, mail, people}` removed |
| `POST /api/me/acting/end` | an acting session | "Return to yourself"; 409 `not_acting` for anyone else |
| `GET /api/me`, `GET /api/me/menu` | anyone | `testOf` and `acting` on the first; `acting: {slug, title, defaultLanguage} | null` on the second |
| `GET /api/conferences/:slug/submissions?test=true` | a chair of the conference, in person | the conference's test proposals; for anyone else, an agent among them, the flag changes nothing |
| `POST /api/invitations/info`, `/answer` | anyone with the emailed link | 400 `invalid_or_expired` and 404 for an invitation to a test proposal: nobody is a test person by a link |

An acting session is the test person on all of these: the first four refuse it, as they refuse anyone who does not chair the conference.

Migration 0012 is additive: `people.test_of_conference_id`, `people.test_key`, `submissions.test` (false for every row there is), `sessions.acting_as_person_id`.

## 3. Steps

1. **Built:** test people, view as, test authors and their proposals kept apart, mail kept, reset.
2. **Test reviewers:** the role; assignments (a test proposal takes only test reviewers, and a test reviewer only test proposals); reviews; the notices. Reviewing a test proposal is not bound by the phase.
3. **Decisions on test proposals,** recorded and sent in a step of their own, apart from the real send, whatever the phase.
