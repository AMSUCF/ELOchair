/** Strings for submitting, invitations, profiles and chair lists (English source). */
export const submissionEn = {
  navMySubmissions: "My submissions",
  confSubmitCta: "Submit a proposal",

  startTitle: "Start a proposal",
  startIntro: "You can save a draft and come back until the deadline.",
  startChooseHeading: "Choose a format",
  startChangeFormat: "Choose another format",
  startFormatCurrent: "Selected",
  startSignInFirst: "Sign in to start a proposal.",
  startFormatChosen: "Selected format:",
  startLanguage: "Language of your abstract",
  startNameHelp:
    "Your account has no name yet. It is saved to your account and put on this proposal; you can change it in either place afterwards.",
  startMode: "How do you plan to take part?",
  startOwnRole: "Your role in this proposal",
  startPeopleRange: "This format takes {min} to {max} people. You add the others on the next page.",
  startPeopleUpTo: "This format takes up to {max} people. You add the others on the next page.",
  startPeopleExactly: "This format takes {max} people. You add the others on the next page.",
  startCounts: "Lead and presenting roles count toward the limit of {max} per person.",
  capRolesNamed: "These roles count toward the limit of {max} per person: {roles}.",
  capFormatNot:
    "Proposals in this format do not count toward the limit of {max} lead or presenting roles per person.",
  startButton: "Start: {format}",
  startClosed: "This call is not open for submissions.",

  mode_in_person: "In person",
  mode_online: "Online",
  mode_undecided: "Not decided yet",

  contrib_lead: "Lead author",
  contrib_presenter: "Presenter",
  contrib_coauthor: "Co-author",
  contrib_panelist: "Panelist",
  contrib_moderator: "Moderator",
  contrib_status_invited: "Invited",
  contrib_status_confirmed: "Confirmed",
  contrib_status_declined: "Declined",

  status_draft: "Draft: not submitted yet",
  status_submitted: "Submitted",
  status_withdrawn: "Withdrawn",
  status_accepted: "Accepted",
  status_waitlisted: "On the waiting list",
  status_rejected: "Not accepted",
  status_confirmed: "Confirmed",
  status_published: "Published",

  editUntitled: "Untitled proposal",
  editNotFound: "We could not find that proposal, or you cannot see it.",
  editSignedOutTitle: "Proposal",
  editNeedSignIn:
    "Sign in to read this proposal. Proposals are shown only to the people on them, to their reviewers and to the chairs of their conference.",
  editTitleLabel: "Title",
  editWords: "{count} words (between {min} and {max})",
  editWordsUnder: "{count} words: at least {min} needed",
  editWordsOver: "{count} words: at most {max} allowed",
  editWordsMax: "{count} words (at most {max})",
  editTrack: "Track",
  editTopics: "Topics",
  editLanguage: "Language of the abstract",
  editNone: "None",
  editPeople: "People",
  editOwnerNote: "owner",
  // What a proposal holds about each of its people (spec 05, §1.4): the guideline, the card
  // and the form.
  entryGuideOwner:
    "This is what the program will print about each person: you keep it here, and someone who has confirmed can correct their own.",
  entryGuideCoauthor:
    "This is what the program will print about each person: the proposal's owner keeps it, and you can correct your own.",
  entryGuideInvitee:
    "This is what the program will print about each person: the proposal's owner keeps it, and you can correct your own once you have confirmed.",
  entryGuideChair:
    "This is what the program will print about each person: the proposal's owner keeps it, and someone who has confirmed can correct their own.",
  entryGuideClosed:
    "This is what the program will print about each person. It can no longer be changed here.",
  entryNoName: "No name yet",
  entryNoBio: "No bio yet.",
  entryWords: "{count} words",
  entryWordsOfMax: "{count} of at most {max} words",
  entrySavedBy: "Last saved by {name} on {when}.",
  entrySavedByYou: "Last saved by you on {when}.",
  entrySavedAt: "Last saved on {when}.",
  entryEdit: "Edit name, bio and link",
  entryFormFor: "Name, affiliation, bio and link: {name}",
  entryName: "Name, as it should appear in the program",
  entryBio: "Bio (optional)",
  entryBioHelp: "One bio, in whichever language you write it.",
  entryBioHelpMax: "One bio, in whichever language you write it, of at most {max} words.",
  entryLink: "Link to a portfolio or website (optional)",
  entryLinkHelp: "One web address that starts with https://",
  entryBioOver:
    "This bio has {count} words: {over} more than the {max} the conference now allows. Shorten it with “Edit name, bio and link”, here.",
  entryUseAccount: "Use what my account says",
  entryUseAccountHelp:
    "Something is missing here. “Use what my account says” fills in what is empty (your name, your affiliation, your bio) from your account, and replaces nothing that is written here. You read it before it is saved.",
  entryAccountFilled:
    "What was empty here has been filled in from your account. Read it, then press Save.",
  entryAccountNothing:
    "Your account has nothing for what is empty here. Type it here, or add it under “Your account” first.",
  entrySave: "Save",
  entryCancel: "Cancel",
  entryNoChanges: "There are no changes to save.",
  entrySaved: "Saved what the program will print about {name}.",
  entryNameRequired: "Enter the name as it should appear.",
  entryNameInvalid:
    "This name cannot be saved as written. Use one line with at least one letter or digit, at most {max} characters, without hidden formatting characters.",
  entryAffiliationInvalid:
    "This affiliation cannot be saved as written. Use one line with at least one letter or digit, at most {max} characters, without hidden formatting characters.",
  entryBioInvalid:
    "This bio cannot be saved as written. Use plain text of at most {max} characters.",
  entryLinkInvalid:
    "Enter one whole web address that starts with https://, such as https://example.org/portfolio, with no user name or password in it.",
  entryLinkTooLong: "This address is too long: at most {max} characters.",
  entryRestored:
    "What you typed here and did not save was restored from this device. Review it, then save.",
  entryNewer:
    "These details were saved again after you typed what is in the form below. What you typed has replaced nothing. Choose one:",
  entrySavedNow: "Saved now:",
  entryUseSaved: "Use what is saved",
  entryKeepTyped: "Keep what I typed",
  entryUsedSaved: "What is saved stays. What you had typed is gone.",
  entryKeptTyped:
    "What you typed is in the form and is not saved yet. Press Save to replace what is saved with it.",
  entryChooseFirst: "Choose above first: use what is saved, or keep what you typed.",
  entryBioAll: "Show all",
  entryBioLess: "Show less",
  entryStale:
    "This proposal was changed elsewhere, and has been loaded again. What you typed is still in the form: check it, then save again.",
  peopleNeedsMore:
    "This proposal has {count} of the {min} people it needs. Add {missing} more before you submit.",
  peopleNeedsMoreSubmitted:
    "This proposal has {count} of the {min} people it needs. It stays submitted, and the chairs see it as incomplete: add {missing} more.",
  peopleOfMax: "This proposal has {count} of the {max} people it can have.",
  peopleFull: "This proposal has all {max} people it can have.",
  peopleOnlyOne: "This format is for one person.",
  editAddPerson: "Add a person",
  editAddPersonHow:
    "Type their email address. They get an invitation by email, and are on the proposal once they confirm.",
  editAddClose: "Close",
  editCheckAddress: "Check this address",
  addressChecking: "Checking the address…",
  addressCheck_account:
    "This address already has an ELOchair account. They will get the invitation by email and see it when they sign in.",
  addressCheck_no_account:
    "No account uses this address yet. They will be sent an invitation by email, and make their account when they accept.",
  addressCheck_test_person:
    "This is one of this conference's test users. No email is sent: the invitation is kept on the page “Test users”.",
  addressCheckYou: "This is your own address: you are already on this proposal.",
  addressCheckConfirmed: "This person is already on this proposal, and has confirmed.",
  addressCheckInvited:
    "This person is already on this proposal: their invitation is waiting for an answer.",
  addressCheckInvalid: "Type a whole email address first, such as name@example.org.",
  addressCheckLimited:
    "Too many checks for now. Try again in a few minutes; you can send the invitation without checking.",
  editRoleNotOffered:
    "{name} has the role “{role}”, which this format does not offer. Choose one of the roles in the list.",
  editEmail: "Email",
  editName: "Name (optional)",
  editAffiliation: "Affiliation (optional)",
  editRole: "Role",
  editInviteLang: "Language of the invitation email",
  editInviteSend: "Send invitation",
  editInviteSent: "Invitation sent.",
  editRemoved: "You removed {name} from this proposal.",
  editRemove: "Remove",
  editResend: "Resend invitation",
  editMoveUp: "Move up",
  editMoveDown: "Move down",
  editSaveDraft: "Save draft",
  editSaveChanges: "Save changes",
  editSaved: "Saved.",
  editSubmit: "Submit proposal",
  editSubmitted: "Submitted. A receipt is on its way to everyone who confirmed.",
  editUnsubmit: "Return to draft",
  editWithdraw: "Withdraw",
  editWithdrawConfirm: "Withdraw this proposal? This cannot be undone.",
  editWithdrawOver:
    "This proposal can no longer be withdrawn here. To withdraw it, write to {email}.",
  chairTakingPart: "Taking part",
  chairSubmittedAt: "Submitted",
  chairUpdatedAt: "Last changed",
  editDelete: "Delete draft",
  editDeleteConfirm: "Delete this draft? Pending invitations will be cancelled.",
  editStale:
    "This proposal was changed elsewhere, for example when someone answered an invitation. Load the latest version to continue.",
  editStaleDirty:
    "Your unsaved changes are still in the form. You can keep them on top of the latest version, or discard them.",
  editStaleKeep: "Load the latest version and keep my changes",
  editStaleDiscard: "Discard my changes and load the latest version",
  editReload: "Load the latest version",
  editReloaded: "Loaded the latest version.",
  editReloadedKept: "Loaded the latest version and kept your changes. Review them, then save.",
  editLeaveUnsaved: "You have unsaved changes. Leave this page without saving them?",
  editActionFor: "{action}: {name}",
  editClosed: "The call is closed: this proposal can no longer be edited.",
  editUnsaved: "You have unsaved changes.",
  unsavedRestored: "Your unsaved changes were restored from this device. Review them, then save.",
  unsavedRestoredStale: "Your unsaved changes were restored from this device.",
  unsavedDiscard: "Discard unsaved changes",
  unsavedDiscarded: "Unsaved changes discarded.",
  editAgreements: "Before submitting, please read and accept:",
  invAgreements: "Before confirming, please read and accept:",
  editAgree: "I accept: {title}",
  editRead: "Read",
  editErrors: "Please fix the following before submitting:",
  formErrors: "Please fix the following:",
  editReadOnly: "Only the owner can edit this proposal.",
  editWithdrawn: "This proposal was withdrawn. It can be read here, and can no longer be changed.",
  editReadOnlyCoauthor:
    "Only the owner can edit this proposal. Under People, you can correct what it will print about you.",
  editInviteeIntro: "You have been invited to take part in this proposal.",
  reviewIntro: "You are reading this proposal as one of its reviewers.",
  reviewNamesHidden: "The review is anonymized: the authors' names are not shown.",
  reviewGuidelines: "Guidelines for reviewers",
  editLeave: "Leave this proposal",
  editLeaveConfirm: "Leave this proposal? The owner will be told.",
  editConfirm: "Confirm my participation",
  editDecline: "Decline",
  editDeadline: "Submissions close {date}.",
  editDeadlinePast: "Submissions closed {date}.",
  editDeadlineYours: "your time: {when}",
  editDeadlineSoon: "Submissions close in {hours} hours.",
  editYes: "Yes",
  editNo: "No",

  selfIdTitle: "Your anonymized text may identify you",
  selfIdIntro: "Reviewers read this without names. Consider rewording:",
  selfId_name: "{where} mentions an author's name.",
  selfId_citation: "{where} cites an author by surname.",
  selfId_affiliation: "{where} names an author's institution.",
  selfId_email: "{where} contains an author's email.",
  selfId_orcid: "{where} contains an author's ORCID iD.",
  selfId_url: "{where} links to an author's site.",
  selfIdWhere_title: "The title",
  selfIdWhere_abstract: "The abstract",
  selfIdWhere_field: "A field",

  capNote: "You hold {count} of at most {max} lead or presenting roles in submitted proposals.",
  capOver:
    "You hold {count} lead or presenting roles; at most {max} can be on the program. If more are accepted, the chairs will ask you to choose.",
  capNoteDraft:
    "If you submit this, you will hold {count} of at most {max} lead or presenting roles in submitted proposals.",
  capOverDraft:
    "If you submit this, you will hold {count} lead or presenting roles; at most {max} can be on the program. If more are accepted, the chairs will ask you to choose.",
  missingBios:
    "Some people have no bio yet. Add one under People, with “Edit name, bio and link” beside that person.",
  longBios:
    "Some bios are longer than {max} words. Shorten each under People, with “Edit name, bio and link” beside that person.",

  issue_too_few_words: "At least {min} words needed ({count} now).",
  issue_too_many_words: "At most {max} words allowed ({count} now).",
  aboutWorkTitle: "About the work",
  aboutWorkIntro:
    "The NEXT, ELO’s archive, describes every work in these terms. What you say here can go into the archive without anyone typing it again. Every question in this part is optional.",
  termsChosen: "Chosen",
  termsNone: "Nothing chosen yet.",
  termsRemove: "Remove {term}",
  termsRemoveShort: "Remove",
  termsFind: "Find a term",
  termsFindHelp: "Type part of a term or of its definition.",
  termsShowAll: "Show all {n}",
  termsHideAll: "Hide the list",
  termsShown: "{n} shown",
  termsType: "Add a term",
  termsTypeHelp:
    "Type it and press Enter, or take a suggestion. Whatever you type is kept as you typed it.",
  termsAdd: "Add",
  termsAdded: "Added: {term}",
  termsRemoved: "Removed: {term}",
  termsAlready: "Already in the answer: {term}",
  termsSuggestions: "Suggestions: {n}",
  termsNoSuggestion: "No suggestion matches. “Add” keeps what you typed.",
  termsFull: "That is the most this answer holds ({max}).",
  issue_too_many_terms: "At most {max} terms ({count} now).",
  issue_term_too_long: "A term has at most {max} characters.",
  issueLabel_too_many_terms: "Too many terms",
  issueLabel_term_too_long: "A term is too long",
  entityTitle: "In the making of this work",
  entityEdit: "Say what {name} did in making the work",
  entityType: "{name} is",
  entityPerson: "A person",
  entityGroup: "A group",
  entityUnsaid: "Not said",
  entityCountry: "Country of origin",
  entityCreditedAs: "Credited as",
  entityCreditedHelp: "Only where the work credits them under another name than the one above.",
  entityRoles: "What they did",
  entityRolesHelp: "Choose up to {max}, here and under “Another role”.",
  entityAnotherRole: "Another role",
  entityFindRole: "Find a role",
  entityFindRoleHelp: "Type part of its name, in English as the list has it.",
  entityAnotherRoleHelp:
    "The whole list of roles the archive uses (the Library of Congress’s relators).",
  entityPrimary: "The lead creator of this work",
  entityPrimaryHelp: "One person only: saving this takes it from whoever was.",
  entitySave: "Save what they did",
  entityCancel: "Cancel",
  entitySaved: "Saved what {name} did in making the work.",
  entityStale:
    "Someone changed this meanwhile. The page has it as it is now: look, and save again if it is still right.",
  entityFailed: "That could not be saved. Nothing was changed.",
  entityLead: "lead creator",
  entityCredited: "credited as {name}",
  worksTitle: "Works for The NEXT",
  worksGuide:
    "What the artists said of their works and of who made them, under the field names of ELMS, the schema of The NEXT, ELO’s archive: for the archive to take without anyone typing it again.",
  worksNone: "No format of this conference asks about the work in the archive’s terms.",
  worksNoAccess: "Only the conference’s chairs can open this page.",
  worksExportTitle: "Download",
  worksCount: "Works sent in: {all}. Accepted: {accepted}.",
  worksDownload_all_csv: "All works, as CSV",
  worksDownload_all_json: "All works, as JSON",
  worksDownload_accepted_csv: "Accepted works, as CSV",
  worksDownload_accepted_json: "Accepted works, as JSON",
  worksOwnNote:
    "Your own proposals, and those you have a conflict with, are not in what you download.",
  worksReconcileTitle: "Terms to reconcile",
  worksReconcileIntro:
    "Terms people typed that are in no list, with how many works have each. Capital and small letters are not told apart.",
  worksReconcileNone: "Every term people typed is in a list.",
  worksTermOne: "1 work",
  worksTermMany: "{n} works",
  issue_required: "This is required.",
  issue_empty_title: "A title is required.",
  issue_team_size: "This format needs between {min} and {max} people ({count} now).",
  issue_no_lead: "Someone must be the lead author.",
  issue_multiple_leads: "Only one person can be the lead author.",
  issue_lead_unconfirmed: "The lead author must have confirmed.",
  issue_no_lead_as: "Someone must have the role “{role}”.",
  issue_multiple_leads_as: "Only one person can have the role “{role}”.",
  issue_lead_unconfirmed_as: "The person with the role “{role}” must have confirmed.",
  issue_role_not_offered: "This format does not offer that role. Choose one from the list.",
  issue_contributor_name_missing:
    "Every person needs a name. Add it under People, with “Edit name, bio and link” beside that person.",
  issue_unknown_language: "Choose one of the conference's languages.",
  issue_too_long: "Too long (at most {max} characters).",
  issue_locked: "The format can only change while this is a draft.",
  issue_agreements_required: "Please accept every agreement.",
  issue_already_contributor: "That person is already listed.",
  issue_declined_cannot_reinvite: "That person declined and cannot be invited again.",
  issue_cannot_be_invited: "That address cannot be invited.",
  issue_test_people_only:
    "A test proposal takes test users only. Invite one by the address shown on the page “Test users”.",
  issue_owner_cannot_be_removed: "The owner cannot be removed.",
  issue_unknown_field: "This format has no such field.",
  issue_out_of_range: "Enter a number from {min} to {max}.",
  issue_out_of_range_min: "Enter a number that is {min} or more.",
  issue_out_of_range_max: "Enter a number that is {max} or less.",
  issue_not_integer: "Enter a whole number.",
  issue_too_many_files: "At most {max} here ({count} now). Remove one.",
  issue_file_kind_not_taken:
    "Some pictures here ({count}) are of a kind this field does not take any more. Remove them, and add them again as a kind it takes.",
  issue_file_too_large:
    "Some pictures here ({count}) are larger than this field takes now ({max} MB at most). Remove them, and add smaller copies.",

  // Pictures on a proposal's form (spec 05, §1.5).
  filesLimitOne: "One picture ({kinds}), of up to {megabytes} MB.",
  filesLimitMany: "Up to {max} pictures ({kinds}), of up to {megabytes} MB each.",
  filesKinds2: "{a} or {b}",
  filesKinds3: "{a}, {b} or {c}",
  filesGuideAll:
    "Hidden details such as where a picture was taken are removed when you add it; what the picture shows is yours to check, and the people on this proposal, the chairs and the reviewers will see it.",
  filesGuideNotReviewers:
    "Hidden details such as where a picture was taken are removed when you add it; what the picture shows is yours to check, and the people on this proposal and the chairs will see it, but not the reviewers, who are not told who the authors are.",
  filesGuideAnonymized:
    "Hidden details such as where a picture was taken are removed when you add it; what the picture shows is yours to check, and the people on this proposal, the chairs and the reviewers will see it: reviewers are not told who the authors are, so show nothing that names you.",
  filesNone: "No picture added yet.",
  filesCount: "{count} of {max} added.",
  filesFull: "This field has all the pictures it takes. Remove one to add another.",
  filesFullOne: "This field takes one picture. Remove it to add another.",
  filesChoose: "Choose a picture",
  filesDescribe: "What the picture shows",
  filesDescribeHelp:
    "One line. It is read aloud in place of the picture to people who cannot see it.",
  filesAdd: "Add this picture",
  filesSending: "Sending the picture…",
  filesAdded: "Picture added.",
  filesRemove: "Remove",
  filesRemoveConfirm:
    "Remove the picture “{says}” from the proposal? It cannot be brought back: to have it again, you would add it again.",
  filesRemoved: "Picture removed.",
  filesRequiredKept:
    "A submitted proposal has to keep a picture here. To change it, return the proposal to a draft, change the picture, and submit again.",
  filesStale:
    "This proposal was changed elsewhere, so nothing was done to its pictures. Load the latest version at the top of the page, then try again.",
  filesDetails: "{kind}, {width} × {height} pixels, {size}",
  filesSizeMB: "{size} MB",
  filesSizeKB: "{size} KB",
  filesSave: "Save this picture",
  filesNeedFile: "Choose a picture first.",
  filesNeedDescription: "Say what the picture shows.",
  filesTooLargeSize: "This file is {size} MB. A picture here can be {megabytes} MB at most.",
  filesTooLarge: "This file is too large. A picture here can be {megabytes} MB at most.",
  filesNotPicture:
    "This is not a picture the app can read. It takes JPEG, PNG and WebP pictures: one in another format (HEIC, GIF, SVG, a PDF) has to be saved as one of those first.",
  filesKindNotTaken: "This field takes {kinds} pictures only.",
  filesTooManyPixels:
    "This picture has too many pixels: {megapixels} million at most. Save a smaller copy and add that.",
  filesAnimated: "This picture is animated. Add a still picture.",
  filesEmpty: "This file is empty.",
  filesFieldFull: "This field already has all the pictures it takes ({max}). Remove one first.",
  filesProposalFull:
    "This proposal holds as many pictures as a proposal can: {maxFiles} files, or {maxMegabytes} MB in all. Remove one first.",
  filesSlow: "The picture did not arrive in time. Try again, on a steadier connection if you can.",
  filesRateLimited:
    "Too many pictures were sent in a short time. Wait {minutes} minutes and try again.",
  filesBusy: "The site is busy with other pictures. Try again in a moment.",
  filesUnavailable: "This site cannot take pictures at the moment. Please write to {email}.",
  filesDescriptionRefused:
    "Write what the picture shows as one line of up to {characters} characters.",
  filesShowLarge: "Show larger",
  filesShowSmall: "Show smaller",
  filesLength: "{count} of {max} characters",
  filesTooLong:
    "This is too long by {over}: it has {count} characters, and {characters} is the most. Shorten it, then add the picture.",
  filesDescriptionKept:
    "What you wrote here before was kept on this device. The picture itself was not: choose it again.",
  filesSignedOut:
    "You are no longer signed in, so nothing was done. Sign in again at the top of this page, with the code from the email: the picture you chose and everything you typed stay as they are. Then try again.",
  filesSignInHere:
    "You are no longer signed in. Sign in again here, with the code from the email, and this page stays as it is, with the picture you chose and everything you typed. If you use the link in the email instead, the page opens again with what you typed, and you choose the picture once more.",
  filesSignedInAgain: "You are signed in again, and nothing was lost. Go on where you were.",
  filesNotYours:
    "This proposal can no longer be changed from this page, so nothing was done to its pictures: it may have been withdrawn or decided since you opened it. Reload the page to see how it stands.",
  filesGone:
    "This proposal, or this question on its form, is no longer there, so nothing was done. Reload the page to see how the proposal stands.",
  filesPageOld:
    "This page is older than the site, and the picture was not sent the way the site takes one now. Reload the page, then add the picture again: what you typed is kept. If it happens again, write to {email}.",
  filesWouldBreak:
    "This proposal has been submitted, and this change would leave it incomplete, so nothing was changed. The form says what would be missing.",
  filesNoConnection:
    "The site could not be reached, so nothing was done: the connection was lost on the way. Check your connection, then try again.",
  filesBeforeSite:
    "The server in front of the site refused this file before it reached the site, as too large for it. Try a smaller picture, and tell {email} what size it was.",
  filesUnreachable:
    "The site is not answering at the moment, so nothing was done. Try again in a few minutes.",
  filesDailyLimit:
    "You have added as many pictures as one person can in a day ({dailyMegabytes} MB, counting any you took off again). Try again tomorrow; if you need more before then, write to {email}.",
  filesTooSlow:
    "The picture took too long to prepare, so it was not added. Save a smaller copy of it and add that.",
  filesFailed:
    "Something went wrong on the site, not with your picture, and nothing was done. Try again in a few minutes; if it happens again, write to {email}.",
  issue_generic: "Check this value.",
  // The same sentence as a person's card has for its link (entryLinkInvalid).
  issue_wrong_kind_url:
    "Enter one whole web address that starts with https://, such as https://example.org/portfolio, with no user name or password in it.",
  issue_wrong_kind_number: "Enter a number.",
  issue_unknown_option: "Choose one of the answers offered.",
  issue_unknown_track: "Choose one of the conference's tracks, or none.",
  issue_unknown_topic: "Choose among the conference's topics.",
  issue_unknown_type: "Choose one of the conference's formats.",
  issue_profile_name_required: "Enter your name.",
  issue_profile_name_invalid:
    "This name cannot be saved as written. Use one line with at least one letter or digit, at most {max} characters, without hidden formatting characters.",
  issue_profile_affiliation_invalid:
    "This affiliation cannot be saved as written. Use one line with at least one letter or digit, at most {max} characters, without hidden formatting characters.",
  issue_profile_pronouns_invalid:
    "These pronouns cannot be saved as written. Use one line with at least one letter, at most {max} characters, without hidden formatting characters.",
  issue_profile_orcid:
    "An ORCID iD is four groups of four digits with a hyphen between the groups, such as 0000-0002-1825-0097. The last character can be an X.",
  issue_profile_bio_invalid:
    "This bio cannot be saved as written. Use plain text of at most {max} characters.",
  issue_choose_country: "Choose a country from the list, or leave the field empty.",
  issue_choose_language:
    "Choose a language from the list, or type its name or its ISO 639 code and press Add. To add none, clear the field.",

  myTitle: "My submissions",
  myEmpty: "You have no proposals yet.",
  myNeedSignIn: "Please sign in to see your proposals.",
  myInvitations: "Invitations waiting for your answer",
  myOpen: "Open",

  profileTitle: "Your profile",
  profileName: "Your name, as it should appear",
  profileAffiliation: "Affiliation",
  profileCountry: "Country",
  profileCountryHelp: "Start typing, then choose your country from the list.",
  profileLanguages: "Languages you work in",
  profileLanguagesHelp:
    "Start typing, then choose a language from the list, or type its name and press Add. A language that is not in the list can be added by its ISO 639 code, such as nah. You can add up to {max}.",
  profileLanguagesFull:
    "You have chosen {max} languages, the most a profile can have. Remove one to add another.",
  profileLanguagesMail:
    "Emails to you are written in the first of English, Spanish or Portuguese in this list. If none of them is in it, they are written in the language you last used this site in.",
  profileLanguagesChosen: "Languages you have chosen",
  profileAdd: "Add",
  profileLanguageAdd: "Add language",
  profileRemove: "Remove",
  profileLanguageRemove: "Remove {language}",
  profileLanguageAdded: "{language} is in your list.",
  profileLanguageRemoved: "{language} is no longer in your list.",
  profilePronouns: "Pronouns (optional)",
  profileOrcid: "ORCID iD (optional)",
  profileBio: "Bio in {lang}",
  profileBioHelp:
    "A proposal you start takes the bio in its own language as the start of yours. After that the proposal keeps its own, which is changed on the proposal's page.",
  profileSave: "Save profile",
  profileSaving: "Saving…",
  profileNoChanges: "There are no changes to save.",
  profileSaved: "Profile saved.",
  profileConflict:
    "Your profile was saved somewhere else after you typed these changes on this device. The form shows the saved version. You can put your changes back on top of it, or discard them.",
  profileConflictEmpty: "(left empty)",
  profileConflictKeep: "Put my changes back in the form",
  profileConflictDiscard: "Discard my changes and keep the saved version",
  profileConflictKept: "Your changes are back in the form. Review them, then save.",

  invTitle: "Invitation to a proposal",
  invIntro: "{owner} has listed you as {role} on a proposal for {conference}.",
  invFormat: "Format",
  invProposal: "Proposal",
  invCapCounts:
    "This role counts toward the limit of {max} lead or presenting roles. Confirming would make it {count} for you.",
  invCapNot: "This role does not count toward the limit of presenting roles.",
  invYourName: "Your name",
  invNameHelp: "Your own name, for your account.",
  invNameOwnerTyped:
    "This proposal lists you as “{name}”. Once you have confirmed, you can correct that on the proposal's page.",
  invNameRequired: "Enter your name to confirm.",
  invNameInvalid:
    "Use letters or digits, at most {max} characters, without hidden formatting characters.",
  invConfirmedInApp: "You are confirmed. The owner has been told.",
  invLeft: "You left this proposal. The owner has been told.",
  invWithdrawn: "This proposal was withdrawn. You can still decline the invitation.",
  invConfirmed: "Thank you: you are confirmed. Sign in any time to complete your profile.",
  invDeclined: "You declined. You will not be listed on this proposal.",
  invClosed: "The call has closed. You can still decline.",
  invInvalid: "This invitation link has expired or was already used.",

  manageTitle: "Manage conference",
  manageMenuLabel: "Conference management",
  manageAllConferences: "Your conferences",
  managedTitle: "Conferences you manage",
  managedNone: "You manage no conference.",
  managedNeedSignIn: "Sign in to see the conferences you manage.",
  submissionsTitle: "Submissions",
  backToSubmissions: "Back to the submissions",
  manageNoAccess: "You do not chair this conference.",
  manageCsv: "Download proposals (CSV)",
  manageContribCsv: "Download people (CSV)",
  manageFilters: "Filters",
  manageApply: "Apply filters",
  manageStatus: "Status",
  manageType: "Format",
  manageAll: "All",
  manageSearch: "Search titles",
  manageReceived: "Proposals received: {n}",
  manageShowing: "Showing {shown} of {total}",
  manageShowMore: "Show more",
  manageListChanged:
    "The list has changed since it was loaded. Reload the page to see it as it is now.",
  manageExcluded: "{n} you cannot manage (your own or conflicted)",
  manageShortAddress: "Short address: {address}",
  manageCountsNote:
    "“Proposals received” counts every proposal that was sent in, including those withdrawn since. Under consideration now: {submitted}; the Submissions list opens on these. “Drafts in progress” are proposals that were started and never sent in.",
  manageDrafts: "{n} drafts in progress",
  manageIncomplete: "{n} incomplete",
  managePending: "{n} with pending invitations",
  manageSelfId: "{n} with self-identification warnings",
  manageOverCap: "{n} people over the presenter cap",
  manageNoChair: "{n} that no chair can manage",
  manageIssues: "Problems",
  /*
   * The phase control on "Manage conference", for chairs. Each phaseDoes_ sentence says what
   * its phase does in the code as it is (visible() in the server's routes/conferences.ts,
   * isCallOpen, WITHDRAW_PHASES, reviewersCanRead, reviewsOpen in packages/policy,
   * decisionsCanBeRecorded and decisionsCanBeSent, the phase badge on the home page), and reads
   * true whether the
   * conference arrives from the phase before or from the one after. Check a sentence against
   * the code before changing it, and change it when the code changes. {reviewing} and
   * {confirming} are the names of those phases (phase_reviewing, phase_confirming).
   */
  phaseTitle: "Conference phase",
  phaseNow: "The conference is in the phase “{phase}”.",
  phaseNext: "Move to “{phase}”",
  phaseBack: "Go back to “{phase}”",
  phaseAskNext: "Move the conference to “{phase}”?",
  phaseAskBack: "Take the conference back to “{phase}”?",
  phaseDoNext: "Yes, move it",
  phaseDoBack: "Yes, take it back",
  phaseCancel: "Cancel",
  phaseReason: "Reason for going back",
  phaseReasonHint: "One line. It is recorded with the change.",
  phaseReasonNeeded: "Write the reason in one line, with at least one letter or digit.",
  phaseMoved: "The conference is now in the phase “{phase}”.",
  phaseOutdated: "The phase was not moved: it had already changed. It is shown here as it is now.",
  phaseNoAccess: "Only the chairs of this conference can move its phase.",
  phaseUnconfirmed: "The server did not confirm the move. Please try again.",
  phaseDoes_draft:
    "The conference is hidden from everyone but its chairs and any agents they have set up for it, and nobody can start, edit, submit or withdraw a proposal; people still see their own proposals.",
  phaseDoes_cfp_open:
    "The conference is public, and proposals can be started, edited and submitted between the opening and closing dates in the settings. Reviewers cannot open the proposals assigned to them in this phase, and no decision can be recorded.",
  phaseDoes_reviewing:
    "The call is closed whatever the dates say: nobody can start, edit or submit a proposal, or confirm an invitation, but a submitted proposal can still be withdrawn. Reviewers can open the proposals assigned to them, and are emailed about those already assigned, as often as each has chosen; they write, send and change their reviews in this phase. Chairs can record decisions, which tells nobody; decisions cannot be sent in this phase.",
  phaseDoes_deciding:
    "The call is closed, and a submitted proposal can still be withdrawn. Reviews can no longer be written or changed: reviewers still read the proposals assigned to them and their own reviews. Chairs can record a decision on each proposal's page, and send the decisions from the Decisions page: sending tells the authors.",
  phaseDoes_confirming:
    "The call is closed and a submitted proposal can no longer be withdrawn. Reviews can no longer be written or changed, and chairs can still record decisions and send them.",
  phaseDoes_scheduling:
    "What people can do is the same as in “{confirming}”: the call is closed and a submitted proposal cannot be withdrawn; the list of conferences shows the new phase.",
  phaseDoes_published:
    "This does not publish anything yet: what people can do is the same as in “{confirming}”, and the list of conferences shows the new phase.",
  phaseDoes_archived:
    "This does not hide or remove anything yet: what people can do is the same as in “{confirming}”, and the list of conferences shows the new phase.",
  /* Short labels for issue codes on the Manage cards (labels.ts issueLabelKey). */
  issueLabel_unknown_type: "Unknown format",
  issueLabel_unknown_track: "Unknown track",
  issueLabel_unknown_topic: "Unknown topic",
  issueLabel_too_few_words: "Too few words",
  issueLabel_too_many_words: "Too many words",
  issueLabel_required: "A required answer is missing",
  issueLabel_wrong_kind: "An answer of the wrong kind",
  issueLabel_unknown_option: "Unknown option",
  issueLabel_too_many_files: "Too many files",
  issueLabel_file_kind_not_taken: "A picture of a kind no longer taken",
  issueLabel_file_too_large: "A picture larger than the field takes",
  issueLabel_team_size: "Wrong number of people",
  issueLabel_no_lead: "No lead",
  issueLabel_multiple_leads: "More than one lead",
  issueLabel_lead_unconfirmed: "Lead not confirmed",
  issueLabel_role_not_offered: "A role the format does not offer",
  issueLabel_contributor_name_missing: "Someone's name is missing",
  issueLabel_unknown_language: "Unknown language",
  issueLabel_too_long: "Too long",
  issueLabel_locked: "Format locked",
  issueLabel_agreements_required: "Agreements not accepted",
  issueLabel_already_contributor: "Person listed twice",
  issueLabel_declined_cannot_reinvite: "Declined person invited again",
  issueLabel_cannot_be_invited: "Address that cannot be invited",
  issueLabel_test_people_only: "Someone who is not a test user",
  issueLabel_owner_cannot_be_removed: "Owner removed",
  issueLabel_unknown_field: "Unknown field",
  issueLabel_out_of_range: "A number out of range",
  issueLabel_not_integer: "A number that is not whole",
  issueLabel_empty_title: "No title",
  issueLabel_self_identification: "Self-identification warning",
} as const;
