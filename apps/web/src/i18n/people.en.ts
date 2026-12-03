/**
 * Strings for the chairs' People page and for the page an invitation to a role links to
 * (English source). Spec 03, §1.2.
 */
export const peopleEn = {
  managePeopleLink: "People",
  peopleTitle: "People",
  peopleNoAccess: "Only the chairs of this conference can see and change its people.",
  peopleIntro:
    "This page shows who holds a role at this conference, and the invitations that nobody has accepted. A person gets a role by accepting an invitation sent from here. You can take a role away again.",
  peopleNoName: "No name yet",
  peopleYou: "You",
  peopleInviteTitle: "Invite someone",
  peopleInviteIntro:
    "The person gets an email with a link. Nothing changes until they open the link and accept: then the address you typed gets the role, whoever opened the link. The link works for {days} days. Invite one address here, or paste a list of reviewers.",
  peopleInviteEmail: "Email address",
  peopleInviteName: "Name (optional)",
  peopleInviteNameHint:
    "Only chairs see this name, on this page. It is not put in the email, and the person gives their own name when they accept.",
  peopleInviteRole: "Role",
  peopleInviteRole_reviewer: "Reviewer",
  peopleInviteRoleDoes_reviewer:
    "Sees only the proposals the chairs assign to them, and writes a review of each.",
  peopleInviteRole_chair: "Chair",
  peopleInviteRoleDoes_chair:
    "Can do everything you can: see every proposal and everyone on it, change the conference's settings, invite and remove people, and move the conference from one phase to the next.",
  peopleInvitePools: "Committees",
  peopleInvitePoolsHint:
    "Choose at least one. The reviewer can be assigned proposals in the formats these committees review.",
  peopleInviteLang: "Language of the email",
  peopleInviteSend: "Send the invitation",
  peopleInviteLimits:
    "You can send {perInviter} invitations a day, and one address can be sent {perRecipient} a day.",
  peopleEmailInvalid: "Enter one valid email address.",
  peopleNameInvalid:
    "Use one line of letters or digits, at most {max} characters, without hidden formatting characters.",
  peoplePoolsRequired: "Choose at least one committee.",
  peopleInvited: "The invitation was sent to {email}.",
  peopleAlreadyInvited:
    "An invitation to this address for this role is already waiting. You can send it again from the list of invitations.",
  peopleAlreadyHasRole: "This address already holds that role at this conference.",
  peopleInviteLimited:
    "Not sent: too many invitations have gone out today. You can send {perInviter} a day, and one address can be sent {perRecipient} a day. Try again tomorrow.",
  /* Reviewers brought in as a list (spec 05, §1.7). */
  peopleListOpen: "Paste a list",
  peopleListHow:
    "Paste rows copied from a spreadsheet, or put one person on each line: an email address and, if you have them, a name, an affiliation, a country and the languages they work in. Nothing is sent, and nothing leaves this page, until you have checked what was understood and confirmed.",
  peopleListText: "The list",
  peopleListExample:
    "For example: Ana Pérez <ana@example.org>, Universidad del Norte, Colombia, Spanish; English",
  peopleListRead: "Read the list",
  peopleListClose: "Close",
  peopleListEmpty: "Paste or type a list first.",
  peopleListTooMany: "This list has {rows} rows. A list can have at most {max}: paste it in parts.",
  peopleListTooWide:
    "This list has {columns} columns. A list can have at most {max}: paste only the columns that are about the people.",
  peopleListTooLong:
    "One piece of this text is {characters} characters long. Nothing about a person is longer than {max}, so this is not read as a list. Put one person on each line, with commas or tabs between their details.",
  peopleListUnderstoodTitle: "What was understood",
  peopleListSummary:
    "Rows read: {rows}. People who can be invited: {usable}. Rows that cannot be used: {unusable}.",
  peopleListHeadings:
    "The first row was read as headings. It says what the columns are, and is not invited.",
  peopleListUnclear:
    "Rows with a country or a language that was not understood: {n}. Each says so below. What is not understood is left out, never guessed.",
  peopleListColumnsTitle: "Columns",
  peopleListColumnsHint:
    "Each column is used as it says here. Change one if it was taken for the wrong thing.",
  peopleListUnsure_name_affiliation:
    "We could not tell which column is the name: check Columns {a} and {b}. They were taken in the usual order, the name first and the affiliation after it.",
  peopleListUnsure_given_family:
    "We could not tell what Columns {a} and {b} are: check them. Each holds single words, so they were taken for a given name and a family name.",
  peopleListCountriesTitle: "Which country?",
  peopleListCountriesHint:
    "A name that fits more than one country is not guessed. What you choose here is used for every row that says that name.",
  peopleListCountryAsk:
    "“{typed}” fits more than one country. Which one do the rows that say it mean? (Rows: {n})",
  peopleListCountryNotChosen: "Not chosen: the country is left out",
  peopleListCountryChoose:
    "“{typed}” fits more than one country ({countries}). Say which is meant under “Which country?”, above. Until then it is left out.",
  peopleListName: "Name: {value}",
  peopleListColumn: "Column {n}: {sample}",
  peopleListColumnEmpty: "Column {n}",
  peopleListRole_email: "Email address",
  peopleListRole_name: "Name",
  peopleListRole_givenName: "Given name",
  peopleListRole_familyName: "Family name",
  peopleListRole_affiliation: "Affiliation",
  peopleListRole_country: "Country",
  peopleListRole_languages: "Languages",
  peopleListRole_none: "Not used",
  peopleListPool: "Committee",
  peopleListPoolHint: "Everyone in the list is invited to review for this committee.",
  peopleListPoolRequired: "Choose a committee.",
  peopleListLang: "Language of the emails",
  peopleListOwnLang:
    "Write to each person in their own language, where the list says they work in English, Spanish or Portuguese",
  peopleListOwnLangHint:
    "The first of the three that a row names is used. Everyone else gets the language chosen above.",
  peopleListRowsTitle: "People who will be invited: {n}",
  peopleListRowsNone: "No row of this list can be invited.",
  peopleListCountry: "Country: {country}",
  peopleListLanguages: "Languages: {languages}",
  peopleListMailIn: "Email in: {language}",
  peopleListCountryUnknown:
    "Country not understood: “{typed}”. It is left out unless you correct it.",
  peopleListLanguagesUnknown: "Not understood as a language, and left out: {typed}.",
  peopleListEdit: "Edit",
  peopleListEditFor: "Edit the row for {who}",
  peopleListRemove: "Remove",
  peopleListRemoveFor: "Remove the row for {who}",
  peopleListRemoved: "The row for {who} was removed from the list.",
  peopleListEdited: "The row for {who} was changed.",
  peopleListMore: "Show {n} more",
  peopleListEditEmail: "Email address",
  peopleListEditName: "Name",
  peopleListEditAffiliation: "Affiliation",
  peopleListEditCountry: "Country",
  peopleListEditLanguages: "Languages",
  peopleListEditLanguagesHint: "Their names or codes, with commas between them.",
  peopleListEditDone: "Done",
  peopleListEditCancel: "Cancel",
  peopleListLine: "Line {line}",
  peopleListNoAddress: "no address",
  peopleListUnusableTitle: "Rows that cannot be used: {n}",
  peopleListUnusableHint: "These are not sent. Correct a row to use it, or leave it.",
  peopleListWhy_no_address: "This row has no email address.",
  peopleListWhy_bad_address: "This is not an email address the app can write to.",
  peopleListWhy_several_addresses: "This row has more than one email address. Keep one.",
  peopleListWhy_twice: "This address is in the list twice. The first row with it is used.",
  peopleListWhy_already_reviewer: "This address already reviews for this conference.",
  peopleListWhy_already_invited: "An invitation to review is already waiting for this address.",
  peopleListWhy_test_address: "This is a test person's address. Nobody can be invited at one.",
  peopleListWhy_too_long:
    "The name or the affiliation is too long: at most {name} and {affiliation} characters.",
  peopleListLeft: "You can send {left} more invitations today, of {perInviter} a day.",
  peopleListOver:
    "This list has {n} people. The first {now} will be sent now. The other {over} are over today's limit: they are not sent and not kept. You get those rows back as text, to paste again tomorrow.",
  peopleListNoneToday:
    "You have sent {perInviter} invitations today, so none of this list can be sent now. Nothing is kept. Here are its rows as text, with your corrections: paste them again tomorrow.",
  peopleListSendOne: "Send 1 invitation",
  peopleListSendMany: "Send {n} invitations",
  peopleListStartOver: "Start again from the text",
  peopleListStartOverHint:
    "“Start again from the text” goes back to what you pasted. Corrections made to rows here are not kept.",
  peopleListAskOne: "Send 1 invitation now?",
  peopleListAskMany: "Send {n} invitations now?",
  peopleListAskDoes:
    "Each person gets an email with a link, inviting them to review for {committee}. Nothing changes until they open the link and accept. What you typed about them is for the chairs only: it is not in the email, and they are not shown it.",
  peopleListAskLang: "The emails are in {language}.",
  peopleListAskOwnLang:
    "Each email is in the person's own language where the list gives one, and in {language} otherwise.",
  peopleListAskOver:
    "Over today's limit, and not sent: {over}. You get those rows back as text, to paste again tomorrow.",
  peopleListYesOne: "Yes, send it",
  peopleListYesMany: "Yes, send {n}",
  peopleListSent: "Invitations sent: {sent}.",
  peopleListSentNote:
    "The emails leave over the next few minutes. Each invitation is in the list of invitations below.",
  peopleListResult_already_has_role: "Already a reviewer here, and not invited again:",
  peopleListResult_already_invited: "Already invited, and not written to again:",
  peopleListResult_refused: "Not taken by the server, and not sent:",
  peopleListRefused_invalid: "the server does not take this row as it was sent",
  peopleListRefused_cannot_be_invited: "nobody can be invited at this address",
  peopleListRefused_twice: "the address was in the list twice",
  peopleListBackTitle: "Not sent because of today's limit: {n}",
  peopleListBackHint:
    "These were not sent and are not kept anywhere. Copy this text, and paste it here again tomorrow.",
  peopleListBackLabel: "Rows to paste again",
  peopleListCopy: "Copy the text",
  peopleListCopied: "Copied.",
  peopleListSelected: "The text is selected. Copy it.",
  peopleListAnother: "Paste another list",
  peopleListFailed:
    "The server did not confirm this. The list of invitations below shows what was sent, if anything was. Rows that were sent now say that an invitation is waiting.",
  peopleListPoolGone: "That committee is no longer part of the conference. Choose another.",
  /* What the chairs are shown of a reviewer, and what they typed themselves. */
  peopleAffiliation: "Affiliation: {value}",
  peopleCountry: "Country: {value}",
  peopleWorksIn: "Works in: {value}",
  peopleTypedMark: "Typed by the chairs",
  peopleTypedHint:
    "“Typed by the chairs” marks what a chair typed when inviting the person. It is shown until their own profile says something else, and only to chairs.",
  peopleChairsTitle: "Chairs",
  peopleChairsIntro:
    "Chairs run the conference: they see every proposal, change the settings and manage this page. You cannot remove your own role, so that the conference always has a chair.",
  peopleReviewersTitle: "Reviewers",
  peopleReviewersIntro:
    "Reviewers are listed under each committee they belong to, with the number of proposals assigned to them. Your own proposals, and any you have a conflict with, are not counted.",
  peoplePoolEmpty: "Nobody reviews for this committee yet.",
  peoplePoolGone: "Not in a current committee",
  peopleAssignedNone: "No proposals assigned",
  peopleAssignedOne: "1 proposal assigned",
  peopleAssignedMany: "{n} proposals assigned",
  peopleSentOne: "1 review sent",
  peopleSentMany: "{n} reviews sent",
  peopleOffers: "Will take up to {max}. Reviews in: {languages}.",
  peopleTrackChairsTitle: "Track chairs",
  peopleTrackChairsIntro:
    "Track chairs are not part of this version of the app. The people here were given the role earlier. You can remove it; nobody can be invited to it.",
  peopleTracks: "Tracks: {tracks}",
  peopleAllTracks: "All tracks",
  peopleInvitationsTitle: "Invitations",
  peopleInvitationsIntro:
    "Invitations that are waiting for an answer, were declined or have expired. Each is shown as you typed it. Nobody is emailed when a person answers: this list is where you see it. “Send again” sends a new email with a new link, and the link in the earlier email stops working.",
  peopleInvitationsNone: "No invitation is waiting, declined or expired.",
  peopleInvitationRole_reviewer: "Invited as a reviewer: {pools}",
  peopleInvitationRole_chair: "Invited as a chair",
  peopleInvState_waiting: "Waiting for an answer",
  peopleInvState_declined: "Declined",
  peopleInvState_expired: "Expired",
  peopleInvSent: "Sent {date}",
  peopleInvExpires: "The link works until {date}",
  peopleInvDeclined: "Declined {date}",
  peopleInvExpired: "The link stopped working {date}",
  peopleResend: "Send again",
  peopleResendFor: "Send again: invitation to {email}",
  peopleCancel: "Cancel the invitation",
  peopleCancelFor: "Cancel the invitation to {email}",
  peopleDismiss: "Take off this list",
  peopleDismissFor: "Take off this list: invitation to {email}",
  peopleResent: "A new email was sent to {email}. The link in the earlier email no longer works.",
  peopleResendLimited:
    "Not sent. An invitation can be sent again once an hour, and the daily limits apply: {perInviter} from you, {perRecipient} to one address.",
  peoplePoolsGone:
    "Not sent: the committees of this invitation are no longer part of the conference, so its link gives nothing. Cancel it, and invite the person again.",
  peopleInvitationChanged:
    "Nothing was done: this invitation had changed in the meantime. The list was loaded again.",
  peopleAskCancel: "Cancel the invitation to {email}?",
  peopleCancelDoes:
    "The link in the email stops working, and the invitation leaves this list. Nobody is told.",
  peopleDoCancel: "Yes, cancel it",
  peopleAskDismiss: "Take the invitation to {email} off this list?",
  peopleDismissDoes: "Nothing else changes, and nobody is told. You can invite this address again.",
  peopleDoDismiss: "Yes, take it off",
  peopleGoBack: "No, go back",
  peopleCancelled: "The invitation to {email} was cancelled. Its link no longer works.",
  peopleDismissed: "The invitation to {email} was taken off the list.",
  peopleRemove: "Remove",
  peopleRemoveFor_chair: "Remove {name} as a chair",
  peopleRemoveFor_reviewer: "Remove {name} as a reviewer",
  peopleRemoveFor_track_chair: "Remove {name} as a track chair",
  peopleAskRemove_chair: "Remove {name} as a chair?",
  peopleAskRemove_reviewer: "Remove {name} as a reviewer?",
  peopleAskRemove_track_chair: "Remove {name} as a track chair?",
  peopleRemoveDoes_chair:
    "{name} will no longer see the proposals as a chair, change the settings, invite or remove people, or move the conference's phase. They are not told by email. Invitations they sent stay as they are: cancel any of them in the list below. To make them a chair again, invite them again.",
  peopleRemoveDoes_reviewer:
    "{name} will no longer be a reviewer at this conference, in any committee, and will no longer see the proposals assigned to them. They are not told by email. To make them a reviewer again, invite them again.",
  peopleRemoveDoes_track_chair:
    "{name} will no longer manage the proposals of their tracks. They are not told by email. Nobody can be invited to this role in this version of the app.",
  peopleRemoveAssignedNone: "None of the proposals you manage is assigned to them.",
  peopleRemoveAssignedOne:
    "1 proposal you manage is assigned to them, and will lose this reviewer.",
  peopleRemoveAssignedMany:
    "{n} proposals you manage are assigned to them, and will lose this reviewer.",
  peopleRemoveKeepOne:
    "1 proposal you manage has a review of theirs that was sent: that review stays part of the proposal's record, and they stay listed on it.",
  peopleRemoveKeepMany:
    "{n} proposals you manage have a review of theirs that was sent: those reviews stay part of each proposal's record, and they stay listed on them.",
  peopleRemoveLoseNone: "No other proposal you manage is assigned to them.",
  peopleRemoveLoseOne:
    "1 other proposal you manage is assigned to them, and will lose this reviewer.",
  peopleRemoveLoseMany:
    "{n} other proposals you manage are assigned to them, and will lose this reviewer.",
  peopleRemoveDrafts: "Reviews they have begun and not sent are discarded.",
  peopleDoRemove: "Yes, remove",
  peopleRemoved_chair: "{name} is no longer a chair of this conference.",
  peopleRemoved_reviewer: "{name} is no longer a reviewer at this conference.",
  peopleRemoved_track_chair: "{name} is no longer a track chair of this conference.",
  peopleRemoveStale:
    "Nothing was removed: the number of proposals assigned to this reviewer, or of reviews they have sent, has changed. Read the new numbers, then confirm again.",
  peopleRemoveGone:
    "Nothing was removed: this person no longer holds that role. The list was loaded again.",
  peopleUnconfirmed: "The server did not confirm this. Please try again.",
  roleInvTitle: "Invitation",
  roleInvTitle_reviewer: "You are invited to review",
  roleInvTitle_chair: "You are invited to be a chair",
  roleInvFrom: "The invitation is from the chairs of {conference}.",
  roleInvCommittees: "Committees",
  roleInvFor: "Invitation for",
  roleInvMeans_reviewer:
    "If you accept: the chairs will assign proposals to you; you read them and write a short review of each.",
  roleInvMeans_chair:
    "If you accept: you will be able to see every proposal and everyone on it, change the conference's settings, invite people, and move the conference from one phase to the next.",
  roleInvBound:
    "This invitation is for {email}. If you accept, that address gets the role, whoever opens this link. Accepting does not sign you in.",
  roleInvExpires: "You can answer until {date}.",
  roleInvLanguages: "Languages you can review in",
  roleInvLanguagesHint: "Choose at least one.",
  roleInvLanguagesRequired: "Choose at least one language to accept.",
  roleInvLoad: "The most proposals you are willing to review",
  roleInvLoadHint:
    "A whole number from {min} to {max}. The chairs see it when they assign proposals.",
  roleInvLoadInvalid: "Enter a whole number from {min} to {max}.",
  roleInvYourName: "Your name",
  roleInvNameHelp: "Your own name, as the chairs will see it.",
  roleInvNameRequired: "Enter your name to accept.",
  roleInvAccept: "Accept",
  roleInvDecline: "Decline",
  roleInvDeclineNote:
    "Declining needs nothing more. The chairs will see that you declined; nobody is emailed.",
  roleInvAccepted_reviewer:
    "Thank you: {email} is now a reviewer for {conference}. You can sign in with that address at any time.",
  roleInvAccepted_chair:
    "Thank you: {email} is now a chair of {conference}. Sign in with that address to manage the conference.",
  roleInvDeclined: "You declined. No role was given, and the chairs will see your answer.",
  roleInvInvalid:
    "This invitation link no longer works: it has expired, was already answered, or was cancelled. If you were sent a newer email, use the link in that one. Otherwise, ask the conference's chairs to invite you again.",
  /* Test users (spec 04): the page, the banner while viewing as one, and the label. */
  testUsersTitle: "Test users",
  testUsersNoAccess: "Only the chairs of this conference can use its test users.",
  testUsersIntro:
    "Test users are people built into this conference that only its chairs can use. Press “View as” to see the conference as one of them does: you are that person on every page, until you press “Return to yourself” at the top.",
  testUsersApart:
    "What a test user makes is test data. It is kept apart from the conference's real proposals: it is counted nowhere, is in no export, and is shown to nobody but the chairs, under the label “Test”. No email about it leaves the system: mail to a test user is kept on this page. The call's dates and the conference's phase do not hold a test user back.",
  /* The whole road, in three short steps. */
  testStepsTitle: "Try the whole road, in three steps",
  testStep1:
    "Be a test author: press “View as” beside one, and send a proposal in. Then return to yourself.",
  testStep2:
    "Assign a test reviewer and be them: open the proposal from “Submissions”, under “Test proposals”, assign a test reviewer on its page, then press “View as” beside that reviewer here and write the review.",
  testStep3:
    "Decide, send, and read what the author is told: record a decision on the proposal's page, press “Send the test decisions” below, and read the email under “Mail to test people”. Viewing as the test author, the proposal's page shows the decision too.",
  testAuthorsTitle: "Test authors",
  testAuthorsHint:
    "To add one test author to the other's proposal, invite them by the address shown here. A test proposal takes test users only.",
  testReviewersTitle: "Test reviewers",
  testReviewersIntro:
    "Two for each review committee. A test reviewer reviews test proposals only, for its own committee, in whatever phase the conference is. “View as” opens “My reviews” as that reviewer has it.",
  testViewAs: "View as {name}",
  testMailTitle: "Mail to test people",
  testMailIntro: "What the test people were sent, newest first. None of it left the system.",
  testMailNone: "No email has been kept yet.",
  testMailTo: "To {name} · {when}",
  testMailMore: "Show more",
  testResetTitle: "Reset test data",
  testResetIntro:
    "This removes every test proposal of this conference, with all that belongs to it, and the mail kept for its test people. The test people stay, as they began. Nothing real is touched.",
  testResetButton: "Reset test data",
  testResetAsk: "Remove the test data of this conference?",
  testResetWhat: "Test proposals: {proposals}. Kept emails: {mail}. They cannot be brought back.",
  testResetYes: "Yes, remove it",
  testResetDone: "Removed. Test proposals: {proposals}. Kept emails: {mail}.",
  testResetNothing: "There is no test data to remove.",
  actingAs: "Viewing as {name}",
  actingReturn: "Return to yourself",
  actingReturnFailed: "That did not work. Try again, or sign out.",
  testLabel: "Test",
  testProposalNote:
    "This is a test proposal, made by a test user. It is counted nowhere and takes test reviewers only. Its decision is a test, sent from the page “Test users”. “Reset test data” on that page removes it.",
  /* "Submissions": the test proposals, in a group of their own above the list. */
  submissionsTestTitle: "Test proposals",
  submissionsTestWhat:
    "These were sent in by this conference's test users. They are counted nowhere and are in no export. A test author's draft appears here once it is sent in.",
  submissionsTestReset: "To remove them: “Reset test data”, on the page “Test users”",
  submissionsTestShowing: "Showing the newest {shown} of {total}.",
};
