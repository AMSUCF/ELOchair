# Spec 05b: Reviewers brought in as a list

Status: built. This is step 5 of [spec 05](05-people-and-materials.md), §1.7: the detail of it. Spec 05 says what the step is and points here.

**Builds on:** [spec 03](03-review.md), §1.2 (People) and §1.3 (Assignments), and [spec 04](04-test-people.md). It follows the house rules in [AGENTS.md](../../AGENTS.md) throughout.

## Why

The owner's note (2026-12-01): "Add import reviewer list via plain text maybe auto recognize name, affiliation and email columns based on patterns. Language spoken, country".

## One rule

**A chair pastes a list, the page says what it understood, and one confirmed step invites everyone in it. Nothing is sent, and nothing leaves the browser, before that step; and what the chairs typed about a person stays the chairs'.**

## 1. Rules

### 1.1 The page

- On the People page, in "Invite someone", a button **"Paste a list"** opens the form for a list in place of the form for one address. It is closed until it is asked for, so the top of the page is one button longer than it was. "Close" brings the form for one address back.
- **One guideline** says what to paste, and that nothing is sent and nothing leaves the page until the chair has checked what was understood and confirmed. An example line stands under the box.
- **"Read the list"** reads the text in the browser. The line that sums up what was understood takes the focus, so that it is said once: how many rows were read, how many people can be invited, how many rows cannot be used.
- **What was understood, for the chair to correct:**
  - *Each column with what it was taken for*, in a plain select: email address, name, given name, family name, affiliation, country, languages, or not used. Each of these belongs to one column at most: giving it to a column takes it from the column that had it.
  - *Where the page could not tell which of two columns is the name*, it says so at the columns, in a line that names the two ("We could not tell which column is the name: check Columns 1 and 2"), and the line is read with each of their two selects. It goes when the chair changes either (§1.2).
  - *Each row as it will be sent*, in a line or two: the address, with "Edit" and "Remove" as small buttons beside it; and under it every detail by its name in words ("Name: … · Affiliation: … · Country: … · Languages: …"), so that a name taken for an affiliation shows on any one row. "Edit" puts the row's form in its place; "Remove" takes the row out of the list. What is wrong with a row is said on the row, with nothing to open: a country or a language that was not understood is said in words, and is left out unless the chair corrects it.
  - *A name that fits more than one country* ("Congo", "Korea") is asked about once, under "Which country?", with the countries it fits in a select. What the chair chooses is used for every row that says that name; until then those rows have no country, and say why.
  - *A correction is one detail of one row.* What the chair changes in a row's form is kept for that detail of that row. Every other detail of the row goes on following the columns as they now stand: a column that is then said to be "not used" is in no row, the corrected one among them. A detail typed back as the column gives it is no correction any more. **What is sent is what is shown, always.**
  - *Apart from them, the rows that cannot be used*, each with its line in the pasted text and why: no address; something that is no address the app can write to; more than one address; an address an earlier row has; someone who already reviews for the conference; someone who has an invitation to review waiting; a test person's address (spec 04); a name or an affiliation longer than the app keeps. A row that is corrected can be used.
  - Fifty rows are shown at a time, with "Show 50 more".
- **For the whole list, chosen once:** the committee (one; it has to be chosen where the conference has more than one), and the language of the emails. Where the list says which languages people work in, one more choice is offered: "Write to each person in their own language". With it, a row that names English, Spanish or Portuguese gets the first of them it names, and every other row the language chosen for the list. Each row then says which language its email will be in.
- **The confirmation** is asked in place, and says: how many invitations will be sent now; to which committee; in which language; that what was typed about people is for the chairs only; and how many rows are over the day's limit and will come back as text.
- **The result** says how many invitations were sent, names the addresses that were not written to and why (already a reviewer, already invited, not taken by the server), and gives the rows over the limit back as text.
- **Keyboard and screen reader.** Every control is a button, a select, a checkbox, a radio button or a text field of the browser's own, each with a label. Removing a row gives the focus to its neighbour; correcting one gives it back to the row's "Edit"; "No, go back" gives it back to the button that asked. What changed is said in a line that was on the page before it, without moving the focus.
- **A phone first.** Rows are a line or two each, never a table and never a tall card: nothing is wider than the page at 360 pixels, and "Edit" and "Remove" are as tall and as wide as a finger needs (44 pixels). Light and dark, and English, Spanish and Portuguese.
- **Text that cannot be used is shown by its beginning.** What a row holds that is no address, a name or an affiliation longer than the app keeps, a country or a language that was not understood: each is cut short with an ellipsis where it is shown. The text itself is cut, so a screen reader is read the short text too, in the row and in the names of its buttons.
- **Nothing that was pasted is kept in the browser.** It is in the page's memory while the form is open, and nowhere else: not in `localStorage`, which the other forms use for unsaved text. A list of people is not the chair's own writing, and the house rule is not to keep there what is about other people.

