# Spec 07: A practice conference

Status: built.

## Why

The organizers asked (2026-12-04) for a hidden copy of a conference in which chairs and committee members try the whole thing with their own accounts: send a proposal, invite a co-author, add pictures, then assign, review, decide, edit the page and the look. Whatever they try there never has to be found and removed from the real conference, which already holds one trial proposal sent from a chair's own account.

The word is **practice**, in code and on screen. "Test users" and "test proposals" mean something else (spec 04), and work inside a practice conference as in any other.

## One rule

**A practice conference is a conference like any other, that says on every screen and in every email that it is not the real one, and that nobody is shown unless they hold a role in it or have its address.** A real author must never send real work there by mistake.

## 1. Rules

### 1.1 What makes a conference a practice conference

- One column, `conferences.practice_of`: the conference it was copied from, or null for every other conference. The command of §2 writes it once, when it makes the conference. Nothing else writes it.
- **Nobody can turn a practice conference into a real one, or a real one into a practice one, from the site**: it is not in the configuration, so the settings screen does not show it, a settings save cannot carry it (a configuration keeps no key it does not know: one that is sent is dropped before anything is stored), and `import-config` writes a configuration and nothing else.
- Why a column and not a setting: a configuration is rewritten whole by every settings save, and a version that does not know a key drops it. A practice conference would become a real one the first time a chair saved its settings under an older version.
- A practice conference is not copied again: the command refuses one as its source.
- The row it points to cannot be deleted while it does (the database refuses), so a practice conference never becomes a real one by losing what it was copied from.

### 1.2 Hidden

`listsConference` in `packages/policy/src/practice.ts`.

- **It is in no list and no menu for anyone who holds no role in it**: not in `GET /api/conferences`, so not on the front page; not in the header. Whoever holds a role in it (a chair, an admin, a track chair, a reviewer; a site admin, who runs every conference; its test people; an agent of one of its chairs, for that conference) is shown it where they are shown their other conferences, **marked "Practice"**.
- **It does not count as a public conference** (`singleConference` in `packages/schema/src/pageParts.ts`, where the rule for the front address is): a site with one real conference and its practice copy is still about the real one, and the front address shows the real conference's page. Where the front page is a list, it never features a practice conference (`pickFeatured`): whoever is shown one finds it among the others, marked.
- **"Manage conference"** in the header opens the one conference a person manages that is neither archived nor a practice conference, as before; the practice conference is in the list of the conferences they manage, marked, which the menu of every management page leads to.
- **Its pages say `noindex, nofollow`**, in the document and in the `X-Robots-Tag` header, at every address under `/c/<its slug>`; they carry the conference's name as the title and nothing else for a crawler or a shared link: no description of its own, no picture, no canonical address. Its pictures and its short address answer with the same header.
- **It is reached by its address**, and by its short address, by anyone who could see a normal conference in that phase (`seesConference`, unchanged). Nothing about what a person may read or do inside it differs from a normal conference: proposals, invitations, pictures, reviewers, assignments, reviews, decisions, its own page and look, Test users, agents.

### 1.3 The banner

- **On every screen that belongs to it**, before the header and the page, across the whole width: "This is a practice conference: nothing sent here is real, and nothing will be considered.", and where the real one is, as a link to the conference it was copied from (left out for someone who may not see that conference). In English, Spanish and Portuguese. It cannot be closed.
- It is in the page's flow, the first thing on every screen, and not fixed over the page: a bar that stays in view takes a fifth of a phone's screen at twice the text size, and covers what the keyboard moves to. (If the organizers find that people scroll past it, a short line that stays in view is the next step.)
- Which screens: every address under `/c/<slug>` (the frame decides this from the address itself, so a new screen there has it without doing anything, and so does an address there that names no page: "We could not find that page"), and the screens that belong to a conference without naming it in their address, which say so themselves (`useScreenOf`): a proposal's page in every form it takes (the author's form, the chair's and the reviewer's view), "I cannot review this", an invitation to a proposal and an invitation to a role, each for as long as it is shown: also once it is answered.
- The frame asks `GET /api/conferences/:slug/practice` (`projectPractice`), which answers whoever may see the conference. An invitation is read by its link, also by someone who may not open the conference yet (it is still a draft): so what an invitation's page and a proposal's page are told of their conference says `practice: true` itself, and the banner is there all the same, without the way to the real one.
- **Read out**: the heading of each such screen is described by the banner (`aria-describedby`), so that someone who lands on the heading, as a screen reader does after a navigation, is told.
- **Where a person's own lists mix conferences**, what is of a practice conference is marked "Practice": their proposals and invitations, their reviews, the conferences they manage, their roles and their email choices on the account page, and the list of conferences where they are shown it.

### 1.4 Email

**Every email about a practice conference says so**: its subject begins with a mark (`[Practice]`, `[Práctica]`, `[Treino]`) and its body with one line, in the language of the email; the chairs' own wording follows, unchanged (`practiceMail` in `packages/schema/src/practice.ts`). Every message about a conference is built from that conference's wording together with whether it is a practice conference (`Wording`, `wordingOf` in `apps/server/src/templates.ts`): there is no way to build one without saying which. The settings screen's preview of an email shows the mark.

