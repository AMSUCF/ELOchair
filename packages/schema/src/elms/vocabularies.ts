/*
 * The vocabularies of ELMS, the Extended eLectronic Metadata Schema of The NEXT (ELO's
 * archive), as data: what a question about a work offers (spec 08).
 *
 * Read 2026-12-04, from three places, and each term says which (`source`):
 * - `elms`: the vocabulary ELMS publishes for the field, with a definition for each term
 *   (https://the-next.org/elms; for the nine accessibility groups of ELMS 3.0,
 *   https://the-next.org/prototype-controlled-vocabularies). `definition` is ELMS's own text,
 *   to the letter, its slips included.
 * - `next`: the term is in the list The NEXT's own search offers for the field
 *   (https://the-next.org/search), or was seen on its records; ELMS publishes no definition.
 * - `seed`: a suggestion of ours, where neither says anything. Never a term of the archive.
 *
 * `term` is the term as it is exported. The two published places write some terms
 * differently: the vocabulary page in lower case ("2d"), the search as the records show them
 * ("2D"). Where the search lists a term, `term` is the search's spelling and `published` the
 * vocabulary page's; which of the two the archive imports is for its curator to say (spec
 * 08, §6).
 *
 * CLOSED vocabularies are lists to choose from, and only from. OPEN ones are suggestions:
 * an artist types any term (spec 08, §1.3).
 *
 * Data, not code. To bring it up to date, change the lists and this date; a term that a
 * stored answer may hold is kept, or the answers are changed with it.
 */
export const ELMS_READ = "2026-12-04";

export type ElmsSource = "elms" | "next" | "seed";
export type ElmsTerm = {
  term: string;
  source: ElmsSource;
  /** The term as ELMS's vocabulary page writes it, where the search writes it otherwise. */
  published?: string;
  definition?: string;
};
export type ElmsVocabulary = { elms: string; terms: readonly ElmsTerm[] };

