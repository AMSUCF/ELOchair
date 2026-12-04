# Spec 06: The conference's own page

Status: built, in three steps: the page, its pictures and the front address; the editor (§7); the look (§8).

## Why

Until now a conference's page here showed what its configuration holds: an invitation, the formats, the deadlines. The call itself lived on another site, and the two said the same things twice. Every change to a word, a picture or a button on either went through whoever runs the server.

The organizers asked for two things (2026-12-04):

- that the chairs change the page themselves, with tools on the site;
- that the front page of the conference be the call itself, with "Submit a proposal" leading to the right form, and that from a submitter's side there be one conference.

Not asked for, and not built: raw HTML and style sheets. They can break accessibility, hide what people must read, and load things from other sites.

## One rule

**The page is data that the app draws.** A conference's page is an ordered list of sections. A section is one of a short list of kinds, and what it holds is words, a few marks on them (bold, italic, a link), and the ids of pictures the conference added. The app's own components put it on the screen as text. Nothing a chair types can run as code, load anything from another site, or change what the app's own screens say (the forms, the agreements, the emails): the page is the conference's public face, not the app.

## 1. Rules

### 1.1 A page is made of sections

`ConferencePage` in `packages/schema/src/page.ts`; the numbers are `PAGE` in `pageParts.ts`.

A page has up to 60 sections, in the chairs' order. Every section has:

- an **anchor**: the part of an address after `#` that leads to it (`#dates`). Chairs see it and set it. Lower-case letters, digits and hyphens, starting with a letter, at most 40; one section each; never an id the app's own screens use on the page (`main`, `formats`, `deadlines`, `footer-slot`, `format-select`, anything beginning `format-`). Anchors are stable: a link that people have published to a section keeps landing there.
- optionally a **menu name**: the section is then in the page's menu under that name. A section without one is not in the menu.

The kinds, enough to carry a call and no more:

| Kind | What the chairs write | What comes from the settings |
|---|---|---|
| `hero` | up to three buttons; one line under the dates | the conference's title, coordinates, theme (the page's heading), days, host and place, the day proposals are due, the days left while the call is open |
| `text` | a heading, a small label, paragraphs and lists | |
| `list` | a heading, items; numbered or not; folded or not (a folded list needs its heading, which opens it) | |
| `picture` | a heading, one picture with what it shows, a caption, text beside it | |
| `logos` | a heading; for each logo a picture, whose it is, a link | |
| `cards` | a heading; for each card a small label, a title, lines, an amount at the end of a line | |
| `people` | a heading; for each person a name, a role, up to four links, a picture | |
| `button` | one button | |
| `formats` | a heading | the formats, each with its figures, description, what the form asks for, who reviews it and "Start this proposal"; above them the day every proposal is due, and how often one person may be in the programme (the presenter cap) |
| `dates` | a heading; dates of their own (a day, how it reads, what happens) | the four deadlines, each as the call states it, and the conference's days; everything in the order of its day |
| `contact` | | the sentence that says whom to write to |

- The top of the page (`hero`) is its first section, and a page has one. A page has one `formats`, one `dates` and one `contact` section: each is filled from the settings, **so that the call can never disagree with the form**. A deadline, a format's word limit or the contact address is never typed on the page.
- A heading is numbered as the call numbers its sections ("01", "02"), unless the section is marked as a **part** of the one above: it then has a smaller heading and no number.
- A page as JSON is at most 200 KB.

### 1.2 Words

