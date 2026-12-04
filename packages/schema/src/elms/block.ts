import type { ConferenceConfig, ConferenceConfigInput, CustomField } from "../config";
import { openTerms, termKey } from "../terms";
import { ELMS_CLOSED, ELMS_OPEN, type ElmsSource, type ElmsVocabulary } from "./vocabularies";

/*
 * "About the work" (spec 08): the questions a format asks so that what an artist says of a
 * work can go into The NEXT's archive as ELMS describes one, and the roles a format offers
 * first for what each person did. Built here from the vocabularies (vocabularies.ts) and put
 * into a configuration as ordinary questions: the repository's ELO 2027 has them on its
 * exhibition and its performance, and `add-work-metadata` gives them to a conference that is
 * stored. Zod-free: data, and what reads an answer back as terms.
 *
 * Every question here is optional, and names the ELMS field it answers (`elms`).
 */

type FieldInput = NonNullable<
  NonNullable<ConferenceConfigInput["submissionTypes"]>[number]["fields"]
>[number];
type Texts = { en: string; es: string; pt: string };

/** What each person did, offered first (spec 08, §2): MARC relator codes, in this order. */
export const ENTITY_ROLES = [
  "aut",
  "art",
  "prg",
  "dsr",
  "cmp",
  "anm",
  "prf",
  "trl",
  "edt",
  "drt",
  "pro",
  "nrt",
  "pht",
  "vdg",
  "sds",
  "cre",
  "ctb",
  "fnd",
] as const;

/** A machine key for a term: its letters and digits, in lower case, "_" between them. */
function optionKey(term: string, taken: Set<string>): string {
  const stem = term
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  const base = (/^[a-z]/.test(stem) ? stem : `t_${stem}`).slice(0, 56);
  let key = base;
  for (let n = 2; taken.has(key); n++) key = `${base}_${n}`;
  taken.add(key);
  return key;
}

/** The options of a closed question: each term as the archive writes it, with its definition. */
function options(vocabulary: ElmsVocabulary): NonNullable<FieldInput["options"]> {
  const taken = new Set<string>();
  return vocabulary.terms.map((t) => ({
    key: optionKey(t.term, taken),
    label: { en: t.term },
    term: t.term,
    ...(t.definition ? { description: { en: t.definition } } : {}),
  }));
}

const closed = (
  key: string,
  vocabulary: ElmsVocabulary,
  label: Texts,
  help: Texts,
): FieldInput => ({
  key,
  kind: "multiselect",
  elms: vocabulary.elms,
  label,
  help,
  // A term chosen from the archive's list names nobody.
  identifying: false,
  options: options(vocabulary),
});

const open = (key: string, vocabulary: ElmsVocabulary, label: Texts, help: Texts): FieldInput => ({
  key,
  kind: "text",
  elms: vocabulary.elms,
  label,
  help,
  // Anything can be typed here: it is kept from reviewers under anonymized review.
  identifying: true,
  open: { suggestions: vocabulary.terms.map((t) => t.term) },
});

/**
 * The questions of the block, in ELMS's own order. Fresh objects at every call: a
 * configuration that takes them owns them.
 */