### 1.2 What is read

Reading is done by pure functions (`apps/web/src/reviewerList.ts`), which no request is part of.

- **The shapes it reads:**
  - rows copied from a spreadsheet (tabs between cells);
  - values between commas or semicolons, with cells in double quotes where a value holds the separator or a line break. The separator is the one that divides the list better; a line it does not divide is divided by the other, if it has it;
  - lines of text such as `Ana Pérez <ana@example.org>, Universidad del Norte, Colombia, Spanish; English`;
  - the "To" line of an email: addresses alone or after a name, with commas, semicolons, spaces or line breaks between them.
- **Cleaned on the way in:** empty lines; spaces at either end; a byte-order mark; the line ends of any system; no-break spaces; and invisible characters (`removeStrayInvisible`, the one definition).
- **The address is the one thing that is certain.** It is found wherever it stands in a row, whatever the columns were taken for: in angle brackets, after `mailto:`, beside a name with nothing between them. It is checked by the rule the server checks it by, and kept in small letters, as the server keeps it.
- **A first row of headings** is recognized when it holds no address and one of its cells is a heading the page knows, in English, Spanish or Portuguese ("Email", "Correo electrónico", "Instituição", "País", "Idiomas", "Apellidos"…). It says what the columns are, and is not invited. A column under a heading the page has no word for is recognized only where it cannot be mistaken (addresses, countries, languages, names of institutions): it is never taken for the affiliation because it is the text that was left.
- **Without headings, by what is in them:**
  - the address: the column in which half the cells or more hold one;
  - the country and the languages: a column in which half the cells or more are a country, or name languages, of the lists the app has. Capitals decide between codes: "ES" is Spain, "es" is Spanish;
  - the affiliation: a column in which half the cells or more have a word institutions are called by (University, Universidad, Instituto, College, Lab, Organization, Museum, Press…);
  - the name: a column that is plainly one, because its cells are written "Family, Given" or stood before an address in angle brackets. Two columns of single words side by side are the given name and the family name;
  - numbers, links, titles ("Dr.", "Prof.") and a spreadsheet's formulas are no part of a person, and are "not used".
