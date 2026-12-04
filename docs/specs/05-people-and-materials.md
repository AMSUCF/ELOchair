# Spec 05: People and materials

Status: steps 1, 2, 3 and 5 are built (step 1: roles that match the format, people on a proposal, the email check; step 2: the people of a proposal and their bios, kept by the submitter; step 3: files on a form, which in this step are pictures; step 5: reviewers brought in as a list, whose detail is in [spec 05b](05b-reviewer-list.md)). No conference's form asks for files yet: that is step 4, which is rules only and is built in a pull request of its own.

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

### 1.5 Files on a form: a new kind of field (step 3, built)

**In this step a file is a picture.** JPEG, PNG and WebP; no SVG, no GIF, no HEIC, no PDF. *A default, the owner's to change: question 7.*

**The field**

- **A format's form can ask for files**: a field of kind `files` (pictures of the work, a diagram of the space). It has a label and a help text in the conference's languages and may be required, like any field.
- **Which kinds, how many and how large is the conference's configuration**, within ceilings the app sets:
  - `accept`: the kinds taken, each named once, out of `jpeg`, `png` and `webp`. Left out: all three.
  - `maxFiles`: 1 to 10. Left out: 10.
  - `maxMegabytes`, for each file: 1 to 10, a whole number. Left out: 10.
  - *The ceilings (10 files in a field, 10 MB a file) are defaults, the owner's to change: question 6.*