export const ELMS_CLOSED = {
  digitalQualities: {
    elms: "Digital Quality(ies)",
    terms: [
      {
        term: "2D",
        source: "elms",
        published: "2d",
        definition:
          "The work's critical use of 2d space is a core component of its message; should not be used simply to identify works that exist in 2d space",
      },
      {
        term: "3D",
        source: "elms",
        published: "3d",
        definition:
          "The work's critical use of 3d space is a core component of its message; should not be used simply to identify works that exist in 3d space",
      },
      {
        term: "Algorithmic",
        source: "elms",
        published: "algorithmic",
        definition:
          "An algorithm plays a large part in the creation and/or selective display of the work's content",
      },
      {
        term: "Animated",
        source: "elms",
        published: "animated",
        definition: "The work includes significant 2d or 3d animation",
      },
      {
        term: "Application",
        source: "elms",
        published: "application",
        definition: "A standalone executable program meant to be experienced on a digital device",
      },
      {
        term: "Artificial Intelligence (AI)",
        source: "elms",
        published: "artificial intelligence",
        definition:
          "Artificial intelligence plays a large part in the creation and/or selective display of the work's content; typically, the work goes beyond the use of standard algorithmic computation to include some form of machine learning",
      },
      {
        term: "ASCII",
        source: "elms",
        published: "ascii",
        definition:
          "Features prominent visual elements created from text, using the set of ASCII (American Standard Code for Information Interchange) characters",
      },
      {
        term: "Augmented Reality (AR)",
        source: "elms",
        published: "augmented reality (AR)",
        definition:
          "Makes use of techniques that overlay digital information onto the physical world in some way, usually via a mobile device or wearable",
      },
      {
        term: "Avatar",
        source: "elms",
        published: "avatar",
        definition:
          "Engages critically with digital avatars and avatar usage in digital environments, such as virtual worlds and video games",
      },
      {
        term: "Blog",
        source: "elms",
        published: "blog",
        definition:
          "Short for 'web log'; the work makes use of a blogging platform to craft and deliver content",
      },
      {
        term: "Codework",
        source: "elms",
        published: "code work",
        definition:
          "A type of creative writing which 'in some way references or incorporates formal computer languages (e.g. C++) within the text'",
      },
      {
        term: "Collaborative",
        source: "elms",
        published: "collaborative",
        definition:
          "The work invites and/or facilitates collaboration between several people and/or parties that results in some or all of its content",
      },
      {
        term: "Combinatory",
        source: "elms",
        published: "combinatory",
        definition:
          "The work uses a program that 'accesses and presents data...and then through algorithmic processes, modifies or substitutes the data' - Scott Rettberg",
      },
      {
        term: "Data",
        source: "elms",
        published: "data",
        definition:
          "The work's content constitutes or is based on data structures and/or data processing in a significant way",
      },
      {
        term: "Database",
        source: "elms",
        published: "database",
        definition: "The work makes use of a database in its production and/or display of content",
      },
      {
        term: "Ephemeral",
        source: "elms",
        published: "ephemeral",
        definition:
          "The work makes use of programs or platforms that intend certain content to be ephemeral, such as timed, self-deleting content",
      },
      {
        term: "Email",
        source: "elms",
        published: "email",
        definition: "The work makes use of electronic mail in a significant way",
      },
      {
        term: "Generative",
        source: "elms",
        published: "generative",
        definition:
          "The work's main content was generated in whole or in part by an autonomous system",
      },
      {
        term: "Glitch",
        source: "elms",
        published: "glitch",
        definition:
          "The work's content makes use of intentional glitching of intended computer processes, programs, and formats",
      },
      {
        term: "Hypermedia",
        source: "elms",
        published: "hypermedia",
        definition:
          "The work makes extensive use of hyperlinks to form connections between various media objects",
      },
      {
        term: "Hypertext",
        source: "elms",
        published: "hypertext",
        definition:
          "The work makes extensive use of hyperlinks to connect discrete sections of text (lexia)",
      },
      {
        term: "Illustrated",
        source: "elms",
        published: "illustrated",
        definition:
          "The work combines image and language in a way that evokes the practice of illustrated text",
      },
      {
        term: "Immersive",
        source: "elms",
        published: "immersive",
        definition:
          "The work uses one or more technologies that engages the user on multiple sensory levels to create an effect of immersion",
      },
      {
        term: "Instagram",
        source: "elms",
        published: "instagram",
        definition:
          "The work makes use of the Instagram platform and its specific affordances for content creation and/or distribution",
      },
      {
        term: "Interactive",
        source: "elms",
        published: "interactive",
        definition:
          "Users engage with the work via non-trivial interaction, such as making choices or entering input",
      },
      {
        term: "Internet (pre-Web)",
        source: "elms",
        published: "internet (pre-web)",
        definition: "The work exists within or makes use of pre-web internet structures",
      },
      {
        term: "Kinetic",
        source: "elms",
        published: "kinetic",
        definition:
          "The work 'relies on [a poetics of]spatiotemporal transitions with expressive literary, visual and aural layers' - Álvaro Seiça",
      },
      {
        term: "Liveness",
        source: "elms",
        published: "liveness",
        definition:
          "The work emphasizes its own immediacy and authenticity as delivered over a network",
      },
      {
        term: "Locative",
        source: "elms",
        published: "locative",
        definition:
          "The work involves real physical locations to the extent that elsewhere it cannot be experienced as intended; often involves locomotion",
      },
      {
        term: "Microcontroller",
        source: "elms",
        published: "microcontroller",
        definition:
          "The work makes significant use of a microcontroller such as a Raspberry Pi or Arduino Uno",
      },
      {
        term: "Mobile",
        source: "elms",
        published: "mobile",
        definition:
          "The work makes significant use of a mobile device such as a smartphone or tablet computer",
      },
      {
        term: "Multimedia",
        source: "elms",
        published: "multimedia",
        definition:
          "The work makes significant integrated use of a variety of media, such as text, image, sound, and video",
      },
      {
        term: "Networked",
        source: "elms",
        published: "networked",
        definition:
          "The work makes signicant use of decentralized communication involving multiple interconnected nodes",
      },
      {
        term: "Projection",
        source: "elms",
        published: "projection",
        definition:
          "The work makes significant use of projection hardware and software to display and/or enable interaction with its content",
      },
      {
        term: "Site-Specific",
        source: "elms",
        published: "site-specific",
        definition: "The work is created to be experienced in a specific environment, such as CAVE",
      },
      {
        term: "Slideshow",
        source: "elms",
        published: "slideshow",
        definition:
          "The work makes significant use of slideshow software such as Keynote or PowerPoint",
      },
      {
        term: "Social Media",
        source: "elms",
        published: "social media",
        definition:
          "The work makes significant use of social media platforms such as Facebook, Instagram, and TikTok",
      },
      {
        term: "Spreadsheet",
        source: "elms",
        published: "spreadsheet",
        definition: "The work makes significant use of spreadsheet programs such as Excel",
      },
      {
        term: "Tracking",
        source: "elms",
        published: "tracking",
        definition:
          "The work makes signfiicant use of hardware and software that tracks the user's biometrics, such as facial characteristics, fingerprint, or heart rate",
      },
      {
        term: "Virtual Reality (VR)",
        source: "elms",
        published: "virtual reality",
        definition: "The work makes significant use of virtual reality (VR) hardware and software",
      },
      {
        term: "Virtual World",
        source: "elms",
        published: "virtual world",
        definition: "The work exists within a virtual world such as Second Life or Minecraft",
      },
      {
        term: "Visualization",
        source: "elms",
        published: "visualization",
        definition:
          "The work makes significant use of hardware and/or software to visualize nonvisual content",
      },
      {
        term: "Web",
        source: "elms",
        published: "web",
        definition: "The work is made specifically for experience on the world wide web",
      },
      { term: "Alternate Reality", source: "next" },
      { term: "Biometric", source: "next" },
      { term: "Executable", source: "next" },
      { term: "Podcast", source: "next" },
      { term: "Speech Recognition", source: "next" },
      { term: "Transmedia Netprov", source: "next" },
    ],
  },
  genres: {
    elms: "Genre(s)",
    terms: [
      {
        term: "Artist's Book",
        source: "elms",
        published: "artist's book",
        definition:
          "A work of art that utilizes the form of a book, often with critical reflection on that form",
      },
      {
        term: "Audiovisual",
        source: "elms",
        published: "audiovisual",
        definition: "The work makes use of aural and visual modes working in concert",
      },
      {
        term: "Blog",
        source: "elms",
        published: "blog",
        definition: "Short for 'web log', a genre of writing for the world wide web",
      },
      {
        term: "Cinema",
        source: "elms",
        published: "cinema",
        definition: "The work makes use of traditional and contemporary cinema techniques",
      },
      {
        term: "Code Poetry",
        source: "elms",
        published: "code poetry",
        definition:
          "A type of poetry that intermixes classical poetics and the syntax/structure of computer code",
      },
      {
        term: "Collection",
        source: "elms",
        published: "collection",
        definition: "A collection of works",
      },
      {
        term: "Commentary",
        source: "elms",
        published: "commentary",
        definition:
          "The work's content in large part concerns impressions or critique of another work of art",
      },
      {
        term: "Documentary",
        source: "elms",
        published: "documentary",
        definition:
          "A work, usually video, that attempts to 'document reality, primarily for the purposes of instruction, education or maintaining a historical record' - OED",
      },
      {
        term: "Drama",
        source: "elms",
        published: "drama",
        definition: "A play, traditionally for theatre, movie, or television",
      },
      {
        term: "Environment",
        source: "elms",
        published: "environment",
        definition:
          "A work that constitutes an environment for the user to experience, such as certain CAVE installations or VR experiences",
      },
      {
        term: "Ephemeral Media",
        source: "elms",
        published: "ephemeral media",
        definition:
          "A work that is engineered to be accessible only for a short time, usually a matter of hours or days",
      },
      {
        term: "Essay",
        source: "elms",
        published: "essay",
        definition: "A short piece on a particular topic",
      },
      {
        term: "Fiction",
        source: "elms",
        published: "fiction",
        definition: "A narrative not based on real persons and/or facts",
      },
      {
        term: "Film",
        source: "elms",
        published: "film",
        definition:
          "A long-form fiction or nonfiction work expressed through moving images, usually with sound",
      },
      {
        term: "Game",
        source: "elms",
        published: "game",
        definition:
          "An interactive work for one or more users that includes both win and loss states",
      },
      {
        term: "Image",
        source: "elms",
        published: "image",
        definition: "A static visual representation of something",
      },
      {
        term: "Instagram",
        source: "elms",
        published: "instagram",
        definition:
          "A work that makes deliberate use of Instagram's affordances and cultures of use to create meaning",
      },
      {
        term: "Installation",
        source: "elms",
        published: "installation",
        definition:
          "A work that occupies a space that users encounter physically, often by moving about the space",
      },
      {
        term: "Instrument",
        source: "elms",
        published: "instrument",
        definition:
          "A work that invites users to remix and/or create content themselves using provided resources",
      },
      {
        term: "Interactive Fiction (IF)",
        source: "elms",
        published: "interactive fiction (IF)",
        definition:
          "software simulating environments in which players use text commands to control characters and influence the environment - Wikipedia",
      },
      {
        term: "Interview",
        source: "elms",
        published: "interview",
        definition:
          "A work that records one or more persons' questions and one or more persons' answers",
      },
      {
        term: "Literature",
        source: "elms",
        published: "literature",
        definition: "A work of language art",
      },
      {
        term: "Memoir",
        source: "elms",
        published: "memoir",
        definition: "A personal account of events in the past",
      },
      {
        term: "Microfiction",
        source: "elms",
        published: "microfiction",
        definition:
          "A work that includes one or more pieces of very brief fictional writing; brevity is often considered a meaningful constraint",
      },
      {
        term: "Model",
        source: "elms",
        published: "model",
        definition:
          "A work that includes physical or digital (3D) objects that evoke a sense of materiality",
      },
      { term: "Music", source: "elms", published: "music", definition: "A work of aural art" },
      {
        term: "Narrative",
        source: "elms",
        published: "narrative",
        definition: "A work that features an account of events (a story)",
      },
      {
        term: "net.art",
        source: "elms",
        definition:
          "A work that makes deliberate, often critical use of the web browser and its affordances as a medium",
      },
      {
        term: "Radio",
        source: "elms",
        published: "radio",
        definition:
          "A work of aural art transmitted by radio waves and/or influenced by a tradition of radio production",
      },
      {
        term: "Remix",
        source: "elms",
        published: "remix",
        definition:
          "A work that combines and/or transforms existing media elements in a significant way",
      },
      {
        term: "Satire",
        source: "elms",
        published: "satire",
        definition:
          "A work that makes use of 'humor, irony, exaggeration, or ridicule to expose and criticize people's stupidity or vices, particularly in the context of contemporary politics and other topical issues' - Oxford Languages",
      },
      {
        term: "Scholarship",
        source: "elms",
        published: "scholarship",
        definition:
          "A work that engages a research question or topic using established scholarly methodologies; usually subjected to peer review",
      },
      {
        term: "Serial",
        source: "elms",
        published: "serial",
        definition: "A work distributed over time as parts of a whole",
      },
      {
        term: "Sculpture",
        source: "elms",
        published: "sculpture",
        definition:
          "Fine art concerned with the production of figures in the round or in relief, either by carving, by fashioning some plastic substance - OED",
      },
      {
        term: "Short Story",
        source: "elms",
        published: "short story",
        definition:
          "A short written narrative; may be applied to other media if they meaningfully evoke the literary genre",
      },
      {
        term: "Showcase",
        source: "elms",
        published: "showcase",
        definition: "A nonperiodical collection of works by a variety of authors",
      },
      {
        term: "Sound",
        source: "elms",
        published: "sound",
        definition: "A work that makes use of aural media",
      },
      {
        term: "Soundwalk",
        source: "elms",
        published: "soundwalk",
        definition:
          "A work that documents the aural experience of an environment as traversed by the artist",
      },
      {
        term: "Survey",
        source: "elms",
        published: "survey",
        definition:
          "A work that makes use of a questionnaire or quiz that solicits user input across several questions",
      },
      {
        term: "Text",
        source: "elms",
        published: "text",
        definition: "A work composed of written language",
      },
      {
        term: "Theory",
        source: "elms",
        published: "theory",
        definition: "A scholarly argument for a particular approach to texts and/or other media",
      },
      {
        term: "Tool",
        source: "elms",
        published: "tool",
        definition:
          "A work that provides the means for a user to create an original product or experience",
      },
      {
        term: "Toy",
        source: "elms",
        published: "toy",
        definition: "A playful or game-like work that lacks win and loss states",
      },
      {
        term: "Video",
        source: "elms",
        published: "video",
        definition: "A work that makes use of moving images",
      },
      { term: "Alternate Reality", source: "next" },
      { term: "Executable", source: "next" },
      { term: "Nonfiction", source: "next" },
      { term: "Novel", source: "next" },
      { term: "Performance", source: "next" },
      { term: "Photography", source: "next" },
      { term: "Place-Based", source: "next" },
      { term: "Poetry", source: "next" },
      { term: "Presentation", source: "next" },
      { term: "Review", source: "next" },
      { term: "Transmedia Netprov", source: "next" },
      { term: "Vlog", source: "next" },
    ],
  },
  mediaFormats: {
    elms: "Original Media Format",
    terms: [
      { term: "3.5-inch Floppy Disk", source: "next" },
      { term: "5.25-inch Floppy Disk", source: "next" },
      { term: "Application", source: "next" },
      { term: "Application File(s)", source: "next" },
      { term: "Art Installation", source: "next" },
      { term: "Audio Cassette", source: "next" },
      { term: "Audio File (.mp3)", source: "next" },
      { term: "Audio File (.wav)", source: "next" },
      { term: "CD-ROM", source: "next" },
      { term: "Cartridge", source: "next" },
      { term: "Document File(s)", source: "next" },
      { term: "DVD", source: "next" },
      { term: "Event", source: "next" },
      { term: "File(s)", source: "next" },
      { term: "Image File(s)", source: "next" },
      { term: "LaserDisc", source: "next" },
      { term: "MiniDV", source: "next" },
      { term: "PDF", source: "next" },
      { term: "Performance", source: "next" },
      { term: "Print", source: "next" },
      { term: "Project File(s)", source: "next" },
      { term: "USB Flash Drive", source: "next" },
      { term: "VHS Cassette", source: "next" },
      { term: "Video File (.avi)", source: "next" },
      { term: "Video File (.mov)", source: "next" },
      { term: "Video File (.mp4)", source: "next" },
      { term: "Web", source: "next" },
      { term: "ZIP Disk", source: "next" },
    ],
  },
  contentTiming: {
    elms: "Content Timing",
    terms: [
      {
        term: "fleeting content",
        source: "elms",
        definition: "Some or all of the work's content appears only briefly",
      },
      {
        term: "rapidly moving content",
        source: "elms",
        definition: "Some or all of the work's content moves rapidly around the display",
      },
    ],
  },
  textFormat: {
    elms: "Text Format",
    terms: [
      {
        term: "italics",
        source: "elms",
        definition: "The work makes significant use of italic text",
      },
      {
        term: "light fonts",
        source: "elms",
        definition: "Some or all text appears in light-weight fonts",
      },
      {
        term: "moving text",
        source: "elms",
        definition: "Some or all elements of text make frequent movements around a screen",
      },
      {
        term: "other inaccessible text",
        source: "elms",
        definition:
          "Some or all text may not be available to screen reading software (due to, e.g., browser emulation)",
      },
      {
        term: "rasterized text",
        source: "elms",
        definition:
          "Some or all text is rasterized and may not be available to screen reading software",
      },
      {
        term: "sans-serif fonts",
        source: "elms",
        definition: "The majority of the work appears in sans-serif fonts",
      },
      {
        term: "script fonts",
        source: "elms",
        definition: "The majority of the work appears in fonts that evoke a handwritten style",
      },
      {
        term: "serif fonts",
        source: "elms",
        definition: "The majority of the work appears in serif fonts",
      },
      {
        term: "short reading time",
        source: "elms",
        definition: "Some or all text appears on the screen only briefly",
      },
      {
        term: "small fonts",
        source: "elms",
        definition: "Some or all font sizes are smaller than 12px",
      },
    ],
  },
  colorAndContrast: {
    elms: "Color and Contrast",
    terms: [
      {
        term: "color impacts navigation",
        source: "elms",
        definition:
          "Some or all navigation depends on distinguishing between certain colors; see the Experiencing the Work statement for details",
      },
      {
        term: "color impacts content",
        source: "elms",
        definition:
          "Understanding some or all of the work's content depends on distinguishing between certain colors; see the Experiencing the Work statement for details",
      },
      {
        term: "low contrast (occasional)",
        source: "elms",
        definition: "Some parts of the work have a contrast ratio of 4.5: 1 or lower",
      },
      {
        term: "low contrast (frequent)",
        source: "elms",
        definition: "Much of the work has a contrast ratio of 4.5: 1 or lower",
      },
      {
        term: "low contrast (throughout)",
        source: "elms",
        definition: "All of the work has a contrast ratio of 4.5: 1 or lower",
      },
      {
        term: "visual noise",
        source: "elms",
        definition:
          "The work contains many overlapping and/or colliding visual elements, usually not meant as focal points",
      },
    ],
  },
  visualImpact: {
    elms: "Visual Impact",
    terms: [
      {
        term: "sudden visual transition(s)",
        source: "elms",
        definition:
          "The work moves between light and dark tones and colors quickly and/or without warning",
      },
      {
        term: "flashing lights hazard",
        source: "elms",
        definition: "The work contains elements that flash three or more times per second",
      },
      {
        term: "blinking lights hazard",
        source: "elms",
        definition: "The work contains elements that blink three or more times per second",
      },
    ],
  },
  auditory: {
    elms: "Auditory",
    terms: [
      {
        term: "sudden sounds",
        source: "elms",
        definition: "Sounds begin at a medium to high volume unexpectedly or without warning",
      },
      {
        term: "inconsistent volume",
        source: "elms",
        definition: "The work contains harsh transitions between high- and low-volume sounds",
      },
      {
        term: "high-pitch sounds",
        source: "elms",
        definition: "The work contains sounds exceeding 5,000 Hz",
      },
      {
        term: "low-pitch sounds",
        source: "elms",
        definition: "The work contains sounds below 500 Hz",
      },
    ],
  },
  touch: {
    elms: "Touch",
    terms: [
      {
        term: "capacitive touchscreen",
        source: "elms",
        definition: "The work makes use of a capatitive touchscreen",
      },
      {
        term: "cursor click",
        source: "elms",
        definition: "The work requires input through cursor click",
      },
      {
        term: "cursor movement",
        source: "elms",
        definition: "The work requires input through cursor movement",
      },
      {
        term: "text input",
        source: "elms",
        definition: "The work requires visitors to enter textual information",
      },
      {
        term: "physical buttons (mouse)",
        source: "elms",
        definition: "The work makes use of a mouse",
      },
      {
        term: "physical buttons (other)",
        source: "elms",
        definition:
          "The work makes use of a other physical buttons, including but not limited to triggers and bumpers",
      },
      {
        term: "joystick(s)",
        source: "elms",
        definition:
          "The work makes use of physical or virtual joystick(s) meant for smooth multidirectional input",
      },
      {
        term: "directional input",
        source: "elms",
        definition:
          "Visitors interact with the work in terms of up, down, left, and right; this input is often produced with a directional pad, arrow keys, WASD controls, etc.",
      },
      {
        term: "physical dial(s)",
        source: "elms",
        definition:
          "The work makes use of dial(s) that are turned clockwise, counterclockwise, or both",
      },
      {
        term: "physical switch(es)",
        source: "elms",
        definition: "The work makes use of input like toggle switches, push switches, and the like",
      },
      {
        term: "cursor drag",
        source: "elms",
        definition:
          "The work requires the cursor to move while a button (usually primary mouse input) is held",
      },
      {
        term: "persistent grip",
        source: "elms",
        definition:
          "The work requires visitors to maintain a persistent grip on a controller or other peripheral",
      },
      {
        term: "other",
        source: "elms",
        definition: "Other touch-related input, such as a crank, resistance band, wand, etc.",
      },
    ],
  },
  hapticFeedback: {
    elms: "Haptic Feedback",
    terms: [
      {
        term: "adaptive input",
        source: "elms",
        definition:
          "The work makes use of buttons and triggers that provide variable physical resistance and feedback",
      },
      {
        term: "mobile device (vibration)",
        source: "elms",
        definition:
          "The work makes use of onboard smartphone or tablet that provides physical feedback",
      },
      {
        term: "controller (vibration)",
        source: "elms",
        definition: "The work makes use of a controller that provides physical feedback",
      },
      {
        term: "haptic gloves",
        source: "elms",
        definition:
          "The work makes use of hardware that provides 1:1 physical feedback for the hands to simulate manipulation of objects in 3D space",
      },
      {
        term: "full-body haptics",
        source: "elms",
        definition:
          "The work makes use of hardware that provides physical feedback to several points of the body simultaneously",
      },
    ],
  },
  repetitiveMotion: {
    elms: "Repetitive Motion",
    terms: [
      {
        term: "frequent repetitive key presses",
        source: "elms",
        definition:
          "The work requires or encourages the visitor to use the same keys or buttons multiple times in quick succession",
      },
      {
        term: "frequent repetitive gestures",
        source: "elms",
        definition:
          "The work requires or encourages the visitor to use the same physical non-touch gestures multiple times in quick succession",
      },
      {
        term: "other repetitive motion",
        source: "elms",
        definition:
          "The work requires or encourages other motions from the visitor multiple times in quick succession",
      },
    ],
  },
  movementAndGesture: {
    elms: "Movement and Gesture",
    terms: [
      { term: "eye movement", source: "elms", definition: "The work tracks movement of the eyes" },
      {
        term: "head tracking",
        source: "elms",
        definition: "The work tracks movement of a head-mounted display",
      },
      {
        term: "spatial peripheral manipulation",
        source: "elms",
        definition:
          "Visitors engage with all or part of the work by moving a peripheral (e.g. a controller) through physical space",
      },
      {
        term: "interoception",
        source: "elms",
        definition:
          "Visitors engage with all or part of the work via internal bodily sensation and/or may be affected with internal sensations such as nausea or dizziness",
      },
      {
        term: "proprioception",
        source: "elms",
        definition:
          "Visitors engage with all or part of the work by locating and/or moving their body in virtual space",
      },
      {
        term: "facial recognition",
        source: "elms",
        definition: "The work tracks human facial characteristics and/or movement of the face",
      },
      {
        term: "fine motor control",
        source: "elms",
        definition: "Visitors engage with all or part of the work using small, detailed movements",
      },
    ],
  },
} as const satisfies Record<string, ElmsVocabulary>;