export function workMetadataFields(): FieldInput[] {
  return [
    {
      key: "work_publication_status",
      kind: "select",
      elms: "Original Publication Status",
      identifying: false,
      label: {
        en: "Has this work been published?",
        es: "¿Se ha publicado esta obra?",
        pt: "Esta obra já foi publicada?",
      },
      help: {
        en: "Published: it has been released or shown to the public in this version.",
        es: "Publicada: esta versión se ha difundido o mostrado al público.",
        pt: "Publicada: esta versão já foi divulgada ou mostrada ao público.",
      },
      options: [
        {
          key: "published",
          term: "Published",
          label: { en: "Published", es: "Publicada", pt: "Publicada" },
        },
        {
          key: "unpublished",
          term: "Unpublished",
          label: { en: "Unpublished", es: "Inédita", pt: "Inédita" },
        },
      ],
    },
    {
      key: "work_publication_year",
      kind: "number",
      integer: true,
      min: 1950,
      max: 2100,
      elms: "Original Publication Year",
      identifying: false,
      label: {
        en: "Year this version was first published",
        es: "Año en que se publicó por primera vez esta versión",
        pt: "Ano em que esta versão foi publicada pela primeira vez",
      },
      help: {
        en: "Leave empty if it has not been published.",
        es: "Déjalo vacío si no se ha publicado.",
        pt: "Deixe vazio se não foi publicada.",
      },
    },
    open(
      "work_publication_type",
      ELMS_OPEN.publicationTypes,
      {
        en: "Where it was published",
        es: "Dónde se publicó",
        pt: "Onde foi publicada",
      },
      {
        en: "The kind of publication: a journal, an anthology, a showcase, an exhibition.",
        es: "El tipo de publicación: una revista, una antología, una muestra, una exposición.",
        pt: "O tipo de publicação: uma revista, uma antologia, uma mostra, uma exposição.",
      },
    ),
    closed(
      "work_media_format",
      ELMS_CLOSED.mediaFormats,
      {
        en: "Media format",
        es: "Formato del soporte",
        pt: "Formato do suporte",
      },
      {
        en: "The kind of media this version is on or delivered as.",
        es: "El tipo de soporte en que está o se entrega esta versión.",
        pt: "O tipo de suporte em que esta versão está ou é entregue.",
      },
    ),
    open(
      "work_software",
      ELMS_OPEN.software,
      {
        en: "Software needed to experience the work",
        es: "Software necesario para experimentar la obra",
        pt: "Software necessário para experienciar a obra",
      },
      {
        en: "Platforms, programs and standards someone needs in order to open and experience it.",
        es: "Plataformas, programas y estándares que alguien necesita para abrirla y experimentarla.",
        pt: "Plataformas, programas e normas de que alguém precisa para a abrir e experienciar.",
      },
    ),
    open(
      "work_authoring",
      ELMS_OPEN.authoringPlatforms,
      {
        en: "Tools the work was made with",
        es: "Herramientas con que se hizo la obra",
        pt: "Ferramentas com que a obra foi feita",
      },
      {
        en: "The main digital tools used in making it.",
        es: "Las principales herramientas digitales usadas para hacerla.",
        pt: "As principais ferramentas digitais usadas para a fazer.",
      },
    ),
    open(
      "work_hardware",
      ELMS_OPEN.hardware,
      {
        en: "Hardware needed to experience the work",
        es: "Hardware necesario para experimentar la obra",
        pt: "Hardware necessário para experienciar a obra",
      },
      {
        en: "The kind of computing device, and what it must have built in.",
        es: "El tipo de dispositivo, y lo que debe tener integrado.",
        pt: "O tipo de dispositivo, e o que deve ter integrado.",
      },
    ),
    open(
      "work_peripherals",
      ELMS_OPEN.peripherals,
      {
        en: "Other devices the work needs",
        es: "Otros dispositivos que la obra necesita",
        pt: "Outros dispositivos de que a obra precisa",
      },
      {
        en: "Hardware beyond the device itself: headphones, a camera, a controller, a headset.",
        es: "Hardware además del dispositivo: auriculares, una cámara, un mando, un visor.",
        pt: "Hardware além do dispositivo: auscultadores, uma câmara, um comando, uns óculos.",
      },
    ),
    open(
      "work_computer_languages",
      ELMS_OPEN.computerLanguages,
      {
        en: "Computer languages",
        es: "Lenguajes de programación",
        pt: "Linguagens de programação",
      },
      {
        en: "The languages the work's code is written in.",
        es: "Los lenguajes en que está escrito el código de la obra.",
        pt: "As linguagens em que o código da obra está escrito.",
      },
    ),
    closed(
      "work_digital_qualities",
      ELMS_CLOSED.digitalQualities,
      {
        en: "Digital qualities",
        es: "Cualidades digitales",
        pt: "Qualidades digitais",
      },
      {
        en: "The technical aspects that matter to the work. Each term has a definition: choose the ones that are central to it, not everything that is true of it.",
        es: "Los aspectos técnicos que importan en la obra. Cada término tiene una definición: elige los que son centrales, no todo lo que sea cierto de ella.",
        pt: "Os aspetos técnicos que importam na obra. Cada termo tem uma definição: escolha os que são centrais, não tudo o que seja verdade sobre ela.",
      },
    ),
    open(
      "work_sensory",
      ELMS_OPEN.sensoryModalities,
      {
        en: "Senses the work calls on",
        es: "Sentidos a los que apela la obra",
        pt: "Sentidos a que a obra apela",
      },
      {
        en: "Sight, sound, touch, or any other.",
        es: "Vista, oído, tacto o cualquier otro.",
        pt: "Visão, audição, tato ou qualquer outro.",
      },
    ),
    closed(
      "work_genres",
      ELMS_CLOSED.genres,
      {
        en: "Genres",
        es: "Géneros",
        pt: "Géneros",
      },
      {
        en: "The artistic genres of the work.",
        es: "Los géneros artísticos de la obra.",
        pt: "Os géneros artísticos da obra.",
      },
    ),
    open(
      "work_languages",
      ELMS_OPEN.languages,
      {
        en: "Languages of the work",
        es: "Lenguas de la obra",
        pt: "Línguas da obra",
      },
      {
        en: "Every language the work is written or translated in. Type any that is not suggested.",
        es: "Cada lengua en que la obra está escrita o traducida. Escribe cualquiera que no se sugiera.",
        pt: "Cada língua em que a obra está escrita ou traduzida. Escreva qualquer uma que não seja sugerida.",
      },
    ),
    {
      key: "work_rights",
      kind: "longtext",
      maxWords: 150,
      elms: "Rights Notice",
      // A rights notice names its holder.
      identifying: true,
      label: {
        en: "Rights notice",
        es: "Aviso de derechos",
        pt: "Aviso de direitos",
      },
      help: {
        en: "What someone may do with the work: a licence, or a copyright line.",
        es: "Lo que alguien puede hacer con la obra: una licencia, o una línea de derechos de autor.",
        pt: "O que alguém pode fazer com a obra: uma licença, ou uma linha de direitos de autor.",
      },
    },
    closed(
      "work_content_timing",
      ELMS_CLOSED.contentTiming,
      {
        en: "Accessibility: timing of the content",
        es: "Accesibilidad: ritmo del contenido",
        pt: "Acessibilidade: ritmo do conteúdo",
      },
      {
        en: "How fast the work's content comes and goes.",
        es: "La rapidez con que el contenido aparece y desaparece.",
        pt: "A rapidez com que o conteúdo aparece e desaparece.",
      },
    ),
    closed(
      "work_text_format",
      ELMS_CLOSED.textFormat,
      {
        en: "Accessibility: text",
        es: "Accesibilidad: texto",
        pt: "Acessibilidade: texto",
      },
      {
        en: "How the work uses fonts, sizes and effects on text.",
        es: "Cómo usa la obra tipografías, tamaños y efectos en el texto.",
        pt: "Como a obra usa tipos de letra, tamanhos e efeitos no texto.",
      },
    ),
    closed(
      "work_color_contrast",
      ELMS_CLOSED.colorAndContrast,
      {
        en: "Accessibility: colour and contrast",
        es: "Accesibilidad: color y contraste",
        pt: "Acessibilidade: cor e contraste",
      },
      {
        en: "What matters to people with low vision or who do not tell some colours apart.",
        es: "Lo que importa a personas con baja visión o que no distinguen algunos colores.",
        pt: "O que importa a pessoas com baixa visão ou que não distinguem algumas cores.",
      },
    ),
    closed(
      "work_visual_impact",
      ELMS_CLOSED.visualImpact,
      {
        en: "Accessibility: visual impact",
        es: "Accesibilidad: impacto visual",
        pt: "Acessibilidade: impacto visual",
      },
      {
        en: "Visual elements that may startle someone or be a hazard.",
        es: "Elementos visuales que pueden sobresaltar o ser un riesgo.",
        pt: "Elementos visuais que podem assustar ou ser um risco.",
      },
    ),
    closed(
      "work_auditory",
      ELMS_CLOSED.auditory,
      {
        en: "Accessibility: sound",
        es: "Accesibilidad: sonido",
        pt: "Acessibilidade: som",
      },
      {
        en: "The sounds the work makes.",
        es: "Los sonidos que produce la obra.",
        pt: "Os sons que a obra produz.",
      },
    ),
    closed(
      "work_touch",
      ELMS_CLOSED.touch,
      {
        en: "Accessibility: touch",
        es: "Accesibilidad: tacto",
        pt: "Acessibilidade: toque",
      },
      {
        en: "How visitors touch the work: screens, buttons, dials.",
        es: "Cómo se toca la obra: pantallas, botones, diales.",
        pt: "Como se toca na obra: ecrãs, botões, seletores.",
      },
    ),
    closed(
      "work_haptic",
      ELMS_CLOSED.hapticFeedback,
      {
        en: "Accessibility: haptic feedback",
        es: "Accesibilidad: respuesta háptica",
        pt: "Acessibilidade: resposta háptica",
      },
      {
        en: "Physical feedback the work gives to a visitor's body, usually by vibration.",
        es: "La respuesta física que la obra da al cuerpo, normalmente por vibración.",
        pt: "A resposta física que a obra dá ao corpo, normalmente por vibração.",
      },
    ),
    closed(
      "work_repetitive_motion",
      ELMS_CLOSED.repetitiveMotion,
      {
        en: "Accessibility: repetitive motion",
        es: "Accesibilidad: movimiento repetitivo",
        pt: "Acessibilidade: movimento repetitivo",
      },
      {
        en: "Whether the work asks visitors to repeat the same physical input.",
        es: "Si la obra pide repetir la misma acción física.",
        pt: "Se a obra pede que se repita a mesma ação física.",
      },
    ),
    closed(
      "work_movement_gesture",
      ELMS_CLOSED.movementAndGesture,
      {
        en: "Accessibility: movement and gesture",
        es: "Accesibilidad: movimiento y gesto",
        pt: "Acessibilidade: movimento e gesto",
      },
      {
        en: "Movements of the visitor, without touch, that the work takes as input.",
        es: "Movimientos de quien visita, sin tocar, que la obra toma como entrada.",
        pt: "Movimentos de quem visita, sem tocar, que a obra toma como entrada.",
      },
    ),
  ];
}

