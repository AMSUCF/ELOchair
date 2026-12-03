# Spec 05: People and materials

Status: steps 1, 2 and 5 are built (step 1: roles that match the format, people on a proposal, the email check; step 2: the people of a proposal and their bios, kept by the submitter; step 5: reviewers brought in as a list, whose detail is in [spec 05b](05b-reviewer-list.md)). Steps 3 and 4 are rules only: each is built in a pull request of its own.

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

### 1.4 The people of a proposal and their bios, kept by the submitter (step 2, built)

- **For each person on a proposal, the proposal itself holds an entry**: the name as it should appear, an affiliation, one bio and one link (a portfolio or a website). It is what the program will print, and what every view of the proposal shows of that person.
- **The person who submits keeps all of them**, their own among them, on the proposal's page. Someone who is still invited has an entry too, and the owner keeps it like the others.
- **An invited person who has confirmed can correct their own entry**, and nobody else's, on the same page. Someone who is only invited saves nothing: they have agreed to nothing yet.
- **The last save stands**, and the card says who made it and when ("Last saved by … on …"). *A default, the owner's to change: question 3.*
- **One bio for each person on a proposal**, in whatever language they write it; not one for each language. *A default, the owner's to change: question 4.*
- **A missing bio is a note on the page, as before, and keeps nothing from being submitted.** *A default, the owner's to change: question 5.*

**Where an entry starts**

- **The owner's, from their own profile**, when the proposal is started: the name, the affiliation and one bio. The bio is the profile's in the proposal's language, or else in the conference's main language, or else the first there is by its language's code. No link: a profile has none.
- **An invited person's, from what the owner typed when inviting** (the name and the affiliation), and nothing from that person's profile: an invitation still shows the owner nothing of an account beyond §1.3.
- **Confirming moves nothing of a profile into a proposal**, with one exception. Where the owner typed no name, the entry takes the name the person confirms under: their profile's, which confirming asks for where the profile has none. Without that a proposal would hold a person nobody can name, and a submitted proposal would stop being valid at the moment an invitation is confirmed.
  - What the owner did type stands until the owner or that person changes it. The invitation's page says what the proposal lists the person as, and that they can correct it once they have confirmed; the name it asks for is their account's.
- **A profile that is saved afterwards changes no entry.** The two are apart from the moment an entry is made.
- One statement says all of this (`giveEntries` in `apps/server/src/services/entries.ts`): whoever is on a proposal without an entry gets one, from the profile if they are confirmed and from what was typed if they are invited. It runs when a proposal is started (for its owner), when someone is invited, and at every start of the server ("Moving over", in §2).

**Saving an entry**

- **A change to the proposal like any other**: by its owner or by that person, in person, in the call's window (which does not bind a test proposal: spec 04), on the proposal's version (409 `stale` on an older one), audited, and submitted work stays valid. Agents never write.
- **A save names the entry it was typed on** (`base`: `entryRevision` of that entry, one number made of its four values, which the page and the server work out alike). Where the entry as it is saved by then is another one, the save is refused (409 `entry_stale`) and replaces nothing, whoever saved the newer one, whatever version of the proposal the save names and however often the page was loaded since. This is the server's own line under "what was typed never replaces a newer save unasked" (the page, below): no state of any page can overwrite silently.
- **Who may save which entry is decided in `packages/policy`** (`canEditEntry`): the owner for anyone on the proposal, someone confirmed for themself, while the proposal is a draft or submitted. Nobody else: not someone who is only invited, not a chair, not a reviewer.
- **The whole entry is sent every time.** A value sent as nothing is a value taken away. The name is never empty; everything else can be.
- **A save that changes nothing writes nothing**: the entry stands as it is, with whoever saved it last.
- **The audit row** (`contributor.entry_saved`) names whose entry it was and which of the four values changed. Never a word of them.
- **The bio's length follows the conference's rule** (`rules.bio`). A bio over it is refused when it is saved, at the bio, with both numbers. Words are counted as the app counts them everywhere (`countWords`), in the proposal's language, since a bio is in whatever language its person writes. Whatever the rule, at most 5,000 characters.
  - A bio that is over the limit already (it came over from a long profile bio, or the chairs lowered the limit since) stays, and is noted on the page. It keeps nothing else of the entry from being saved, until it is written again.