- **A name and an affiliation are never told apart silently.** Without headings, two columns of text could each be either ("Ana Pérez, Tinderbox Arts" and "Tinderbox Arts, Ana Pérez" look alike to a page). Where the evidence is clear, as above, the page decides, and the column that is left beside a plain name is the affiliation. Where it is not, the columns are taken in the usual order, the first as the name and the second as the affiliation, and the page says so at the columns (§1.1). It never decides by which column has more words. The same line is shown, in its own words, where two columns of single words were taken for a given name and a family name with nothing else to go by.
- **A name** written "Family, Given" is turned round; "Smith, John, PhD" is "John Smith, PhD"; "Ana Pérez, PhD" stays as it is. In a list between commas, `Pérez, Ana <ana@example.org>` is one name, unless what stands before the comma is an institution, a country or a language. A name is kept as it was written, in any script.
- **Countries and languages are matched against the lists the app already has** (`apps/web/src/names.ts`): their names in English, Spanish and Portuguese, without regard to capitals or accents, and their codes. **What cannot be matched is shown as not understood, and is never guessed.** At most ten languages are kept for a person, as on a profile.
- **A name that fits more than one country is not looked up at all.** Before anything else, a name is checked against every name of every country in the three languages: one that is a whole-word part of the names of two countries or more is asked about, with those countries named (§1.1). The list is made from the app's own lists of names, not kept by hand. So "Congo" (two countries), "Korea", "Corea" and "Coreia" (two), "Guinea" (four), "Sudan" (two), and also "China", "Georgia", "Samoa" and "Netherlands", each of which is one country's own name and a part of another's. A code in capitals ("CD") is that country; so is a whole name that fits one only ("South Sudan", "Guinea-Bissau"). A word in the names of more than five countries ("Islands") is no country's name: it is not understood.
- **Another name is kept only where it is a name for the same entry of the list, and for no other.** No such name changes which country or which language a person said.
  - Countries: USA, U.S.A., United States of America, Estados Unidos de/da América, EEUU (United States); UK, U.K., Great Britain, Gran Bretaña, Grã-Bretanha (United Kingdom); Holland, Holanda (Netherlands); Czech Republic, Czechia, República Checa; Turkey, Türkiye; South Korea, Republic of Korea; Russia; Ivory Coast, Côte d'Ivoire; Hong Kong; Macau, Macao; Palestine, Palestina; Burma, Myanmar; Cape Verde, Cabo Verde; UAE; Vatican. ("U.S.", "EE. UU." and "EUA" fit the United States and its islands, and are asked about.)
  - Not kept: a part of a country is not its name ("England", "Scotland", "Wales", "Inglaterra" are not understood).
  - Languages: Castellano, Castilian, Castelhano (Spanish); Farsi (Persian). And no others: "Cantonese" and "Mandarin" are not the list's "Chinese", and "Brazilian Portuguese" is not its "Portuguese". Each is shown as not understood.
- **Nothing a person wrote about a language or a country is dropped without the row saying so.**
  - What stands in brackets after a language says which kind is meant or how well it is spoken, and the list holds neither. The language before the brackets is taken, and what the brackets say is shown on the row as left out, in the words of anything else that was not understood: "Chinese (Cantonese)" is Chinese, with "Not understood as a language, and left out: “(Cantonese)”". The row counts among the rows with something not understood. The page keeps no list of what does not matter: "(Brazil)", "(native)" and "(B2)" are shown as well, and the chair may leave them.
  - Where the two together are an entry of the list, they are that entry and nothing is left out: "Norwegian (Nynorsk)" is Norwegian Nynorsk.
  - A dash with a space on either side stands between two parts, as a comma or a slash does: "English - fluent" is English, with "fluent" shown as left out.
  - Where no part before the brackets is a name the page knows ("Français (B2)", "Spanish: native"), all of it is shown as not understood.
  - A country is never cut down to a part of what was written. "Korea (South)", "Congo (Kinshasa)", "Georgia (country)" and "Bogotá, Colombia" are each shown whole as not understood, for the chair to correct; "Congo - Kinshasa", which is the list's own name, is that country.
  - What is left out is not sent and not kept, and is not in the text that is given back: that text holds what is kept, and is read again as the same rows.
- **What is pasted is text and nothing else.** A tag or a formula in a cell is shown as the characters it is, and sent as such if the chair leaves it in a name.
- **The limits of a list:** 500 rows, 40 columns, 1,000 characters in one cell, and 400,000 characters in all. A longer or a wider one is not read; the page says how many rows, columns or characters it has, and asks for it in parts, or for one person on each line.
- **What is no list is refused before anything is built from it.** The text is measured first, in one pass: how many lines it has, and how long its longest piece between two separators is. One piece over 1,000 characters, or more than 500 lines of people, is answered with the plain message at once, and nothing of it is put on the page. A text of 300,000 characters shaped like one address, and one of 5,000 rows, are each answered in about a tenth of a second.
- **A very long text is put into the box by the page itself.** A browser's own way of putting text into a field takes seconds over thousands of lines when a program types it (a real paste does not). Text of 50,000 characters or more that arrives in one go is taken by the page and put in the box directly. A list of 500 people is well under that, and keeps the browser's own undo.

### 1.3 What is sent

