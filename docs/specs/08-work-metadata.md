# Spec 08: What an artist tells us about a work, after ELMS

Status: built.

## Why

The organizers asked (2026-12-04) whether the call can take artist-supplied metadata and roles "according to the schema developed by The NEXT with Dene Grigar": the Extended eLectronic Metadata Schema (ELMS), which The NEXT, ELO's archive, describes every work by. The aim: **what an artist tells us when they submit can go into The NEXT's archive without anyone typing it again.**

For two formats only, `exhibition` and `performance` (the organizers' answer), and on the practice conference as well as the real one.

Sources, read 2026-12-04 and kept in the repository as data with their source and date (`packages/schema/src/elms/`):

- ELMS's fields and their definitions, and the vocabularies it publishes with a definition for each term: the-next.org/elms and the-next.org/prototype-controlled-vocabularies (ELMS 3.0, the nine accessibility groups).
- The terms The NEXT's own search lists (the-next.org/search), for the fields ELMS publishes no vocabulary for.
- The Library of Congress's MARC Code List for Relators (loc.gov/marc/relators), which ELMS names as its vocabulary of roles: 304 codes in use.

## One rule

**ELMS's words are kept as ELMS writes them, and nobody is fenced in by a list the archive itself keeps growing.** A term the archive publishes with a definition is chosen from its list. Everything else is typed, with suggestions; what is typed is kept as typed.

## 1. About the work

A block of questions on a format's form, under the heading "About the work", with one sentence that says why it is asked and that every question in it is optional. **A question belongs to the block when it names the ELMS field it answers** (`elms` on the field). Nothing in the block is ever required.

### 1.1 No new kind of question

The block is made of the kinds of question the app already had, with three things added to a field (`CustomField` in `packages/schema/src/config.ts`):

- **`elms`**: the ELMS field the question answers, by ELMS's own name ("Digital Quality(ies)").
- On an option of a `select` or a `multiselect`: **`term`**, the term exactly as the archive writes it, which is what is exported (the option's `key` is the app's own, a machine key); and **`description`**, the term's definition, shown beside it. The definitions matter: "2D" does not mean "exists in 2D".
- **`open`**, on a `text` question: the question takes **terms**, typed, with suggestions (below).

Why no new kind: **a version of the app from before reads a configuration that has all this, and every answer** (§5). To it, a closed question is a list of checkboxes and an open one is a line of text.

### 1.2 Closed questions: the list, and only the list

Where ELMS publishes the list: **Digital Quality(ies)**, **Genre(s)**, **Original Media Format**, and the nine accessibility groups (**Content Timing, Text Format, Color and Contrast, Visual Impact, Auditory, Touch, Haptic Feedback, Repetitive Motion, Movement and Gesture**). Several may be chosen. **Original Publication Status** is one of two.

- A list of more than eight options is not shown as that many checkboxes. The form shows **what is chosen**, each with a button that takes it away, and **a box to find a term**: typing shows the options whose term or definition has what was typed, each a checkbox with its definition beside it. "Show all" shows the whole list. It is all buttons, a text box and checkboxes: the keyboard and a screen reader use it as they use any form, and how many options are shown is said as it changes.
- Definitions are ELMS's own, in English, and are shown as such (marked as English for a reader in another language). They are not translated: a translated definition would be ours, not the archive's.

### 1.3 Open questions: suggestions, not a fence

Where there is no published list, or the archive keeps adding to it: **Original Publication Type, Software Dependency(ies), Authoring Platforms, Hardware Dependencies, Peripheral Dependencies, Computer Languages, Sensory Modalities, Language(s)**.

- The artist **types**; suggestions that match are offered, and taking one writes it as the list has it. **Typing a new term is the way to give one**: there is no "other: say which".
- What is typed is **kept exactly as typed**, trimmed. Terms are **compared without regard to case**: "javascript" and "JavaScript" are one term, in one answer and in every count.
- The suggestions are in the configuration (`open.suggestions`), so chairs change them by import: the terms The NEXT's search lists where it lists any (software 48, authoring platforms 45, peripherals 20, languages 110), the terms seen on its records (computer languages: HTML, JavaScript, CSS; publication types; sensory modalities: Sight, Sound), and **a short seed of ours** where there is nothing else (the other sensory modalities and publication types, hardware, a few more computer languages). The data says of each which it is (`packages/schema/src/elms/vocabularies.ts`).
  - **Seen on The NEXT's records**: sensory modalities Sight, Sound; publication types Journal, Online Journal, Anthology, Showcase; computer languages HTML, JavaScript, CSS.
  - **Ours**: sensory modalities Touch, Smell, Taste, Movement; publication types Unpublished, Self-published, Exhibition; hardware Desktop Computer, Laptop Computer, Smartphone, Tablet, Game Console, Single-board Computer, Projector; computer languages Python, Processing, p5.js, Java, C#, C++, PHP, GLSL, Lua, SuperCollider, Max/MSP, Pure Data. In the export these say `seed`, never `elms` or `next`.
- **Nothing an artist types becomes a suggestion for anyone else.** Suggestions come from the configuration only, never from other proposals: that would show one person what another submitted.
- An answer is stored as one line of text, its terms separated by "; " (`openTerms`, `joinTerms` in `packages/schema/src/terms.ts`). At most 40 terms, each of at most 120 characters, none with a ";" or a line break.

### 1.4 The other questions

**Original Publication Year** (a whole number) and **Rights Notice** (a text).

### 1.5 What reviewers under anonymized review are shown

Each question says whether it is `identifying`, as every question does:

- **Not identifying** (shown): the closed questions and the year. A term chosen from a list names nobody.
- **Identifying** (kept from them): every open question and the rights notice. Anything can be typed there: a rights notice names its holder, "software" can be the artist's own engine by name, a publication type can name the journal.

### 1.6 Left out

What only the archive can say: ids, copies, collections, galleries, preservation, links to other databases, publisher authorities. And the publisher, volume and issue, which the organizers did not ask for.

## 2. The people

For each person on a proposal of a format that asks (**a format asks when it lists roles**: `entityRoles`, MARC relator codes, in the format's configuration), the proposal's entry for them (spec 05, §1.4) also holds what ELMS records of an entity:

| ELMS | In the entry | |
|---|---|---|
| Entity Type | `entityType` | a person or a group |
| Entity Country of Origin | `countryOfOrigin` | a country, as profiles have them |
| Role Pseudonym | `creditedAs` | the name they are credited under, where it differs |
| Role, Role Abbreviation | `relators` | what they did in making the work: MARC relator codes, up to eight |
| Primary Role | `primary` | the lead entity in the production of the work |

- **Roles are stored by their code** (`aut`), never by their word. The form offers the format's short list first, then "another role", which searches the whole MARC list. A code that is not in the list is refused.
- **One primary at most**: saving a person as the primary one takes it from whoever was.
- **Beside, not instead of, the format's own roles** (lead, presenter, co-author), which decide who presents and are untouched.
- **Who may edit**: whoever may edit the person's entry (the proposal's owner; the person, once confirmed), while the entry may be edited.
- **A save of its own** (`PUT /api/submissions/:id/contributors/:personId/entity`), beside the save of the entry's name, affiliation, bio and link, which is as it was. Each of the two names the values it was made on, and is refused where someone changed those meanwhile (`entity_stale` here): what is said of a person as an entity never makes a save of their bio stale, nor the other way round. Audited (`contributor.entity_saved`) with whose and which values, never the values.
- **Who sees it** (`packages/policy`): the proposal's people and the conference's chairs. **No reviewer, under any kind of review**: who made a work, under what name and in what role, is what anonymized review withholds, and reviewers of an open review have the name, affiliation and bio already.
- **A credited name is a name of theirs**: where review is anonymized, the text reviewers read is looked through for it as it is for every name of the proposal's people (`identityHints`), and its author is warned as for any other.
- Five columns on `contribution_entries`, added by migration `0022_entry_entities`, which only adds.

## 3. The export

"Manage conference → Works for The NEXT" (`/:lang/c/:slug/works`), for the conference's chairs in person. Never an agent. Audited (`works.exported`), with what was asked for and how many works, never a word of any.

- **Which proposals**: those of the formats that have the block, that were sent in; all of them, or the accepted ones. A chair's own proposals and those they have a conflict with are not in their export, as in every export.
- **JSON**: one object for each work, with ELMS's own field names as keys; `entities` is a list, each with its `roles`. Every term says where it is from (`source`): `elms` (the published vocabulary), `next` (The NEXT's search lists it), `seed` (a suggestion of ours), `own` (the artist's own).
- **CSV**: one row for each role of each entity of each work (ELMS's "entity role"), the work's columns repeated; a work with nobody on it has one row. A field of several terms is one cell, the terms separated by "; ". For each open field a second column, "… (artist's own terms)", holds the terms that are in no list.
- **The columns**, in order, each an ELMS field: Title; Work Description (the abstract); Original Publication Status; Original Publication Year; Original Publication Type; Original Media Format; Software Dependency(ies); Authoring Platforms; Hardware Dependencies; Peripheral Dependencies; Computer Languages; Digital Quality(ies); Sensory Modalities; Genre(s); Language(s); Rights Notice; Content Timing; Text Format; Color and Contrast; Visual Impact; Auditory; Touch; Haptic Feedback; Repetitive Motion; Movement and Gesture; Entity Name; Entity Type; Entity Country of Origin; Role; Role Abbreviation; Primary Role; Role Pseudonym. Before them, three of ours that ELMS has no field for: the proposal's id here, its format and its status.
- **Terms to reconcile**: the page lists, for each open question, the terms people typed that are in no list, with how many works have each (compared without regard to case, shown in the spelling most of those works have), so that the chairs or the archive can reconcile them.

## 4. ELO 2027, and a conference that is already stored

- The repository's ELO 2027 configuration has the block and the roles on `exhibition` and `performance` (`workMetadataFields`, `ENTITY_ROLES` in `packages/schema/src/elms/block.ts`). The eighteen roles offered first: Author, Artist, Programmer, Designer, Composer, Animator, Performer, Translator, Editor, Director, Producer, Narrator, Photographer, Videographer, Sound designer, Creator, Contributor, Funder (`aut art prg dsr cmp anm prf trl edt drt pro nrt pht vdg sds cre ctb fnd`), each in the official list.
- **A stored conference** gets them with

  ```
  elochair add-work-metadata <slug> [--formats exhibition,performance]
  ```

  which adds to those formats the questions of the block that the format does not have yet (by their keys) and the list of roles where it has none, and touches nothing else: not the conference's other settings, not a question that is there (its wording, its suggestions), not a proposal. Under every check a settings save is held to. Run twice, it says that nothing was changed. On record (`conference.work_metadata_added`), with who ran it.
- **A practice conference is a conference**: the command is run on it by its own slug, to try the questions there first. Copied again from a real conference that has them (`copy-conference`), it has them as the real one does.

## 5. Older versions, and going back

- **Migration `0022_entry_entities`** adds five columns to `contribution_entries`. A version from before reads and writes entries by the columns it knows: what people said of themselves stays, unseen.
- **The configuration** is read by a version from before as it is: it knows every kind of question in it. It shows a closed question as checkboxes without definitions, and an open one as a line of text holding the terms. An answer given under this version is valid under that one. A line typed under that one is read under this one as terms: where someone wrote more than 120 characters there without a ";", this version says at the question that a term is too long.
- **But a settings save under a version from before drops what it does not know**, as every save rewrites the configuration whole: `elms`, `open`, the options' terms and definitions, and the formats' roles. The questions, their options and every answer stay; they are no longer a block, the export has nothing to read, and the people are no longer asked. So **after going back and forward again, run `add-work-metadata` again**: a question that is there under a key of the block, of the block's kind, and names no ELMS field is one such a save went over. It gets its field's name again, its suggestions where it has none, and for each option it still has, the archive's term and definition; the format gets its roles. Its wording, its help and which options it has stay as the chairs have them. What is lost for good is only what the chairs had changed in the suggestions of an open question: those come back as the repository has them.
- What people said of themselves as entities is in columns no configuration touches: it is there again as it was.

## 6. Open points

- **Which spelling the archive imports.** ELMS's vocabulary page writes terms in lower case ("2d"); The NEXT's search and its records write them with capitals ("2D"), and three differently ("Codework" for "code work"). The export gives the search's spelling where the search lists the term, else the vocabulary's. For The NEXT's curator to confirm.
- **Terms the search lists and the published vocabulary does not** (genres: Poetry, Performance, Novel, Photography and eight more; digital qualities: six) are offered in the closed lists without a definition, marked `next`. A call for electronic literature without "Poetry" would be a fence of our own making.
- **Four fields with no list anywhere** (sensory modalities, hardware dependencies, computer languages, publication types) are open questions with a seed of ours, by the organizers' word: an open domain needs no exhaustive list.
- **Definitions are in English only.**
- **Not built**: asking some of this only after acceptance; copy and collection fields; sending anything to The NEXT.
