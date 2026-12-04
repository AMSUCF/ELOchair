import type { PageSeed } from "../pageParts";

/*
 * ELO 2027's own page (spec 06): the call itself, as sections.
 *
 * From the chairs' draft of the call page (read 2026-12-04): the same sections in the same
 * order, with its words in English and Spanish, its anchors ("#theme", "#submit", "#dates",
 * "#register", "#venue", "#team"), its three logos and its photograph of the library
 * (apps/server/assets/pages/elo2027). A link the draft made to itself is a link to a section of
 * this page. Nothing here names the address the page is served at.
 *
 * Not from the draft, because the settings say it and the page must never disagree with the
 * form: the formats and their figures, the deadlines and the conference's days, the line about
 * how often a person may be in the programme (the presenter cap), and the contact address.
 *
 * There is no Portuguese: a reader of the Portuguese site is shown the English text. Of the
 * Spanish, four short texts are not the draft's own words, which it gives in English in both
 * languages: the line under the dates at the top, the two months among the key dates, and
 * the days of the in-person registration.
 *
 * Generated; change it by hand from here on. The pictures are named by made-up ids, which
 * the loader replaces with the ids of the pictures it stores (services/pageSeed.ts).
 */
export const elo2027Page: PageSeed = {
  page: {
    sections: [
      {
        kind: "hero",
        anchor: "top",
        note: {
          en: "Aug 3 · Lit(e)Lat network encounter",
          es: "3 de agosto · Encuentro de la red Lit(e)Lat",
        },
        buttons: [
          {
            to: "start",
            label: {
              en: "Submit a proposal",
              es: "Enviar",
            },
          },
          {
            to: "section",
            section: "theme",
            label: {
              en: "Read the call",
              es: "Leer",
            },
          },
        ],
      },
      {
        kind: "logos",
        anchor: "partners",
        items: [
          {
            image: "00000000-0000-4000-8000-000000000001",
            name: "Universidad del Norte",
            href: "https://www.uninorte.edu.co",
          },
          {
            image: "00000000-0000-4000-8000-000000000002",
            name: "Electronic Literature Organization",
            href: "https://eliterature.org",
          },
          {
            image: "00000000-0000-4000-8000-000000000003",
            name: "Lit(e)Lat",
            href: "https://litelat.net/",
          },
        ],
      },
      {
        kind: "text",
        anchor: "theme",
        menu: {
          en: "Call for Proposals",
          es: "Convocatoria",
        },
        heading: {
          en: "Call for Proposals",
          es: "Convocatoria",
        },
        label: {
          en: "The theme",
          es: "El tema",
        },
        body: {
          en: [
            {
              type: "p",
              runs: [
                {
                  text: "The Electronic Literature Organization's 2027 Conference will be held at Universidad del Norte in Barranquilla (Colombia). This will be the first ELO conference ever hosted in Latin America, and it will revolve around the topic “Ecologies of Attention”. We invite submissions that engage with the theme of attention as a political, ecological, and poetic condition, and with the practices through which electronic literature trains, reshapes, and resists the overload of information that keeps our attention fragmented and away from human matters.",
                },
              ],
            },
            {
              type: "p",
              runs: [
                {
                  text: 'We believe that attention is not a neutral cognitive resource. It is unevenly distributed, infrastructurally shaped, and politically charged. Yves Citton (2017) describes contemporary life as an "attention economy" in which attention has become the commodity around which capital organises itself; Jonathan Crary (2013) traces how late capitalism\'s demand for continuous availability has eroded the conditions for sustained thought. D. Graham Burnett and the Friends of Attention collective have named this condition more sharply. They call it "human fracking", the extraction of attentional capacity from human beings as a raw material for platform economies (Burnett et al. 2022). Claire Bishop (2024), writing on the politics of attention in contemporary art, argues that the question of what demands and sustains our attention is now inseparable from questions of power, labour, and aesthetic form. Against this backdrop, electronic literature can offer a counter-practice where attention can be slowed, redirected, estranged, and rebuilt.',
                },
              ],
            },
            {
              type: "p",
              runs: [
                {
                  text: "When we refer to “ecologies” we mean mental, social, and environmental aspects that cannot be thought separately (Guattari, 1989/2000). This definition includes Matthew Fuller’s “media ecologies” (2005) that remind us that attending to a computer-mediated artwork also means attending to the servers, protocols, and energy flows that make it legible. N. Katherine Hayles (2007) reminds us that our capacity for sustained reading is being reshaped by the environments we inhabit. And Anna Lowenhaupt Tsing’s “arts of noticing” (2015) treats attention itself as an ethical practice in damaged worlds. Based on these thoughts, we refuse to treat attention as a private cognitive problem: where we place our attention, we place our time, and the direction of our future.",
                },
              ],
            },
            {
              type: "p",
              runs: [
                {
                  text: 'How we place our attention can also "make us blind" to that which takes time to unfold, as happens with our awareness of plants, whose behavior becomes perceptible to us when accelerated through time-lapse video (Calvo & Lawrence, 2023). The possibility of letting ourselves be affected by something external, whether the existence of another form of life or the experience of e-lit, requires, in Rosenblatt\'s terms (1978), a close, deep reading: moving from an efferent reading centered on extracting information to an aesthetic reading that engages feeling and attends to how that feeling happens. Tracy Fullerton and Matthew Farber (2025) take up this distinction to propose what they call "play thoughtfully." Attention makes aesthetic experience possible, and it also implies an ethics. Particularly in the case of interactive media, slow temporalities can open spaces for reflection on our actions and decisions, while accelerated modes of interaction propose other relationships with duration, omission, and that which we leave unexperienced (Boer & Montefiore, 2026).',
                },
              ],
            },
            {
              type: "p",
              runs: [
                {
                  text: "The possibility of letting ourselves be affected by what surrounds us also leads us to ask how our relationships with others and with the environments we inhabit are configured. From the affective turn, Sara Ahmed (2004) examines how emotions circulate socially, are experienced bodily, and participate in the configuration of power relations. This perspective allows us to broaden the question of attention in media and networked platforms: not only how it is captured and organized, but also how our affective dispositions in relation to attention are shaped, and what other forms of relation we might cultivate through it. In this sense, Gabriel Giorgi (2025) allows us to deepen this question through listening, understood as a sensory and (bio)political practice that involves a particular disposition toward what surrounds us and toward others, and that is traversed by relations of power which condition what can be heard and what acquires relevance in collective life.",
                },
              ],
            },
            {
              type: "p",
              runs: [
                {
                  text: "In dialogue with the media ecologies, the arts of noticing, and the temporalities of aesthetic experience that orient this call, these perspectives invite us to explore how works of electronic literature can cultivate other dispositions toward attention, in which affect and technopoetics (Kozak, 2012) open possibilities for relating differently to ecosystemic environments and to that which inhabits them. The point is not to assume that slowing down experience is always emancipatory, but to inquire into how the rhythms, durations, and modes of interaction proposed by electronic literatures and technopoetics can transform what we perceive, experience, and share.",
                },
              ],
            },
            {
              type: "p",
              runs: [
                {
                  text: "Our worldviews also claim attention. The decolonial critique of digital infrastructures (Mignolo & Walsh 2018; Ricaurte 2019) and Latin American and Caribbean traditions of relational, oral, and syncretic poetics (Glissant 1990; Rivera Garza 2013) remind us that whose attention is cultivated, whose work is attended to, and whose knowledge-practices are legible as literature are never solved questions. In this sense, the Lit(e)Lat network's sustained inquiry into decolonial technopoetics provides ELO27 with an immediate regional interlocutor.",
                },
              ],
            },
            {
              type: "p",
              runs: [
                {
                  text: "The theme is thought to be a frame and a suggestion for reflection, and not a boundary. We welcome submissions that stretch, trouble, or redirect it.",
                },
              ],
            },
          ],
          es: [
            {
              type: "p",
              runs: [
                {
                  text: "La Conferencia 2027 de la Electronic Literature Organization se realizará en la Universidad del Norte en Barranquilla (Colombia). Será la primera conferencia de ELO celebrada en América Latina, y girará en torno al tema “Ecologías de la atención”. Invitamos propuestas que aborden la atención como condición política, ecológica y poética, y las prácticas mediante las cuales la literatura electrónica entrena, transforma y resiste la sobrecarga de información que mantiene nuestra atención fragmentada y alejada de los asuntos humanos.",
                },
              ],
            },
            {
              type: "p",
              runs: [
                {
                  text: 'Creemos que la atención no es un recurso cognitivo neutral. Está desigualmente distribuida, moldeada por infraestructuras y cargada políticamente. Yves Citton (2017) describe la vida contemporánea como una "economía de la atención" en la que la atención se ha convertido en la mercancía en torno a la cual se organiza el capital; Jonathan Crary (2013) rastrea cómo la exigencia de disponibilidad continua del capitalismo tardío ha erosionado las condiciones para el pensamiento sostenido. D. Graham Burnett y el colectivo Friends of Attention han nombrado esta condición con mayor contundencia: la llaman "fracking humano", la extracción de la capacidad atencional de los seres humanos como materia prima para las economías de plataforma (Burnett et al. 2022). Claire Bishop (2024), al escribir sobre las políticas de la atención en el arte contemporáneo, sostiene que la pregunta por aquello que demanda y sostiene nuestra atención es hoy inseparable de las preguntas por el poder, el trabajo y la forma estética. Frente a este panorama, la literatura electrónica puede ofrecer una contrapráctica en la que la atención se ralentice, se redirija, se extrañe y se reconstruya.',
                },
              ],
            },
            {
              type: "p",
              runs: [
                {
                  text: "Cuando hablamos de “ecologías” nos referimos a aspectos mentales, sociales y ambientales que no pueden pensarse por separado (Guattari, 1989/2000). Esta definición incluye las “ecologías de medios” de Matthew Fuller (2005), que nos recuerdan que atender a una obra mediada por computador implica también atender a los servidores, protocolos y flujos de energía que la hacen legible. N. Katherine Hayles (2007) nos recuerda que nuestra capacidad de lectura sostenida está siendo transformada por los entornos que habitamos. Y las “artes de la observación” de Anna Lowenhaupt Tsing (2015) tratan la atención misma como una práctica ética en mundos dañados. A partir de estas ideas, nos negamos a tratar la atención como un problema cognitivo privado: donde ponemos nuestra atención, ponemos nuestro tiempo y la dirección de nuestro futuro.",
                },
              ],
            },
            {
              type: "p",
              runs: [
                {
                  text: 'La manera en que ponemos nuestra atención también puede "volvernos ciegos" a aquello que tarda en desplegarse, como ocurre con nuestra percepción de las plantas, cuyo comportamiento se vuelve perceptible cuando se acelera mediante video time-lapse (Calvo y Lawrence, 2023). La posibilidad de dejarnos afectar por algo externo, ya sea la existencia de otra forma de vida o la experiencia de la e-lit, requiere, en términos de Rosenblatt (1978), una lectura cercana y profunda: pasar de una lectura eferente, centrada en extraer información, a una lectura estética que involucra el sentir y atiende a cómo ocurre ese sentir. Tracy Fullerton y Matthew Farber (2025) retoman esta distinción para proponer lo que llaman "jugar reflexivamente". La atención hace posible la experiencia estética, y también implica una ética. En particular en los medios interactivos, las temporalidades lentas pueden abrir espacios de reflexión sobre nuestras acciones y decisiones, mientras que los modos de interacción acelerados proponen otras relaciones con la duración, la omisión y aquello que dejamos sin experimentar (Boer y Montefiore, 2026).',
                },
              ],
            },
            {
              type: "p",
              runs: [
                {
                  text: "La posibilidad de dejarnos afectar por lo que nos rodea nos lleva también a preguntarnos cómo se configuran nuestras relaciones con los otros y con los entornos que habitamos. Desde el giro afectivo, Sara Ahmed (2004) examina cómo las emociones circulan socialmente, se viven corporalmente y participan en la configuración de relaciones de poder. Esta perspectiva permite ampliar la pregunta por la atención en los medios y las plataformas en red: no solo cómo se captura y organiza, sino también cómo se moldean nuestras disposiciones afectivas en relación con la atención y qué otras formas de relación podríamos cultivar a través de ella. En este sentido, Gabriel Giorgi (2025) permite profundizar esta pregunta a través de la escucha, entendida como una práctica sensorial y (bio)política que implica una disposición particular hacia lo que nos rodea y hacia los otros, atravesada por relaciones de poder que condicionan qué puede ser escuchado y qué adquiere relevancia en la vida colectiva.",
                },
              ],
            },
            {
              type: "p",
              runs: [
                {
                  text: "En diálogo con las ecologías de medios, las artes de la observación y las temporalidades de la experiencia estética que orientan esta convocatoria, estas perspectivas nos invitan a explorar cómo las obras de literatura electrónica pueden cultivar otras disposiciones hacia la atención, en las que el afecto y las tecnopoéticas (Kozak, 2012) abren posibilidades para relacionarnos de otro modo con los entornos ecosistémicos y con aquello que los habita. No se trata de asumir que ralentizar la experiencia sea siempre emancipador, sino de indagar cómo los ritmos, las duraciones y los modos de interacción que proponen las literaturas electrónicas y las tecnopoéticas pueden transformar lo que percibimos, experimentamos y compartimos.",
                },
              ],
            },
            {
              type: "p",
              runs: [
                {
                  text: "Nuestras cosmovisiones también reclaman atención. La crítica decolonial de las infraestructuras digitales (Mignolo y Walsh 2018; Ricaurte 2019) y las tradiciones latinoamericanas y caribeñas de poéticas relacionales, orales y sincréticas (Glissant 1990; Rivera Garza 2013) nos recuerdan que las preguntas sobre qué atención se cultiva, a qué obra se atiende y qué prácticas de conocimiento resultan legibles como literatura nunca están resueltas. En este sentido, la indagación sostenida de la red Lit(e)Lat sobre las tecnopoéticas decoloniales ofrece a ELO27 un interlocutor regional inmediato.",
                },
              ],
            },
            {
              type: "p",
              runs: [
                {
                  text: "El tema se propone como un marco y una sugerencia para la reflexión, no como un límite. Damos la bienvenida a propuestas que lo amplíen, lo problematicen o lo redirijan.",
                },
              ],
            },
          ],
        },
      },
      {
        kind: "text",
        anchor: "ai-statement",
        part: true,
        heading: {
          en: "ELO 2027 Statement on Generative AI",
          es: "Declaración de ELO 2027 sobre la IA generativa",
        },
        body: {
          en: [
            {
              type: "p",
              runs: [
                {
                  text: "The arrival of generative AI marks a turning point for scholarly and artistic work, and creative and academic communities are responding in different ways, each according to its own values and history. ELO 2027’s approach starts from our values: the exploration of how digital technologies shape literary art, from the technologies of the past and present to those we have yet to imagine.",
                },
              ],
            },
            {
              type: "p",
              runs: [
                {
                  text: "This is not an endorsement of generative AI or of the handful of companies trying to monopolize it. We share serious concerns about its labor, environmental, and intellectual property costs, and we do not wish to delegate artistic or scholarly work to automated systems. However, computational generation has been part of electronic literature since its beginnings, as anthologies such as ",
                },
                {
                  text: "Output",
                  italic: true,
                },
                {
                  text: " and the works that have won the Robert Coover Award in previous years demonstrate. Banning one of its forms would mean drawing a line through the middle of our own history. These tools also help make possible a bilingual, hybrid conference rooted in Colombia and reaching across South America and beyond, through simultaneous translation, captioning, and remote participation. A ban would exclude some of our participants, from artists whose practice engages with these systems to those who rely on them for translation and accessibility. It would also be difficult, perhaps impossible, to enforce fairly, since there is no reliable way to determine whether AI intervened at some stage in the development of a work.",
                },
              ],
            },
            {
              type: "p",
              runs: [
                {
                  text: "For this reason, we do not ask authors to declare every tool they used, since AI is now built into almost all of them. Instead, authors may indicate when a work was made without generative AI, that is, without using any generative system to produce its text, code, images, or sound. And when generative AI is part of a work’s method or subject, we invite authors to describe how, as they would with any other platform or process. We trust that the ELO community will find creative, critical, responsible, and unexpected ways of working with the digital tools around us, including refusing them.",
                },
              ],
            },
            {
              type: "p",
              runs: [
                {
                  text: "In particular, ELO 2027 conceives of AI as an engine for expanding contemporary creative forms and as a tool for critical experimentation and for designing possible futures from the Global South. We seek to renew perspectives on creation and production in times of algorithmic apotheosis. To that end, we promote access, the closing of gaps, and the development of public infrastructures for technological and data sovereignty, beyond corporate flattening. As a catalyst, AI invites us to reflect on the dynamic relationship between the times of production and the times of attention. Acceleration and automation in creation can lead to greater attentional demands, faster consumption, unforeseen effects, or new understandings of creative processes.",
                },
              ],
            },
            {
              type: "p",
              runs: [
                {
                  text: "We hope that submissions will critically address relationships of co-creation with AI ecosystems. We are interested in fostering reflections and practices that question infrastructural and content-production monopolies, the material, energy, data, and labor extractivism that sustains them, and their ways of capturing attention and affect. In dialogue with what Claudia Kozak calls “critical experimentalism,” we invite participants to imagine other assemblages, uses, and appropriations of these technologies. The aim is to explore the shift from a techno-capitalist economy of attention toward situated ecologies of attention. This means contesting the times of reading, consumption, and participation in digital environments, as well as the temporalities, sensibilities, and relationships that run through creative processes themselves.",
                },
              ],
            },
          ],
          es: [
            {
              type: "p",
              runs: [
                {
                  text: "La llegada de la IA generativa marca un punto de inflexión para el trabajo académico y artístico, y las comunidades creativas y académicas están respondiendo de distintas maneras, cada una según sus propios valores e historia. El enfoque de ELO 2027 parte de nuestros valores: la exploración de cómo las tecnologías digitales moldean el arte literario, desde las tecnologías del pasado y del presente hasta aquellas que aún no hemos imaginado.",
                },
              ],
            },
            {
              type: "p",
              runs: [
                {
                  text: "Esto no es un respaldo a la IA generativa ni al puñado de empresas que intentan monopolizarla. Compartimos serias preocupaciones sobre sus costos laborales, ambientales y de propiedad intelectual, y no queremos delegar el trabajo artístico o académico a sistemas automatizados. Sin embargo, la generación computacional ha sido parte de la literatura electrónica desde sus inicios, como lo demuestran antologías como ",
                },
                {
                  text: "Output",
                  italic: true,
                },
                {
                  text: " y los trabajos ganadores del Premio Robert Coover en ediciones anteriores. Prohibir una de sus formas implicaría trazar una línea en medio de nuestra propia historia. Estas herramientas también contribuyen a hacer posible un congreso bilingüe e híbrido, arraigado en Colombia y con alcance en Suramérica y más allá, gracias a la traducción simultánea, el subtitulado y la participación remota. Una prohibición excluye a parte de nuestros participantes, desde artistas cuya práctica dialoga con estos sistemas hasta quienes dependen de ellos para la traducción y la accesibilidad. Además, sería difícil, quizá imposible, aplicarla de manera justa, ya que no existe una forma confiable de determinar si la IA intervino en alguna etapa del desarrollo de una obra.",
                },
              ],
            },
            {
              type: "p",
              runs: [
                {
                  text: "Por eso no pedimos que se declare cada herramienta utilizada, pues hoy la IA está integrada en casi todas. En cambio, los autores pueden indicar cuándo una obra fue realizada sin IA generativa, es decir, sin usar ningún sistema generativo para producir su texto, código, imágenes o sonido. Y cuando la IA generativa forme parte del método o del tema de una obra, invitamos a los autores a describir de qué manera, como lo harían con cualquier otra plataforma o proceso. Confiamos en que la comunidad de ELO encontrará formas creativas, críticas, responsables e inesperadas de trabajar con las herramientas digitales que nos rodean, incluida la de rechazarlas.",
                },
              ],
            },
            {
              type: "p",
              runs: [
                {
                  text: "En particular, ELO 2027 concibe la IA como motor para potenciar las formas creativas contemporáneas y como herramienta de experimentación crítica y de diseño de futuros posibles desde el Sur Global. Buscamos renovar las perspectivas sobre la creación y la producción en tiempos de apoteosis algorítmica. Para ello promovemos el acceso, el cierre de brechas y el desarrollo de infraestructuras públicas para la soberanía tecnológica y de datos, más allá de los aplanamientos corporativos. Como detonante, la IA nos invita a reflexionar sobre la relación dinámica entre los tiempos de producción y los de atención. La aceleración y la automatización en la creación pueden derivar en mayores demandas atencionales, consumos más rápidos, efectos imprevistos o nuevas comprensiones de los procesos creativos.",
                },
              ],
            },
            {
              type: "p",
              runs: [
                {
                  text: "Esperamos que las propuestas aborden críticamente las relaciones de co-creación con ecosistemas de IA. Nos interesa propiciar reflexiones y prácticas que cuestionen los monopolios infraestructurales y de producción de contenidos, el extractivismo material, energético, de datos y de trabajo que los sostiene, y sus formas de captura de la atención y los afectos. En diálogo con lo que Claudia Kozak denomina «experimentalismo crítico», invitamos a imaginar otros ensamblajes, usos y apropiaciones de estas tecnologías. Se trata de explorar el tránsito de una economía tecnocapitalista de la atención hacia ecologías situadas de la atención. Esto implica disputar los tiempos de lectura, consumo y participación en los entornos digitales, y también las temporalidades, sensibilidades y relaciones que atraviesan los propios procesos de creación.",
                },
              ],
            },
          ],
        },
      },
      {
        kind: "list",
        anchor: "topics",
        part: true,
        heading: {
          en: "Suggested topics may include",
          es: "Temas sugeridos",
        },
        numbered: true,
        items: [
          {
            en: [
              {
                text: "Decolonial electronic literature: Caribbean, Afro-descendant, and Indigenous digital poetics and practices",
              },
            ],
            es: [
              {
                text: "Literatura electrónica decolonial: poéticas y prácticas digitales caribeñas, afrodescendientes e indígenas",
              },
            ],
          },
          {
            en: [
              {
                text: "Environmental ecologies and the material cost of computation",
              },
            ],
            es: [
              {
                text: "Ecologías ambientales y el costo material de la computación",
              },
            ],
          },
          {
            en: [
              {
                text: "AI, generative systems, and the reconfiguration of authorship and reading attention",
              },
            ],
            es: [
              {
                text: "IA, sistemas generativos y la reconfiguración de la autoría y la atención lectora",
              },
            ],
          },
          {
            en: [
              {
                text: "Archives, memory, and platform fragility",
              },
            ],
            es: [
              {
                text: "Archivos, memoria y fragilidad de las plataformas",
              },
            ],
          },
          {
            en: [
              {
                text: "Pedagogies of attention: how we teach reading, making, and criticism in distracted times",
              },
            ],
            es: [
              {
                text: "Pedagogías de la atención: cómo enseñamos lectura, creación y crítica en tiempos distraídos",
              },
            ],
          },
          {
            en: [
              {
                text: "Slow media, deep reading, and counter-practices to the attention economy",
              },
            ],
            es: [
              {
                text: "Medios lentos, lectura profunda y contraprácticas a la economía de la atención",
              },
            ],
          },
          {
            en: [
              {
                text: "More-than-human attention: ecological, machinic, and relational modes of noticing",
              },
            ],
            es: [
              {
                text: "Atención más-que-humana: modos ecológicos, maquínicos y relacionales de percibir",
              },
            ],
          },
          {
            en: [
              {
                text: "Research-creation and practice-based inquiry",
              },
            ],
            es: [
              {
                text: "Investigación-creación e indagación basada en la práctica",
              },
            ],
          },
          {
            en: [
              {
                text: "Media archaeology and the attentional ecologies of the past",
              },
            ],
            es: [
              {
                text: "Arqueología de medios y las ecologías atencionales del pasado",
              },
            ],
          },
        ],
      },
      {
        kind: "list",
        anchor: "references",
        part: true,
        heading: {
          en: "References",
          es: "Referencias",
        },
        folded: true,
        items: [
          {
            en: [
              {
                text: "Ahmed, S. (2004). The cultural politics of emotion. Edinburgh University Press.",
              },
            ],
            es: [
              {
                text: "Ahmed, S. (2004). The cultural politics of emotion. Edinburgh University Press.",
              },
            ],
          },
          {
            en: [
              {
                text: "Bishop, C. (2024). Disordered Attention: How We Look at Art and Performance Today. Londres: Verso.",
              },
            ],
            es: [
              {
                text: "Bishop, C. (2024). Disordered Attention: How We Look at Art and Performance Today. Londres: Verso.",
              },
            ],
          },
          {
            en: [
              {
                text: "Boer, J., & Montefiore, T. (2026). Killing them slowly: A comparative phenomenological analysis of time-based ethical engagement in video games and cinema. Game Studies, 26(3). ",
              },
              {
                text: "https://gamestudies.org/2603/articles/boer_montefiore",
                href: "https://gamestudies.org/2603/articles/boer_montefiore",
              },
            ],
            es: [
              {
                text: "Boer, J., & Montefiore, T. (2026). Killing them slowly: A comparative phenomenological analysis of time-based ethical engagement in video games and cinema. Game Studies, 26(3). ",
              },
              {
                text: "https://gamestudies.org/2603/articles/boer_montefiore",
                href: "https://gamestudies.org/2603/articles/boer_montefiore",
              },
            ],
          },
          {
            en: [
              {
                text: "Burnett, D. G., Jackson, A. V., & Peck, J. (2022). Friends of Attention: Twelve Theses on Attention. Nueva York: Friends of Attention. ",
              },
              {
                text: "https://www.friendsofattention.net",
                href: "https://www.friendsofattention.net",
              },
            ],
            es: [
              {
                text: "Burnett, D. G., Jackson, A. V., & Peck, J. (2022). Friends of Attention: Twelve Theses on Attention. Nueva York: Friends of Attention. ",
              },
              {
                text: "https://www.friendsofattention.net",
                href: "https://www.friendsofattention.net",
              },
            ],
          },
          {
            en: [
              {
                text: "Calvo, P., & Lawrence, N. (2023). Planta sapiens: Descubre la inteligencia secreta de las plantas. Seix Barral.",
              },
            ],
            es: [
              {
                text: "Calvo, P., & Lawrence, N. (2023). Planta sapiens: Descubre la inteligencia secreta de las plantas. Seix Barral.",
              },
            ],
          },
          {
            en: [
              {
                text: "Citton, Y. (2017). The Ecology of Attention. Cambridge: Polity Press.",
              },
            ],
            es: [
              {
                text: "Citton, Y. (2017). The Ecology of Attention. Cambridge: Polity Press.",
              },
            ],
          },
          {
            en: [
              {
                text: "Crary, J. (2013). 24/7: Late Capitalism and the Ends of Sleep. Londres: Verso.",
              },
            ],
            es: [
              {
                text: "Crary, J. (2013). 24/7: Late Capitalism and the Ends of Sleep. Londres: Verso.",
              },
            ],
          },
          {
            en: [
              {
                text: "Fuller, M. (2005). Media Ecologies: Materialist Energies in Art and Technoculture. Cambridge, MA: MIT Press.",
              },
            ],
            es: [
              {
                text: "Fuller, M. (2005). Media Ecologies: Materialist Energies in Art and Technoculture. Cambridge, MA: MIT Press.",
              },
            ],
          },
          {
            en: [
              {
                text: "Fullerton, T., & Farber, M. (2025). The well-read game: On playing thoughtfully. The MIT Press.",
              },
            ],
            es: [
              {
                text: "Fullerton, T., & Farber, M. (2025). The well-read game: On playing thoughtfully. The MIT Press.",
              },
            ],
          },
          {
            en: [
              {
                text: "Giorgi, G. (2025). Parar la oreja: Notas para una política de la escucha. Tenemos las Máquinas.",
              },
            ],
            es: [
              {
                text: "Giorgi, G. (2025). Parar la oreja: Notas para una política de la escucha. Tenemos las Máquinas.",
              },
            ],
          },
          {
            en: [
              {
                text: "Glissant, É. (1990). Poétique de la Relation. París: Gallimard. [Trad. B. Wing (1997), Poetics of Relation. Ann Arbor: University of Michigan Press.]",
              },
            ],
            es: [
              {
                text: "Glissant, É. (1990). Poétique de la Relation. París: Gallimard. [Trad. B. Wing (1997), Poetics of Relation. Ann Arbor: University of Michigan Press.]",
              },
            ],
          },
          {
            en: [
              {
                text: "Guattari, F. (1989/2000). The Three Ecologies. Trad. I. Pindar & P. Sutton. Londres: Athlone Press.",
              },
            ],
            es: [
              {
                text: "Guattari, F. (1989/2000). The Three Ecologies. Trad. I. Pindar & P. Sutton. Londres: Athlone Press.",
              },
            ],
          },
          {
            en: [
              {
                text: "Hayles, N. K. (2007). Hyper and Deep Attention: The Generational Divide in Cognitive Modes. Profession, 2007, 187–199.",
              },
            ],
            es: [
              {
                text: "Hayles, N. K. (2007). Hyper and Deep Attention: The Generational Divide in Cognitive Modes. Profession, 2007, 187–199.",
              },
            ],
          },
          {
            en: [
              {
                text: "Kozak, C. (ed.) (2012). Tecnopoéticas argentinas: archivo blando de arte y tecnología. Buenos Aires: Caja Negra.",
              },
            ],
            es: [
              {
                text: "Kozak, C. (ed.) (2012). Tecnopoéticas argentinas: archivo blando de arte y tecnología. Buenos Aires: Caja Negra.",
              },
            ],
          },
          {
            en: [
              {
                text: "Mignolo, W. D., & Walsh, C. E. (2018). On Decoloniality: Concepts, Analytics, Praxis. Durham, NC: Duke University Press.",
              },
            ],
            es: [
              {
                text: "Mignolo, W. D., & Walsh, C. E. (2018). On Decoloniality: Concepts, Analytics, Praxis. Durham, NC: Duke University Press.",
              },
            ],
          },
          {
            en: [
              {
                text: "Ricaurte, P. (2019). Data Epistemologies, the Coloniality of Power, and Resistance. Television & New Media, 20(4), 350–365.",
              },
            ],
            es: [
              {
                text: "Ricaurte, P. (2019). Data Epistemologies, the Coloniality of Power, and Resistance. Television & New Media, 20(4), 350–365.",
              },
            ],
          },
          {
            en: [
              {
                text: "Rivera Garza, C. (2013). Los muertos indóciles: Necroescrituras y desapropiación. Ciudad de México: Tusquets.",
              },
            ],
            es: [
              {
                text: "Rivera Garza, C. (2013). Los muertos indóciles: Necroescrituras y desapropiación. Ciudad de México: Tusquets.",
              },
            ],
          },
          {
            en: [
              {
                text: "Rosenblatt, L. M. (1978). The Reader, the Text, the Poem: The Transactional Theory of the Literary Work. Southern Illinois University Press.",
              },
            ],
            es: [
              {
                text: "Rosenblatt, L. M. (1978). The Reader, the Text, the Poem: The Transactional Theory of the Literary Work. Southern Illinois University Press.",
              },
            ],
          },
          {
            en: [
              {
                text: "Tsing, A. L. (2015). The Mushroom at the End of the World: On the Possibility of Life in Capitalist Ruins. Princeton, NJ: Princeton University Press.",
              },
            ],
            es: [
              {
                text: "Tsing, A. L. (2015). The Mushroom at the End of the World: On the Possibility of Life in Capitalist Ruins. Princeton, NJ: Princeton University Press.",
              },
            ],
          },
        ],
      },
      {
        kind: "formats",
        anchor: "submit",
        menu: {
          en: "Submissions",
          es: "Envíos",
        },
        heading: {
          en: "Types of submissions",
          es: "Formatos",
        },
      },
      {
        kind: "button",
        anchor: "submit-portal",
        button: {
          to: "start",
          label: {
            en: "Submit your proposal",
            es: "Envía tu propuesta",
          },
        },
      },
      {
        kind: "text",
        anchor: "bilingual",
        part: true,
        heading: {
          en: "A bilingual conference",
          es: "Una conferencia bilingüe",
        },
        label: {
          en: "EN ↔ ES",
          es: "EN ↔ ES",
        },
        body: {
          en: [
            {
              type: "p",
              runs: [
                {
                  text: "ELO 2027 runs with a full Spanish track in parallel with English, co-organised with Lit(e)Lat. Submissions are welcome in either language. Simultaneous interpretation (EN ↔ ES) will be provided for keynotes, plenaries, and the ELO Town Hall. All submission types above are open to both tracks.",
                },
              ],
            },
          ],
          es: [
            {
              type: "p",
              runs: [
                {
                  text: "Las propuestas pueden enviarse en español o en inglés. Habrá interpretación simultánea para conferencias, plenarias y el Town Hall de ELO. Todos los formatos descritos arriba están abiertos a ambas pistas.",
                },
              ],
            },
          ],
        },
      },
      {
        kind: "dates",
        anchor: "dates",
        menu: {
          en: "Dates",
          es: "Fechas",
        },
        heading: {
          en: "Key dates",
          es: "Fechas clave",
        },
        extra: [
          {
            on: "2027-05-01",
            shown: {
              en: "May 2027",
              es: "Mayo de 2027",
            },
            label: {
              en: "Registration opens (early-bird rate)",
              es: "Abren inscripciones (tarifa anticipada)",
            },
          },
          {
            on: "2027-06-01",
            shown: {
              en: "June 2027",
              es: "Junio de 2027",
            },
            label: {
              en: "Programme published",
              es: "Publicación del programa",
            },
          },
          {
            on: "2027-08-03",
            label: {
              en: "Lit(e)Lat network encounter",
              es: "Encuentro de la red Lit(e)Lat",
            },
          },
        ],
      },
      {
        kind: "text",
        anchor: "register",
        menu: {
          en: "Registration",
          es: "Inscripción",
        },
        heading: {
          en: "Registration",
          es: "Inscripción",
        },
        body: {
          en: [
            {
              type: "p",
              runs: [
                {
                  text: "Registration is tiered to reflect economic disparities between institutions, with explicit effort to keep rates accessible for participants from Latin America and the Global South.",
                },
              ],
            },
          ],
          es: [
            {
              type: "p",
              runs: [
                {
                  text: "Las tarifas son escalonadas para reflejar las desigualdades económicas entre instituciones, con un esfuerzo explícito por mantenerlas accesibles para participantes de América Latina y el Sur Global.",
                },
              ],
            },
          ],
        },
      },
      {
        kind: "cards",
        anchor: "prices",
        cards: [
          {
            label: {
              en: "Barranquilla",
              es: "Barranquilla",
            },
            title: {
              en: "In-person",
              es: "Presencial",
            },
            lines: [
              {
                text: {
                  en: "Aug 4–6 · Uninorte",
                  es: "4–6 de agosto · Uninorte",
                },
              },
              {
                text: {
                  en: "Global North + ELO membership",
                  es: "Norte Global + membresía ELO",
                },
                amount: "US$ 300",
              },
              {
                text: {
                  en: "Global South + ELO membership",
                  es: "Sur Global + membresía ELO",
                },
                amount: "US$ 100",
              },
              {
                text: {
                  en: "Students + ELO membership",
                  es: "Estudiantes + membresía ELO",
                },
                amount: "US$ 50",
              },
              {
                text: {
                  en: "Included: catering, shuttle, closing event",
                  es: "Incluye: alimentación, transporte, clausura",
                },
              },
            ],
          },
          {
            label: {
              en: "Live-stream",
              es: "Live-stream",
            },
            title: {
              en: "Online",
              es: "Virtual",
            },
            lines: [
              {
                text: {
                  en: "Anywhere",
                  es: "Desde cualquier lugar",
                },
              },
              {
                text: {
                  en: "ELO membership only",
                  es: "Solo membresía ELO",
                },
              },
              {
                text: {
                  en: "Included: every session live, recordings 90 days",
                  es: "Incluye: todas las sesiones en vivo, grabaciones 90 días",
                },
              },
            ],
          },
        ],
      },
      {
        kind: "button",
        anchor: "membership",
        button: {
          to: "link",
          href: "https://eliterature.org/membership/",
          label: {
            en: "Get ELO membership",
            es: "Hazte miembro de ELO",
          },
        },
      },
      {
        kind: "picture",
        anchor: "venue",
        menu: {
          en: "Venue",
          es: "Sede",
        },
        heading: {
          en: "Venue & format",
          es: "Sede y formato",
        },
        image: {
          id: "00000000-0000-4000-8000-000000000004",
          alt: {
            en: "Biblioteca Karl C. Parrish Jr., Universidad del Norte",
            es: "Biblioteca Karl C. Parrish Jr., Universidad del Norte",
          },
        },
        caption: {
          en: "Biblioteca Karl C. Parrish Jr. · Universidad del Norte",
          es: "Biblioteca Karl C. Parrish Jr. · Universidad del Norte",
        },
        body: {
          en: [
            {
              type: "p",
              runs: [
                {
                  text: "Barranquilla · Uninorte. ",
                  bold: true,
                },
                {
                  text: "The academic programme will be held at Universidad del Norte in Barranquilla, with some of the activities unfold across different cultural venues in the city.",
                },
              ],
            },
            {
              type: "p",
              runs: [
                {
                  text: "Hybrid. ",
                  bold: true,
                },
                {
                  text: "The conference is fully hybrid. Every session will be live-streamed and open to remote participation, with recordings available for 90 days.",
                },
              ],
            },
          ],
          es: [
            {
              type: "p",
              runs: [
                {
                  text: "Barranquilla · Uninorte. ",
                  bold: true,
                },
                {
                  text: "El programa académico se realizará en la Universidad del Norte en Barranquilla, y algunas actividades se desarrollarán en distintos espacios culturales de la ciudad.",
                },
              ],
            },
            {
              type: "p",
              runs: [
                {
                  text: "Híbrido. ",
                  bold: true,
                },
                {
                  text: "La conferencia es completamente híbrida. Todas las sesiones se transmitirán en vivo y estarán abiertas a la participación remota, con grabaciones disponibles durante 90 días.",
                },
              ],
            },
          ],
        },
      },
      {
        kind: "people",
        anchor: "team",
        menu: {
          en: "Team",
          es: "Equipo",
        },
        heading: {
          en: "Organizing Committee",
          es: "Comité organizador",
        },
        people: [
          {
            name: "María Cecilia Reyes",
            role: {
              en: "General and Program Co-Chair",
              es: "Directora general y codirectora de programa",
            },
            links: [
              {
                label: "xehreyes.net",
                href: "https://www.xehreyes.net",
              },
              {
                label: "Google Scholar",
                href: "https://scholar.google.com/citations?hl=en&user=5dFD_mgAAAAJ",
              },
              {
                label: "ResearchGate",
                href: "https://www.researchgate.net/profile/Maria-Cecilia-Reyes",
              },
            ],
          },
          {
            name: "Mauricio Vasquez",
            role: {
              en: "Program Co-Chair",
              es: "Codirector de programa",
            },
            links: [
              {
                label: "Google Scholar",
                href: "https://scholar.google.com/citations?user=nNckeLIAAAAJ&hl=es",
              },
              {
                label: "ResearchGate",
                href: "https://www.researchgate.net/profile/Mauricio-Vasquez-4",
              },
            ],
          },
          {
            name: "Mercedes Ortega",
            role: {
              en: "Local Chair",
              es: "Directora local",
            },
            links: [
              {
                label: "Uninorte",
                href: "https://www.uninorte.edu.co/web/departamento-de-humanidades-y-filosofia/mercedes-ortega",
              },
              {
                label: "ResearchGate",
                href: "https://www.researchgate.net/profile/Mercedes-Ortega",
              },
            ],
          },
          {
            name: "Claudia Kozak",
            role: {
              en: "ELO Liaison and Lit(e)Lat Coordinator",
              es: "Enlace con ELO y coordinadora de Lit(e)Lat",
            },
            links: [
              {
                label: "CONICET",
                href: "https://bicyt.conicet.gov.ar/fichas/p/claudia-edith-kozak",
              },
              {
                label: "ResearchGate",
                href: "https://www.researchgate.net/profile/Claudia-Kozak",
              },
            ],
          },
          {
            name: "Nelson Vera",
            role: {
              en: "Art Co-Chair",
              es: "Codirector artístico",
            },
            links: [
              {
                label: "4l3ph",
                href: "https://4l3ph.com/co-creadores-y-guias-de-viaje/",
              },
              {
                label: "Uniandes",
                href: "https://artehum.uniandes.edu.co/profesores/nelson-vera/",
              },
            ],
          },
          {
            name: "Jaime Rodríguez",
            role: {
              en: "Art Co-Chair",
              es: "Codirector artístico",
            },
            links: [
              {
                label: "jaimerodriguezgomez.com",
                href: "https://jaimerodriguezgomez.com/",
              },
              {
                label: "Uniandes",
                href: "https://academia.uniandes.edu.co/AcademyCv/j.rodriguezgomez",
              },
            ],
          },
          {
            name: "Dene Grigar",
            role: {
              en: "ELO Board",
              es: "Junta directiva de ELO",
            },
            links: [
              {
                label: "Wikipedia",
                href: "https://en.wikipedia.org/wiki/Dene_Grigar",
              },
              {
                label: "WSU",
                href: "https://dtc.wsu.edu/people/wsu-profile/dgrigar/",
              },
            ],
          },
          {
            name: "Mark Marino",
            role: {
              en: "ELO Board and Communications",
              es: "Junta directiva y comunicaciones de ELO",
            },
            links: [
              {
                label: "markcmarino.com",
                href: "https://markcmarino.com/wordpress/",
              },
              {
                label: "USC Dornsife",
                href: "https://dornsife.usc.edu/profile/mark-marino/",
              },
            ],
          },
          {
            name: "Anastasia Salter",
            role: {
              en: "ELO Board",
              es: "Junta directiva de ELO",
            },
            links: [
              {
                label: "anastasiasalter.net",
                href: "https://anastasiasalter.net/",
              },
              {
                label: "Google Scholar",
                href: "https://scholar.google.com/citations?user=dKeX0m8AAAAJ&hl=en",
              },
            ],
          },
        ],
      },
      {
        kind: "contact",
        anchor: "contact",
      },
    ],
    preview: "00000000-0000-4000-8000-000000000004",
  },
  pictures: [
    {
      id: "00000000-0000-4000-8000-000000000001",
      file: "uninorte.png",
      description: "Universidad del Norte",
    },
    {
      id: "00000000-0000-4000-8000-000000000002",
      file: "elo.png",
      description: "Electronic Literature Organization",
    },
    {
      id: "00000000-0000-4000-8000-000000000003",
      file: "litelat.png",
      description: "Lit(e)Lat",
    },
    {
      id: "00000000-0000-4000-8000-000000000004",
      file: "library.png",
      description: "Biblioteca Karl C. Parrish Jr., Universidad del Norte",
    },
  ],
};
