# Spec 04: Test people

Status: all three steps are built (test people, "View as", test authors and their proposals, kept mail, reset; test reviewers, their assignments and reviews; decisions on test proposals, with a send of their own). A chair can go the whole road: be a test author and send a proposal in, assign a test reviewer and be them, decide, send, and read what the author is told.

## Why

A chair wants to see the conference as an author and as a reviewer see it, without making up a second email address. The owner decided that the test people live in the real conference, and that chairs and admins alike can remove what they made. So test data sits among the real data, and this spec is about keeping the two apart.

## One rule

**What a test person makes is test data. Test data is counted nowhere, shown only under its label, mailed to nobody, and removed in one step.**

## 1. Rules

### 1.1 Test people

- Each conference has built-in **test people** that nobody else can be: two test authors (step 1), and two test reviewers for each review committee (step 2).
- They are rows of `people`, marked with the conference they belong to (`test_of_conference_id`) and which of its test people they are (`test_key`: `author1`, `author2`; `reviewer1.<committee>`, `reviewer2.<committee>`, the committee being its review pool's key).
- Their addresses are in a domain no mail system delivers to: `<conference>.<key>@testpeople.invalid` (`.invalid` is reserved). `isTestAddress()` in `packages/schema` is the one test of it, and every guard below reads it.
- They begin with plain names in the conference's default language ("Test author 1", "Test reviewer 1 (Scientific committee)").
- They come into being when a chair first opens the page "Test users", not at a migration; the test reviewers of a committee that is added later are made at the next visit. Making them is audited (§1.6).

### 1.2 View as

- On the page **"Test users"**, in the menu of the conference's management pages (spec 03, §1.9), a chair presses "View as" beside a test person. The chair's own session then acts as that person on every page, until they press "Return to yourself" in a banner that is on every page while it lasts. No email, no second sign-in.
- **Who may.** Only a person, in person, never an agent's token, who is in the chair group of the conference at that moment (chair, conference admin, site admin: `isConferenceChair`). `mayActAsTestPerson()` in `packages/policy` says so.
- **Checked on every request.** The session stores which test person it acts as (`sessions.acting_as_person_id`) and stays its own person's. On each request the server reads the chair again: if they are no longer in the conference's chair group, or the test person is gone, the acting ends there (in the session and in the audit log) and the request is the chair's own.
- **Acting is being, not adding.** While acting, the session has exactly what the test person has and nothing of the chair's: no management pages, no chair's data. The one thing extra is "Return to yourself" (`POST /api/me/acting/end`). `GET /api/me` and `GET /api/me/menu` answer as the test person, and say that this is an acting session and at which conference.
- **Signing out while acting signs out entirely.** The session is gone and the acting with it.
- **The bar covers nothing that has focus.** The line at the top stays in view when the page scrolls. The rule, while it is shown: the top of whatever has focus is at or below the bar's lower edge, at every window size (WCAG 2.2, 2.4.11); an element taller than the room that is left cannot be wholly in view, and its top is clear of the bar all the same. Two things hold it. The page keeps the bar's measured height free at its top for whatever the browser scrolls into view (the root's `scroll-padding-top`): a control the keyboard moves to, a heading or a list of problems the app focuses, a part of the page a link names. And because that is not enough by itself (for a text field the browser brings the first line clear of the bar, not the field's own top edge), whenever focus arrives on something whose top is above the bar's lower edge the page moves by exactly that much, as the focus arrives. The link "Skip to content", which is placed at the top of the window when it has focus, is drawn in front of the bar. The bar is the only thing on a page that stays in place.
- **Other tabs.** Beginning and ending to act change who the browser is signed in as. Both are said to the other tabs as a sign-in is (spec 02, §1.13), so none goes on showing the page of whoever was there.

### 1.3 A test person is nobody else

- **A test person cannot sign in.** No sign-in link or code is made for a test person's address: the request is answered as always and nothing is written or sent. No session is opened for one, whatever token is presented.
- **Nor is anyone a test person by an emailed link.** The link in an invitation to a test proposal leads nowhere, for whoever holds it: to that link the proposal does not exist. The mail is kept where the chairs read it, links and all, and a chair who was since removed must not be the test person with it. A test co-author answers in the app, with a chair viewing as them.
- **A test person exists only in its conference.** It cannot start, read or join anything at another conference.
- **It runs nothing.** It is no site admin, chair, admin or track chair, whatever a row says (`loadPersonViewer`, `isConferenceChair`): no row of roles is read for a test person at all. A test reviewer is a reviewer by its key alone (§1.8). The People page cannot invite its address to a role, and the command line refuses to grant it one or to make it a site admin.
- **A real proposal cannot invite a test person's address.** The refusal says that the address cannot be invited, and no more: whether a conference has test people is its chairs' to know.

### 1.4 Test proposals

- A proposal started by a test author is a **test proposal**, for good: `submissions.test`, set at creation and never changed.
- **Its people are test people of its conference only.** Inviting any other address from it is refused, in a plain sentence. Its invitations reach no mailbox, and are not held to the day's limits on invitations, which guard real ones: neither the first one nor one sent again. Sending the same invitation again is held to once an hour, for a test proposal as for a real one: that is part of what a chair is trying out.
- **It is never public, and no agent of either tier is given it.** Its people have it as authors have theirs; the conference's chairs read it once it was sent in, under a "Test" label; the test reviewers assigned to it read it as its committee's reviewers read (§1.8). Nobody else is given anything of it (`testSubmissionAccess`): a real person or a test person of another conference is not one of its people, whatever a row says.
- **And the reverse: a test person is given of a real proposal what the public is,** whatever a row says of them (`submissionAccess`). Both are held by a generated property over every kind of viewer and every status (`packages/policy/src/blindness.test.ts`).
- **It is counted nowhere.** `loadSubmissionRecords` and `loadSubmission` (`apps/server/src/repo.ts`) give real proposals unless the reader asks otherwise (`Which`), also when one proposal is asked for by its id. So a test proposal is not in the figures on "Manage conference", not in either export, not in the presenter cap, not in what a settings save checks, not in the assignments, the reviews, the decisions, the review emails or the People page's counts, and not in what an agent reads.
- **The readers that ask:** a proposal's own page and every change its people make to it; an invitation's answer in the app; "My submissions" of a test person; and "Submissions", for a chair of the conference: the page asks for the test proposals apart from its list (`?test=true`) and shows those that were sent in as a group of their own above the list, whenever there are any and with nothing to press. The group has the heading "Test proposals", says in plain words what they are and where they are removed ("Reset test data" on "Test users", as a link), and lists them newest first (by when each was started), each under the "Test" label, in a notice's colours inside a dashed line; with more than a hundred it shows the newest hundred and says how many there are in all, and with none it is not there. The list never waits for the group: the page is in use while the test proposals are asked for, with nothing in their place, and the group takes its place above the filters when its answer comes (pushing them down once, if the page was already drawn). An answer that fails, or that cannot be read to its end (it is followed page by page, at most twenty pages, and each must bring proposals and a new place to go on from), is said in the group's place, in the words the page has for a failed request; nothing of it is shown. The list's filters, its count, its paging and the two exports are of real proposals only, and the filters do not apply to the group. Asked by anyone but a chair of the conference, `?test=true` changes nothing, not even a count, and the page does not ask it for them: a track chair's "Submissions" has no such group.
- **The call does not bind it.** A test author starts, edits, submits, takes back to draft, withdraws and deletes whatever the phase and whatever the dates say, and a test co-author confirms. `timingAllows()` in `packages/policy` takes the test mark as an input; a real proposal is bound exactly as before.
- Its decision is a test, recorded on its own page and sent in a step of its own (§1.9).

### 1.5 Mail

- **Mail to a test person is kept and never sent.** The delivery pass skips every row addressed to the test domain, and refuses to hand one to the transport whatever claimed it. The row is as it was written, the links in it too.
- **Chairs read it** on "Test users", under "Mail to test people", newest first, twenty at a time: exactly what an author would get.
- **Nothing about test data is written to a real person.** A test proposal's people are test people, and every email about a proposal goes to its people. What a chair would be told about a real proposal (a reviewer gave it back, it has all its reviews) is not recorded for a test one, and would not hold if it were (`notificationHolds`).
- **A test reviewer is told what a reviewer is told, by their own choices,** which follow the rule its reviews follow: they are listed and set on "Your account", while a chair acts as them, in whatever phase the conference is, an archived one included (real people have no choices at an archived conference, as before; `projectEmailChoices`). What it is told: a new assignment (at once, whatever the phase) and the reminder before reviews are due (with the conference's reviewers, when theirs goes out). Both are kept, as all mail to a test person is.

### 1.6 Audit

- Every write by an acting session records the real person as the actor and, in the details, the test person it acted as (`actingAs`).
- Beginning to act and ending it are audited (`test_person.acting_began`, `test_person.acting_ended` with the reason: returned, signed out, no longer allowed, or the test person was removed).
- Making the test people is one row (`test_people.created`), written in the transaction that makes them, with the chair who opened the page as its actor and how many it made, and which. A visit that makes nobody writes none. Two chairs who open the page at once make each person once, so there is one row; in general each row counts what its own request made, and the rows add up to the people there are.
- A reset is one row with counts (`test_data.reset`). IDs and enum values only.

### 1.7 Reset

- **"Reset test data"** on "Test users", for the chair group, read again under the roles lock in the transaction that removes (as beginning to act is): it removes every test proposal of the conference with all that hangs on it, the mail kept for its test people, and their rows in the ledger of invitations (`invitation_sends`), which names a proposal without a foreign key and so does not go with it: the rows that name one of those proposals and the rows a test person sent or was sent, those of test drafts deleted earlier among them. After it no table names a test proposal of the conference, except the audit log, which is never deleted from and holds ids only. The real ledger is not touched. What hangs on a test proposal goes with its row, each by its foreign key: its people, its assignments and the record of those released, its reviews (sent ones and drafts), a conflict a test reviewer declared with it, and the notices waiting about it. The test people stay as they began: their profiles are cleared, what they agreed to is forgotten, and their choices about emails are the defaults again. A confirmation in its place says how many proposals and emails will go.
- It takes the rows of the test proposals first, as every write to a proposal takes its row (the one lock order, spec 02, §1.9), so a test author's write runs wholly before it or wholly after it, and two resets at once remove everything once between them. A test proposal started at the very moment of a reset may outlive it.
- **The command line** has `reset-test-data <slug>`, which removes the test people as well. Run it before rolling the app back to a version that does not know test people. That version takes what is left for real: it counts and lists and exports the test proposals, hands the kept mail to the mail system (which cannot deliver it), and would make a sign-in link for a test address. After the command it finds nothing of the feature but four unused columns. The test people go too, because a version that does not know them would let someone invite one of their addresses or give it a role; they are made again when a chair next opens "Test users".

### 1.8 Test reviewers (step 2)

- **Who they are.** Two for each review committee of the conference, listed on "Test users" under their committee, each with "View as", which lands on "My reviews".
- **Tied to the committee by the key alone.** `loadPersonViewer` reads `test_key` and gives a test reviewer the reviewer's role for that one committee, at its own conference. No row of `conference_roles` is written for one, so every reader of the conference's reviewers is given real people without having to ask: the People page, who is offered for a proposal, the loads on the Assignments page, the reminder. A role row that existed all the same gives a test person nothing, and is not listed. A test reviewer whose committee the conference no longer has is not listed, cannot be chosen for "View as", and reviews for nobody; the command line's reset removes it. (A session that was already viewing as one when its committee was removed goes on as a test person with nothing to review, until the chair returns to themselves.) Mail that was kept for it is still shown and counted, and the reset removes it.
- **Two worlds.** Who reviews what is loaded for one world at a time (`loadReviewersRecord`): the real one (real proposals, the people who hold the reviewer's role, their sent reviews) is what every reader gets unless it asks; the test one holds the conference's test proposals, its test reviewers and their reviews. The policy keeps them apart as well, whatever it is handed (`isAssignedReviewer`, `couldReview`).
- **Assigning.** A chair assigns on the test proposal's own page, reached from the group "Test proposals" on "Submissions", as for a real one. A test proposal takes only test reviewers of its committee, and a test reviewer only test proposals: anyone else is refused as a stranger is (409 `not_offered`), in the service, whatever the request says, and is not offered on the screen. A test proposal that was sent in takes its reviewers at once, whatever the phase and the call's dates (`takesReviewers`).
- **Reviewing.** Viewing as a test reviewer, the chair has "My reviews" with the assigned test proposals, reads each exactly as that committee's reviewers read (anonymized where the committee is: nothing is added to the reviewer's view, not even the "Test" label), saves a draft, sends a review, changes it, and uses "I cannot review this proposal", whatever the phase (`reviewOpenFor`). The day reviews are due locks nothing, for anyone. Real reviewers and real proposals are bound exactly as before.
- **What chairs see.** On the test proposal's page: its reviewers, their sent reviews, and who gave it back, as for a real one, under the "Test" label. A sent review keeps its reviewer. Nothing of it is in any count, list, export or load elsewhere.
- **Guards read no test data.**
  - The rule that names cannot be shown once a reviewer was ever assigned under anonymized review reads real proposals only (`everAssigned`): a test assignment never stops the chairs from changing how real proposals are reviewed.
  - The check that sent reviews stay within the form when the settings change reads sent reviews of real proposals only (`loadSentReviews`).
  - A proposal that has had a reviewer keeps its format: for a test proposal this reads the test proposal's own assignments, test data about test data, as for a real one.
  - A reviewer's load, the numbers on the Assignments and People pages, and the Decisions page count real proposals only.
  - The reminder and the notices are decided for each person against the proposals of their own world: a notice that names a proposal of the other one finds nothing and is dropped.
- **Acting is as in §1.2.** Who may act, that acting is being, and that the audit log names the chair with the test person in `actingAs`, hold unchanged: assigning is the chair's, in person, and an acting session is refused it.
- **Blindness.** Two generated properties (`packages/policy/src/blindness.test.ts`) hold all of it over every kind of viewer: a test proposal is given to its test people, to the test reviewers assigned to it (exactly the view a real reviewer of the same proposal would get, and no more), and once sent in to the chair group; a test reviewer is given of a real proposal what the public is, and a real reviewer nothing of a test one.

### 1.9 Decisions on test proposals (step 3)

- **Recording.** On a test proposal's page a chair records accept, waiting list or reject, changes it or takes it back, as for a real one, with the test reviews beside it: whatever the conference's phase, once the test proposal was sent in (`takesDecision`). A recorded decision tells nobody. The section says that the decision is a test, and how it is sent.
- **Sending is a step of its own, apart from the real one.** "Send the test decisions", on "Test users", does for the conference's test proposals what "Send the decisions" on the Decisions page does for the real ones: a confirmation in its place with the numbers and the three emails as they will read, then one press; whatever the phase (`decisionsSendable`).
- **One code path, the world as its input.** Both sends are `sendDecisions` (services/decisions.ts) with `world`: which proposals' rows it takes, which record it reads (`loadDecisionsRecord`: one world's proposals, decisions and sent reviews), which decisions it sends. `loadDecisions` gives real decisions unless asked; the plan (`sendPlan`) leaves a decision alone whose proposal is of the other world, where it is handed one; and the send refuses, as `stale`, any decision whose proposal's row it does not hold, which are rows of its own world only. So the real send never counts, lists, drops or sends a test decision, and its confirmation's numbers never include one; and the reverse. The token of a confirmation names its world: one send refuses the other's, also where neither has anything to send.
- **The same rules as the real send otherwise.** One transaction; what was confirmed is what is sent (409 `stale` with the plan as it is now); two chairs pressing send once; a decision whose test proposal was withdrawn since is dropped and said so; a sent accept or reject is final; a waitlisted one can be decided again.
- **What the test author gets.** The decision email, with the test reviewers' comments quoted exactly as real ones are (under a number, with no name, score, note for the chairs or recommendation), is kept and shown under "Mail to test people". Viewing as the test author, the proposal's page shows the decision and the comments, and its status is what was decided. A confirmed test co-author gets theirs too; someone invited and not confirmed does not.
- **Nothing real is touched or told.** No decision email goes to a real address: a test send's recipients are test people only (`sendPlan`), and mail about a test proposal to any other address is not written (`enqueueProposalMail`). No real proposal's status changes. The Decisions page, the overview's figures, the exports and the agents see no test decision. No settings guard reads a decision at all.
- **A test reviewer learns nothing of the outcome,** as a real one learns nothing: the reviewer's view holds no status, and no decision is theirs to read.
- **Reset.** Test decisions, recorded and sent, go with their proposals (a foreign key), and the kept decision mail with the rest of the kept mail; the command line's reset as well.
- **Blindness.** A generated property (`packages/policy/src/blindness.test.ts`) holds it over every kind of viewer: a decision and the reviewers' comments are the proposal's confirmed people's once it is sent, a test proposal's its test people's and a real one's its real people's, and nobody else's; what a chair is shown of a test proposal's decision is the chair group's, in person, and never holds the comments.

## 2. Contracts

| Route | Who | Notes |
| --- | --- | --- |
| `GET /api/conferences/:slug/test-people` | a chair of the conference, in person | makes the test people that are missing; `{people, counts: {proposals, mail}, mail}`, each person with `kind` (`author`, `reviewer`) and, for a reviewer, its `committee` |
| `GET /api/conferences/:slug/test-people/mail?offset=` | the same | a page of the kept mail, newest first |
| `POST /api/conferences/:slug/test-people/:personId/act` | the same | the session acts as that test person; 404 for anyone who is not a test person of this conference |
| `POST /api/conferences/:slug/test-people/reset` | the same | `{proposals, mail, people}` removed |
| `POST /api/me/acting/end` | an acting session | "Return to yourself"; 409 `not_acting` for anyone else |
| `GET /api/me`, `GET /api/me/menu` | anyone | `testOf` and `acting` on the first; `acting: {slug, title, defaultLanguage} | null` on the second |
| `GET /api/conferences/:slug/submissions?test=true` | a chair of the conference, in person | the conference's test proposals; for anyone else, an agent among them, the flag changes nothing |
| `POST /api/invitations/info`, `/answer` | anyone with the emailed link | 400 `invalid_or_expired` and 404 for an invitation to a test proposal: nobody is a test person by a link |

| `GET`, `POST`, `DELETE /api/conferences/:slug/assignments/submissions/:id…` | a chair of the conference, in person | for a test proposal: its test reviewers, and the test reviewers of its committee as the only ones offered; 409 `not_offered` for anyone else |
| `GET /api/me/reviews`, `GET`/`PUT /api/submissions/:id/review`, `POST …/review/decline` | an acting session that is a test reviewer | its test proposals, whatever the phase; 404 for a real proposal |
| `GET`, `PUT /api/me/notifications…` | the same | the test reviewer's own choices about emails |

| `GET`, `PUT`, `DELETE /api/conferences/:slug/decisions/submissions/:id` | a chair of the conference, in person | for a test proposal: its test decision, whatever the phase |
| `GET /api/conferences/:slug/test-people/decisions` | the same | what the test send would do now: the numbers, the three emails, and the token |
| `POST /api/conferences/:slug/test-people/decisions/send` | the same | `{token}`; sends the conference's test decisions and no other; 409 `stale` for a token that is not this plan's, the real send's among them |
| `GET /api/submissions/:id/decision` | the proposal's owner and confirmed co-authors | for a test proposal: its test people, acting; 404 for everyone else |

An acting session is the test person on all of these: the first four refuse it, as they refuse anyone who does not chair the conference, and so do the routes that assign, decide and send.

Migration 0012 is additive: `people.test_of_conference_id`, `people.test_key`, `submissions.test` (false for every row there is), `sessions.acting_as_person_id`. Steps 2 and 3 need no migration: a test reviewer's committee is in its key, and the proposal's own mark says which world a decision is in.

## 3. Steps

1. **Built:** test people, view as, test authors and their proposals kept apart, mail kept, reset.
2. **Built:** test reviewers (§1.8): two for each committee; assignments (a test proposal takes only test reviewers, and a test reviewer only test proposals); reviews, whatever the phase; the notices, kept; the reset.
3. **Built:** decisions on test proposals (§1.9), recorded on the proposal's page and sent in a step of their own, apart from the real send, whatever the phase.