/** The ELMS fields of a work that are exported, in order (spec 08, §3). */
export const ELMS_WORK_FIELDS: readonly string[] = [
  "Original Publication Status",
  "Original Publication Year",
  "Original Publication Type",
  "Original Media Format",
  "Software Dependency(ies)",
  "Authoring Platforms",
  "Hardware Dependencies",
  "Peripheral Dependencies",
  "Computer Languages",
  "Digital Quality(ies)",
  "Sensory Modalities",
  "Genre(s)",
  "Language(s)",
  "Rights Notice",
  "Content Timing",
  "Text Format",
  "Color and Contrast",
  "Visual Impact",
  "Auditory",
  "Touch",
  "Haptic Feedback",
  "Repetitive Motion",
  "Movement and Gesture",
];

/**
 * A stored configuration with the block and the roles on some of its formats (spec 08, §4):
 * each question of the block that the format does not have yet (by its key) is added after
 * the format's own, and the list of roles is given where the format has none. Nothing that is
 * there is changed. Says what was added, by format; a format the configuration does not have
 * is `missing`.
 *
 * And it puts back what a save under a version from before dropped (spec 08, §5). Such a save
 * keeps every question and option, and drops what that version does not know of them. So a
 * question that is there under a key of the block, of the block's kind, and names no ELMS
 * field is `restored`: it gets its field's name again, its suggestions where it has none, and
 * for each option it still has, the archive's term and definition. Its wording, its help and
 * which options it has stay as the chairs have them.
 */
