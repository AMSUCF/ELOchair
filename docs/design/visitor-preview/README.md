# ELO 2027 submission invitation

The preview leads with **Ecologies of Attention / Ecologías de la atención** and an invitation to writers, artists and researchers. [elo27.eliterature.org](https://elo27.eliterature.org/) remains the conference landing page and the home of the official CFP; ELOchair helps people contribute.

## What the app implements

The app's front page now is this preview's opening view for the conference whose call is open, and that conference's own page begins with the same invitation: the eyebrow with the state of the call, the theme in two languages, the main action for each state, the dates and place, the line about Latin America, the invitation, "Read the CFP", the due date as the call states it, "Ways to contribute", "Already involved?" and the conference website. The wording is in the conference's configuration (`packages/schema/src/conferences/elo2027.ts`) and in the app's message catalogs, drawn in the app's own identity ([visual-identity.md](../visual-identity.md); spec 02, §1.10).

The formats view is in the app too, as the "Submission formats" section of every conference's page: the sentence that introduces the formats, the languages line and the link to the official requirements; then one format at a time, chosen from the list on a wide screen or from the "Format" select on a phone, in one panel with its name, its figures, its description, "Start this proposal", and "Previous" and "Next". It differs from the preview where the app goes by a conference's configuration rather than by this page's own copy:

- The figures are the ones the configuration holds for a format (the abstract's words, the minutes, the people on a proposal). The bio's length is one limit for the whole conference there, so it is not a figure of a format.
- The tag on a row is the committee that reviews the format, where the preview says "Academic" or "Artistic". A format that is not submitted here says "Not submitted here" where the preview says "By email": the configuration does not say how such a format is sent.
- The panel also says what the form asks for, and who reviews the format and how. The preview has no such lines; the app's conference page always said them.
- A description is shown in the language of the page, not in both. Names, the sentence that introduces the formats, and buttons are paired, as elsewhere in the app.
- "Start this proposal" is the only filled button of the panel; "Previous" and "Next" are both outlined.
- Labels and tags are 13px at least, where the preview sets them at 11px.

The rest remains a design study: the key-dates page, the sign-in variations with their intended next step, EN·ES as a third position of the language switch, and the preview options.

## Conference theme and bilingual interface

The page uses the conference's fixed forest palette, contour artwork, glass navigation, lime format selection, glass detail panel and metric tiles. These styles are extracted into [theme.css](theme.css) from the conference website's inline styling; the preview does not depend on the conference site serving a separate CSS file.

The actual Bricolage Grotesque, Schibsted Grotesk (roman and italic), JetBrains Mono, Brygada 1918 and Unbounded fonts are bundled locally with their SIL Open Font License files. This avoids fallback fonts and cross-origin font requests.

The title restores the conference's cursor-following focus and blurred text treatment on pointer devices. Buttons, format choices, language controls and contribution links have hover and keyboard-focus feedback. Reduced-motion preferences disable the focus effect, movement and transition time; touch views keep the title sharp. Primary and secondary actions use aligned controls with stacked bilingual labels.

**EN·ES is the default.** The language buttons also provide English-only and Spanish-only views, with appropriate primary typography in either language. Navigation, invitation, contribution groups, all eight formats, requirement descriptions, metrics, dates, local-time display, author/reviewer sign-in, footer and preview settings all have English and Spanish copy with language attributes. Curatorial pitches retain the separate email route.

## Revised direction

The [live preview](https://conference.jtm.io/elochair-design-preview/) is the current visual reference.

The opening view explains the theme and the people and work the call welcomes. **Start a proposal** is the main action, with the official CFP beside it and the deadline immediately below. Three compact groups show research presentations, art and performance, and workshops. Requirements sit on a separate page, rather than turning the invitation into a process checklist.

Reviewer sign-in stays in the header. Returning authors and organizers have quieter links below the invitation. All entry points use the same account system; choosing a link does not assign permissions.

The sign-in design preserves the intended next step: a proposal draft, existing proposals, or an invited workspace. This is proposed behavior; the production authentication flow has not been changed.

## Interactive preview

Open [index.html](index.html) on a static web server together with `theme.css`, `copy.js`, `preview.js` and `assets/`. The preview does not require the API, a login, Codex, or the VM. The deployment includes the complete asset bundle.

The page opens directly on the revised invitation. The floating **Preview options / Opciones de vista previa** button stays at the bottom right. It opens a popover above the button without shifting or scrolling the conference page. Desktop uses the available browser width; Mobile constrains the preview to 360 px. Switching width preserves the current page and selected format. Escape, the close button or a click outside dismisses the controls.

The format selector, previous/next buttons, mobile format dropdown, dates and sign-in paths work inside the preview. The official CFP link opens the existing conference website. The language handler is scoped to the language buttons so other controls do not rebuild the page when clicked.

Run `npm run test:preview` for browser regression checks covering layout stability, both width switches, format selection, call-state changes and phone-size controls. The suite uses Playwright's Chromium; set `PREVIEW_TEST_BROWSER` to an installed Chromium executable when needed. These tests serve only the static preview and need no app, database or sign-in.

**This is a design study.** Call states are illustrative, and sign-in is a visual endpoint. No email or account data is collected. Published CFP requirements shown here do not change the app's conference configuration. The English/Spanish interface implements the requested conference-site language pairing; integration into the app must respect its typed message catalogs.

The theme summary, first Latin American ELO conference context, submission languages and format requirements were checked against the [conference website source](https://github.com/XehReyes/elo27/blob/d0849861aaa6c8e225364fa3318b7d0870c7c5ff/index.html) on 2026-11-16, alongside [the repository's CFP format record](https://github.com/AMSUCF/ELOchair/issues/14). The summary is new copy based on that source, not a quotation. Curatorial pitches retain their separate email route.

GitHub's file viewer displays the HTML source rather than executing it. GitHub Pages is currently disabled for this repository; committing this directory alone does not publish a website.

For the existing server at jtm.io, follow [Publish the design preview](../../../deploy/preview.md). That workflow uses GitHub Actions secrets, so it does not require access to Codex environment secrets.

## Earlier structure sketches

The earlier [invitation](companion.svg), [conference front door](conference.svg) and [visitor pathways](pathways.svg) sketches are archived records of the initial comparison. They predate the complete bilingual interface and conference-theme alignment; use the interactive preview to review the current design.

## Next usability checks

- After a brief first view, describe what the conference is about and who should contribute.
- Find a suitable contribution format and the main action for starting a proposal.
- Find the official CFP and distinguish it from local submission guidance.
- Find the required materials and interpret the deadline in the visitor's time zone.
- Explain the difference between starting a draft and submitting a proposal.
- Find reviewer sign-in without entering the author workflow.
- Explain which email an invited reviewer should use and what grants access.
- Check the same paths on a phone, with keyboard navigation, and across call states.
- Switch EN, ES and EN·ES without losing the current page or chosen format.
- Check that the published CSS, scripts, all six font files and artwork are served successfully.

These are design proposals, not participant test results or a deployed authentication system.
