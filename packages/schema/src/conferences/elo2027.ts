import type { ConferenceConfigInput } from "../config";
import { ENTITY_ROLES, workMetadataFields } from "../elms/block";

type Roles = NonNullable<ConferenceConfigInput["submissionTypes"][number]["roles"]>;

/** The people of a paper or a lightning talk: the same three roles, in the same words. */
const paperRoles: Roles = [
  {
    key: "lead",
    label: { en: "Lead author", es: "Autor o autora principal", pt: "Autor ou autora principal" },
  },
  {
    key: "coauthor",
    label: { en: "Co-author", es: "Coautor o coautora", pt: "Coautor ou coautora" },
  },
  { key: "presenter", label: { en: "Presenter", es: "Ponente", pt: "Orador ou oradora" } },
];

/**
 * ELO 2027, Universidad del Norte, Barranquilla. STILL PROVISIONAL (placeholder: true).
 *
 * From the call published at https://elo27.eliterature.org/ (read 2026-11-10): the theme, the
 * conference dates (August 3 is the Lit(e)Lat network encounter, August 4–6 the conference),
 * the submission deadline (February 14, 2027, 23:59 anywhere on Earth, which is UTC-12), the
 * contact address, the website and the coordinates.
 *
 * Also from the call: the formats (seven are submitted here; curatorial pitches go by email),
 * and the languages submissions may be written in. See the note above submissionTypes for what
 * the call leaves open.
 *
 * Not from the call, and still stand-ins: the day submissions open, the notification and
 * final-materials dates, and the agreements.
 *
 * The invitation, the line about Latin America, the sentence that introduces the formats and
 * the ways to contribute are the wording of the design preview
 * (docs/design/visitor-preview/copy.js), in English and Spanish. It was checked against the
 * conference site's source on 2026-11-16; the invitation is new copy based on the call's theme
 * statement, not a quotation. Each group holds the formats its line names.
 *
 * The Spanish theme is the call's own wording. The other Spanish text and all the Portuguese
 * are machine-drafted and need review by native speakers.
 */