export const ELMS_OPEN = {
  publicationTypes: {
    elms: "Original Publication Type",
    terms: [
      { term: "Journal", source: "next" },
      { term: "Online Journal", source: "next" },
      { term: "Anthology", source: "next" },
      { term: "Showcase", source: "next" },
      { term: "Unpublished", source: "seed" },
      { term: "Self-published", source: "seed" },
      { term: "Exhibition", source: "seed" },
    ],
  },
  software: {
    elms: "Software Dependency(ies)",
    terms: [
      { term: "3DMF plugin", source: "next" },
      { term: "Base Software (add-on)", source: "next" },
      { term: "Browser with Support for Java Applets", source: "next" },
      { term: "CatDV", source: "next" },
      { term: "Cortona plugin", source: "next" },
      { term: "Cosmo Player VRML Plugin", source: "next" },
      { term: "Cleaner", source: "next" },
      { term: "Excel", source: "next" },
      { term: "Flash Player", source: "next" },
      { term: "Flash Plugin", source: "next" },
      { term: "Gnutella", source: "next" },
      { term: "GoLive", source: "next" },
      { term: "Google Maps", source: "next" },
      { term: "Half-Life", source: "next" },
      { term: "Helix DNA Producer", source: "next" },
      { term: "HyperCard", source: "next" },
      { term: "Hypergate", source: "next" },
      { term: "Inform 6", source: "next" },
      { term: "Inform 7", source: "next" },
      { term: "Instagram", source: "next" },
      { term: "Interactive Fiction (IF) Reader", source: "next" },
      { term: "Intermedia", source: "next" },
      { term: "Java", source: "next" },
      { term: "Java Applets", source: "next" },
      { term: "Kanji Talk", source: "next" },
      { term: "LAYAR (mobile app)", source: "next" },
      { term: "MS-DOS", source: "next" },
      { term: "Pages", source: "next" },
      { term: "PowerPoint", source: "next" },
      { term: "Prezi", source: "next" },
      { term: "QR Code Reader", source: "next" },
      { term: "Quickdraw 3d", source: "next" },
      { term: "QuickTime Player", source: "next" },
      { term: "RealPlayer", source: "next" },
      { term: "Second Life", source: "next" },
      { term: "Shockwave", source: "next" },
      { term: "Shockwave Plugin", source: "next" },
      { term: "Squeak", source: "next" },
      { term: "Storyspace", source: "next" },
      { term: "Tinderbox", source: "next" },
      { term: "Toolbook", source: "next" },
      { term: "Unity Web Player", source: "next" },
      { term: "Virtools Web Player", source: "next" },
      { term: "VRML Plugin", source: "next" },
      { term: "Web Browser", source: "next" },
      { term: "Wikivoyage", source: "next" },
      { term: "WordNet", source: "next" },
      { term: "Yahoo Maps", source: "next" },
    ],
  },
  authoringPlatforms: {
    elms: "Authoring Platforms",
    terms: [
      { term: "3D Studio", source: "next" },
      { term: "Acid", source: "next" },
      { term: "Acrobat", source: "next" },
      { term: "Adobe Director", source: "next" },
      { term: "Adobe Flex", source: "next" },
      { term: "Adobe Pagemill", source: "next" },
      { term: "Arduino Programming Language", source: "next" },
      { term: "AutoCAD", source: "next" },
      { term: "Bryce", source: "next" },
      { term: "Director", source: "next" },
      { term: "Dreamweaver", source: "next" },
      { term: "Excel", source: "next" },
      { term: "Facebook", source: "next" },
      { term: "Flash", source: "next" },
      { term: "GoLive", source: "next" },
      { term: "HyperCard", source: "next" },
      { term: "Hypergate", source: "next" },
      { term: "Inform 6", source: "next" },
      { term: "Inform 7", source: "next" },
      { term: "Instagram", source: "next" },
      { term: "Intermedia", source: "next" },
      { term: "Keynote", source: "next" },
      { term: "LiveStage", source: "next" },
      { term: "Macromedia Director", source: "next" },
      { term: "MacroMind Director", source: "next" },
      { term: "MediaWiki", source: "next" },
      { term: "Narrabase", source: "next" },
      { term: "Observable", source: "next" },
      { term: "Pages", source: "next" },
      { term: "Photoshop", source: "next" },
      { term: "PowerPoint", source: "next" },
      { term: "Prezi", source: "next" },
      { term: "QuickTime", source: "next" },
      { term: "QuickTime VR", source: "next" },
      { term: "RTcmix", source: "next" },
      { term: "Scalar", source: "next" },
      { term: "Second Life", source: "next" },
      { term: "Sound Forge", source: "next" },
      { term: "Storyspace", source: "next" },
      { term: "Tinderbox", source: "next" },
      { term: "Toolbook", source: "next" },
      { term: "Twine", source: "next" },
      { term: "Twitter", source: "next" },
      { term: "Unity", source: "next" },
      { term: "WordPress", source: "next" },
    ],
  },
  hardware: {
    elms: "Hardware Dependencies",
    terms: [
      { term: "Desktop Computer", source: "seed" },
      { term: "Laptop Computer", source: "seed" },
      { term: "Smartphone", source: "seed" },
      { term: "Tablet", source: "seed" },
      { term: "Game Console", source: "seed" },
      { term: "Single-board Computer", source: "seed" },
      { term: "Projector", source: "seed" },
    ],
  },
  peripherals: {
    elms: "Peripheral Dependencies",
    terms: [
      { term: "Audio Cassette Player", source: "next" },
      { term: "Audio Speaker", source: "next" },
      { term: "Biomonitoring Device", source: "next" },
      { term: "Bluetooth Device", source: "next" },
      { term: "Camera", source: "next" },
      { term: "Controller", source: "next" },
      { term: "Haptic Device", source: "next" },
      { term: "Headphones", source: "next" },
      { term: "Laserdisc Player", source: "next" },
      { term: "Locational Device", source: "next" },
      { term: "MIDI Controller", source: "next" },
      { term: "Microphone", source: "next" },
      { term: "Oculus Rift", source: "next" },
      { term: "Printer", source: "next" },
      { term: "Radio", source: "next" },
      { term: "Touchscreen", source: "next" },
      { term: "Videocassette Recorder (VCR)", source: "next" },
      { term: "Virtual Reality (VR) Headset", source: "next" },
      { term: "Wearable", source: "next" },
      { term: "Webcam", source: "next" },
    ],
  },
  computerLanguages: {
    elms: "Computer Languages",
    terms: [
      { term: "HTML", source: "next" },
      { term: "JavaScript", source: "next" },
      { term: "CSS", source: "next" },
      { term: "Python", source: "seed" },
      { term: "Processing", source: "seed" },
      { term: "p5.js", source: "seed" },
      { term: "Java", source: "seed" },
      { term: "C#", source: "seed" },
      { term: "C++", source: "seed" },
      { term: "PHP", source: "seed" },
      { term: "GLSL", source: "seed" },
      { term: "Lua", source: "seed" },
      { term: "SuperCollider", source: "seed" },
      { term: "Max/MSP", source: "seed" },
      { term: "Pure Data", source: "seed" },
    ],
  },
  sensoryModalities: {
    elms: "Sensory Modalities",
    terms: [
      { term: "Sight", source: "next" },
      { term: "Sound", source: "next" },
      { term: "Touch", source: "seed" },
      { term: "Smell", source: "seed" },
      { term: "Taste", source: "seed" },
      { term: "Movement", source: "seed" },
    ],
  },
  languages: {
    elms: "Language(s)",
    terms: [
      { term: "Afrikaans", source: "next" },
      { term: "Albanian", source: "next" },
      { term: "Amharic", source: "next" },
      { term: "Arabic", source: "next" },
      { term: "Armenian", source: "next" },
      { term: "Azerbaijani", source: "next" },
      { term: "Basque", source: "next" },
      { term: "Belarusian", source: "next" },
      { term: "Bengali", source: "next" },
      { term: "Bosnian", source: "next" },
      { term: "Bulgarian", source: "next" },
      { term: "Catalan", source: "next" },
      { term: "Cebuano", source: "next" },
      { term: "Chinese (Simplified)", source: "next" },
      { term: "Chinese (Traditional)", source: "next" },
      { term: "Corsican", source: "next" },
      { term: "Croatian", source: "next" },
      { term: "Czech", source: "next" },
      { term: "Danish", source: "next" },
      { term: "Dutch", source: "next" },
      { term: "English", source: "next" },
      { term: "Esperanto", source: "next" },
      { term: "Estonian", source: "next" },
      { term: "Finnish", source: "next" },
      { term: "French", source: "next" },
      { term: "Frisian", source: "next" },
      { term: "Galician", source: "next" },
      { term: "Georgian", source: "next" },
      { term: "German", source: "next" },
      { term: "Greek", source: "next" },
      { term: "Gujarati", source: "next" },
      { term: "Haitian Creole", source: "next" },
      { term: "Hausa", source: "next" },
      { term: "Hawaiian", source: "next" },
      { term: "Hebrew", source: "next" },
      { term: "Hindi", source: "next" },
      { term: "Hmong", source: "next" },
      { term: "Hungarian", source: "next" },
      { term: "Icelandic", source: "next" },
      { term: "Igbo", source: "next" },
      { term: "Indonesian", source: "next" },
      { term: "Irish", source: "next" },
      { term: "Italian", source: "next" },
      { term: "Japanese", source: "next" },
      { term: "Javanese", source: "next" },
      { term: "Kannada", source: "next" },
      { term: "Kazakh", source: "next" },
      { term: "Khmer", source: "next" },
      { term: "Kinyarwanda", source: "next" },
      { term: "Korean", source: "next" },
      { term: "Kurdish", source: "next" },
      { term: "Kyrgyz", source: "next" },
      { term: "Lao", source: "next" },
      { term: "Latvian", source: "next" },
      { term: "Lithuanian", source: "next" },
      { term: "Luxembourgish", source: "next" },
      { term: "Macedonian", source: "next" },
      { term: "Malagasy", source: "next" },
      { term: "Malay", source: "next" },
      { term: "Malayalam", source: "next" },
      { term: "Maltese", source: "next" },
      { term: "Maori", source: "next" },
      { term: "Marathi", source: "next" },
      { term: "Mongolian", source: "next" },
      { term: "Myanmar (Burmese)", source: "next" },
      { term: "Nepali", source: "next" },
      { term: "Nonlinguistic", source: "next" },
      { term: "Norwegian", source: "next" },
      { term: "Nyanja (Chichewa)", source: "next" },
      { term: "Odia (Oriya)", source: "next" },
      { term: "Pashto", source: "next" },
      { term: "Persian", source: "next" },
      { term: "Polish", source: "next" },
      { term: "Portugese (Brazil)", source: "next" },
      { term: "Portuguese (Portugal)", source: "next" },
      { term: "Punjabi", source: "next" },
      { term: "Romanian", source: "next" },
      { term: "Russian", source: "next" },
      { term: "Samoan", source: "next" },
      { term: "Scots Gaelic", source: "next" },
      { term: "Serbian", source: "next" },
      { term: "Sesotho", source: "next" },
      { term: "Shona", source: "next" },
      { term: "Sindhi", source: "next" },
      { term: "Sinhala (Sinhalese)", source: "next" },
      { term: "Slovak", source: "next" },
      { term: "Slovenian", source: "next" },
      { term: "Somali", source: "next" },
      { term: "Spanish", source: "next" },
      { term: "Sundanese", source: "next" },
      { term: "Swahili", source: "next" },
      { term: "Swedish", source: "next" },
      { term: "Tagalog (Filipino)", source: "next" },
      { term: "Tajik", source: "next" },
      { term: "Tamil", source: "next" },
      { term: "Tatar", source: "next" },
      { term: "Telugu", source: "next" },
      { term: "Thai", source: "next" },
      { term: "Turkish", source: "next" },
      { term: "Turkmen", source: "next" },
      { term: "Ukrainian", source: "next" },
      { term: "Urdu", source: "next" },
      { term: "Uyghur", source: "next" },
      { term: "Uzbek", source: "next" },
      { term: "Vietnamese", source: "next" },
      { term: "Welsh", source: "next" },
      { term: "Xhosa", source: "next" },
      { term: "Yiddish", source: "next" },
      { term: "Yoruba", source: "next" },
      { term: "Zulu", source: "next" },
    ],
  },
} as const satisfies Record<string, ElmsVocabulary>;