- **The link is one https address** (`entryLinkProblem` in `packages/schema`). Refused:
  - what is not one whole address that begins with `https://`: a host without the scheme (`example.org/me`), another scheme (`http:`, `javascript:`, `mailto:`), two addresses, an address with a space, a backslash, a control character or an invisible character in it;
  - a user name or a password in the address (`https://name@example.org`), which can make it read as another site's;
  - a host that is no name on the web: one word (`https://localhost`), or numbers (`https://10.0.0.1`, `https://[::1]`);
  - more than 500 characters.
  - It is kept as it was typed, without the spaces around it, and a page makes it a link only if it still passes.
- **Nothing the chairs change about bios can leave submitted work invalid**, since a bio keeps nothing from being submitted. The settings save and `import-config` both take a lower limit, or a conference that no longer asks: they make one check of submitted work between them (`submittedWorkGains`), which reads what a proposal holds about its people and never a profile.

**Who sees an entry**

Decided in `packages/policy` and nowhere else (`shownIdentity` in `derived.ts`, and the projections), following the rules for a proposal's people:

- **The proposal's people** (its owner, whoever confirmed, whoever is invited) **and its chairs**: all of it, with who last saved it and when. An invited person is still shown nobody's address.
- **Its reviewers, as their committee's review allows**, and only while they read the proposal at all (spec 03, §1.3):
  - under anonymized review, nothing: no name, no affiliation, no bio and no link, of anyone, and no list of people. The scientific committee is double-blind;
  - where names are shown, the name and the affiliation;
  - where review is open, the bio and the link too;
  - of people who have confirmed only, in both.
- **The public, once the proposal is published**: of people who have confirmed only.
- **An agent of tier M, never.** Of a proposal that is not published it is given ids and roles, as before, and no word of an entry. Of a published one it is given what the public is, less the bios and the links; the names and affiliations it was given there before, it still is. An agent of tier C is given what its owner is.
- **Someone who declined or left has no entry**, and no view shows one for them: also where a row still holds one, which an older version of the app can leave (§2).
- **The profile stays the account's own.** A profile's name, affiliation and bios are in no view of a proposal. What is still read from an account:
  - the name in the header and on the chairs' pages about people (People, Assignments, a proposal's reviewers), and the test people's names on "Test users";
  - where the owner's own entry starts;
  - what only an account holds: the address mail is sent to, the languages it is written in, and, for the chairs of a proposal and in their exports, the address, the country, the pronouns and the ORCID iD of someone who has confirmed.
- **What is looked for in anonymized text** (`identityHints`) is both of these, for everyone on the proposal:
  - **what the proposal says of them**: the name and the affiliation of their entry;
  - **who they are**, as before there were entries: for someone who has confirmed (the owner among them) their account's own name, affiliation, address and ORCID iD; for someone invited, what the owner typed when inviting, and nothing of their account.
  - An entry can be given any name, and the text would still name its author. So the scan is never weaker than it was before the entries, for any proposal: whatever that scan found, this one finds (a generated property in `packages/policy/src/selfid.test.ts` holds it to that).
  - **The account's values are used to look, and are shown to nobody.** A finding is told to the proposal's people as the text it is in and its kind, each once ("the abstract mentions an author's name"): never the words that matched, whose they are, or how many there were. Chairs and agents are given a number. So a warning can only say that words the owner already wrote are a detail of someone on the proposal; it never gives a name the owner did not type. Someone invited has no part of their account looked for, so nothing about it can be learnt this way.
  - The page's own check while the owner types knows what the page shows (the entries) and the owner's own account. Other people's accounts are never sent to a browser for it: the server finds those when the text is saved, and the page shows its findings then.

**Every place a proposal's people are shown, exported or mailed**

- The owner's, a co-author's and an invitee's page of the proposal, and "My submissions".
- The chair's page of the proposal, the chairs' list, and both CSV exports. The contributors' export has two more columns at its end, `bio` and `link`; `has_bio` stays.
- The reviewer's page and list, as above.
- What agents read: the same projections, through the list, the proposal and the four tools.
- The invitation's page and its email: who invites is named as the proposal names its owner, and the page says what the proposal lists the invited person as. Nothing else of anyone's entry is on either.
- The notices to the owner when someone confirms, declines or leaves: they name the person as the proposal did, or by the address where it had no name.