The sign-in email is about the site, not about a conference, and has no mark.

## 2. The command

```
elochair copy-conference <from> <to> [--alias <name>] [--title "<text>"]
```

- **`<to>` does not exist**: it is made, as a practice conference of `<from>`, with
  - `<from>`'s configuration, under its own slug. `<from>`'s short addresses are not copied: `--alias` gives it one. Its title is `--title` (the same text in each language of the title), or `<from>`'s with " (practice)" added in each language;
  - `<from>`'s phase;
  - `<from>`'s page, its draft and its published page, with the pictures they use copied as rows and files of the new conference; and its look, with its logo;
  - for everyone who is a chair or an admin of `<from>`, the same role.
  - Nothing else: no proposals, no people, no invitations, no reviewer lists, no reviewers or track chairs, no reviews, no decisions, no test people, no email choices.
- **`<to>` is a practice conference of `<from>`**: its configuration, its page and its look are brought up to date from `<from>`, and nothing else is changed: not its phase, not its roles, nothing anyone sent there. It keeps its own slug, title and short addresses unless `--title` or `--alias` say otherwise.
  - The configuration is held to **every check a settings save is held to** (`reviewConfig`): work that was sent in the practice conference stays valid, what was kept from anonymized reviewers stays kept, a review that was sent stays within its form. What blocks it is said in plain lines, and then nothing at all is changed.
  - What its chairs changed of its settings, page and look while practising is replaced: that is what bringing it up to date means. What was public is kept as the page before.
  - Run again with nothing new: it says that nothing was changed, and writes nothing.
- **It refuses**, and changes nothing, when `<to>` exists and is not a practice conference, when it is a practice conference of another conference, when `<from>` is a practice conference, and when a page or look it would copy or replace cannot be read by this version.
- **Pictures**: the copy gets one picture for each picture of the source, with that picture's own words; two that are the same file to the byte stay two (a picture on the page and the logo, each said to show what it shows). A picture the copy holds already, with those bytes and those words, is used again. **Room is asked of the file store before one is written**, as for an upload (what the directory may hold, what the disk must keep free): where there is none, the command says so and changes nothing.
- **All of it, or nothing**: everything is written in one transaction, and a file this run wrote is taken away again if the transaction does not commit. Never a file that was there before.
- **It never deletes a proposal, a person or a conference.** Audited as the system (`conference.practice_created`, `conference.practice_updated`), with who ran it.
- **A practice copy named `<from>-practice` wears what `<from>` wears** (`dressedAs`): ELO 2027's forest and paper, for `elo2027-practice`. Under another name it wears the plain look, and the command says so.
- **The contact address is the source's**, like every other setting: what a practice conference sends to "the conference" (a withdrawal's notice) reaches the real conference's address, with the mark of §1.4. Its chairs can set another in its settings; the next run of the command puts the source's back.
- **What it does not do**: it does not keep the copy's roles in step with the source's (someone made a chair of the source later is given the copy's role by hand, on its People page or with `grant`), and it copies no reviewer or track chair: who reviews in the practice conference is invited there.

## 3. Older versions, and going back

Migration `0021_practice_conferences` adds one column to `conferences`, with a foreign key and a check, and changes nothing that is there. Every conference that exists is a real one.

**An older version on a database that holds a practice conference** reads and writes that conference as an ordinary one, and does not see the column. So, under an older version:

- it is **listed** for everyone, on the front page and in every list; with one real conference and its practice copy the front address is a list of the two, not the real conference's page;
- it has **no banner**, no mark in any list, and **no mark on its emails**; its pages are not `noindex`, and say what any conference's pages say to a shared link;
- its title still ends in " (practice)" (unless `--title` named it otherwise), which is then all that tells it apart.

So **before rolling back** past this version, hide the practice conference: `set-phase <slug> draft` (from `cfp_open` it is an ordinary move; from a later phase it needs `--force --reason`). A draft conference does not exist for anyone but its chairs, under every version. Move it back after going forward again. Nothing is lost either way: the column stays, and the newer version finds the practice conference as it left it.

## 4. Contracts

- `conferences.practice_of` (uuid, null; references `conferences.id`, no delete while referenced; never the row itself).
- `GET /api/conferences`: only what `listsConference` allows; a practice conference has `practice: true`. `single` never names one.
- `GET /api/conferences/:slug`: `practice: true` for one.
- `GET /api/conferences/:slug/practice`: `{ practice: false }`, or `{ practice: true, of: { slug, title, defaultLanguage } | null }`; 404 for whoever may not see the conference.
- `GET /api/me/submissions`, `/invitations`, `/reviews`, `/conferences`, `/notifications`, `/api/me` (roles): `practice: true` on what is of a practice conference.
- `GET /api/submissions/:id/conference`, an invitation's and a role invitation's `info`, and `GET /api/conferences/:slug/overview` (which a chair's agent reads too): `practice: true` for one.
- `GET /api/me/menu`: `manages.open` is never a practice conference; `manages.count` counts it.
- The field is left out where it is false: every answer about a real conference is what it was.