- **One request**, when the chair confirms, with an id for that confirmation (§1.5), the committee and the rows that will go out now: the rows the chair confirmed, in the order of the list, as many as the chair can still send today. Each row is the address, what was understood of the name, the affiliation, the country and the languages, and the language of its email. Rows the chair removed, rows that cannot be used and rows over the limit are not in it.
- **The server does not trust the page.** It reads every row again and answers each for itself, in the order they came in:
  - `sent`;
  - `already_has_role`: the address already reviews for the conference;
  - `already_invited`: an invitation to review is waiting for it;
  - `over_limit`: over the chair's limit or the address's. One answer for both, as for a single invitation. Which of the two it was is decided by the one function a single invitation uses (`limitReached`): the sender's limit first, then the address's;
  - `refused`, and why: `invalid` with the values that were not of their kind, `cannot_be_invited` for a test person's address, `twice` for an address an earlier row has.
- **Each invitation is the invitation of spec 03, §1.2 in every respect.** One function writes it for a single address and for a row of a list (`sendInvitation`): its row, its link (stored as a hash, good for 30 days, working once), the same email the chairs can reword, its row in the ledger of the day's emails, and its audit row (`role_invitation.sent`, with `via: "list"`, ids only). It can be sent again and cancelled from the list of invitations like any other.
- **Reviewers only, and one committee.** A list invites nobody to be a chair. Someone who should review for two committees is invited one address at a time, as before.
- **No agent can send one**, whatever its tier: the route is for a chair of the conference in person.

### 1.4 The day's limits (open question 10)

- The limits are those of spec 03: 200 invitation emails a day for each chair, at all conferences together, and 3 a day for each address.
- The People page is told how many invitations the chair looking can still send today, and the page counts with that number before the chair confirms. The server counts again when it sends.
- **What is over the limit is not sent and not queued.** The confirmation says how many will go out now and how many will not; the rows that will not are given back as text, with the chair's corrections, under headings, to paste again the next day. Read again, that text is the same rows.
- **The text given back cannot run as a formula.** It may be pasted into a spreadsheet on its way to the next day. Every cell is written by the helper the app's CSV exports use (`csvCell`, in `packages/schema`): in quotes, and with an apostrophe before a cell that begins with `=`, `+`, `-`, `@`, a tab or a carriage return. Pasted into this page again, the apostrophe is taken off, and the rows are the rows they were. A country whose name alone fits several ("China") is written by its code.
- With nothing left of the day, nothing can be sent: the rows are given back at once.
- Over the limit is audited as for a single invitation (`role_invitation.rate_limited`): once for the list, with every row the chair's limit held back (a row whose address had reached its own limit as well is one of them, as it is for a single invitation); and once for each address that had reached its own while the chair's had not.
- *A default, the owner's to change.* The other answer to question 10 was to send what is over the limit the next day without anyone pressing anything. That would need a queue of invitations nobody is watching, and an email that leaves a day after a chair confirmed it.

### 1.5 Sent whole or not at all, and never twice

