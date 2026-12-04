import type { MailLang } from "./messages";

/*
 * A practice conference (spec 07): a hidden copy of a conference, in which its chairs and its
 * committee try the whole thing, and which says everywhere that it is not the real one. What
 * it is called, in the three languages of the site and of its mail. Zod-free: the server,
 * the pages and the settings screen's preview of an email read this one definition.
 *
 * The word is "practice". "Test" is taken: test people and test proposals are spec 04, and
 * work inside a practice conference as in any other.
 */

export const PRACTICE_WORDS: Record<MailLang, { mark: string; title: string; mail: string }> = {
  en: {
    mark: "[Practice]",
    title: " (practice)",
    mail: "This message is about a practice conference: nothing in it is real, and nothing sent there will be considered.",
  },
  es: {
    mark: "[Práctica]",
    title: " (práctica)",
    mail: "Este mensaje es sobre un congreso de práctica: nada de lo que dice es real, y nada de lo que se envíe allí será tenido en cuenta.",
  },
  pt: {
    mark: "[Treino]",
    title: " (treino)",
    mail: "Esta mensagem é sobre um congresso de treino: nada do que diz é real, e nada do que lá for enviado será considerado.",
  },
};

/**
 * An email about a practice conference, as it is sent: a mark at the start of its subject, and
 * one line before everything else in its body, in the language of the email. What follows is
 * the message as it would be for any conference, the chairs' own wording included.
 */
export function practiceMail<M extends { subject: string; text: string }>(
  lang: MailLang,
  mail: M,
): M {
  const words = PRACTICE_WORDS[lang];
  return {
    ...mail,
    subject: `${words.mark} ${mail.subject}`,
    text: `${words.mail}\n\n${mail.text}`,
  };
}

/**
 * The title a practice conference is given when it is made: the title of the conference it
 * is copied from, with " (practice)" after it in each language the title has (in English for
 * a language the site is not shown in).
 */
export function practiceTitle(title: Readonly<Record<string, string>>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(title).map(([lang, text]) => [
      lang,
      `${text}${(PRACTICE_WORDS[lang as MailLang] ?? PRACTICE_WORDS.en).title}`,
    ]),
  );
}

/**
 * What a practice copy is named for it to wear what its source wears (dressedAs): the
 * source's slug, and this after it.
 */
export const PRACTICE_SUFFIX = "-practice";