- **A files field that says nothing about anonymity is identifying.** The app looks for the authors' names in text and cannot look for them in a picture, so pictures are kept from anonymized review unless the chairs say, for that field, that reviewers may see them (`identifying: false`). Every other kind of field is as it was: not identifying unless it says so.
- **A files field cannot be public** (`public: true` is refused), and takes none of the settings of a typed answer (`options`, `maxWords`, a number's range); no other kind of field takes `accept`, `maxFiles` or `maxMegabytes`.
- **Its answer is the proposal's files under its key**, never a value among the proposal's `fields`: a save of the form that sends one is refused (`wrong_kind`).
- **What keeps a proposal from being submitted** (`validateSubmission`): a required files field with no file (`required`), more files under a field than it takes (`too_many_files`, with both numbers), and files under a key that is no files field of the format (`unknown_field`).

**Every limit, with its number** (`FILES` in `packages/schema/src/files.ts`: the pages and the server read the same)

| | |
| --- | --- |
| One file | 10 MB (1,048,576 bytes each) as it arrives, and as it is stored |
| One field | 10 files |
| One proposal | 20 files, and 50 MB on the disk as stored, over all its fields |
| One picture | 40 million pixels; stored no larger than 2560 pixels on a side |
| Its small copy, for lists | a WebP no larger than 480 pixels on a side and never more than 256 KB (one that comes out larger is written again more coarsely); counted toward none of the limits of a field or a proposal |
| What a picture is said to show | one line, 500 characters |
| One person, and one proposal | 40 uploads and 200 MB read in 15 minutes; a refused upload counts |
| One person, in a day | 250 MB added to the disk, as stored (pictures and small copies), whether or not they were removed since |
| The whole server | 10 uploads held at once, one of each person's; 2 pictures worked on at once |
| One upload | has to keep arriving: 128 KB at least in every 5 seconds (about 205 kilobits a second). 120 seconds at most in all, and fewer for a field that takes less (46 for one megabyte); 30 seconds to be written again |
| The whole directory | 5 GB, everything in it counted (pictures, small copies, removed files that wait a day for the sweep, unfinished files). The server's `FILES_MAX_TOTAL_MB` |
| The disk | no file is taken while fewer than 5 GB are free (the server's `FILES_MIN_FREE_MB`), or where the free space cannot be read |
| A removed file | leaves the disk 24 hours after its row |

**How much the server keeps, and how fast** (the limits against a disk that fills and places that are held)

- **The directory holds no more than it is told it may** (`FILES_MAX_TOTAL_MB`, 5 GB unless the server says otherwise), everything in it counted: a removed picture still counts for the day it stays. At the ceiling no file is taken (503 `files_unavailable`, before a byte is read), the log says so once a minute at most, and `/healthz` says `"files": "store_full"`. The count is a running total, measured from the directory when the server starts and set to what the directory holds again by every sweep (hourly).
- **One person adds 250 MB to the disk in a day at most**, as stored, removed or not (429 `daily_limit`): five proposals filled to the brim, a twentieth of the ceiling. Kept in memory, like the other limits: a restart forgets it; the ceiling, which is measured, is not forgotten.
- **The free-space guard fails closed**: where the disk does not say what it has free, no file is taken. The floor is `FILES_MIN_FREE_MB`, 5 GB unless the server says otherwise: the disk is shared with the database and the backups.
- **A body has to keep arriving**: one that delivers fewer than 128 KB in any 5 seconds is given up on (408), and the time a whole upload may take is what that pace needs for the field's limit, 120 seconds at most. **Being told to try again (503 `busy`) counts against nobody.**
- **None of the three is ever passed, by one upload or by ten at once: room is held before a picture is read.** When an upload is let in, before a byte of its body is read, the most it could come to store is held for it: its field's limit for the picture, and 256 KB for the small copy. It is let in only if what is stored, what is held for every upload on its way and this one stay within the directory's ceiling and within the person's day, and the disk keeps its floor with all of that taken off what it has free. Asked one at a time, so that of two that arrive together the second is asked with the first's share counted. When the picture is stored, what was held becomes what it came to; however else the upload ends (any refusal, an error, a connection that is lost, a body that trickles), what was held is given back in the same step that gives its place back. **The price: the last picture before a limit may be refused although it would have fitted.**
- What remains: the copies in the backups are kept as long as a dump names them, so what was added and removed still takes room there for as long as retention keeps those dumps; the free-space floor is what ends it. Ten accounts that each send a body at the pace can still hold the ten places, at a cost in traffic that used to be none.

**Where files are kept**

- **On the server's disk beside the database, never inside it**: in one directory, named by the environment variable `FILES_DIR`.
  - Set, and not a directory the server can write to: the server does not start, and says which variable, which directory and why.
  - Not set: the server runs without files, says so once in its log, and refuses every upload in plain words (503 `files_unavailable`). `import-config` then refuses a configuration that asks for files.
- **The database holds a row for each file** (`submission_files`): the proposal, the field, the kind as it was found, the size in bytes, the size in pixels, what the picture is said to show, the name of the file on the disk, who added it and when.
- **The name on the disk is the app's own**: thirty-two random hexadecimal digits and the ending of the kind that was found. Nothing of the name a file had on its owner's device is ever used, stored or logged: an upload carries no name at all. The name on the disk is told to nobody: a file is asked for by its row's id.
- **The row also holds the SHA-256 of what was stored**: of the picture and of its small copy, taken when they are stored from the bytes the app writes (never from the upload as it came, and from memory: nothing is read a second time, and no limit or reservation of an upload changes). It is the app's own record of what it stored, which the backups hold their copies to (below). It is told to nobody: it is in no answer of any route, no export, no agent's tool and no audit row.
  - A row from before this was recorded, or written by a version of the app from before it, has none. **The server gives it one when it starts**, from the file on the disk as it is then, before anything is served; a recorded one is never written again, so this may run twice. A picture that is not on the disk, or cannot be read, gets none: nothing is made up, the log says how many there are and names one, and the next start tries again. A small copy that is not there is no fault.
  - `check-files` (the command line) reads every stored file and holds it to its row: it names what is missing or is not the file that was stored, fails if anything is, and changes nothing. Nothing compares the app's files with their rows by itself.

**What happens to a file on arrival**

- **Nothing of it is read until the server knows the person may add a file there now**: who they are, that the proposal is theirs to change in the call's window, on its version, that the field takes files and has room, that their limits are not used up, and that the server has a place for one more upload. A refusal before that reads none of the body.
- **Then it is read into memory, counted byte by byte against the field's limit**, and the reading stops at the first byte over. A length the request states is not believed: over the limit it is refused unread, and under it the bytes are counted all the same. A body that stops arriving is given up on.
- **Checked by content, not by name.** The first bytes say whether the file is a JPEG, a PNG or a WebP. What the upload says it is decides nothing: every upload is sent as `application/octet-stream`, and anything else is refused (415).
- **An image is decoded and written again**, by sharp (libvips), and what is stored is that new picture, never the file as it came. The library is pinned at one exact version in `apps/server/package.json` and by hash in `package-lock.json`; its own build of libvips comes with it from npm, so the image needs no system package, and no install script runs. It is told, once for the whole process, to load JPEG, PNG and WebP from memory and nothing else: every other loader it has (SVG, GIF, TIFF, HEIF, PDF) is switched off.
- **What is hidden inside an image is gone from what is stored**: EXIF (who made it, where, when, with what, and an embedded thumbnail), XMP, IPTC, comments, text chunks and the colour profile. The EXIF orientation is applied to the pixels first, so the picture stays upright; colours are converted to sRGB, so they stay right without the profile. Whatever follows the end of the picture in the file is neither read nor written.
- **A limit on pixels is checked from the file's header**, before any pixel is decoded: a file of a few bytes that claims an enormous size is refused there. A picture larger than 2560 pixels on a side is made smaller; a smaller one is never made larger.
- **One still picture.** An animated WebP and an animated PNG are refused, in words: a frame chosen by the app would not be what its owner meant to show.
- **Refused in plain words**, with nothing stored: what is no JPEG, PNG or WebP by its content (`not_an_image`: an SVG, a GIF, an HEIC, a PDF, a page, a file cut short, one that does not decode), a kind the field does not take (`kind_not_accepted`), too many pixels (`too_many_pixels`), an animation (`animated`), too large (`too_large`), nothing at all (`empty_file`).
- **A PNG is whole or it is refused** (`not_an_image`): its chunks follow one another, each within the file, to a complete last chunk (no data, the letters `IEND`, its checksum). The image library takes a PNG that is cut off just before or inside that chunk without a word, so the app looks for it itself, in one pass over the chunks' headers that stops at the first length pointing past the end of the file. What follows a complete last chunk is not the picture's: it is not looked at, read or kept.
- **HEIC is not taken.** The library's build cannot decode it. An iPhone's photo picker hands a web page a JPEG where the page asks for JPEG, PNG and WebP, which the form's chooser does.
- **No smaller copy is made for lists.** One picture is stored, at most 2560 pixels on a side, and every page shows that one, scaled by the browser and loaded as it comes near the screen. It costs a download of each picture (a few hundred kilobytes as a rule) each time a page shows it, since a picture is never cached; it saves a second file for every picture in the store, in the sweep and in every backup.

**Each picture says what it shows**

- **Whoever adds a picture types one line that says what it shows.** It is the picture's text alternative wherever the app shows it (WCAG 2.1 AA, 1.1.1), so it is required: only the person adding a picture knows what is in it, and a picture without one would reach a chair or a reviewer who cannot see it as nothing at all.
- It is the owner's text like any answer: under anonymized review it is given to reviewers only with its picture, and where it is, it is looked through for the authors' details like the other answers they read (`blindTexts`).
- It is changed by removing the picture and adding it again.
- **Nothing typed or pasted into it is cut.** The field takes the whole of it, shows its length against the limit ("520 of 500 characters"), and says in words under the field that it is too long and by how much; "Add this picture" adds nothing until it fits.
- **It is unsaved writing until its picture is added**, and is kept like the rest of the form's (spec 02, §1.10): in the browser, under its owner's id, through a reload; cleared when the picture is added or the words are cleared; gone on sign-out; never shown to another person. The picture that was chosen cannot be kept by a browser, and the field says so where it has put the words back.

**Adding and removing**

- **A file is saved when it arrives, as a change to the proposal like any other**: by its owner, in person, in the call's window (which does not bind a test proposal: spec 04), on the proposal's version (409 `stale` on an older one), audited, and submitted work stays valid. The rule is the rule for the rest of the form (`canActOnSubmission`, `edit`): not a co-author, not someone invited, not a chair, not a reviewer. Agents never write.
- **The file is on the disk, whole, before its row is written**, and the row is written with the proposal's new version in one transaction, under the proposal's row. Where that transaction does not go through (the proposal was withdrawn, deleted or changed meanwhile), the file is removed at once.
- **The audit rows** are `file.added` (the file's id, the field, the kind, the bytes, the size in pixels), `file.removed` (the id and the field) and `file.upload_rate_limited` (the limit's name, for the first refusal in a window, as the address check does). Never the file, what it is said to show, or any name.
- **Submitted work stays valid.** A required files field is not emptied on a submitted proposal (422, `required` at the field). A settings save or an import that would leave a submitted proposal without a picture it would need, over a field's number, or with pictures under a field that is gone is refused by the check they share (`submittedWorkGains`). **So is one that would leave a submitted proposal holding a picture its field no longer takes**: validation reads each stored file's kind and size, and narrowing `accept` around a kind that submitted work holds, or lowering `maxMegabytes` under a picture it holds, is refused with how many proposals (`file_kind_not_taken`, `file_too_large`). A draft that holds such a picture is told at the field, and is not submitted until the picture is replaced.
- **Chairs change a files field's label, help, "must be filled in", `maxFiles` and `maxMegabytes` on the settings screen**, like other field wording. Adding a files field, removing one, and what it accepts and whether it is identifying are done by importing a configuration.

**What was kept from anonymized reviewers stays kept from them**

- A files field is identifying unless its chairs say otherwise, and nobody can read a picture for names. So **once a proposal of a format has, or has had, a reviewer** (the moment the guard on the review's mode uses: `namesRevealed`, spec 02, §1.9) and the format is reviewed anonymized, **a change that marks a field of that format as no longer identifying is refused**, at that value, by a settings save (409 `reviewers_assigned_field`) and by `import-config` alike (`fieldsRevealed`). It would hand the same reviewers, at once, every picture and every answer given under the field while it was kept from them.
- **It holds for every kind of field**, text as much as pictures: the rule and its few lines are the same.
- It is a guard against an accident, not against the chairs, and there is no flag for it. **The way to show reviewers something more is a new field that is not identifying.** Adding one is always allowed: it holds nothing yet, and whoever answers it is told on the form that reviewers will see the answer. A field cannot be taken away and put back under its key to carry answers across: taking away a field that submitted work has an answer or a picture under is refused as work that would stop being valid.
- Marking a field identifying (keeping more from reviewers) is always allowed, and so is every change while no proposal of the format has had a reviewer.

**Removed with the proposal, and with its field's answer**

- Taking a file off the form, deleting a draft, a draft changing to a format that does not ask for those files, and the reset of test data: **the row goes at once**, and from that moment nobody is sent the file.
- **The file leaves the disk a day later**, so that no backup names a file its copy lacks: a dump made just before the removal names the file, and the copy of the files made right after that dump still finds it.
- A sweep does it, when the server starts and every hour: it removes a file once no row names it and it was let go, or written without ever getting a row, more than a day ago. It may run twice at once and beside uploads. It never removes a file a row names, never anything in the directory that is not named as the app names a file, and never follows a link.

**Who is given a file** (decided in `packages/policy/src/files.ts`, and nowhere else)

- **The proposal's people** (its owner, whoever confirmed, whoever is invited) **and its chairs**: every file, with what it is said to show.
- **Its reviewers, as their committee's review allows**, and only while they read the proposal at all (spec 03, §1.3): under anonymized review, the files of fields that are not identifying, and of an identifying field nothing: no file, no description, and no number of files either. Where names are shown, every file.
- **The public: nothing**, also once the proposal is published. §1.5 says "given out only through the app, to whoever may read that field's answer"; what a published program shows of a work's pictures is not decided, so a files field cannot be marked public in this step, and nothing here would heed it.
- **An agent, whatever its tier and whoever it acts for: a number of files for each field its owner would be given**, by the configuration's keys (`fileCounts`). Never a file, a file's id or a description, of any field. An agent of tier M counts a files field as filled in once it holds a file.
- **One route hands a file out**, and asks the same question a projection does (`mayReadFile`, which asks `shownFiles`): a file is sent only to someone whose own view of the proposal lists it. Never to an agent, and never to anyone who is not signed in.
- **A picture's small copy is the same picture**: it comes from the same route (`?size=small`), after the same question, to the same people and nobody else. There is no second path to it. A picture whose small copy is missing is sent whole in its place.
- **The proposals export** says how many files each files field holds, in the field's column.
- **A view of a proposal whose format asks for no files is what it was**: no key is added to it.

**Never run, and never shown as a page**

- A file is sent under the kind that was found on arrival, whole, every time: a request for a part of it, or for it "if changed", gets the whole file after the same question.
- A file is sent a piece at a time from the disk (64 KB), never read whole into memory; it is opened when the first piece is asked for, and closed when the last has gone or the reader goes away.
- Every answer from the address a file is read from says, a refusal too: `X-Content-Type-Options: nosniff`; `Cache-Control: private, no-store`; `Content-Security-Policy: default-src 'none'; sandbox; frame-ancestors 'none'; form-action 'none'; base-uri 'none'`; `Cross-Origin-Resource-Policy: same-origin`. A file is sent with `Content-Disposition: attachment`, under a name the app makes from the row's id (`picture-1a2b3c4d.jpg`): a picture is shown inside the app's own pages, and opened by its own address it is saved, not shown.
- Nothing in the directory is ever executed, and no static file server reads it.

**The page**

- **On the proposal's form the field shows** what is asked, the limits in words ("Up to 3 pictures (JPEG, PNG or WebP), of up to 10 MB each."), and one sentence that says what happens to a picture and who will see it: hidden details such as where it was taken are removed; what it shows is its owner's to check; and who sees it, which is said differently where reviewers under anonymized review are not shown the field, and where the chairs said they may be.
- **Under that, the pictures already added**, each small beside what it is said to show, with its kind, its size in pixels and on the disk, and "Remove". **Remove asks first, by the picture's own description** (cut short where it is long), and says that there is no bringing it back: to have it again it is added again.
- **Wherever a picture is shown small it is its small copy that is fetched** (for its owner, chairs and reviewers alike), and **one button on each picture shows it larger in place**, as wide as the page has room for, and small again: the same button, which keeps the focus and says which of the two it is; no dialog, no new tab. The picture itself is fetched only when that is asked for, or when it is saved.
- **One way to add another**: the browser's own chooser (a phone offers its camera and its gallery), one line for what the picture shows, and "Add this picture". Enter in that line adds nothing and saves nothing. A field that has all the pictures it takes says so and offers no further one.
- **Progress is shown while a picture is on its way**, and "Picture added." is said in the field's own status line, which takes the focus.
- **A refusal is said in plain words under the control it is about**, which takes the focus and is described by it: no picture chosen, a file over the field's size (with both numbers, before anything is sent), no description, one that is too long, and whatever the server refuses. **Every refusal the upload can meet has a sentence of its own that says what happened and what to do** (`apps/web/src/pictures.ts`, in the order the route asks its questions): never "something went wrong" where the server said what did.
- **A session that ended while the form was open** is one of them: the field says that nobody is signed in any more and that nothing was done, and the sign-in form appears at the top of the page (above the proposal's form, never inside it), with the focus. Signing in there with the emailed code does not start the page again where it is the proposal's owner who signs in: the picture that was chosen, what was written about it and everything else typed on the form stay, and the picture is added with one more press. By the emailed link the page opens again with everything typed put back, and the picture is chosen once more.
- **Nothing else on the form is touched**: a picture is saved on its own, and what was typed elsewhere and not saved stays as it was, whether the upload goes through or not.
- **Chairs and reviewers see the pictures inside the proposal's page**, under their fields, each with what it is said to show and a way to save it. A co-author's and an invitee's page shows no answer of the format's own fields, and so no pictures either, as before.
- Phone first, as everywhere: nothing scrolls sideways at 360 pixels, nor at 320 with the text at twice its size (the words go under the picture where the two do not fit side by side), every control is at least 44 pixels tall, axe passes in the light and the dark theme. English, Spanish and Portuguese.

**Part of the backups and of the copies kept elsewhere**

- **A backup is a dump together with the files its rows name.** The dump is taken; the files it names are read out of the dump itself (its rows of `submission_files`, as `pg_restore` prints them), so the list cannot disagree with the dump; each of those files that the backup lacks is copied, with its small copy; the list is written beside the dump (a file's name and its size on each line, as it always was) with its companion (the SHA-256 of each file as its row holds it), and both are checked against the copies; and only then do the companion, the list and the dump get their names, and only then is anything older pruned (`deploy/backup.sh`; `deploy/README.md`, "Backups").
- **A backup that cannot be completed is no backup**: nothing of it is left, nothing older goes, and the health check fails at once, with the reason, until a backup works. A file that cannot be read, a full backup disk, a volume that is not mounted or is the wrong one, a picture that is not the size its row says, a copy that is not the file that was stored (its SHA-256 is not the one its row holds): each is that. **So is a backup that is interrupted** (the process killed, the container stopped or restarted, the machine down): a run writes that it has started before any work and takes the word away only when the pair is complete, and holds a lock on the directory while it works, which the system releases however it ends. The word, or a half-written file, with nobody holding the lock is a run that did not finish: the health check says no at once, and the next round takes a new backup and clears the half-written files first. A half-written file is never counted, listed, restored from or set aside.
- **Each file is kept once, and held to its SHA-256.**
  - **The list is what it always was, and the SHA-256 is beside it.** A backup's list (`….files`) is a name and a size on each line, which every version of the scripts reads: a backup this version takes is put back by the scripts from before. Its companion (`….sha256`, under the same name) has a line for each file in the form every checksum tool reads, `<sha256>  files/<name>`, so that `sha256sum -c` checks a backup from inside the directory without these scripts. The companion is read out of the dump with the list, written and named with it, set aside with it, pruned with it and copied elsewhere with it. It names files of its own list only, each once: a backup whose companion says anything else is not whole. A file on the list and not in the companion (its row has no SHA-256 yet) is known by its size, and so is every file of a backup with no companion (one from before); `list`, `healthy`, `complete` and `verify` say how many are. No backup fails for lack of a SHA-256.
  - **A copy is made only where none exists.** A copy that is there is never replaced by a backup, whatever is wrong with it (another size, another SHA-256): the backup fails, names it, writes it down, and leaves it and every older backup as they are. A person says which of the two files is damaged (`deploy/README.md`, "A copy that is not the file its list names").
  - **A copy is read**, to be hashed: when it is made (before it is given its name; one that is not the file that was stored is not kept); the first time a dump has a SHA-256 for a copy that no companion in the directory holds that SHA-256 for; whenever it is on record as wrong; by `backup verify [NAME]` (`backup-files.sh verify DIR [LIST]` for a copy kept elsewhere); by `restore-files`; and **once a day by the backup service itself**, which reads every copy the backups name as `verify` does, in the first of its rounds that comes a day or more after the last such check began, under the lock a backup holds (a backup that falls due meanwhile is taken when the check has ended).
  - **An hourly backup opens no copy that it does not make, and the health check, `list` and `prune` open no file.** A copy that goes bad where it lies is found within a day, by the service's check.
  - **What a check finds wrong is written down** (`damaged`, in the backup directory: the copy's name, the kind of thing that is wrong, what was found). While a line stands for a copy that is there, the health check fails and names it, and nothing is pruned, by a backup, by hand or in a copy kept elsewhere. A line goes when a check of every backup reads that copy and finds it the file its lists name (one for its size, also when it is the size every list says and no SHA-256 is on record to read it for), when a backup whose dump has its SHA-256 reads it and finds it right, or when the copy is taken away, to be made afresh and checked. Nothing else clears one.
  - **`restore-files` puts back a backup that is right from end to end, and nothing of any other.** It reads the whole backup first (every line of the list and of the companion, every copy they name, by size and SHA-256): a line it cannot read, a name that is not the app's, a copy that is missing, of another size or not the file the backup names is said, and it stops there having put back nothing. `verify` says the same of the same things; and a new backup whose own list and companion do not pass that reading does not get its name.
  - Where no tool computes a SHA-256 (`sha256sum`, or `shasum`), `verify` refuses in plain words and a backup that has one to check fails: nothing is taken for checked.
  - What it protects against: a copy damaged on the backup's disk, on its way elsewhere or there; a copy that went wrong while it was made; a file put in another's place under its name. What it does not: a picture damaged before the app hashed it, which for a picture from before the hashes is any time up to the start that recorded them.
- **Only what a dump names is copied.** A picture taken off its form is in no backup taken afterwards, though its bytes stay on the app's disk for a day; its copy goes with the last dump that names it.
- **A backup that is not whole never counts as the newest good one.** Retention is applied to the whole backups among themselves; a dump that is not whole ages out among all the dumps, as dumps always did, and never pushes a whole backup out. A dump with no list beside it is a **database-only backup**, and `healthy`, `list`, `restore` and `restore-files` say so.
- **Setting a backup aside keeps its files**: `backup set-aside NAME` copies the dump and its list together under a name retention never reaches, and every list in the directory keeps the files it names, whatever it is called, on the server and in a copy pulled elsewhere.
- **A copy pulled by another machine takes the files too**, with each list's companion, is read there and held to the SHA-256 before anything is pruned, and is pruned by the same rule and not at all while a copy is on record as wrong (four lines in `deploy/README.md`; `deploy/backup-files.sh` is the one place that says which backups are whole, what may go, and whether a copy is the file its list names). **The uploader to a bucket takes the database dumps only**: where a conference asks for files, the pull is the way to keep them elsewhere. *Not built in this step.*

**What the deployment has to change** (`deploy/README.md`, "The upgrade that brings in files"): a volume for the files, mounted in `app` and read-only in `backup`; the proxy's limit on a request's body (nginx, where it sits in front, has to allow a body of 10 MB: `client_max_body_size 10m` or more; the in-stack Caddy is set at the app's ceiling); the backup scripts and the copy kept elsewhere; and watching the disk. The image library needs nothing in the image but its npm package.

**No way back past it.** A version from before this step cannot read a configuration that has a `files` field at all (a field's kind is one of a fixed list), and it reads every conference's configuration to list them: with one such configuration stored, the list of conferences fails for everyone (§2, "Step 3"). So a conference is given its first files field only when nobody means to roll back past this step.

### 1.6 The exhibition's form (step 4, built as configuration)

For ELO 2027, from the owner's notes of 2026-12-01. **It is configuration**: the format `exhibition` in `packages/schema/src/conferences/elo2027.ts`. The form, the checks and the pages are those of §1.5 and of spec 02, with one change to the proposal's page that two required answers made necessary ("The list of what is missing names the question", below). **A site gets the form by an import, on the owner's word.**

**What the form asks**, after the title and the abstract, in this order:

| Key | What is asked | Kind | Limit | Required | Identifying |
| --- | --- | --- | --- | --- | --- |
| `work_url` | Link to the work or to documentation of it (optional) | `url` | | no | yes |
| `tech_space` | The space the work needs | `longtext` | 100 words | **yes** | no |
| `tech_equipment` | The computers and equipment the work runs on | `longtext` | 100 words | **yes** | no |
| `tech_artist_brings` | What you will bring (optional) | `longtext` | 100 words | no | no |
| `tech_conference_provides` | What you need the conference to provide (optional) | `longtext` | 100 words | no | no |
| `space_diagram` | A diagram of the space (optional) | `files` | 1 picture of up to 10 MB | no | yes |
| `work_images` | Images of the work (optional) | `files` | 5 pictures of up to 10 MB each | no | yes |
| `exhibition_meaning` | What does this exhibition mean to you, and how could it help you? (optional) | `longtext` | 200 words | no | yes |

- **The link is as it was**: its key, its words, optional, identifying, and the one answer shown on the public program.
- **Technical requirements are four short answers.** Under each, one sentence says what to write, and that "none" is a fine answer. The space and the equipment are required, because a work cannot be placed without them; what the artist brings and what the conference has to provide are optional. *Defaults, the owner's to change: question 8.*
- **The diagram of the space is one picture**, and its help says that a phone photo of a sketch on paper is fine. **The images of the work are up to five.** Both take JPEG, PNG and WebP, named one by one in `accept`, so that a kind the app learns later (a PDF) is not taken here before someone decides it should be. *Questions 6 and 7.*
- **"What does this exhibition mean to you, and how could it help you?"** is read by the reviewers of the artistic committee and by the chairs, and its help says so. *A default, the owner's to change: question 9.*
- **The artists, their bios and the links to their portfolios are the people of the proposal** (§1.4), under the exhibition's own roles (§1.1): the form asks nothing more about them.
- **Every label and every help text is in English, Spanish and Portuguese.** The Spanish and the Portuguese were drafted by a machine and wait for a native reader, like the rest of the configuration's (question 2).
- **What the chairs change afterwards on the settings screen**: each label and help text, "must be filled in", the word limits, and the two numbers of a files field. Adding or removing a field, what a files field accepts and whether a field is identifying are done by an import (§1.5).

**The list of what is missing names the question.** This is a change to the page, for every format of every conference, and not configuration.

- On a proposal's page, the list of what keeps it from being submitted says, before the sentence of an issue about a question of the format's own form, **that question's label**: "The space the work needs: This is required." Two answers that are both missing were two lines of the same words, which told nobody which two, least of all someone who goes through the list with a screen reader.
- **The label is the one the form shows**: in the reader's language, or else in the conference's main language and then marked as that language (`Localized`). The sentence after it is the catalog's, unchanged.
- **For every kind of issue such a question can have**: an answer that is required and missing, too many words, a link that is not one, a number that is not whole or out of its range, a choice that is not offered, a picture that is required and missing, too many pictures, a picture of a kind or a size the field no longer takes. An issue that is not about such a question (the title, the abstract, the people, the way of taking part) reads as before.
- **Each line still leads to its control**, which takes the focus. Under the control itself the sentence stands alone, as before: there the label is right above it.
- One function says which question an issue is about (`questionLabel` in `apps/web/src/issues.ts`), and the list (`ErrorSummary`) is the one the settings screen already used to name a value.
- **Whose lists change**: every format that has questions of its own. For ELO 2027 the panel (the abstracts of its papers), the workshop (how many people, what it needs), the reading or performance (technical requirements, the link) and the exhibition. A paper, a lightning talk and an artist talk have no such question, and their lists read as before.
- **The chairs' page of a proposal and their list of proposals are as they were.** They say what kinds of problem a proposal has, each kind once, from the codes alone (`issueCodes`, `issueLabelKey` in `apps/web/src/labels.ts`): the chairs' view of a proposal carries no path, so there is no question to name there, and it is other code.

**Whether an answer is identifying says what is true of the answer, whatever the committee's mode.** ELO 2027's artistic committee reads with the names shown (`blindMode: "single"`), so today it changes nothing: its reviewers are given every answer and every picture. It decides what they would be given if the exhibition were ever reviewed anonymized.

- **The four technical answers are not identifying.** They are about a room and its equipment, not about a person, and the committee judges "Feasibility in the conference modality" by them. Where anonymized reviewers are shown an answer, the app looks through it for the authors' details, as it does through an abstract. The workshop's and the performance's technical answers are the same.
- **The two files fields say nothing, and so are identifying**, which is the rule for pictures (§1.5): a picture of a work or of a room can show who made it, and nobody can search a picture for a name.
- **The last answer is identifying.** The question is about the person, and an honest answer says who they are in ways no search for a name finds. Under anonymized review it would be read by the chairs only.
- **It starts on the careful side because only that side stays open**: once a proposal has had a reviewer under anonymized review, a field is never marked as no longer identifying (§1.5), while marking one identifying is always allowed.

**Within what the app takes of files** (`FILES`): each field is within 10 files and 10 MB a file, and the two together take six pictures of the twenty a proposal holds. Six pictures at 10 MB each as they arrive would be 60 MB, and a proposal holds 50 MB as stored. A stored picture is written again no larger than 2560 pixels on a side, a few hundred kilobytes as a rule, so the six come nowhere near it; where they ever did, the proposal's own ceiling refuses the picture that would pass it (`proposal_full`).

**What an import of it does where exhibition proposals exist** (tried on 2026-12-03, with `import-config` over a database that held the configuration as it was before this step):

- **No exhibition proposal that is submitted** (none at all, drafts only, or what was submitted is withdrawn): **the import is accepted.** A draft keeps what it holds. Its check names the two required answers as missing, and it is not submitted until both are given (422, `required` at `fields.tech_space` and `fields.tech_equipment`). `import-config` does not say how many drafts that is.
- **One exhibition proposal that is submitted, or more: the import is refused, and nothing is changed** (`submittedWorkGains`, §1.5; spec 02, §1.9). The proposal would lack two answers it was never asked for. The command says so, with the format and the number: "elo2027 was not imported: 1 submitted proposal would get a problem it does not have now, and submitted work stays valid. Nothing was changed. format exhibition (Work for the exhibition): 1 submitted proposal (required: 1)". No flag overrides it.
  - The way through is a configuration in which the two answers are not required (`required` left out of `tech_space` and `tech_equipment`): nothing about submitted work refuses that. The same check keeps the chairs from switching "must be filled in" on afterwards while a submitted proposal lacks the answer.
- **A server that keeps no files** (`FILES_DIR` not set): refused before anything else, with the two files fields by name.
- **So the time to import it is before the first exhibition work is submitted**, and after the server has its volume and its proxy lets a picture through (`deploy/README.md`, "The upgrade that brings in files"). There is no way back past it (§1.5, "No way back past it").

**A database that is new gets it without an import.** `seed`, and a server started with `SEED_ON_START`, install the repository's configuration where the conference does not exist yet, and neither asks whether the server keeps files. A conference that exists is left as it is. On such a server without `FILES_DIR` the format asks for pictures and every upload is refused in plain words (503 `files_unavailable`, §1.5). (Read in `apps/server/src/cli.ts` and `main.ts`; not tried.)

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

### Step 3

| Route | Who | Notes |
| --- | --- | --- |
| `POST /api/submissions/:id/fields/:fieldKey/files?version=N` | the owner, in person, in the call's window | The body is the file and nothing else, sent as `application/octet-stream`; the header `X-File-Description` carries what the picture shows, as UTF-8, percent-encoded (never in the address, which proxies log). The address takes `version` and nothing else. → 201, the proposal as the caller is given it, with the new file in `files`. Refused, in this order, and with none of the body read until the last line: 403 `agents_read_only` for an agent; 403 `bad_origin`; 415 `octet_stream_required` for any other kind of body; 401 for the public; 429 over the person's writes; 404 for a field key that is no key; 400 `invalid` for a missing or malformed version or description, or anything else in the address; 404 for someone the proposal is not shown to; 403 `forbidden` for someone it is shown to who may not change it (a co-author, an invitee, a chair, a reviewer; anyone once it is withdrawn or decided); 409 `call_closed`; 409 `stale` with the version; 404 where the format has no files field of that key; 422 `field_full` with `max`; 422 `proposal_full` with `maxFiles` and `maxMegabytes`; 503 `files_unavailable` where the server keeps no files; 503 `busy`, with `Retry-After`, where no place is free (and it counts against nobody: whoever is told to try again has used up nothing); 429 `rate_limited` (uploads or megabytes, for the person or the proposal); 429 `daily_limit` with `megabytes` (what the person has added to the disk today); 503 `files_unavailable` where the directory holds all it may, the disk is nearly full, or its free space cannot be read. Then, reading: 413 `too_large` with `maxMegabytes`; 408 `upload_timeout` for a body that stops keeping the pace or does not arrive in time; 400 `empty_file`; 422 `not_an_image`, `kind_not_accepted`, `too_many_pixels` or `animated`, with `accept` and `maxPixels`; 422 `too_slow` for a picture that reads and is not written again in time; 500 `internal` where the machine fails (on record, with the picture's kind and size and nothing else of it). Then, under the proposal's row, the checks of who, when, which version and how much room again |
| `DELETE /api/submissions/:id/files/:fileId` | the owner, in person, in the call's window | `{ version }`, strict → the proposal as the caller is given it. 401, 403, 404, 409 `call_closed` and 409 `stale` as for any change; 404 for a file that is not this proposal's; 422 `invalid` with `{ path: "fields.<key>", code: "required" }` where a submitted proposal would be left without a picture it needs |
| `GET /api/submissions/:id/files/:fileId` | whoever is given that file (§1.5) | → 200, the file, as `image/jpeg`, `image/png` or `image/webp`, with `Content-Length`, `Content-Disposition: attachment; filename="picture-<8 hex>.<ext>"`, `Accept-Ranges: none`, and the four headers below. `Range`, `If-None-Match`, `If-Modified-Since` and `If-Range` change nothing. 403 `files_not_for_agents` for an agent, whatever its tier, and 401 for the public, both before anything is looked up; 404 for everything else: no such proposal, one this person is not shown, a file that is not this proposal's, a file of a field this person is not given, a file whose bytes are gone. Every answer from this address, a refusal too, carries `X-Content-Type-Options: nosniff`, `Cache-Control: private, no-store`, `Cross-Origin-Resource-Policy: same-origin` and `Content-Security-Policy: default-src 'none'; sandbox; frame-ancestors 'none'; form-action 'none'; base-uri 'none'` The file is sent a piece at a time from the disk, never read whole into memory, and is closed when the reader goes away. With `?size=small`: the picture's small copy for lists (`image/webp`, a name ending in `-small.webp`), after the same question and under the same headers; the picture itself where it has none; 404 for any other `size` |
| `GET /api/submissions/:id`, the lists, `GET /api/me/submissions` | as before | where the format has files fields the viewer is given: `files`, in the order they were added, each `{ id, fieldKey, kind, bytes, width, height, description }`, for a person; `fileCounts`, a number by field key, for an agent, in place of it. Neither key where the viewer is given no files field, and neither for the public |
| `PATCH /api/submissions/:id` | as before | 422 `wrong_kind` at `fields.<key>` for a value sent for a files field. A draft that changes format loses the files of fields its new format does not have (`files` among what the audit row says changed) |
| `GET /api/submissions/:id/check` | as before | `issues` may hold `too_many_files` (`{ count, max }`), `file_kind_not_taken` (`{ count }`) and `file_too_large` (`{ count, max }`, in megabytes); `selfIdentification` also looks through what the pictures of a field that anonymized reviewers are shown are said to show |
| `GET /api/conferences/:slug/submissions.csv` | as before | a files field's column holds the number of files |
| MCP `list_submissions`, `get_submission` | as before | `fileCounts`, and never anything else of a file; no tool reads or writes a file |

A configuration's files fields are public, like the rest of a configuration. The chairs' settings screen offers two more values of a files field: `maxFiles` and `maxMegabytes`.

**The table.** `submission_files`: `id`; `submission_id` (a foreign key that takes the row with its proposal); `field_key`; `kind` (`jpeg`, `png` or `webp`, held to that by a check); `bytes`, `width`, `height`; `description`; `storage_name` (unique, and held by a check to thirty-two hexadecimal digits and `.jpg`, `.png` or `.webp`); `added_by_person_id` (null once that person's record is deleted); `added_at`; `seq`, the order files were added in. No existing table is changed.

**One migration.** `0016_submission_files` makes the table, as drizzle-kit wrote it.

**The environment.** `FILES_DIR`: the directory the files are kept in. `deploy/docker-compose.yml` sets it to `/data/files` and mounts the volume `files-data` there.

**A version of the app from before this step, on a database that has the table.**

- It reads and writes none of it. Nothing it reads has changed: no column was added to a table it knows.
- It deletes a draft, removes test data or deletes a person, and the files' rows go or lose that person's id as the foreign keys say. The files those rows named stay on the disk, which that version never looks at, until this version starts again: its sweep removes them a day later.
- It does not mount the volume and does not copy the files with its backups; the volume, the copies and their lists stay as they are.
- **While no conference's stored configuration has a `files` field, that is all**, and rolling back needs no step in the database.
- **Once one has, that version cannot read that configuration at all.** It starts, and its health check passes; the list of conferences (`GET /api/conferences`) and that conference's own page answer 400 for everyone (tried on 2026-12-03 with the version before this one). What the app says about whoever is signed in (`/api/me`), "My reviews", the list of conferences a person manages and the job that makes the emails of the review phase read every conference's configuration in the same way (read in its code, not tried). In effect the site is down.
- **The rule for the operator:** give a conference its first files field only when nobody means to roll back past this step. To go back all the same: restore the dump taken before the import and start the older version on it; or, with this version still running, import the conference's configuration again without its files fields (refused while a submitted proposal holds a picture under one), and only then start the older version. `deploy/README.md` says the same, under "Going back to a version from before files".

**The SHA-256 of what was stored (added to step 3 on 2026-12-04).** Two columns more on `submission_files`: `sha256` and `small_sha256`, each empty or sixty-four hexadecimal digits (a check on each). Migration `0017_submission_file_hashes`, as drizzle-kit wrote it, only adds them. No route, export or tool gains anything: neither column is in any projection. The command line gains `check-files`. A backup gains a file beside its list, the list's companion, and the list itself is as it was.

- **A version of the app from before the two columns, on a database that has them**, reads and writes neither (it names the columns it knows), and a picture it stores has a row without them; this version records them when it starts again. Rolling back needs no step in the database. Its own tests of files pass against a Postgres that this version migrated (tried on 2026-12-04).
- **The backup scripts from before** read a dump of this version as their own, and a backup of this version too: its list is the list they write, they call it whole, and their `restore-files` puts every file of it back (tried on 2026-12-04 with the scripts of the version before this one). They know nothing of the companion or of the record of what is wrong: they check nothing by the one and are held up by nothing on the other, and when they prune a dump of this version they leave its companion behind, which this version clears away (`deploy/README.md`, "Going back to a version from before the SHA-256").

## 3. Steps

1. **Built:** roles that match the format (§1.1), how many people a proposal takes and "Add a person" (§1.2), the email check (§1.3). ELO 2027's configuration in the repository has its roles; the live site gets them by an import the owner approves.
2. **Built:** the people of a proposal and their bios, kept by the submitter (§1.4). Two migrations: the entries, and moving over.
3. **Built:** files on a form (§1.5), which in this step are pictures. One migration, a volume, the proxy's limit, the backups; and a second migration for the SHA-256 of each stored file, which the backups hold their copies to. No conference's configuration had a files field until step 4.
4. **Built, as configuration** and one change to the proposal's page (the list of what is missing names the question): the exhibition's form (§1.6). ELO 2027's configuration in the repository has it, with the first two files fields of any conference; the live site gets it by an import the owner approves, before the first exhibition work is submitted and after the server has its volume and its proxy lets a picture through (`deploy/README.md`, "The upgrade that brings in files").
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
6. **The numbers for files** (§1.5): how many images, how large each. Proposed for the exhibition's form: 5 images of at most 10 MB, one diagram of at most 10 MB.
   - **Built as: the app's own ceilings are 10 files in one field and 10 MB for one file**, and a conference's configuration sets `maxFiles` and `maxMegabytes` for each field within them. One proposal holds 20 files and 50 MB at most, as stored. A default, taken so that step 3 could be built, and the owner's to change.
   - To change it: the numbers are in one place, `FILES` in `packages/schema/src/files.ts`, which the configuration's schema, the server and the pages all read. A larger file also needs the proxy's limit raised with it (`deploy/Caddyfile`, and nginx's `client_max_body_size` on the server): the three are changed together.
   - **The exhibition's form is built with the numbers proposed** (§1.6): 5 images and one diagram, each of at most 10 MB. A default, and the owner's to change.
   - To change them: `maxFiles` and `maxMegabytes` of `work_images` and `space_diagram`, in `packages/schema/src/conferences/elo2027.ts` before the import, or on the chairs' settings screen after it.
7. **PDFs** (§1.5): is a PDF needed for the diagram, or are images enough? Images can be cleaned and shown; a PDF can only be offered to be saved, unchecked for what it holds.
   - **Built as: pictures only**: JPEG, PNG and WebP. No PDF, no SVG, no GIF, and no HEIC (the image library's build cannot decode it; a phone's picker hands the form a JPEG). A default, and the owner's to change.
   - To add PDF later, without a redesign: a field's `accept` already names its kinds one by one, and the row already records the kind that was found. Adding it takes: `pdf` in the list of kinds (`FILE_KINDS`, with its media type and its ending) and in the table's two checks, by a migration; a way to tell a PDF by its content and to hold it to a number of pages and a size; a decision on what is done to one on arrival (its document properties removed, and whether it is written again at all, which no library the app has does); and on the pages a link that saves it, since a PDF is never shown inside a page. The route that hands a file out already sends every file as something to save, under the kind that was found, with headers that keep it from being a page. A conference that needs a diagram before then asks for it as a picture.
   - **The exhibition's diagram is built as a picture** (§1.6), and its help says that a phone photo of a sketch is fine. A default, and the owner's to change.
   - To change it once the app takes PDFs: `accept` of `space_diagram` in `packages/schema/src/conferences/elo2027.ts`, by an import.
8. **Technical requirements** (§1.6): four short answers, as written here, or one text? Which of them are required?
   - **Built as: four short answers**, each of up to 100 words. The space the work needs and the computers and equipment it runs on are required; what the artist brings and what the conference has to provide are optional. Each says that "none" is a fine answer. A default, taken so that step 4 could be built, and the owner's to change.
   - To change it: the fields `tech_space`, `tech_equipment`, `tech_artist_brings` and `tech_conference_provides` of the format `exhibition` in `packages/schema/src/conferences/elo2027.ts`, before the import. After it, "must be filled in" and the word limit of each are on the chairs' settings screen; one text in place of the four is fields taken away and one added, which is an import.
9. **"What does this exhibition mean to you"** (§1.6): who reads the answer, the reviewers or the chairs only? A field for the chairs only does not exist yet. Is it required?
   - **Built as: read by the reviewers of the artistic committee and by the chairs, and optional**, in up to 200 words. Its help text says who reads it. A default, and the owner's to change.
   - To change whether it is required, or what its help says: the field `exhibition_meaning` in `packages/schema/src/conferences/elo2027.ts` before the import, or the chairs' settings screen after it.
   - To have the chairs alone read it: the app has no such field. What a reviewer is given of a proposal's answers is decided in one place, the reviewer's view in `packages/policy/src/projections.ts`, and a field kept from reviewers whatever the mode would be one more setting of a field, heeded there. Until then the answer is marked identifying (§1.6), which keeps it from reviewers only where they review anonymized.
10. **Beyond the daily limit** (§1.7): given back as text to paste the next day, as written here, or sent by the app the next day without anyone pressing anything?
    - **Built as: given back as text**, not sent and not queued. A default, and the owner's to change ([spec 05b](05b-reviewer-list.md), §1.4).
    - To change it: sending the next day needs a queue of invitations that nobody is watching, and an email that leaves a day after a chair confirmed it.
11. **After a reviewer accepts** (§1.7): do the chairs keep what they typed about them (country, languages), or does the person's own profile take its place?
    - **Built as: both.** The chairs keep what they typed; the person's own profile is what the app shows and uses wherever it says something, and what the chairs typed fills in only where it says nothing, marked as theirs. A default, and the owner's to change ([spec 05b](05b-reviewer-list.md), §1.6).
    - To change it: `reviewerDetails` and `chairsTyped` in `packages/policy` are the one rule for which of the two is shown.
