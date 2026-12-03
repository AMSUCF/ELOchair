# Spec 05: People and materials

Status: step 1 is built (roles that match the format, people on a proposal, the email check). Steps 2 to 5 are rules only: each is built in a pull request of its own.

**Builds on:** [spec 02](02-submission-mvp.md), [spec 03](03-review.md) and [spec 04](04-test-people.md). It follows the house rules in [AGENTS.md](../../AGENTS.md) throughout.

## Why

The owner tried the site with the conference chair's needs in mind (2026-12-01). His notes:

- "If you are proposing a panel, should allow other people"
- "roles should be constrained by the type of submission"
- "like easychair -- should it email someone added as coauthor"
- "Add by email and it should match if they are already in system"
- "Add import reviewer list via plain text maybe auto recognize name, affiliation and email columns based on patterns. Language spoken, country"
- "Technical requirements for exhibit, including a diagram for space, computers, what you can bring and what you need us to provide."
- "A link to the work or documentation of it (option)"
- "artist bios and links to portfolio/website"
- "upload images (optional)"
- "What does this exhibition mean to you, and how could it help you?"

And his decisions (2026-12-02):

1. Co-authors: "Yes, have them accept via email." That is how it works already (spec 02, §1.2): an invitation by email, which they confirm, accepting the agreements. It stays.
2. "Build real uploads."
3. "if you enter their full email, it'll indicate whether they have an [account] or if they will be sent an invite."
4. Artists' bios: "As part of the submission? I would want the submitter to manage the full set of artists and their bios. Also having roles match the submission would be better."

## One rule

**A proposal says in its format's own words who is on it, and holds what the program will print about them and about the work.** The person who submits keeps it; the conference's configuration decides what is asked.

## 1. Rules

### 1.1 Roles that match the format (step 1, built)

- A person on a proposal has one of five roles: `lead`, `presenter`, `coauthor`, `panelist`, `moderator`. **The keys stay the five.** The presenter cap, the exports, the emails and the audit log read a role by its key, and go on as before. No table changes.
- **Each format may list its roles** in the conference's configuration: `submissionTypes[].roles`, an ordered list of `{ key, label }`. `key` is one of the five, each at most once. `label` is the format's own name for it, in the conference's languages, its main language always (a paper's lead is its "Lead author", an exhibition's its "Lead artist").
- **The first is what the person who starts the proposal is** unless they choose another.
- **A format without the list offers all five under the names of the app's catalogs, exactly as before.** Every configuration and every proposal there is keeps working.
- **The server refuses a role the format does not offer**: starting a proposal, inviting a person, changing a role. 422, `role_not_offered`. Nobody is invited as the lead, as before: the lead is chosen among the people who confirmed.
- **A proposal keeps a role its format no longer offers** (the format was given its list afterwards, or the draft changed format). It stays, is shown under the catalog's name, and the page says to choose one the format offers. Moving the person in the list does not touch it; once changed, it cannot be changed back. It keeps nothing from being submitted.
- **The lead.** A proposal needs exactly one lead, confirmed, where its format has that role (so: every format without a list, as before). A format whose own roles leave the lead out, such as a panel of an organizer and panelists, needs none. A lead such a proposal kept from before is still one at most, and confirmed.
- **Submitted work stays valid** (spec 02, §1.9). A format that gains the lead's role, by a list that has it or by losing its list, would make every submitted proposal without a lead incomplete. Such a change is refused, on the settings screen and by `import-config` alike, with the number of proposals, as is any change that would give a submitted proposal a problem it does not have. The import names the formats and the problems; nothing is changed, and no flag overrides it (`--force` is about the phase).
- **A format for more than one person needs a role beside the lead's.** Nobody could be added otherwise; the configuration is refused.
- **Wherever a role is shown to a person it is the format's own name**, where it has one: the start form, the proposal's page (its owner's, a co-author's, an invitee's, a chair's, a reviewer's who is shown the people), the invitation's page and its email, the list of what keeps a proposal from being submitted, and the line that says which roles count toward the limit per person (a format that names its roles is told which of them count, or that a proposal in it does not count). Where the format has no name in the reader's language, it is the name in the conference's main language, as the format's own name is shown.
- **Where the key stays:** the two CSV exports (their role column was always the key, which is what a spreadsheet sorts by), the audit log, and what agents read.
- **Chairs change the names on the settings screen**, under the format, like its other wording (stage one: the names of roles a format has). Adding or removing a role, or giving a format its first list, is done by importing a configuration.

### 1.2 A proposal says how many people it takes (step 1, built)

- Formats already have `team: {min, max}`.
- **On the start form**, under the chosen format, one sentence where the format takes more than one person: "This format takes 3 to 24 people. You add the others on the next page."
- **On the proposal's page**, the People section says how many people are on it of how many it needs or can have, in words. While there are too few to submit, that sentence is a notice: "This proposal has 1 of the 3 people it needs. Add 2 more before you submit."
- **One definition** says whether the number of people keeps a proposal from being submitted (`teamSizeIssue` in `packages/schema`): the submit check uses it, and so does the page. The list of what is missing, which a refused "Submit" shows, says the same numbers.
- **"Add a person" is a button near the top of the section**, above the list of people. It opens the form under it, with the address first. It is not offered where the format takes nobody else.
- The form begins with the format's next role after the one a proposal starts with (a panel's panelists, after whoever organizes it), until the owner chooses another.
- The invitation that fills the format closes the form: the button goes with it, and the focus goes to the line that says the invitation was sent.
- People are counted as the submit check counts them: everyone who has not declined, invited people too.

