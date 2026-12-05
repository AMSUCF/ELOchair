export { AFTER_SIGN_IN_MAX, afterSignIn } from "./afterSignIn";
export {
  ALIAS,
  aliasConflicts,
  isReservedSegment,
  RESERVED_SEGMENTS,
  visitorLanguage,
} from "./aliases";
export { type CallState, callState, isCallOpen } from "./call";
/**
 * Zod-free entry point for browser code: `import { localize } from "@elochair/schema/pure"`.
 * Type imports from "@elochair/schema" are erased at build time and cost nothing.
 */
export { presenterCapReport } from "./cap";
export { csvCell, FORMULA_START } from "./csvCell";
export { type DeadlineClock, type StatedDeadline, statedDeadline } from "./deadline";
export { DECISION_OUTCOMES, type DecisionOutcome } from "./decisions";
export { dressedAs } from "./dressing";
export {
  ELMS_WORK_FIELDS,
  ENTITY_ROLES,
  type TermSource,
  type WorkTerm,
  workTerms,
} from "./elms/block";
export { isRelator, MARC_RELATORS, MOST_RELATORS, relatorTerm } from "./elms/relators";
export {
  bioOverLimit,
  type EntryLinkProblem,
  entityRevision,
  entryLinkProblem,
  entryRevision,
} from "./entry";
export {
  acceptAttribute,
  FILE_EXTENSIONS,
  FILE_KINDS,
  FILE_MEDIA_TYPES,
  FILES,
  type FileKind,
  fileCountsByField,
  fileRules,
  MEGABYTE,
  megabytes,
} from "./files";
export { hasStrayInvisible, removeStrayInvisible } from "./invisible";
export { LIMITS, REVIEW_EMAILS, ROLE_INVITATIONS } from "./limits";
export {
  accentTextFor,
  contrastRatio,
  FONT_PAIR_KEYS,
  FONT_PAIRS,
  type FontPair,
  HEX_COLOUR,
  LOOK_BASE_FONTS,
  LOOK_GROUNDS,
  LOOK_THEMES,
  type LookBase,
  type LookProblem,
  type LookTheme,
  lookBaseFor,
  lookProblems,
  TEXT_CONTRAST,
} from "./lookParts";
export { effectiveBlindMode, findType } from "./lookup";
export {
  ANSWER_WORDS,
  asMailLanguage,
  type ConferenceMessages,
  commentsBlock,
  committeeList,
  DECISION_MESSAGES,
  DECLINE_REASON_WORDS,
  filledMessage,
  fillMessage,
  fillPlaceholders,
  formatDeadline,
  type InvitationAnswer,
  isMailLanguage,
  MAIL_LANGUAGES,
  type MailLang,
  type MailMessageKey,
  MESSAGE_KEYS,
  MESSAGE_PARTS,
  MESSAGES,
  type MessagePart,
  type MessagePlaceholder,
  type MessageProblem,
  type MessageProblemCode,
  type MessageValues,
  mailLanguageFor,
  mailLanguagesFor,
  messageProblems,
  messageText,
  noCommentsSentence,
  placeholdersIn,
  placeholdersOf,
  ROLE_WORDS,
  reasonList,
  reviewerLabel,
  reviewsDueSentence,
  type TextSpan,
  UNNAMED_OWNER,
} from "./messages";
export {
  DEFAULT_NOTIFICATION_CHOICES,
  NOTICE_FREQUENCIES,
  type NoticeFrequency,
  type NotificationChoices,
} from "./notifications";
export {
  anchorProblem,
  cutAtWord,
  firstParagraph,
  hasOwnPage,
  isOutsideLink,
  PAGE,
  PAGE_ANCHOR,
  PAGE_SECTION_KINDS,
  type PageLinkProblem,
  type PageSeed,
  type PublishNote,
  type PublishProblem,
  pageButtons,
  pageImageIds,
  pageLinkProblem,
  pageShare,
  pageTexts,
  publishNotes,
  publishProblems,
  RESERVED_ANCHORS,
  runsText,
  SETTINGS_SECTION_KINDS,
  singleConference,
} from "./pageParts";
export {
  CONFERENCE_PHASES,
  canWithdrawIn,
  nextPhase,
  previousPhase,
  reviewersCanRead,
} from "./phases";
export { PRACTICE_SUFFIX, PRACTICE_WORDS, practiceMail, practiceTitle } from "./practice";
export {
  DECLINE_REASONS,
  type DeclineReason,
  EMPTY_REVIEW,
  fitReview,
  RECOMMENDATIONS,
  type Recommendation,
  type ReviewContent,
  type ReviewIssue,
  reviewContentIssues,
  reviewIssues,
  reviewPoolFor,
  SCALE_CHOICES_MAX,
  scaleChoices,
} from "./reviewForm";
export {
  addedRole,
  CONTRIBUTION_ROLES,
  invitableRoles,
  offersRole,
  roleLabel,
  rolesOffered,
  startingRole,
} from "./roles";
export {
  type IdentityHint,
  normalizeWords,
  type SelfIdKind,
  type SelfIdWarning,
  selfIdentificationWarnings,
} from "./selfid";
export {
  type ConfigChange,
  configChanges,
  keyedPath,
  type Setting,
  type SettingId,
  type SettingKind,
  settingAt,
  stageOneSettings,
  textLanguagesFor,
  withSetting,
} from "./settings";
export { asSuggested, joinTerms, openTerms, sameTerm, TERMS, termKey, termsProblem } from "./terms";
export {
  isTestAddress,
  TEST_AUTHORS,
  TEST_PEOPLE_DOMAIN,
  testAddress,
  testAuthorKey,
} from "./testPeople";
export { localize, localizeWithLang, searchFold } from "./text";
export {
  type SubmissionIssue,
  sizeIssues,
  teamSizeIssue,
  validateSubmission,
} from "./validate";
export { countWords } from "./words";