export const elo2027: ConferenceConfigInput = {
  slug: "elo2027",
  // The short address: the site's address followed by "elo27" leads to the conference's page.
  aliases: ["elo27"],
  year: 2027,
  placeholder: true,
  title: { en: "ELO 2027", es: "ELO 2027", pt: "ELO 2027" },
  theme: {
    en: "Ecologies of Attention",
    es: "Ecologías de la atención",
    pt: "Ecologias da atenção",
  },
  distinction: {
    en: "ELO’s first conference in Latin America",
    es: "Primer congreso de ELO en América Latina",
    pt: "Primeiro congresso da ELO na América Latina",
  },
  invitation: {
    en: "We invite work that engages attention as a political, ecological and poetic condition, and the practices through which electronic literature trains, reshapes and resists the overload that keeps it fragmented.",
    es: "Invitamos propuestas que aborden la atención como condición política, ecológica y poética, y las prácticas con las que la literatura electrónica la entrena, la transforma y resiste la sobrecarga que la mantiene fragmentada.",
    pt: "Convidamos propostas que abordem a atenção como condição política, ecológica e poética, e as práticas com que a literatura eletrónica a treina, a transforma e resiste à sobrecarga que a mantém fragmentada.",
  },
  formatsIntro: {
    en: "The theme is a frame for reflection, not a boundary. These are the formats it can take.",
    es: "El tema es un marco para la reflexión, no un límite. Estos son los formatos que puede tomar.",
    pt: "O tema é um quadro para a reflexão, não um limite. Estes são os formatos que pode assumir.",
  },
  host: "Universidad del Norte",
  location: {
    en: "Barranquilla, Colombia",
    es: "Barranquilla, Colombia",
    pt: "Barranquilla, Colômbia",
  },
  modality: "hybrid",
  timezone: "America/Bogota",
  defaultLanguage: "en",
  // Submissions are welcome in English or Spanish. The interface is also in Portuguese.
  languages: ["en", "es"],
  contactEmail: "elo27@uninorte.edu.co",
  website: "https://elo27.eliterature.org/",
  coordinates: { lat: 10.96, lon: -74.8 },
  dates: { start: "2027-08-03", end: "2027-08-06" },
  deadlines: {
    submissionsOpen: "2027-01-11T00:00:00-05:00",
    // February 14, 2027, 23:59 anywhere on Earth (UTC-12).
    submissionsClose: "2027-02-14T23:59:00-12:00",
    notification: "2027-04-30T23:59:00-05:00",
    finalMaterials: "2027-05-31T23:59:00-05:00",
  },
  rules: {
    presenterCap: { max: 2, countedRoles: ["lead", "presenter"] },
    bio: { requested: true, maxWords: 300 },
  },
  // PLACEHOLDERS: replace with ELO's actual policy texts before the call opens.
  agreements: [
    {
      key: "privacy",
      version: "draft-1",
      title: {
        en: "Privacy notice: how ELO uses your personal data",
        es: "Aviso de privacidad: cómo usa la ELO tus datos personales",
        pt: "Aviso de privacidade: como a ELO usa os seus dados pessoais",
      },
      text: {
        en: "ELO stores your name, email, affiliation and submissions to run the conference review and program, and publishes accepted work in the open-access archive. Placeholder text pending ELO's privacy notice.",
        es: "La ELO guarda tu nombre, correo, institución y envíos para gestionar la revisión y el programa del congreso, y publica los trabajos aceptados en el archivo de acceso abierto. Texto provisional hasta contar con el aviso de privacidad de la ELO.",
        pt: "A ELO guarda o seu nome, email, instituição e submissões para gerir a revisão e o programa do congresso, e publica os trabalhos aceites no arquivo de acesso aberto. Texto provisório até existir o aviso de privacidade da ELO.",
      },
    },
    {
      key: "code_of_conduct",
      version: "draft-1",
      title: {
        en: "ELO Code of Conduct",
        es: "Código de conducta de la ELO",
        pt: "Código de conduta da ELO",
      },
      url: "https://eliterature.org/",
    },
    {
      key: "recordings",
      version: "draft-1",
      title: {
        en: "Recordings policy: sessions are recorded and published open access",
        es: "Política de grabaciones: las sesiones se graban y se publican en acceso abierto",
        pt: "Política de gravações: as sessões são gravadas e publicadas em acesso aberto",
      },
      text: {
        en: "Sessions are recorded and published open access after the conference. Placeholder text pending ELO's recordings policy.",
        es: "Las sesiones se graban y se publican en acceso abierto después del congreso. Texto provisional hasta contar con la política de grabaciones de la ELO.",
        pt: "As sessões são gravadas e publicadas em acesso aberto depois do congresso. Texto provisório até existir a política de gravações da ELO.",
      },
    },
  ],
  tracks: [],
  topics: [],
  reviewPools: [
    {
      key: "scientific",
      name: { en: "Scientific committee", es: "Comité científico", pt: "Comissão científica" },
      blindMode: "double",
      reviewsPerSubmission: 3,
      criteria: [
        {
          key: "fit",
          label: {
            en: "Fit with the theme and the ELO community",
            es: "Pertinencia con el tema y la comunidad ELO",
            pt: "Adequação ao tema e à comunidade ELO",
          },
        },
        {
          key: "contribution",
          label: {
            en: "Contribution to the field",
            es: "Contribución al campo",
            pt: "Contribuição para o campo",
          },
        },
        { key: "clarity", label: { en: "Clarity", es: "Claridad", pt: "Clareza" } },
        {
          key: "feasibility",
          label: {
            en: "Feasibility for the format",
            es: "Viabilidad para el formato",
            pt: "Viabilidade para o formato",
          },
        },
      ],
    },
    {
      key: "artistic",
      name: { en: "Artistic committee", es: "Comité artístico", pt: "Comissão artística" },
      blindMode: "single",
      reviewsPerSubmission: 2,
      criteria: [
        {
          key: "merit",
          label: { en: "Artistic merit", es: "Mérito artístico", pt: "Mérito artístico" },
        },
        {
          key: "fit",
          label: {
            en: "Fit with the theme and the ELO community",
            es: "Pertinencia con el tema y la comunidad ELO",
            pt: "Adequação ao tema e à comunidade ELO",
          },
        },
        {
          key: "feasibility",
          label: {
            en: "Feasibility in the conference modality",
            es: "Viabilidad en la modalidad del congreso",
            pt: "Viabilidade na modalidade do congresso",
          },
        },
      ],
    },
  ],
  /*
   * The call's formats (https://elo27.eliterature.org/, read 2026-11-10). Names and limits are
   * the call's. Where the call says nothing, the defaults agreed on 2026-11-08 stand, and each
   * is a question for the organisers:
   * - Minimum lengths: none given, so the formats have no minWords: an abstract only has to be
   *   there.
   * - Review: the call's "academic" formats go to the scientific pool (anonymized, three
   *   reviews), its "artistic" ones to the artistic pool (names visible, two reviews).
   * - Team sizes, and panels not counting toward the cap of two. A panel may have up to 24
   *   people, so that co-authors of its papers are never refused.
   * - Bios: the call asks for 250 words (200-300 for the exhibition). ELOchair has one limit for
   *   the whole conference (rules.bio above) until bios can differ by format.
   * - Panels: the call asks for an abstract per paper. Until submissions can hold those as
   *   separate items, they go in one field.
   * - Roles: each format names the people on a proposal in its own words (spec 05, §1.1). The
   *   names are the owner's of 2026-12-02, not the call's. In Spanish and Portuguese a word
   *   that serves everyone is used where there is one ("artista", "panelista", "ponente"),
   *   both forms otherwise ("autor o autora"), and the panel's first role is named as a task.
   *   A panel has no lead: its first role is whoever organizes or moderates it.
   */
  submissionTypes: [
    {
      key: "talk",
      name: { en: "Paper", es: "Ponencia", pt: "Comunicação" },
      description: {
        en: "A 15-minute paper. Experimental and research-creation forms of writing are encouraged. There will be an opportunity to submit full papers for the published proceedings.",
        es: "Una ponencia de 15 minutos. Se alientan formas de escritura experimentales y de investigación-creación. Habrá oportunidad de enviar textos completos para las memorias publicadas.",
        pt: "Uma comunicação de 15 minutos. Incentivam-se formas de escrita experimentais e de investigação-criação. Haverá oportunidade de enviar textos completos para as atas publicadas.",
      },
      reviewPool: "scientific",
      abstract: {
        label: {
          en: "Abstract (anonymized)",
          es: "Resumen (anonimizado)",
          pt: "Resumo (anonimizado)",
        },
        maxWords: 300,
      },
      durationMinutes: 15,
      team: { min: 1, max: 4 },
      roles: paperRoles,
    },
    {
      key: "lightning",
      name: { en: "Lightning talk", es: "Charla relámpago", pt: "Comunicação relâmpago" },
      description: {
        en: "A 5-minute talk.",
        es: "Una charla de 5 minutos.",
        pt: "Uma comunicação de 5 minutos.",
      },
      reviewPool: "scientific",
      abstract: {
        label: {
          en: "Abstract (anonymized)",
          es: "Resumen (anonimizado)",
          pt: "Resumo (anonimizado)",
        },
        maxWords: 150,
      },
      durationMinutes: 5,
      team: { min: 1, max: 4 },
      roles: paperRoles,
    },
    {
      key: "panel",
      name: { en: "Panel", es: "Panel", pt: "Painel" },
      description: {
        en: "Three to four 15-minute papers, or five to six 5-minute lightning talks, proposed together, with a short rationale for the panel as a whole.",
        es: "De tres a cuatro ponencias de 15 minutos, o de cinco a seis charlas relámpago de 5 minutos, propuestas en conjunto, con una justificación breve del panel.",
        pt: "De três a quatro comunicações de 15 minutos, ou de cinco a seis comunicações relâmpago de 5 minutos, propostas em conjunto, com uma justificação breve do painel.",
      },
      reviewPool: "scientific",
      abstract: {
        label: {
          en: "Rationale for the panel (anonymized)",
          es: "Justificación del panel (anonimizada)",
          pt: "Justificação do painel (anonimizada)",
        },
        maxWords: 150,
      },
      // At least three papers, so three people. At most six talks, each with up to four authors
      // (the most a paper or a lightning talk may have): 24. The call gives no figure.
      team: { min: 3, max: 24 },
      roles: [
        {
          key: "moderator",
          label: {
            en: "Organizer or moderator",
            es: "Organización o moderación",
            pt: "Organização ou moderação",
          },
        },
        { key: "panelist", label: { en: "Panelist", es: "Panelista", pt: "Painelista" } },
      ],
      countsTowardPresenterCap: false,
      fields: [
        {
          key: "paper_abstracts",
          label: {
            en: "Abstract of each paper or talk (anonymized)",
            es: "Resumen de cada ponencia o charla (anonimizado)",
            pt: "Resumo de cada comunicação (anonimizado)",
          },
          help: {
            en: "One after another, each with its title: up to 150 words each.",
            es: "Uno tras otro, cada uno con su título: hasta 150 palabras cada uno.",
            pt: "Um a seguir ao outro, cada um com o seu título: até 150 palavras cada.",
          },
          kind: "longtext",
          required: true,
          // Six abstracts of 150 words, and room for their titles.
          maxWords: 1000,
        },
      ],
    },
    {
      key: "artist_talk",
      name: { en: "Artist talk", es: "Charla de artista", pt: "Conversa de artista" },
      description: {
        en: "A 15-minute slot for e-lit practitioners to discuss their own works, as distinct from performing or reading them. If you mainly wish to read or perform, choose a reading or performance instead.",
        es: "Un espacio de 15 minutos para que creadoras y creadores de e-lit discutan sus propias obras (distinto de una lectura o performance de la obra). Si deseas principalmente leer o realizar una performance, elige esa opción.",
        pt: "Um espaço de 15 minutos para que criadoras e criadores de e-lit discutam as suas próprias obras (diferente de uma leitura ou performance da obra). Se pretende sobretudo ler ou apresentar uma performance, escolha essa opção.",
      },
      reviewPool: "scientific",
      abstract: {
        label: {
          en: "Abstract (anonymized)",
          es: "Resumen (anonimizado)",
          pt: "Resumo (anonimizado)",
        },
        maxWords: 300,
      },
      durationMinutes: 15,
      team: { min: 1, max: 4 },
      roles: [
        { key: "lead", label: { en: "Artist", es: "Artista", pt: "Artista" } },
        {
          key: "presenter",
          label: {
            en: "Co-presenter",
            es: "Copresentador o copresentadora",
            pt: "Coapresentador ou coapresentadora",
          },
        },
      ],
    },
    {
      key: "workshop",
      name: { en: "Workshop", es: "Taller", pt: "Oficina" },
      description: {
        en: "A 1-hour workshop of hands-on interaction, discussion and instruction on a topic relevant to e-lit.",
        es: "Un taller de 1 hora de trabajo práctico, discusión e instrucción sobre un tema relevante para la e-lit.",
        pt: "Uma oficina de 1 hora de trabalho prático, discussão e instrução sobre um tema relevante para a e-lit.",
      },
      reviewPool: "scientific",
      abstract: {
        label: {
          en: "Description of the workshop and its goals (anonymized)",
          es: "Descripción del taller y sus objetivos (anonimizada)",
          pt: "Descrição da oficina e dos seus objetivos (anonimizada)",
        },
        maxWords: 300,
      },
      durationMinutes: 60,
      team: { min: 1, max: 6 },
      roles: [
        {
          key: "lead",
          label: {
            en: "Lead facilitator",
            es: "Facilitador o facilitadora principal",
            pt: "Facilitador ou facilitadora principal",
          },
        },
        {
          key: "presenter",
          label: {
            en: "Co-facilitator",
            es: "Cofacilitador o cofacilitadora",
            pt: "Cofacilitador ou cofacilitadora",
          },
        },
      ],
      fields: [
        {
          key: "participants",
          label: {
            en: "Expected number of participants (between 15 and 30)",
            es: "Número previsto de participantes (entre 15 y 30)",
            pt: "Número previsto de participantes (entre 15 e 30)",
          },
          kind: "number",
          required: true,
          min: 15,
          max: 30,
          integer: true,
        },
        {
          key: "needs",
          label: {
            en: "Tools and room conditions you will need",
            es: "Herramientas y condiciones de sala necesarias",
            pt: "Ferramentas e condições de sala necessárias",
          },
          kind: "longtext",
          required: true,
          maxWords: 200,
        },
      ],
    },
    {
      key: "performance",
      name: {
        en: "Reading or performance",
        es: "Lectura o performance",
        pt: "Leitura ou performance",
      },
      description: {
        en: "A reading or a performance. A link to the work, or a detailed outline or images, is strongly encouraged.",
        es: "Una lectura o performance. Recomendamos incluir un enlace a la obra o un esquema o imágenes detalladas.",
        pt: "Uma leitura ou performance. Recomendamos incluir uma ligação para a obra ou um esquema ou imagens detalhadas.",
      },
      reviewPool: "artistic",
      abstract: {
        label: { en: "Abstract", es: "Resumen", pt: "Resumo" },
        maxWords: 300,
      },
      team: { min: 1, max: 6 },
      roles: [
        {
          key: "lead",
          label: { en: "Lead artist", es: "Artista principal", pt: "Artista principal" },
        },
        { key: "presenter", label: { en: "Performer", es: "Intérprete", pt: "Intérprete" } },
        {
          key: "coauthor",
          label: {
            en: "Collaborator",
            es: "Colaborador o colaboradora",
            pt: "Colaborador ou colaboradora",
          },
        },
      ],
      fields: [
        {
          key: "tech_requirements",
          label: {
            en: "Technical requirements, if any",
            es: "Requerimientos técnicos, si los hay",
            pt: "Requisitos técnicos, se os houver",
          },
          kind: "longtext",
          maxWords: 200,
        },
        {
          key: "work_url",
          label: {
            en: "Link to the work, or to a detailed outline or images (optional)",
            es: "Enlace a la obra, o a un esquema o imágenes detalladas (opcional)",
            pt: "Ligação para a obra, ou para um esquema ou imagens detalhadas (opcional)",
          },
          kind: "url",
          identifying: true,
          public: true,
        },
        // What the work is, in the archive's own terms (spec 08): every one optional.
        ...workMetadataFields(),
      ],
      // What each person did in making it, offered first; the whole MARC list is searched.
      entityRoles: [...ENTITY_ROLES],
    },
    {
      key: "exhibition",
      name: {
        en: "Work for the exhibition",
        es: "Obra para la exposición",
        pt: "Obra para a exposição",
      },
      description: {
        en: "An artwork for the ELO 2027 festival exhibition, which is designed as a continuous space: works remain available for the whole conference. Consider how the work operates over sustained time and across multiple encounters.",
        es: "Una obra para la exposición del festival ELO 2027, que se concibe como un espacio continuo: las obras estarán disponibles durante toda la conferencia. Considera cómo opera la obra en el tiempo sostenido y a lo largo de múltiples encuentros.",
        pt: "Uma obra para a exposição do festival ELO 2027, concebida como um espaço contínuo: as obras ficam disponíveis durante toda a conferência. Considere como a obra funciona ao longo de um tempo prolongado e de múltiplos encontros.",
      },
      reviewPool: "artistic",
      abstract: {
        label: { en: "Abstract", es: "Resumen", pt: "Resumo" },
        maxWords: 300,
      },
      team: { min: 1, max: 8 },
      roles: [
        {
          key: "lead",
          label: { en: "Lead artist", es: "Artista principal", pt: "Artista principal" },
        },
        { key: "coauthor", label: { en: "Artist", es: "Artista", pt: "Artista" } },
      ],
      /*
       * The exhibition's form (spec 05, §1.6), from the owner's notes of 2026-12-01. What is not
       * his is a default, and his to change (spec 05, questions 6 to 9): which answers are
       * required, the word limits, the numbers of pictures, and who reads the last answer.
       *
       * - Technical requirements are four short answers of up to 100 words each. The first two
       *   (the space, the equipment) are required: no work can be placed without them, and
       *   "none" is an answer. The other two are optional.
       * - `identifying` says what is true of each answer, whatever the committee's mode. The
       *   artistic committee reads with names shown (blindMode "single"), so today it changes
       *   nothing. The four technical answers are about a room and its equipment, not about a
       *   person, and reviewers judge feasibility by them: not identifying, as the workshop's
       *   and the performance's are. The two files fields say nothing and so are identifying,
       *   the rule for pictures (§1.5): a picture of a work or of a room can show who made it,
       *   and nobody can search a picture for names. The last answer is identifying because
       *   the question is about the person: an honest answer says who they are.
       * - The pictures: JPEG, PNG or WebP, named one by one, so that a kind the app learns
       *   later (a PDF) is not taken here before someone decides it should be.
       */
      fields: [
        {
          key: "work_url",
          label: {
            en: "Link to the work or to documentation of it (optional)",
            es: "Enlace a la obra o a su documentación (opcional)",
            pt: "Ligação para a obra ou para a sua documentação (opcional)",
          },
          kind: "url",
          identifying: true,
          public: true,
        },
        {
          key: "tech_space",
          label: {
            en: "The space the work needs",
            es: "El espacio que necesita la obra",
            pt: "O espaço de que a obra precisa",
          },
          help: {
            en: "Say how much room the work takes and what the room has to be like: floor or wall, light, sound, power, internet. “None” is a fine answer.",
            es: "Indica cuánto espacio ocupa la obra y cómo tiene que ser la sala: suelo o pared, luz, sonido, electricidad, internet. “Nada” es una respuesta válida.",
            pt: "Indique quanto espaço a obra ocupa e como tem de ser a sala: chão ou parede, luz, som, eletricidade, internet. “Nada” é uma resposta válida.",
          },
          kind: "longtext",
          required: true,
          maxWords: 100,
        },
        {
          key: "tech_equipment",
          label: {
            en: "The computers and equipment the work runs on",
            es: "Los computadores y equipos con los que funciona la obra",
            pt: "Os computadores e equipamentos com que a obra funciona",
          },
          help: {
            en: "List the computers, screens, headphones, projectors and other equipment the work runs on, and any software or internet connection it needs. “None” is a fine answer.",
            es: "Enumera los computadores, pantallas, audífonos, proyectores y demás equipos con los que funciona la obra, y el software o la conexión a internet que necesite. “Nada” es una respuesta válida.",
            pt: "Indique os computadores, ecrãs, auscultadores, projetores e outros equipamentos com que a obra funciona, e o software ou a ligação à internet de que precise. “Nada” é uma resposta válida.",
          },
          kind: "longtext",
          required: true,
          maxWords: 100,
        },
        {
          key: "tech_artist_brings",
          label: {
            en: "What you will bring (optional)",
            es: "Lo que vas a traer (opcional)",
            pt: "O que vai trazer (opcional)",
          },
          help: {
            en: "Say which of that equipment you will bring with you. “None” is a fine answer.",
            es: "Indica cuáles de esos equipos vas a traer. “Nada” es una respuesta válida.",
            pt: "Indique quais desses equipamentos vai trazer consigo. “Nada” é uma resposta válida.",
          },
          kind: "longtext",
          maxWords: 100,
        },
        {
          key: "tech_conference_provides",
          label: {
            en: "What you need the conference to provide (optional)",
            es: "Lo que necesitas que proporcione el congreso (opcional)",
            pt: "O que precisa que o congresso disponibilize (opcional)",
          },
          help: {
            en: "Say what you need the conference to have ready for the work: equipment, furniture, power, internet, help with setting it up. “None” is a fine answer.",
            es: "Indica qué necesitas que el congreso tenga listo para la obra: equipos, mobiliario, electricidad, internet, ayuda con el montaje. “Nada” es una respuesta válida.",
            pt: "Indique o que precisa que o congresso tenha pronto para a obra: equipamentos, mobiliário, eletricidade, internet, ajuda na montagem. “Nada” é uma resposta válida.",
          },
          kind: "longtext",
          maxWords: 100,
        },
        {
          key: "space_diagram",
          label: {
            en: "A diagram of the space (optional)",
            es: "Un diagrama del espacio (opcional)",
            pt: "Um diagrama do espaço (opcional)",
          },
          help: {
            en: "One picture that shows how the work is laid out in the room. A phone photo of a sketch on paper is fine.",
            es: "Una imagen que muestre cómo se dispone la obra en la sala. Sirve una foto de un boceto en papel, tomada con el teléfono.",
            pt: "Uma imagem que mostre como a obra se dispõe na sala. Serve uma fotografia de um esboço em papel, tirada com o telemóvel.",
          },
          kind: "files",
          accept: ["jpeg", "png", "webp"],
          maxFiles: 1,
          maxMegabytes: 10,
        },
        {
          key: "work_images",
          label: {
            en: "Images of the work (optional)",
            es: "Imágenes de la obra (opcional)",
            pt: "Imagens da obra (opcional)",
          },
          help: {
            en: "Pictures of the work itself, of its screens, or of an earlier showing of it.",
            es: "Imágenes de la obra misma, de sus pantallas o de una exposición anterior.",
            pt: "Imagens da própria obra, dos seus ecrãs ou de uma exposição anterior.",
          },
          kind: "files",
          accept: ["jpeg", "png", "webp"],
          maxFiles: 5,
          maxMegabytes: 10,
        },
        {
          key: "exhibition_meaning",
          label: {
            en: "What does this exhibition mean to you, and how could it help you? (optional)",
            es: "¿Qué significa para ti esta exposición y cómo podría ayudarte? (opcional)",
            pt: "O que significa esta exposição para si, e de que forma lhe poderia ser útil? (opcional)",
          },
          help: {
            en: "In your own words. The reviewers of the artistic committee and the chairs read your answer.",
            es: "Con tus propias palabras. Leen tu respuesta quienes revisan la propuesta en el comité artístico y quienes presiden el congreso.",
            pt: "Nas suas próprias palavras. A sua resposta é lida por quem revê a proposta na comissão artística e por quem preside ao congresso.",
          },
          kind: "longtext",
          identifying: true,
          maxWords: 200,
        },
        // What the work is, in the archive's own terms (spec 08): every one optional.
        ...workMetadataFields(),
      ],
      // What each person did in making it, offered first; the whole MARC list is searched.
      entityRoles: [...ENTITY_ROLES],
    },
  ],
  // In the call, but not submitted through ELOchair.
  otherFormats: [
    {
      key: "curatorial_pitch",
      name: { en: "Curatorial pitch", es: "Propuesta curatorial", pt: "Proposta curatorial" },
      description: {
        en: "A vision for curating a set of existing e-lit works, or for soliciting new works, around Ecologies of Attention. Capacity to support invited curators is limited. Pitches are made by email, not here: the contact address will be announced on the conference site.",
        es: "Una visión para curar un conjunto de obras de e-lit existentes, o convocar obras nuevas, en torno a Ecologías de la atención. La capacidad para apoyar curadurías invitadas es limitada. Las propuestas se envían por correo, no aquí: la dirección de contacto se anunciará en el sitio de la conferencia.",
        pt: "Uma visão para a curadoria de um conjunto de obras de e-lit existentes, ou para convocar obras novas, em torno de Ecologias da atenção. A capacidade para apoiar curadorias convidadas é limitada. As propostas enviam-se por email, não aqui: o endereço de contacto será anunciado no site da conferência.",
      },
    },
  ],
  // The ways to contribute, as the invitation groups them. Curatorial pitches are in none:
  // the invitation's lines do not name them, and they are not submitted here.
  contributionGroups: [
    {
      key: "ideas",
      name: { en: "Talks & ideas", es: "Charlas e ideas", pt: "Comunicações e ideias" },
      summary: {
        en: "Papers, lightning talks, panels and artist talks.",
        es: "Ponencias, charlas relámpago, paneles y charlas de artista.",
        pt: "Comunicações, comunicações relâmpago, painéis e conversas de artista.",
      },
      formats: ["talk", "lightning", "panel", "artist_talk"],
    },
    {
      key: "art",
      name: { en: "Art & performance", es: "Arte y performance", pt: "Arte e performance" },
      summary: {
        en: "Readings, performances and exhibition works.",
        es: "Lecturas, performances y obras para la exposición.",
        pt: "Leituras, performances e obras para a exposição.",
      },
      formats: ["performance", "exhibition"],
    },
    {
      key: "workshops",
      name: { en: "Workshops", es: "Talleres", pt: "Oficinas" },
      summary: {
        en: "Hands-on sessions for interaction and discussion.",
        es: "Sesiones prácticas de interacción y diálogo.",
        pt: "Sessões práticas de interação e diálogo.",
      },
      formats: ["workshop"],
    },
  ],
};