export function withWorkMetadata(
  config: ConferenceConfig,
  formats: readonly string[],
): {
  config: ConferenceConfigInput;
  added: { format: string; fields: string[]; restored: string[]; roles: boolean }[];
  missing: string[];
} {
  const added: { format: string; fields: string[]; restored: string[]; roles: boolean }[] = [];
  const next = structuredClone(config) as ConferenceConfigInput & ConferenceConfig;
  for (const type of next.submissionTypes) {
    if (!formats.includes(type.key)) continue;
    const fields = type.fields as FieldInput[];
    const has = new Map(fields.map((f) => [f.key, f]));
    const block = workMetadataFields();
    const restored: string[] = [];
    for (const asked of block) {
      const stored = has.get(asked.key);
      if (!stored || stored.elms !== undefined || stored.kind !== asked.kind) continue;
      stored.elms = asked.elms;
      if (asked.open && stored.open === undefined) stored.open = structuredClone(asked.open);
      for (const option of stored.options ?? []) {
        const was = asked.options?.find((o) => o.key === option.key);
        if (was?.term !== undefined && option.term === undefined) option.term = was.term;
        if (was?.description !== undefined && option.description === undefined) {
          option.description = structuredClone(was.description);
        }
      }
      restored.push(asked.key);
    }
    const fresh = block.filter((f) => !has.has(f.key));
    fields.push(...fresh);
    const roles = type.entityRoles === undefined;
    if (roles) type.entityRoles = [...ENTITY_ROLES];
    added.push({ format: type.key, fields: fresh.map((f) => f.key), restored, roles });
  }
  return {
    config: next,
    added,
    missing: formats.filter((key) => !config.submissionTypes.some((t) => t.key === key)),
  };
}