### 1.3 The email check (step 1, built)

- In "Add a person", once a whole address is in the field, the page says one of two things:
  - "This address already has an ELOchair account. They will get the invitation by email and see it when they sign in."
  - "No account uses this address yet. They will be sent an invitation by email, and make their account when they accept."
- **Nothing else about the person.** Not a name, not an affiliation: one word out of a short list comes back from the server.
- **When it asks.** Never on a keystroke, and no timer.
  - **When the address field is left** with a whole address in it, whichever way it is left: Tab, Shift+Tab, a tap or a click on anything else.
  - **When it is asked for**: "Check this address" is pressed, or Enter is pressed in the address field, which does there what that button does. With half an address, both say what is needed and ask nothing.
  - **Not when "Send invitation" is pressed**: the address is on its way then.
  - **Not when the form is closed**, by "Close" or by "Add a person" again. An answer that is still on its way then is dropped: it opens nothing, and the form, opened again, says nothing of it.
  - **Not when another window or tab takes the focus**: the field has not been left, and is where the person comes back to.
  - **An address is asked about once.** Not again while its answer is on its way, and not again once it is answered: leaving the field for "Check this address" asks, and pressing the button then asks nothing more. Where no answer came (the network, the limit), asking for it asks again; leaving the field does not. The answer goes away when the address is changed.