- A text is **runs**: some words, each run plain, bold, italic or both, and a link or not. A body is paragraphs and lists of runs. There is no markup in it: `<script>` typed into a paragraph is seven characters that are shown as typed. No control characters and no invisible formatting characters.
- **A link** is one whole `https://` address (the rule for a person's link on a proposal, `entryLinkProblem`: no credentials, a named host), or `mailto:` and one address. Nothing else: no `http:`, no `javascript:`, no address without a scheme, no address inside the app written as another site's. A button that leaves the site takes `https://` only. A link that leaves the site is opened with `rel="noopener noreferrer"`: the page it opens is told nothing of where its reader came from and is given no way back into this one.
- **Every text is written once per language**, like every text of a configuration: the conference's main language is required, and each of the other languages the conference's texts can be shown in (`textLanguagesFor`) is optional. A reader is shown their own language's text, or else the main language's, marked with its language so that a screen reader says it right.
- **Two languages.** Body text is in the reader's language. A heading, a label, a button and a card's title are followed by their echo in the conference's other language, as everywhere on the public pages; the echo is hidden from assistive technology.

`pageProblems()` says what is wrong with a page for the conference it is for: a text without the main language, a text in a language the conference's texts are not written in, a button to a format the call does not take, a picture the conference does not hold, a page that is too large. The server refuses such a page (422 `invalid_page`, with each problem and where it is).

### 1.3 Buttons, and where the call stands

A button leads to one of four places:

| `to` | Leads to | Its words |
|---|---|---|
| `start` | the Start page | the chairs', else "Submit a proposal" |
| `format` | the Start page with that format chosen | the chairs', else "Start this proposal" |
| `section` | another section of the page, by its anchor | the chairs' |
| `link` | an `https://` address outside | the chairs' |

A button that starts a proposal goes by where the call stands, which the server says (`callState`, spec 02 §1.10): a link while the call is **open**; "Submissions open *day*." before it opens; "The submission window has closed." afterwards. The same holds for "Start this proposal" in the formats. The device's clock decides nothing.

A button to a format the call no longer takes here (the format was removed by an import) leads to the Start page with no format chosen, which then asks.

### 1.4 Pictures

Pictures on a public page are new: until now every stored picture was private to a proposal.

- **The same pipeline** (spec 05 §1.5, `services/images.ts`, `fileStore.ts`). The body of the upload is the file and nothing else; everything that can be refused without it is refused before a byte is read; what the file is, is found in its bytes (JPEG, PNG or WebP, never animated); it is decoded, turned upright, made no larger than 2560 pixels on a side and written again with no metadata; a small copy is made from that; what is stored is never the file as it came. It carries no name. A description is required, and is where the picture's text alternative begins.
- **Limits.** 10 MB a picture; 80 pictures a conference, counted under the page's row as each is added, so that two chairs adding at once cannot pass it (`load-page`, the operator's command, is outside that number: it stores the few pictures of a page the repository holds, and uses again the ones that are there); the same places among uploads at once, the same pace, the same room held on the disk and the same megabytes a person may store in a day as for a proposal's pictures.
- **Kept apart** from proposals' pictures: table `page_images`, rule `packages/policy/src/page.ts`. The files are in the one directory (`FILES_DIR`) under names of the one form.
- **The text alternative** is on the page, per language, for a `picture` section (required, main language first). A logo's is whose logo it is. A person's picture stands beside the person's name, which says who it shows.
- **Who is given a picture** (`pageImageAccess`):
  - *everyone, with no session*, while the published page uses it (in a section, or as the picture for shared links) and the conference is public. The answer is the same for everyone: `Cache-Control: public, max-age=3600`, an `ETag` that is the picture's SHA-256 (so a browser asks again cheaply), and `Cross-Origin-Resource-Policy: cross-origin`, so that whatever previews a link to the page can show it.
  - *a chair of the conference in person*, also the pictures no published page uses: the draft's, the previous page's, and one just added and not placed yet. That answer is `private, no-store`.
  - *nobody else*: 404, the same for a picture that is not there, not this conference's, or not public.
  - Every answer from the address says it is no page (`Content-Security-Policy: default-src 'none'; sandbox`, `X-Content-Type-Options: nosniff`). A picture is taken off the public page within the hour of the publish that removes it (the browser's copy), and at once for anyone who has not seen it.
- **No picture is ever loaded from another site.** A page can only name a picture by the id of one the conference added, and the app's Content-Security-Policy lets a page load images from the app's own origin and from nowhere else on the network.
- **Letting go.** A save of the page deletes the rows of pictures that no page of the conference uses any more (not the draft, not the published page, not the one before) once they have been there a day: a picture may sit on a form that is not saved yet. The file leaves the disk a day after its row, like a proposal's (`FileStore.sweep`, which keeps the file of every row of either table).
- **Backups.** A backup is a dump together with its files, and the list of a dump's files is read out of the dump itself (`dump_names` in `deploy/backup.sh`): now from the rows of both tables, `submission_files` and `page_images`, which name the four columns alike (`storage_name`, `bytes`, `sha256`, `small_sha256`). So a page's pictures are copied, listed, hashed, verified, pruned and put back (`restore-files`) exactly as proposals' are, and `check-files` reads them back like every stored file.

### 1.5 The draft, the published page, and the page before

Table `conference_pages`: one row a conference, with three pages.

- **Chairs change the draft.** Nothing public changes until "Publish".
- **Visitors see the published page.** "Publish" makes the draft the published page, and keeps the page it replaces as *the page before*. A draft that is the published page already is not published again (409 `unchanged`): that would only replace the page that can be brought back with a copy of the one that is shown.
- **"Bring back the previous page"** makes the page before the published one again, and the page it replaces becomes the page before: bringing back twice is where one started. The draft is left as it is.
- **Start the draft again** from the published page.
- **Two chairs.** Every change names the version of the row it was made on and is refused where the row has moved on (409 `stale`, with the version now): nobody's work is overwritten silently.
- **Audit.** `page.draft_saved`, `page.published`, `page.previous_restored`, `page.draft_reset`, `page.picture_added`, `page.loaded` (§1.9), on the conference: the version, how many sections and pictures, and the SHA-256 of the page. Never a word of it.
- **What a page needs to be published.** The chairs own the page and are trusted with what it says (the organizers' decision of 2026-12-04, on a review that asked for more to be required). Two things it must have, because it takes the place of what the conference showed before (`publishProblems` in `packages/schema/src/pageParts.ts`):
  - **its top** (the `hero`), as its first section, once: it carries the page's one heading and its title;
  - **a way to start a proposal**: the formats section, or a button that starts a proposal (to the Start page, or to a format's start form), wherever it stands.
  - A publish without either is refused (422 `page_incomplete`, with which is missing), and the editor says in one sentence what to add. A draft may lack both on the way. `load-page --publish` is held to the same.
  - **The key dates and the contact line are optional.** Where a page has none, the editor says so in a plain line before the chair publishes ("This page does not show the deadlines."), and publishes all the same (`publishNotes`).
  - **A page with nothing on it** needs neither: publishing it is how a conference goes back to being shown as it was.
- **A conference with no page of its own shows what it shows today** (spec 02 §1.10): one whose row is not there, whose published page is empty, or whose stored page this version cannot read.

### 1.6 What a page with a page of its own no longer shows

The conference's page is then the call. The invitation (`distinction`, `invitation`), the ways to contribute and "Already involved?" are not on it: the chairs' sections say what the page says. Nothing on it leads to "the full call" elsewhere (§1.10). The header still offers "Sign in", and "Manage conference" to whoever manages one.

### 1.7 One conference

**Where the site has exactly one conference that is open to the public (not a draft) and not archived, the site is about that conference** (`singleConference` in `packages/schema`; the server says which in `GET /api/conferences`, as `single`).

- **The front address shows that conference's page, in place.** The address stays the short one (`/en/`), and a link to a section works on it (`/en/#dates`). `/en/c/<slug>` keeps working and shows the same page; the two have one canonical address, the front one (§1.8).
- **No list of conferences and no link to another** for anyone: not on the front page ("Other conferences" is gone, and so is the page headed "Conferences"), not in the header, whose mark leads to the front address. It is decided from what everyone may see, whoever asks: a chair is shown the front page a visitor is shown.
- **Chairs and site admins who manage more than one conference** still reach each under "Manage conference" in the header, which lists what they manage.
- An archived conference, and a draft for those who may see it, keep their own addresses (`/en/c/<slug>`). Nothing links to them from the public pages.
- **A link with no language** (`/`, `/#dates`) becomes the same address under the visitor's language, and what was named after `#` and `?` goes with it.

**When there are two** (or none) such conferences, the site is about no single one, and the front page is what it was before this spec: it features the conference whose call is open, else the one furthest from the archive, and lists the others as cards (spec 02 §1.10). Each conference's page is at its own address. The moment a second conference is made public, the front address stops being the first one's page; links to `/en/#dates` then lead to the front page and no further. Whoever makes a second conference public while the first is still in use decides that.

### 1.8 Shared links and search engines

The app is drawn in the browser, and whoever previews a link runs no script. For the front address of a site that is about one conference, and for the page of any conference that is public, the server writes into the document it sends (`apps/server/src/pageMeta.ts`):

- the **title** ("ELO 2027: Ecologies of Attention – ELOchair", as the page names its tab once drawn);
- one **sentence**: the chairs' own (`description` on the page), else the first paragraph of the page's first text, else what the settings say the call welcomes (`invitation`), else the theme; cut at a word to 300 characters;
- the **canonical address**, in the page's language, and the same page in each of the site's languages (`hreflang`), with `x-default` where the visitor's language is chosen;
- **Open Graph and Twitter tags** with the same title and sentence, and **a preview picture**: the one the chairs chose for it (`preview` on the page), which counts as a picture the page uses and is therefore public; else none.

Everything is from the **published** page and the settings, never the draft, and nothing is written for a conference that is still a draft. Every value is escaped. An address without a language is answered in the visitor's (`Accept-Language`), and says that the answer depends on it (`Vary`).

**A visitor without JavaScript** gets that document: the title, the description, and in the body one heading, the sentence, and a line that says the page needs JavaScript to show the call and the forms. The page's body is not rendered on the server.

### 1.9 Loading a page the repository holds

The repository holds ELO 2027's page (`packages/schema/src/pages/elo2027.ts`, pictures in `apps/server/assets/pages/elo2027`): the chairs' draft of the call page as read on 2026-12-04, as sections. A page is loaded into a conference that exists with one command:

```
elochair load-page <slug> [--page NAME] [--publish] [--overwrite]
```

- It touches **nothing else** of the conference: not its configuration, its phase, its people or its proposals.
- Without `--publish` it writes the draft only: nothing is public until a chair publishes it. With `--publish` it is the public page too, and what was public is kept as the page before.
- Each picture goes through the pipeline of every picture. One the conference holds already, to the byte, is used again: **loading the same page twice changes nothing**, and says so.
- **It never replaces a page the chairs have changed without being told to.** The row keeps the SHA-256 of the page the command wrote last. If the draft or the public page is not that page, the command stops, says which, and changes nothing. `--overwrite` replaces it all the same; what was public is then the page before, which "Bring back the previous page" restores.
- It needs `FILES_DIR` (a page has pictures) and is audited (`page.loaded`, with who ran it).

Development and the browser tests seed `elo2027-page`: ELO 2027's configuration as an open call, with that page published. `elo2027-open` stays a conference without a page.

### 1.10 What `website` is for after this

`website` in a configuration is the address of the conference's site **elsewhere**.

- A conference **without** a page of its own shows it as before: "Read the full call", "Read the CFP", "Official format requirements", and "Conference website" in the footer.
- A conference **with** a published page shows it nowhere. Its page here is the call, and when this site is served at the address the call used to have, `website` names this very page.
- Nothing else reads it. Once the page is published the setting can be emptied; leaving it does no harm.

### 1.11 Who may do what

Decided in `packages/policy/src/page.ts` (`canEditPage`, `seesConference`, `projectPublicPage`, `projectPageDraft`, `pageImageAccess`), with tests.

| Route (under `/api/conferences/:slug/page`) | Who | Otherwise |
|---|---|---|
| `GET /` the published page, and the size of each picture it uses | everyone who may see the conference; an agent as the public | 404 for a draft conference to whoever cannot see it |
| `GET /draft` the draft, the published page, whether there is one before, the pictures | a chair of the conference in person (its chairs, its admins, site admins: one group) | 403; 404 for a draft conference to whoever cannot see it |
| `PUT /draft` save the draft | the same | 403; 409 `stale`; 400 for what is no page; 422 `invalid_page` |
| `POST /publish`, `POST /restore`, `POST /reset` | the same | 403; 409 `stale`, `unchanged`, `no_previous` |
| `POST /images` add a picture | the same | 403; the refusals of an upload |
| `GET /images/:id` a picture | everyone while the published page uses it; a chair in person otherwise | 404 |

- **Agents never write**, whatever their tier and whoever they act for, and are given the published page only. A track chair, a reviewer and a test person change nothing.
- A write comes from the app's own origin, as JSON (a picture as `application/octet-stream`), counts toward the person's write limit, and reads the chair again inside its transaction (`stillChair`): a chair removed meanwhile changes nothing.
- `GET /api/conferences` adds `single`; `GET /api/conferences/:slug` adds `ownPage`. Both are additions that an older page ignores.

## 2. Contracts

- **Tables** (migration `0019_conference_pages`): `conference_pages` (`conference_id` primary key, `version`, `draft`, `draft_saved_at`, `draft_saved_by_person_id`, `published`, `published_at`, `published_by_person_id`, `previous`, `previous_published_at`, `loaded_sha256`) and `page_images` (as `submission_files`, with `conference_id` in place of the proposal and the field).
- **Locks.** A change takes the conference's roles lock, shared (`stillChair`), and then the page's row, the last lock in the one order of `services/roles.ts`: nothing is taken after it. A conference's first save makes the row (`insert … on conflict do nothing`) before it holds it, so two first saves at once make one row.
- **Request bodies.** A draft may be 256 KB, like a configuration; an upload is read by its route alone.

## 3. Older versions, and going back

**A version of the app from before this spec, on a database that has the two tables,** reads and writes neither.

- Every conference's page is what it was before pages: its invitation or its plain heading, the formats, the deadlines. The front address is the list of conferences it was. Nothing of a chair's page is shown, and no picture of one is served (the address does not exist: 404).
- `website` is shown again wherever it was.
- The rows stay as they are: going forward again shows the published page as it was left.
- **What going back loses: the pictures' files, after a day.** The older version's sweep removes from `FILES_DIR` every file that no row of `submission_files` names, a day after the file was written. It does not know `page_images`, so within the hour of its first sweep it removes the files of every page picture older than a day. The rows stay; going forward again, those pictures are missing (the page shows their text alternatives, and `check-files` names each). They are put back from a backup taken before the roll-back (`restore-files`), or, for ELO 2027's own, by running `load-page` again. **Before going back, take a backup and keep it** (`backup set-aside`).
- The older version's backup script reads `submission_files` only: the dumps it takes still hold the rows of both new tables, and their lists name no page picture.

**A stored page this version cannot read** (a later version's, after going back to this one) is shown as no page: the conference is shown as one without a page of its own, and nothing fails. It is somebody's page all the same, and is kept for the version that can read it:

- **No picture is let go while any stored page of the conference cannot be read** (its draft, its published page, the page before), **or its look** (§8). Which pictures such a page uses cannot be told, so none is taken for unused (`letGoUnusedImages`).
- **`load-page` takes it for the chairs' own**: it stops and says that what is stored cannot be read by this version. With `--overwrite`, what was public is kept as the page before exactly as it is stored.
- A publish over it keeps it, as stored, as the page before. What a chair can still do on the older version is save a draft over a draft they cannot see: the editor shows such a draft as empty.

## 4. Moving the site to another address or another server

One installation answers at one address. Nothing in the app's code, in a page or in a test names a host: the address is configuration.

**To another address** (the conference's own, say), on the same server, change in `deploy/.env`:

- `APP_ORIGIN`: the address people use, with its scheme. Sign-in links, invitations, the canonical address and the picture of a shared link are built from it, and a write is taken only from it.
- `ELOCHAIR_DOMAIN`: the name the in-stack Caddy obtains a certificate for. (Where a host's own web server stands in front, as on the first installation, its server block and certificate change instead.)
- `MAIL_FROM`, if the sender's address should follow.

Then:

- Point the name's DNS at the server, and restart the app.
- **The old address redirects to the new one**, whole (path, query; the browser keeps the fragment), at the web server in front. The app does not answer under two names: a session cookie belongs to one, and a write from the other is refused.
- Links that people published to sections of the call (`/#dates`) keep working: the anchors are the page's own and do not change with the address.
- Sign-in links and invitation links that were mailed before the move name the old address, and work through the redirect.
- If `website` in the conference's configuration names the address the site now answers at, it names this page; a conference with a page of its own shows it nowhere (§1.10).

**To another server:** take a backup (`backup now`), copy the dump with its list, its companion and `backups/files/` to the new server, restore the dump (`restore`) and then its files (`restore-files`). The page travels in the dump (both tables), and its pictures in the files the dump names: a backup that lacks one of them is not a backup, and does not verify. Then set the three values above and move the DNS. `SECRET_KEY` moves with the installation: sign-in codes that are waiting are keyed with it.

## 5. Steps

1. **The page** (this pull request): the sections, the pictures, the draft and the published page on the server, the public page, the front address, what a shared link is told, ELO 2027's page and the command that loads it.
2. **The editor** (built; §7): "Manage conference → Conference page".
3. **The look** (built; §8): "Manage conference → Look".

## 6. ELO 2027's page and the chairs' draft

The repository's page has the draft's sections in the draft's order, its words in English and Spanish, its anchors, its three logos and its photograph. Where it differs, on purpose:

- **From the settings, not from the draft's text:** the formats and their figures, the day proposals are due and the line about appearing in the programme at most twice (the presenter cap), the key dates that are deadlines, the conference's days, and the contact address. Where the settings and the draft disagree, the page shows the settings: the draft says the call opens in October 2026, and the configuration's day is a stand-in.
- **One language at a time**, with the echo on headings, labels and buttons. No Portuguese was written: a reader of the Portuguese site is shown the English.
- **Its links to itself** (the menu, "Read the call") are links to sections; "Submit a proposal" and "Submit your proposal" start a proposal here.
- **Not carried:** the photographs of the committee (the section takes pictures; none are in the repository), the timer in the footer, and the draft's own footer, which is the site's here.

## 7. The editor (step 2)

"Manage conference → Conference page" (`/:lang/c/:slug/page`), for the conference's chairs in person. One sentence at the top says what it is, and that nothing is public until "Publish".

- **The sections of the draft, in order.** Each is named by its heading (else its name in the menu, else its kind and anchor), with its kind and its anchor under it, and has **Edit**, **Move up**, **Move down** and **Remove**. Nothing is dragged. A move is said aloud and leaves the focus on the button, to be pressed again. The top of the page stays at the top. Remove asks first.
- **A section that a button leads to is not removed**: the button would lead nowhere, and the server refuses such a page. The editor says so before anything is sent: which button, in which section, leads to the section, and that the button is to be changed or removed first, with a button that opens that section's form (`buttonsLeadingTo`).
- **"Add a section"** offers the kinds in plain words; a kind a page has once is offered while the page has none. A new section goes to the end (the top of the page, to the top) and is then moved.
- **Every change is saved in the draft at once**: a section's form by its button, a move and a removal as they are made. Saved is not public. There is no "save the page".
- **A section's form** has, for every text, **one box for each language** the conference's texts can be shown in, the main language marked as required. A body of text is typed as plain words; over each box four buttons put in the marks for **bold**, *italic*, a link and an item of a list (`**bold**`, `*italic*`, `[words](https://…)`, a line that begins `- ` or `1. `). The marks are how a text is *typed*; what is kept and sent is the page's own data (§1.2), read from the box and written back to it by `apps/web/src/pageText.ts`. A mark that is not closed is the character it is, and nothing typed in a box is ever HTML. **Marks nest**: words can be both, so `*italic **bold** italic*` has bold words inside the italics, whichever is opened first. Things of which a section has several (buttons, logos, cards, lines, people, links, dates) are each in a box of its own with Move up, Move down, Remove and "Add".
- **Links are checked** before anything is sent, and said at their box with the address that was typed: a link begins with `https://`, or is `mailto:` and an address. Brackets that come in pairs inside an address are part of it. **An address that cannot be read whole is no link**: in `[the page](https://example.org/a)b)` the first `)` would end the link, and readers would be sent to another address than the one typed. The box says so, with the address as typed and how to write it (`%29` for `)`, `%28` for `(`), and nothing is sent.
- **A picture** is chosen from the device and added with what it shows, or chosen among the pictures the conference has added. What was written of it is where its text alternative begins, in the main language. What the server refuses of a file is said in the sentences a proposal's pictures have.
- **What is wrong is said at its field** (a text without the main language, an anchor that is taken, a list whose languages have different numbers of items), the focus goes to the first such field, and nothing is sent. The server decides all the same.
- **Unsaved text is kept** in the browser like every form's writing (`useUnsaved`), under the section's own address on the page, and put back on the next visit with a line that says so and "Discard unsaved changes". Only a form of the same kind and shape is put back.
- **Two chairs.** A save names the version of the page it was made on. Where another chair has changed the page meanwhile, nothing is saved over theirs: the page says so, what was typed stays in its form, and "Load the page as it is now" reads the page again. The form that is open is then held against what is saved now (`useTyped` in `apps/web/src/pages/PageEditor.tsx`):
  - **the section is as it was**: what was typed simply stays, and is saved on the page as it then is;
  - **the same section was saved by the other chair**: the chair is shown both, box by box (what is saved now, and what they typed), and nothing can be saved until they have chosen, to go on with their own text (a save then replaces what is saved now in those boxes, knowingly) or to use what is saved now (their text there is dropped). Nothing they did not type is replaced silently;
  - **the section was removed**: the form's text becomes the beginning of a new section, which saving puts back at the end of the page; the page says so.
  - Unsaved text is kept in the browser together with what it was typed over, so the same holds for text that is put back on a later visit, after someone else saved the section in between.
- **The preview** is the draft as a visitor will see it: the page a visitor gets, drawn from the draft, in a frame of the site's own at a phone's width or as wide as the editor, in each of the site's languages, and on a page of its own (`/:lang/c/:slug/page/preview`). That document alone may be framed, and only by the app itself (`frame-ancestors 'self'`; every other answer keeps `'none'`). A line over it says that it is not public.
- **Publish** first says what it would change on the public page, section by section (added, removed, changed, moved; and what a shared link shows), or, for a conference with no page yet, that the draft becomes its page. A page that lacks what a published page must have (§1.5: its top, a way to start a proposal) is not published: one sentence says what to add, before anything is sent, and the server's own refusal is said in the same sentence. Where the page shows no key dates, or no contact line, a plain line says so ("This page does not show the deadlines."), and the page is published all the same. **"Bring back the previous page"** and **"Start the draft again from the public page"** each ask first.
- **"For shared links and search engines"**: one sentence about the conference, per language, and the picture a shared link shows, chosen among the pictures the page uses (§1.8). What is typed there and not saved is kept the way a section's form keeps its text: it stays while sections are saved, moved and removed, is put back on the next visit, and is held against what is saved now in the same way.
- **What the server refuses is said for what it is.** "Try again in a moment" is said only of what a moment can change (no answer, or a server that failed). A page the server did not take is said with what it named, and that the same again will get the same answer (`refusalWords`).
- **Keyboard and screen reader**: every control is a button, a box or a choice with a label; a group of boxes has a legend; what happened is said in one status line that takes the focus; a confirmation's first button takes the focus; nothing needs a pointer.

## 8. The look (step 3)

"Manage conference → Look" (`/:lang/c/:slug/look`), for the conference's chairs in person. Three choices, and nothing else: no style sheet, no colour for anything but the accent, no font of one's own.

- **A look is laid over one of the looks the app has**: the plain one, or ELO 2027's forest and paper, which a conference wears by `dressedAs` as before. **A conference that chooses nothing looks as it does today**, ELO 2027 included: its present look is where its choices begin.
- **An accent colour for the light theme and one for the dark theme.** The accent is the colour of links, numbers and buttons on the page's own grounds. Each person sees the one their device asks for. The colour of the words on a button is chosen for the chairs: white, or the look's dark ink, whichever reads better on the accent. On the plain look the band at the top wears the accent too; ELO 2027's band keeps its own.
- **A colour that would make text or a control fail WCAG 2.1 AA is refused**, with a sentence for each pair that fails: which pair (links and numbers on the page's background, on a card, on a shaded panel; the words on a button), in which theme, what it measures and what is needed ("Light theme: links and numbers in this colour on the page's background have a contrast of 1.2 to 1. Text needs 4.5 to 1."). The screen says so as the colour is chosen and does not send it; the server measures again and refuses the save whole (422 `look_contrast`). What the accent sits on is in one table, `LOOK_GROUNDS` in `packages/schema/src/lookParts.ts`, which a test holds to the style sheet.
- **A pair of fonts**, one for headings and one for text, from the four pairs the app ships (`FONT_PAIRS`): every font is served from the app's own origin, and a test holds the list to the fonts that are bundled. No font is ever loaded from outside.
- **A logo**: a picture the conference added, through the pipeline of every picture (§1.4), with what it shows as its text alternative. It stands in the header of the conference's pages, beside the site's own mark. As the look's logo it is a picture everyone is given, whether or not a page uses it, and one that is kept.
- **Preview before saving**: a sample in the light theme and one in the dark, side by side, with a heading and text in the fonts, a link, a number and a button in the accent, on each ground, and the logo. Where no fonts are chosen, the sample is drawn in the fonts the conference's look has (`LOOK_BASE_FONTS`, held to the style sheet by a test): its heading in the font of headings, its text in the font of text. Nothing changes for anyone until "Save the look".
- **Saved, it is public at once** (a look has no draft): the frame of every page of the conference wears it, and of the front address where the site is about that conference. The screen says so beside "Save the look", before anything is saved. "Go back to the look the conference had" removes the choices.
- **A choice is made on the choices as they are when it lands.** A logo's upload takes a while; what is chosen while it is on its way (a colour, the fonts) is still chosen when it arrives.
- **A save of the look and a change to the page wait for each other**, under the page's row (locks in one order everywhere: the roles, the page's row, the look's row). A look names a picture as its logo, and a change to the page lets go of pictures nothing uses: side by side, a look could be saved with a logo that was just let go, or a picture let go that was just made the logo. Either the picture goes and the look is refused (422 `look_logo_unknown`), or the look is saved and the picture is kept. Both orders are tested on Postgres.
- **A stored look this version cannot read** (a later version's, after going back to this one) is shown as no look, and nothing fails. While it is there, no picture of the conference is let go (§3): what it uses cannot be told.
- **Who**: everyone who may see the conference reads its look (`GET /api/conferences/:slug/look`, as public as its pages); a chair in person changes it (`PUT`, with the version it was chosen on: 409 `stale`); never an agent. Audited as `look.saved`, with the choices.
- **Table** `conference_looks` (migration `0020_conference_looks`): one row a conference, `look`, `version`, who and when. **A version from before** reads and writes none of it: every conference wears what it wore, and the row stays for when the app goes forward again. Going back loses nothing of the look but the logo's file, as for every picture of a page (§3).