/** Where a term of an answer is from (spec 08, §3). `own`: the artist's, in no list. */
export type TermSource = ElmsSource | "own";
export type WorkTerm = { term: string; source: TermSource };

const VOCABULARIES: ElmsVocabulary[] = [...Object.values(ELMS_CLOSED), ...Object.values(ELMS_OPEN)];

/** Where the repository's lists have a term of an ELMS field from, if they have it. */
function listed(elms: string, term: string): ElmsSource | undefined {
  const key = termKey(term);
  return VOCABULARIES.find((v) => v.elms === elms)?.terms.find((t) => termKey(t.term) === key)
    ?.source;
}

/**
 * An answer to a question of the block, as the terms it gives, each with where it is from:
 * - a closed question: the terms its chosen options stand for;
 * - an open one: what was typed, as typed, and as the list writes it where it is in one. A
 *   term that is in the configuration's suggestions and in none of the repository's lists is
 *   a `seed` (the chairs added it); one that is in neither is the artist's `own`;
 * - a number or a text: itself, as one value, which is nobody's term (`own`).
 * Nothing for a question that was not answered.
 */
export function workTerms(field: CustomField, value: unknown): WorkTerm[] {
  const elms = field.elms ?? "";
  if (field.kind === "select" || field.kind === "multiselect") {
    const chosen = Array.isArray(value) ? value : typeof value === "string" ? [value] : [];
    return chosen.flatMap((key) => {
      const option = field.options?.find((o) => o.key === key);
      if (!option) return [];
      const term = option.term ?? option.label.en ?? option.key;
      return [{ term, source: listed(elms, term) ?? "seed" }];
    });
  }
  if (field.kind === "text" && field.open) {
    const suggestions = field.open.suggestions;
    return openTerms(typeof value === "string" ? value : "").map((typed) => {
      const key = termKey(typed);
      const suggested = suggestions.find((s) => termKey(s) === key);
      const source = listed(elms, typed) ?? (suggested ? "seed" : "own");
      return { term: suggested ?? typed, source };
    });
  }
  if (typeof value === "number") return [{ term: String(value), source: "own" }];
  return typeof value === "string" && value.trim() ? [{ term: value.trim(), source: "own" }] : [];
}