- **Enter sends nothing.** In a text field of "Add a person", Enter never sends the invitation: in the address field it asks, and in the name and the affiliation fields it does nothing. The invitation is sent by "Send invitation" alone: pressed, or with Enter while it has the focus.
- **This tells a signed-in author whether an address has an account.** That is the owner's decision of 2026-12-02. Everywhere else the app still keeps it: an invitation is shown as it was typed until it is answered, to the proposal's owner and to the chairs alike (spec 02, §1.2; spec 03, §1.2).
- **An account** is a person who is somebody's own: someone has signed in with the address, or its person has a name on their profile (confirming an invitation asks for one). An address that was only ever invited has a row with nothing on it, and is not an account yet.
- **Who may ask:** whoever may add people to the proposal, in person, while they may: its owner, while it is a draft or submitted and the call is open. Nobody else: not a co-author, an invitee, a reviewer or a chair; not the public; never an agent, whatever its tier and whoever it acts for; and not an owner whose proposal takes no more people (withdrawn, decided, or after the call).
- **Limited** to 30 checks in 15 minutes for each person. The first refusal in a window is audited (`address_check.rate_limited`: the proposal and the limit's name, never the address). A check that is answered writes nothing at all.
- **Test people** (spec 04). A test proposal takes its conference's test people only, so there the check says whether the address is one of them, and reads no real account. A real proposal is told that a test person's address cannot be invited, for the whole test domain alike.
- The answer is a status line that is on the page before anything is asked, so that it is announced; it is words, not colour.

### 1.4 The people of a proposal and their bios, kept by the submitter (step 2)

- **For each person on a proposal, the proposal itself holds** a name as it should appear, an affiliation, a bio and a link (a portfolio or a website: one https address). These are what the program will use.
- **The person who submits keeps all of them**, their own among them, on the proposal's page.
- **An invited person who has confirmed can correct their own entry**, and nobody else's. The last save stands, and the page says who made it.
- **Where an entry starts.** The owner's from their profile. An invited person's from what the owner typed when inviting, and nothing from that person's profile: an invitation still shows the owner nothing of an account beyond §1.3.
- **The bio's length follows the conference's rule** (`rules.bio`): a bio over it is refused on saving, and where bios are asked for, a missing one is said on the page as it is today.
- **Who sees them follows the rules for the proposal's people**: its people and its chairs; reviewers as their committee's review allows, so never under anonymized review; the public once the proposal is published. Agents of tier M never (they are text).
- **Names and affiliations go on being looked for in anonymized text**, read from the entries.
- **The profile stays the account's own**: the name in the header and on the chairs' pages, and what a person's entry may be started from. It is no longer what a proposal shows.
- **Moving over.** Each entry there is starts as what the proposal shows on that day (the profile for someone who confirmed, what was typed for someone invited), so nothing changes for anyone on the day.
- When someone declines or leaves, their bio and link go; what the owner typed of their name stays for the chairs, as today.

### 1.5 Files on a form: a new kind of field (step 3)

- **A format's form can ask for files**: a field of kind `files` (images of the work, a diagram of the space).
- **Which kinds, how many and how large is the conference's configuration**: `accept` (images, PDF), `maxFiles`, `maxMegabytes` for each file, all within ceilings the app sets.
- **Kept on the server's disk beside the database, never inside it.** The database holds a row for each file (the proposal, the field, its kind as found, its size, a name of the app's own making); the field's answer is the list of its files.
- **Checked by content, not by name.** What a file says it is, and what it is called, decide nothing. An image is decoded and written again; whatever is not an image or a PDF of the kinds the field takes is refused. No SVG.
- **What is hidden inside an image is removed on arrival**: who made it, where and with what (EXIF, XMP, IPTC, a thumbnail). A PDF's document properties are removed too. What a file shows on its face is not the app's to clean: the form says so.
- **Given out only through the app, to whoever may read that field's answer.** A field marked identifying is not given to reviewers under anonymized review, and a files field that says nothing is identifying: the app cannot look for names in a picture. Agents get the number of files, never a file.
- **Never run, and never shown as a page.** Sent under the kind that was found, with headers that keep a browser from treating it as a page; an image is shown inside the app's own pages, a PDF is offered to be saved.
- **A file is saved when it arrives**, as a change to the proposal like any other: by its owner, in the call's window, with the proposal's version; submitted work stays valid.
- **Removed with the proposal**, and with its field's answer: deleting a draft, taking a file off the form, the reset of test data. The file leaves the disk a day later, so that no backup names a file its copy lacks.
- **Part of the backups and of the offsite copies**: the files are copied right after each database dump, kept as long, checked by the same health check, and restored together with it.
- **What the deployment has to change:** a volume for the files, mounted in `app` and read-only in `backup`; the proxy's upload size (nginx `client_max_body_size` on jtm.io, and the in-stack Caddy's request body limit), set to the app's ceiling; the backup and offsite scripts and their restore instructions; an image library in the image; and watching the disk.
- **No way back past it.** A version from before this step cannot read a configuration that has a `files` field at all (a field's kind is one of a fixed list). So a conference is given its first files field only when nobody means to roll back past this step.

### 1.6 The exhibition's form (step 4)

For ELO 2027, as configuration once steps 2 and 3 exist, imported on the owner's word:

- **Technical requirements**, as four short answers: the space the work needs; the computers and equipment it runs on; what the artist brings; what the conference has to provide.
- **A diagram of the space**: a file (an image or a PDF).
- **Images of the work**: files, optional.
- **"What does this exhibition mean to you, and how could it help you?"**
- Beside what is there: the abstract, and the link to the work or to documentation of it (optional).
- The artists, their bios and the links to their portfolios are the people of the proposal (§1.4), under the exhibition's own roles (§1.1).

### 1.7 Reviewers brought in as a list (step 5)

- On the People page, beside "Invite someone", a chair **pastes a list**: rows copied from a spreadsheet, or lines of text.
- **The page recognizes the columns by what is in them**: the address, the name, the affiliation, the country, the languages spoken. A first row of headings is used and not invited.
- **It shows what it understood for the chair to correct**: each column with what it was taken for, each row as it will be sent, and apart from them the rows it could not use (no address, an address twice, someone who already holds the role or has an invitation waiting). Nothing is sent, and nothing leaves the browser, before the chair confirms.
- **One step invites them all to a committee**: the committee and the language of the email are chosen once for the list.
- **Within the daily limits** (`ROLE_INVITATIONS`: 200 invitations a day for each chair, 3 for each address). The confirmation says how many will go out now. Those beyond the limit are not sent and not queued: the page gives them back as text, to paste again the next day.
- What a chair typed about someone is for the chairs' own list, as a typed name is today: never mailed, never written to anyone's profile, never shown to the invited person.
- Each invitation is the invitation of spec 03, §1.2 in every other respect: its link, its limits, its audit row, and no agent.

## 2. Contracts (step 1)

| Route | Who | Notes |
| --- | --- | --- |
| `POST /api/conferences/:slug/submissions` | a signed-in person, in the call's window | `ownRole` may be left out: the format's first role. 422 `role_not_offered` (path `ownRole`) |
| `POST /api/submissions/:id/contributors` | the owner | 422 `role_not_offered` (path `role`), before anything is written or counted |
| `PATCH /api/submissions/:id/contributors/:personId` | the owner | 422 `role_not_offered` for a change to a role the format does not offer |
| `POST /api/submissions/:id/address-check` | the owner, in person, while people can be added | `{ email }` → `{ view: "address_check", answer }`, `answer` one of `account`, `no_account`, `cannot_be_invited`, `test_person`, `test_people_only`. 401 for the public, 403 `agents_read_only` for an agent, 404 for someone the proposal is not shown to, 403 for someone it is shown to, 409 `call_closed`, 429 `rate_limited` |
| `POST /api/invitations/info` | anyone with the emailed link | also `roleLabel`: the format's name for the role, or null |

The configuration's `submissionTypes[].roles` is public, like the rest of a configuration.

`import-config` refuses a configuration that would give a submitted proposal a problem it does not have (exit status 1, nothing changed): the check a settings save makes, under the conference's row, before the phase is moved or anything is written.

No migration. A version of the app from before this step reads a stored configuration that lists roles: it leaves the list out (a format's unknown key is left out on reading, not refused), offers all five roles under the catalogs' names, and asks every proposal for a lead again. Two things follow after such a rollback: a settings save by that version stores the configuration without the lists, which are then imported again; and a proposal submitted without a lead (a panel of an organizer and panelists) is shown to its chairs as having no lead, and its owner cannot change it until someone is the lead.

## 3. Steps

1. **Built:** roles that match the format (§1.1), how many people a proposal takes and "Add a person" (§1.2), the email check (§1.3). ELO 2027's configuration in the repository has its roles; the live site gets them by an import the owner approves.
2. The people of a proposal and their bios, kept by the submitter (§1.4). A migration: the entries.
3. Files on a form (§1.5). A migration, a volume, the proxy, the backups.
4. The exhibition's form (§1.6): configuration only.
5. Reviewers brought in as a list (§1.7).

## 4. Open questions for the owner

1. **A panel without a lead.** ELO 2027's panel offers "Organizer or moderator" and "Panelist", so §1.1 asks a panel for no lead and for no organizer either: three panelists can submit. Should a panel need exactly one organizer?
2. **The Spanish and Portuguese role names** (§1.1) were written with care and by a machine: "Autor o autora principal", "Coautor o coautora", "Ponente", "Organización o moderación", "Intérprete". A native reader should pass them before the import.
3. **Whose text stands** (§1.4) when a co-author corrects their own bio and the submitter edits it again: the last save, as written here, or the person's own once they have written it?
4. **One bio or one for each language** (§1.4)? Profiles hold a bio in each language; a proposal is in one.
5. **Is a missing bio a note, as today, or does it keep a proposal from being submitted** (§1.4)?
6. **The numbers for files** (§1.5): how many images, how large each. Proposed: 5 images of at most 10 MB, one diagram of at most 10 MB.
7. **PDFs** (§1.5): is a PDF needed for the diagram, or are images enough? Images can be cleaned and shown; a PDF can only be offered to be saved, unchecked for what it holds.
8. **Technical requirements** (§1.6): four short answers, as written here, or one text? Which of them are required?
9. **"What does this exhibition mean to you"** (§1.6): who reads the answer, the reviewers or the chairs only? A field for the chairs only does not exist yet. Is it required?
10. **Beyond the daily limit** (§1.7): given back as text to paste the next day, as written here, or sent by the app the next day without anyone pressing anything?
11. **After a reviewer accepts** (§1.7): do the chairs keep what they typed about them (country, languages), or does the person's own profile take its place?