**When someone declines or leaves**, their entry goes: their bio and their link, and whatever was corrected of their name. What the owner typed when inviting stays on their place in the proposal, for the chairs alone, as before. When the owner removes someone, or deletes the draft, the entry goes with them.

**The page**

- **One sentence at the top of the People section** says that this is what the program will print, and who can change it. It has its own wording for the owner, for a co-author, for someone invited and for a chair; once the proposal can no longer be changed (the call has closed, or a decision was sent), it says that instead.
- **Each person's card** shows the name, the affiliation, the bio with its length in words against the conference's limit, the link, and who last saved the entry. Where the conference asks for bios, a card without one says "No bio yet.", and the page says where to add it.
- **A card is as short as it can be with everything on it**: the owner reads up to eight of them on a phone.
  - **A long bio shows its first lines** (about three on a phone: 100 characters, to the end of a word), with one button, "Show all", which puts the whole bio in their place and becomes "Show less". It is one real button: it says which of the two it is (`aria-expanded`) about the paragraph it controls, and keeps the focus. What is not shown is not on the page, for a screen reader as for the eye. A bio that fits (150 characters and three lines) is shown whole, with no button.
  - **A link is two lines at most.** A longer address is cut at its end, and all of it is the link.
  - The state ("Confirmed", "Invited") sits beside the name; the length in words and who last saved the entry share one quiet line; "Edit name, bio and link" and the card's other controls share rows where they fit.
  - A word longer than the first lines of a bio is cut where they end (it has to be cut somewhere, and "Show all" gives the rest), and wraps like any long word: it never widens the card.
  - At 320 pixels with the text at twice its size nothing scrolls sideways, in any of the three languages: a button's words wrap, and a role's select is as wide as the card and no wider.