- **A list is one transaction.** Either every invitation it answers `sent` for is written and queued, or none is: a request that fails halfway has sent nothing, and the same list sent again goes out once.
- **One press of the send button is one sending**, whatever becomes of the answer on its way back and whatever the invited people do meanwhile.
  - *The id.* When the chair confirms, the page makes a random id (a UUID) for that confirmation, and the request carries it. A new confirmation has a new id: another paste, a changed list, or the same list confirmed again after an answer came. Only the very list whose answer never came (no answer at all, or a failure of the server's) goes again under the id it had.
  - *The record.* The server keeps what it answered under the id, in the transaction that sent: table `role_invitation_lists`, with the conference, the chair, a hash of what was asked (the committee and the rows, as they came in) and the answer for each row. It holds ids and the answers' words: no address, and nothing a chair typed.
  - *A request that arrives again under an id that is kept* is answered with what happened the first time, row by row, and sends nothing. So someone who declined in the meantime, or whose invitation a chair cancelled, is not written to again by a request that was already carried out.
  - *The same id with anything else* (other rows, another order, another committee, another conference, another chair) is not that list: it is refused whole, 409 `different_list`, and nothing is sent.
  - *How long.* The record is kept as long as the invitations are: for good, and it goes with its conference. There is no day after which an id could send again. A request that failed left no record: the same id sends when it is asked again.
  - *Arriving at once.* The record is read under the sender's lock, so of the same request arriving several times at once, one sends and the others wait, find the record, and give the same answer.
- **Inviting the same person again on purpose still works.** A new paste, a new confirmation or the form for one address is a new sending. It is held only to what any invitation is held to: someone who declined or whose invitation was cancelled is invited again; someone whose invitation still waits is answered `already_invited`, with no email. The transaction holds the lock of every address in the list and reads under them who is invited, so another chair's request for one of the same addresses waits, and finds the same.
- **The locks are the ones a single invitation takes, in the one order** (spec 02, §1.9; `services/roles.ts`): the conference's roles lock, shared, with the chair read again under it; the conference's row, shared; the sender's lock; then the addresses' locks. A list takes the locks of many addresses, always in the order of the addresses themselves, so that two lists that share addresses never wait for each other.
- **On the page**, "Yes, send" does nothing while a request is on its way. If no answer comes, the page reads the People page's lists again: whatever was sent after all is then set apart in the list as "an invitation is already waiting". If the chair confirms the same list again all the same, it goes under the same id, and the server answers what happened the first time.
- **The emails leave in turn.** A list puts up to 200 emails in the outbox at once, and the outbox delivers fifty at a pass, a pass every half minute (and one more whenever a request queues mail): the last of them leaves about two minutes after the first. The result says so. The outbox is one queue, oldest first, for every kind of email: a sign-in email asked for in those two minutes waits its turn behind the invitations. That is how the outbox has always worked, and sending the decisions does the same; this step leaves it as it is (see "What is not built").

### 1.6 What the chairs typed about someone (open question 11)

- **It is kept on the invitation**, beside the name a chair could always type: an affiliation, a country (its two-letter code), and the languages the person works in (codes). What was not understood is not kept.
- **It is the chairs' own.** It is never mailed, never written to anyone's profile, and never shown to the invited person: not on the page the link opens, not when they are signed in, not after they accept. No view that a reviewer, an author, an agent or a visitor is given holds it. The audit log holds none of it.
- **While an invitation waits, was declined or has expired**, it is listed for the chairs as they typed it, and nothing of the invited person's account is shown, as before (spec 03, §1.2).
- **Once the person has accepted, their own profile counts.** For each detail (name, affiliation, country, languages), the profile's value is what the app shows and uses once it says something. What the chairs typed fills in only where the profile says nothing, and is marked "Typed by the chairs" wherever it is shown.
  - It is read from the invitations to review that the person accepted at that conference, and from no other. Where several say something about a detail, the one answered last counts.
  - Nothing is copied: the invitation keeps what was typed, and the profile is the person's own. When the profile comes to say something, that is shown instead, from then on.
- **Two places show it**, both for chairs in person only:
  - **the People page**, under each reviewer: affiliation, country, and the languages they work in. This is new for every reviewer, not only those from a list: the page used to show a reviewer's name and address and nothing else of their profile;
  - **"Assign a reviewer" on a proposal's page**, beside each reviewer who can be assigned: the languages they work in.
- **Languages when proposals are assigned.** Nothing in the app chooses or orders reviewers by language: a chair assigns by hand, and reads each reviewer's languages beside their name. There are two kinds. The languages a reviewer *said they review in* (English, Spanish, Portuguese; asked when they accept) are their own word, and stay as they are. The languages they *work in* are their profile's, which most new accounts leave empty: there, what the chairs typed is shown instead, marked, until the profile says otherwise. So the column the owner asked for is what a chair reads when choosing a reviewer for, say, a proposal about a work in French.
- *A default, the owner's to change.* The other answer to question 11 was that the chairs' words go once the person has an account. They are kept because an affiliation and a country are what a chair needs to keep a reviewer away from a colleague's proposal, and most reviewers never fill in a profile.

### 1.7 Who may

- **Inviting a list:** a chair of the conference, in person (`chairInPerson`, and `stillChair` inside the transaction: a chair removed while the request was on its way sends nothing). Everyone else is refused as on every People route: 403, and 404 for a draft conference they cannot see. An agent is refused whatever its tier.
- **Reading what the chairs typed:** decided in `packages/policy` and nowhere else (`projectPeople`, `reviewerDetails`, `chairsTyped`, `reviewerCandidate`). A generated property holds it to that for every kind of viewer and every state of an invitation (`packages/policy/src/reviewerList.test.ts`), and the same property is run against eight rules that are broken on purpose, each of which it catches.

## 2. Contracts

| Route | Who | Notes |
| --- | --- | --- |
| `POST /api/conferences/:slug/people/invitations/list` | a chair of the conference, in person | `{ id, pool, rows }`, strict. `id` is a UUID the page makes for one confirmation (§1.5). `pool` is one review pool's key. `rows` is 1 to 200 rows, each `{ email, name?, affiliation?, country?, languages?, lang }`, strict (`RoleInvitationListRow`): `country` two capitals, `languages` at most ten codes each once, `lang` one of `en`, `es`, `pt`. → `{ view: "invited_list", results, sent, invitationsLeft }`, `results` holding one answer for each row in its place (§1.3). Refused whole: 400 `invalid` for a body that is not of that shape, no id, no rows, or more than 200; 409 `different_list` for an id that was used for another request (§1.5); 413 `too_large` over 256 KB; 422 `invalid` with `{ path: "pool", code: "unknown_pool" }`; 403 and 404 as on every People route; 429 for the person's limit on writes |
| `GET /api/conferences/:slug/people` | as before | also `invitationsLeft`. A reviewer also has `affiliation`, `country`, `worksIn` and `typed` (which of `displayName`, `affiliation`, `country`, `worksIn` are the chairs' words). An invitation also has `affiliation`, `country` and `languages`, as typed |
| `GET /api/conferences/:slug/assignments/submissions/:id` | as before | each candidate also has `worksIn` and `worksInTyped` |

**The numbers** (`ROLE_INVITATIONS` in `packages/schema`): `listRows` 500, the most rows the page reads from one list; `listRequestRows` 200, the most rows one request carries, which is `perInviterPerDay`; `listLanguages` 10. The request's body may be 256 KB, as a configuration's may; every other body stays at 64 KB.

**The tables.** Migration `0015_reviewer_list` (after `0013` and `0014`, which are steps 1 and 2 of spec 05):

- adds three columns to `role_invitations`: `invited_affiliation` and `invited_country` (text, null unless typed) and `invited_languages` (an array of text, empty unless typed);
- creates `role_invitation_lists`, the record of each list that was sent (§1.5): `id` (the id the page made), `conference_id` and `inviter_person_id` (both deleted with what they point to), `request_hash`, `results` and `created_at`.

No other table changes, and no row is rewritten.

- *A version of the app from before this step, on a database that has them.* It reads and writes none of them, and keeps working: an invitation it sends has the columns empty, and what a list put there stays, unseen, until this version is back. Rolling back needs no step in the database.

## 3. Decisions taken as defaults

Each is the owner's to change.

1. **Over the day's limit** (question 10): not sent and not queued; given back as text (§1.4).
2. **What the chairs typed, after the person accepts** (question 11): kept, for the chairs; the profile counts where it says something (§1.6).
3. **The language of each email:** chosen once for the list, with "each person's own language" as a choice the chair makes, off until it is chosen (§1.1).
4. **A reviewer's affiliation, country and working languages are shown to the chairs** from the reviewer's own profile too (§1.6). Before this step the People page showed only a name and an address.
5. **A list is for reviewers, and for one committee** (§1.3).
6. **One row that is not of its kind does not refuse the list:** it is answered for itself, and the others go out.

## 4. What is not built

- No file is uploaded: a list is pasted or typed.
- The outbox gives no kind of email a turn before another: after a long list, a sign-in email can be up to about two minutes late (§1.5). Putting sign-in emails first in a delivery pass (`deliverPass` in `apps/server/src/mail.ts`) would end that, for the decisions' emails too; it changes how every email is sent, so it is left for a change of its own.
- Nothing chooses, orders or filters reviewers by language or by country.
- A list cannot be saved and come back to: closing the form, or leaving the page, drops it.
- Shapes the page does not untangle, and shows for the chair to correct instead: a name with a digit in it; two people on one line of a list that is not only addresses. An affiliation before the name, in a list without headings and without a word institutions are called by, is taken in the usual order and asked about (§1.2).
- Nothing clears `role_invitation_lists`: a row for each list that was sent stays, as the invitations do.
- Two columns cannot be swapped in one step: the chair gives one of them its meaning, and then the other.
- The Spanish and Portuguese wording was drafted by a machine, as the rest of the two catalogs was, and awaits a native reader.