- **"Add a person" stays as short as it was**: the address, a name, an affiliation, the role and the language of the email. The bio and the link are added on the card afterwards.
- **"Edit name, bio and link"** puts the form in the card, in place of the text. The owner has it on every card, a co-author on their own.
  - Opening it moves the focus to its first field. "Cancel", and a save that went through, put the focus back on the button.
  - **Nothing submits the form.** Enter in a one-line field saves nothing, as in "Add a person" (§1.3); in the bio it is a new line. "Save" alone saves: pressed, or with Enter while it has the focus.
  - With nothing to save, "Save" stays in its place, is marked as unavailable, and says that there are no changes to save.
  - **A save is said once**, in the section's status line, which is on the page before it.
  - **What is refused is said under the field it is refused at**, which takes the focus and is described by the message. The page says what it can tell before it sends anything: a missing name, a bio over the limit, a link that is not one https address.
  - **Text typed while a save is on its way stays in the form**, which then stays open.
  - **Unsaved text survives a reload** (`apps/web/src/unsaved.ts`, as for the proposal's own form): what was typed into an entry and not saved is kept in that browser under the person's own id, by the proposal and the person the entry is about, and is back in an open form with a notice and a way to discard it. Only what was typed is kept (the fields that were changed), never the saved entry.
  - **It is kept from the moment the card is that person's to change**, also where that comes with no page load in between: someone who confirms in the app and types into their card at once has their text kept like anyone's. And from the moment the card is not theirs, nothing more is written for them (`keepUnsaved`, which `useUnsaved` wraps, follows whose the form is while it is on the page).
- **What was typed never replaces a newer save unasked**, however often the page is loaded, in whichever tab (`apps/web/src/entryForm.ts` has the rule, and the server holds the same line: "Saving an entry").
  - **Kept text remembers which saved entry it was typed on**, and nothing but the person changes that: not loading the page, not the proposal being loaded again, not another tab.
  - **While the entry as it is saved now is another one, the card says so every time**: that the details were saved again and what was typed has replaced nothing. It shows what is saved now (name, affiliation, bio, link, who saved it and when) above the form, which holds what was typed, and offers exactly two choices.
    - **"Use what is saved"**: what was typed is dropped, in the form and in the browser.
    - **"Keep what I typed"**: from then on the text counts as typed on the entry as it is saved now. Only then does "Save" send it. The focus goes to "Save".
  - Until one is chosen, "Save" stays in its place, is marked as unavailable, says "Choose above first", and sends nothing.
  - A field nobody typed into follows what is saved: only what was typed can replace anything.
  - The notice arrives in a region that was on the page before it, so it is said aloud; it takes no focus, since nothing was pressed.
- **Kept text goes when its card goes**, with no late write bringing it back. Every way a card, or the right to change it, ends:
  - **the owner removes the person**: at once, with any write that was still waiting (the card's own form ends it);
  - **the person declined or left, or was removed in another tab**: as soon as the page shows the proposal without them (when it is loaded, or loads the latest version);
  - **the draft is deleted**: at once on the page that deletes it; elsewhere, when the page is told there is no such proposal;
  - **the proposal is withdrawn or decided, or the call closes**: as soon as the page knows no card on it can be changed;
  - **the person is no longer one who may change that card** (a co-author who left or was removed, someone who reads the proposal as a chair or a reviewer only): when their page of the proposal is loaded;
  - **the person signs out**: everything they typed about anyone goes from that browser, in every tab, and no form of theirs that is still open writes again (`forgetPerson`).
  - **Someone else who signs in on the same browser** is shown none of it and finds none of it in the browser's store: text is kept under the id of the person who typed it and read under no other.
  - What a page never gets to end: text kept for a proposal whose page the person does not open again in that browser. It stays there, under their id, until they sign out or 30 days have passed, and is shown by no page.
- **A save made on an older version of the proposal.** For the owner it is the editor's usual choice (load the latest version, and keep or discard what is unsaved). For a co-author the page loads the proposal again by itself and says so; what they typed is still in the form. If it was that person's entry that changed, the card then asks as above.
- Phone first, as everywhere: nothing scrolls sideways at 360 pixels (a long word or address in a card wraps), every control is at least 44 pixels tall, and axe passes in the light and the dark theme. English, Spanish and Portuguese.

**The chairs' settings.** Both parts of `rules.bio` are on the settings screen, where the conference has the rule: "Ask for a bio of each person on a proposal", and "Most words in a bio". Giving a conference the rule, or taking it away, is done by importing a configuration.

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

Built. This section says what the step is; every rule of it, its route, its table and what is not built are in [spec 05b](05b-reviewer-list.md).

- On the People page, in "Invite someone", **"Paste a list"** opens a form in place of the one for a single address: rows copied from a spreadsheet, values between commas or semicolons, lines of text, or the "To" line of an email. At most 500 rows.
- **The page recognizes the columns by what is in them**, in the browser: the address, the name, the affiliation, the country, the languages spoken. A first row of headings is used and not invited.
  - A country or a language is matched against the lists the app has, and never guessed. A name that fits more than one country ("Congo", "Korea") is asked about, with the countries it fits.
  - A name and an affiliation are never told apart silently: where two columns could each be the name, they are taken in the usual order and the page says so at the columns.
- **It shows what it understood for the chair to correct**: each column with what it was taken for; each row as it will be sent, in a line or two, with every detail by its name in words; and apart from them the rows it could not use, each with why (no address, an address twice, someone who already reviews or has an invitation waiting, a test person's address). A correction is one detail of one row, and what is sent is what is shown. Nothing is sent, and nothing leaves the browser, before the chair confirms.
- **One step invites them all to a committee**: the committee and the language of the emails are chosen once for the list, with "each person's own language" as a choice where the list gives languages.
- **One press of the send button is one sending.** Each confirmation has an id; a request that arrives again under an id the server has kept is answered as the first time, and sends nothing.
- **Within the daily limits** (`ROLE_INVITATIONS`: 200 invitations a day for each chair, 3 for each address). The confirmation says how many will go out now. Those beyond the limit are not sent and not queued: the page gives them back as text, which cannot run as a formula in a spreadsheet, to paste again the next day.
- **What a chair typed about someone is for the chairs' own lists**: never mailed, never written to anyone's profile, never shown to the invited person. Once the person has accepted, their own profile counts wherever it says something; what the chairs typed fills in where it says nothing, marked "Typed by the chairs".
- Each invitation is the invitation of spec 03, §1.2 in every other respect: its link, its limits, its audit row, and no agent.

## 2. Contracts

### Step 1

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

### Step 2

| Route | Who | Notes |
| --- | --- | --- |
| `PUT /api/submissions/:id/contributors/:personId/entry` | the owner, for anyone on the proposal; someone confirmed, for themself | `{ version, base, name, affiliation, bio, link }`, strict, all four values every time (`null` takes a value away; `name` is never null); `base` is which saved entry the save was typed on (`entryRevision`) → the proposal as the caller is given it. Refused, in this order: 401 for the public; 403 `agents_read_only` for an agent; 400 `invalid` for an input that is not of its kind (below); 404 for someone the proposal is not shown to; 403 `forbidden` for someone it is shown to who saves no entry on it (someone only invited, a chair, a reviewer; anyone once it is decided or withdrawn); 409 `call_closed`; 409 `stale` with the version, asked of whoever got this far, so that a page that is out of date loads the proposal again; then 403 `forbidden` for a co-author and another person's entry, and 404 where nobody of that id is on the proposal (someone who declined is not); then 409 `entry_stale` where `base` is not the entry as it is saved now. 400 `invalid` with the path of a value that is not of its kind (a name that is empty, of two lines or with hidden characters; a link that is not one https address; a bio of more than 5,000 characters; a key that is not one of the five); 422 `invalid` with `{ path: "bio", code: "too_many_words", params: { count, max } }` |
| `GET /api/submissions/:id`, the lists, `GET /api/me/submissions` | as before | a person's `displayName` and `affiliation` are the entry's. The owner's, a co-author's, an invitee's and a chair's view also carry `bio`, `link`, `savedBy` (a person's id) and `savedAt`; a reviewer's `bio` and `link` in open review; the public's `bio` and `link`, which an agent of tier M is not given. The chair's view no longer carries `bios` |
| `GET /api/submissions/:id/check` | as before | `missingBios` and `longBios` are read from the entries, and are the positions of everyone on the proposal, invited or confirmed. `selfIdentification` names each text and kind of detail once (`{ path, kind }`): what was looked for is in §1.4, "Who sees an entry" |
| `POST /api/invitations/info` | anyone with the emailed link | `ownerName` and `invitedName` are the entries' names |
| `GET /api/conferences/:slug/contributors.csv` | as before | two more columns at the end: `bio`, `link` |

**The table.** `contribution_entries`: `submission_id` and `person_id` (the key, and a foreign key to that person's place on the proposal, which takes the row with it), `name`, `affiliation`, `bio`, `link`, `created_at`, `saved_at` and `saved_by_person_id` (null on an entry nobody has saved since it was made; the id becomes null if that person's record is ever deleted). A row is there while its person is on the proposal, invited or confirmed, and for nobody else. No existing table is changed.

**Two migrations.**

- `0013_contribution_entries` makes the table.
- `0014_entries_moved_over` is **moving over**: everyone who is on a proposal that day gets an entry that says what the proposal showed of them, so that nothing changes for anyone on the day. Someone who has confirmed gets their profile's name and affiliation and one bio of their profile's (chosen as for an owner, above); someone who is invited gets what the owner typed, and nothing of their profile; someone who declined gets none. It is a custom migration: drizzle-kit makes the file, and the one statement in it is written by hand, as the audit log's trigger was. It is a copy of the statement the app runs for whoever has no entry (`giveEntries`), and a test holds the two to the same result.

**A version of the app from before this step, on a database that has the table.** It reads and writes none of it, and keeps working:

- Nothing it reads has changed: no column was added to a table it knows.
- It puts someone on a proposal without an entry (nothing requires one). It removes someone, or deletes a draft, and their entry goes with their place (the foreign key). It deletes a person, and an entry they saved keeps its text and loses their id.
- **What it shows** is what it always showed: someone confirmed by their profile, someone invited as the owner typed them. So whatever was written on a proposal since this step is not shown while that version runs: a name that was corrected, a bio, a link. None of it is lost: it is in the table, and is what the proposal shows again when this version is back.
- **What it leaves** is put right at the next start of this version, before any request is served (`moveOverEntries`, as `markReviewBegun` is):
  - someone it added has no entry, and gets one: what that version showed of them, which is what moving over means;
  - someone who was invited here without a name and confirmed there has an entry without a name, and gets their own;
  - someone who declined or left under it still has an entry, which goes. Until then no view shows it.
- Rolling back needs no step in the database. (`reset-test-data` before a roll-back past spec 04 is as it was; it removes the entries of test proposals with the proposals.)

## 3. Steps

1. **Built:** roles that match the format (§1.1), how many people a proposal takes and "Add a person" (§1.2), the email check (§1.3). ELO 2027's configuration in the repository has its roles; the live site gets them by an import the owner approves.
2. **Built:** the people of a proposal and their bios, kept by the submitter (§1.4). Two migrations: the entries, and moving over.
3. Files on a form (§1.5). A migration, a volume, the proxy, the backups.
4. The exhibition's form (§1.6): configuration only.
5. **Built:** reviewers brought in as a list (§1.7, and [spec 05b](05b-reviewer-list.md) for the detail). One migration: what the chairs typed, on the invitation, and the record of each list that was sent.

## 4. Open questions for the owner

1. **A panel without a lead.** ELO 2027's panel offers "Organizer or moderator" and "Panelist", so §1.1 asks a panel for no lead and for no organizer either: three panelists can submit. Should a panel need exactly one organizer?
2. **The Spanish and Portuguese role names** (§1.1) were written with care and by a machine: "Autor o autora principal", "Coautor o coautora", "Ponente", "Organización o moderación", "Intérprete". A native reader should pass them before the import.
3. **Whose text stands** (§1.4) when a co-author corrects their own bio and the submitter edits it again: the last save, or the person's own once they have written it?
   - **Built as: the last save**, and the card says who made it and when. A default taken so that step 2 could be built, and the owner's to change.
   - To change it: `canEditEntry` in `packages/policy` is the one rule for who may save an entry, and the entry already records who saved it last (`saved_by_person_id`). "The person's own once they have written it" is one more line there (the owner may not save an entry its person saved last).
4. **One bio or one for each language** (§1.4)? Profiles hold a bio in each language; a proposal is in one.
   - **Built as: one bio for each person on a proposal**, in whatever language they write it. A default, and the owner's to change.
   - To change it: the entry's `bio` is one column and one value in every view. A bio for each language would make it a text by language, as a profile's `bios` is, in the table, in `PersonEntry` (`packages/schema`), in the form and in the export.
5. **Is a missing bio a note, as today, or does it keep a proposal from being submitted** (§1.4)?
   - **Built as: a note.** A missing bio, and one that is over the limit, keep nothing from being submitted. A default, and the owner's to change.
   - To change it: `validateSubmission` in `packages/schema` is the one definition of what keeps a proposal from being submitted; a missing bio would be one more issue there, read from the entry as a missing name is. It would then also be part of what must stay valid, so a settings save or an import that began to ask for bios would be refused while a submitted proposal lacked one.
6. **The numbers for files** (§1.5): how many images, how large each. Proposed: 5 images of at most 10 MB, one diagram of at most 10 MB.
7. **PDFs** (§1.5): is a PDF needed for the diagram, or are images enough? Images can be cleaned and shown; a PDF can only be offered to be saved, unchecked for what it holds.
8. **Technical requirements** (§1.6): four short answers, as written here, or one text? Which of them are required?
9. **"What does this exhibition mean to you"** (§1.6): who reads the answer, the reviewers or the chairs only? A field for the chairs only does not exist yet. Is it required?
10. **Beyond the daily limit** (§1.7): given back as text to paste the next day, as written here, or sent by the app the next day without anyone pressing anything?
    - **Built as: given back as text**, not sent and not queued. A default, and the owner's to change ([spec 05b](05b-reviewer-list.md), §1.4).
    - To change it: sending the next day needs a queue of invitations that nobody is watching, and an email that leaves a day after a chair confirmed it.
11. **After a reviewer accepts** (§1.7): do the chairs keep what they typed about them (country, languages), or does the person's own profile take its place?
    - **Built as: both.** The chairs keep what they typed; the person's own profile is what the app shows and uses wherever it says something, and what the chairs typed fills in only where it says nothing, marked as theirs. A default, and the owner's to change ([spec 05b](05b-reviewer-list.md), §1.6).
    - To change it: `reviewerDetails` and `chairsTyped` in `packages/policy` are the one rule for which of the two is shown.
