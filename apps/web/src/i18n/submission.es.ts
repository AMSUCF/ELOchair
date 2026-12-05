import type { submissionEn } from "./submission.en";

/** Machine-drafted; to be reviewed by the ELO 2027 team. */
export const submissionEs: Record<keyof typeof submissionEn, string> = {
  navMySubmissions: "Mis envíos",
  confSubmitCta: "Enviar una propuesta",

  startTitle: "Empezar una propuesta",
  startIntro: "Puedes guardar un borrador y volver hasta el cierre.",
  startChooseHeading: "Elige un formato",
  startChangeFormat: "Elegir otro formato",
  startFormatCurrent: "Elegido",
  startSignInFirst: "Entra para empezar una propuesta.",
  startFormatChosen: "Formato elegido:",
  startLanguage: "Idioma del resumen",
  startNameHelp:
    "Tu cuenta aún no tiene nombre. Se guarda en tu cuenta y se pone en esta propuesta; después puedes cambiarlo en cualquiera de las dos.",
  startMode: "¿Cómo piensas participar?",
  startOwnRole: "Tu rol en esta propuesta",
  startPeopleRange:
    "Este formato admite de {min} a {max} personas. A las demás las añades en la página siguiente.",
  startPeopleUpTo:
    "Este formato admite hasta {max} personas. A las demás las añades en la página siguiente.",
  startPeopleExactly:
    "Este formato es para {max} personas. A las demás las añades en la página siguiente.",
  startCounts:
    "Los roles de autoría principal y de presentación cuentan para el límite de {max} por persona.",
  capRolesNamed: "Estos roles cuentan para el límite de {max} por persona: {roles}.",
  capFormatNot:
    "Las propuestas de este formato no cuentan para el límite de {max} roles de autoría principal o de presentación por persona.",
  startButton: "Empezar: {format}",
  startClosed: "Esta convocatoria no está abierta a envíos.",

  mode_in_person: "Presencial",
  mode_online: "En línea",
  mode_undecided: "Aún no lo sé",

  contrib_lead: "Autoría principal",
  contrib_presenter: "Presentación",
  contrib_coauthor: "Coautoría",
  contrib_panelist: "Panelista",
  contrib_moderator: "Moderación",
  contrib_status_invited: "Invitación pendiente",
  contrib_status_confirmed: "Confirmada",
  contrib_status_declined: "Rechazada",

  status_draft: "Borrador: aún no enviado",
  status_submitted: "Enviada",
  status_withdrawn: "Retirada",
  status_accepted: "Aceptada",
  status_waitlisted: "En lista de espera",
  status_rejected: "No aceptada",
  status_confirmed: "Confirmada",
  status_published: "Publicada",

  editUntitled: "Propuesta sin título",
  editNotFound: "No encontramos esa propuesta, o no puedes verla.",
  editSignedOutTitle: "Propuesta",
  editNeedSignIn:
    "Entra para leer esta propuesta. Las propuestas solo se muestran a las personas que figuran en ellas, a quienes las revisan y a quienes presiden su congreso.",
  editTitleLabel: "Título",
  editWords: "{count} palabras (entre {min} y {max})",
  editWordsUnder: "{count} palabras: se necesitan al menos {min}",
  editWordsOver: "{count} palabras: se permiten como máximo {max}",
  editWordsMax: "{count} palabras (máximo {max})",
  editTrack: "Eje",
  editTopics: "Temas",
  editLanguage: "Idioma del resumen",
  editNone: "Ninguno",
  editPeople: "Personas",
  editOwnerNote: "quien la creó",
  entryGuideOwner:
    "Esto es lo que el programa imprimirá sobre cada persona: lo mantienes aquí, y quien haya confirmado puede corregir lo suyo.",
  entryGuideCoauthor:
    "Esto es lo que el programa imprimirá sobre cada persona: lo mantiene quien creó la propuesta, y tú puedes corregir lo tuyo.",
  entryGuideInvitee:
    "Esto es lo que el programa imprimirá sobre cada persona: lo mantiene quien creó la propuesta, y podrás corregir lo tuyo cuando hayas confirmado.",
  entryGuideChair:
    "Esto es lo que el programa imprimirá sobre cada persona: lo mantiene quien creó la propuesta, y quien haya confirmado puede corregir lo suyo.",
  entryGuideClosed:
    "Esto es lo que el programa imprimirá sobre cada persona. Ya no se puede cambiar aquí.",
  entryNoName: "Aún sin nombre",
  entryNoBio: "Aún sin biografía.",
  entryWords: "{count} palabras",
  entryWordsOfMax: "{count} palabras, de {max} como máximo",
  entrySavedBy: "Guardado por última vez por {name} el {when}.",
  entrySavedByYou: "Guardado por última vez por ti el {when}.",
  entrySavedAt: "Guardado por última vez el {when}.",
  entryEdit: "Editar nombre, biografía y enlace",
  entryFormFor: "Nombre, institución, biografía y enlace: {name}",
  entryName: "Nombre, tal como debe aparecer en el programa",
  entryBio: "Biografía (opcional)",
  entryBioHelp: "Una sola biografía, en el idioma en que la escribas.",
  entryBioHelpMax:
    "Una sola biografía, en el idioma en que la escribas, de {max} palabras como máximo.",
  entryLink: "Enlace a un portafolio o sitio web (opcional)",
  entryLinkHelp: "Una sola dirección web que empiece por https://",
  entryBioOver:
    "Esta biografía tiene {count} palabras: {over} más que las {max} que el congreso permite ahora. Acórtala con «Editar nombre, biografía y enlace», aquí.",
  entryUseAccount: "Usar lo que dice mi cuenta",
  entryUseAccountHelp:
    "Aquí falta algo. «Usar lo que dice mi cuenta» rellena lo que está vacío (tu nombre, tu institución, tu biografía) con lo que dice tu cuenta, y no sustituye nada de lo que ya está escrito aquí. Lo lees antes de guardarlo.",
  entryAccountFilled:
    "Lo que estaba vacío aquí se ha rellenado con lo que dice tu cuenta. Léelo y pulsa Guardar.",
  entryAccountNothing:
    "Tu cuenta no tiene nada para lo que está vacío aquí. Escríbelo aquí, o añádelo antes en «Tu cuenta».",
  entrySave: "Guardar",
  entryCancel: "Cancelar",
  entryNoChanges: "No hay cambios que guardar.",
  entrySaved: "Se guardó lo que el programa imprimirá sobre {name}.",
  entryNameRequired: "Escribe el nombre tal como debe aparecer.",
  entryNameInvalid:
    "Este nombre no se puede guardar así. Usa una sola línea con al menos una letra o un número, como máximo {max} caracteres, sin caracteres de formato ocultos.",
  entryAffiliationInvalid:
    "Esta institución no se puede guardar así. Usa una sola línea con al menos una letra o un número, como máximo {max} caracteres, sin caracteres de formato ocultos.",
  entryBioInvalid:
    "Esta biografía no se puede guardar así. Usa texto sin formato, de {max} caracteres como máximo.",
  entryLinkInvalid:
    "Escribe una sola dirección web completa que empiece por https://, como https://example.org/portafolio, sin nombre de usuario ni contraseña.",
  entryLinkTooLong: "Esta dirección es demasiado larga: como máximo {max} caracteres.",
  entryRestored:
    "Lo que escribiste aquí y no guardaste se restauró desde este dispositivo. Revísalo y guarda.",
  entryNewer:
    "Estos datos se guardaron de nuevo después de que escribieras lo que está en el formulario de abajo. Lo que escribiste no ha reemplazado nada. Elige:",
  entrySavedNow: "Guardado ahora:",
  entryUseSaved: "Usar lo guardado",
  entryKeepTyped: "Conservar lo que escribí",
  entryUsedSaved: "Lo guardado se queda. Lo que habías escrito se ha quitado.",
  entryKeptTyped:
    "Lo que escribiste está en el formulario y aún no se ha guardado. Pulsa Guardar para reemplazar con ello lo guardado.",
  entryChooseFirst: "Elige primero arriba: usar lo guardado o conservar lo que escribiste.",
  entryBioAll: "Mostrar todo",
  entryBioLess: "Mostrar menos",
  entryStale:
    "Esta propuesta cambió en otro lugar y se ha vuelto a cargar. Lo que escribiste sigue en el formulario: revísalo y guarda de nuevo.",
  peopleNeedsMore:
    "Esta propuesta tiene {count} de las {min} personas que necesita. Añade {missing} más antes de enviarla.",
  peopleNeedsMoreSubmitted:
    "Esta propuesta tiene {count} de las {min} personas que necesita. Sigue enviada, y quienes presiden la ven como incompleta: añade {missing} más.",
  peopleOfMax: "Esta propuesta tiene {count} de las {max} personas que puede tener.",
  peopleFull: "Esta propuesta ya tiene las {max} personas que puede tener.",
  peopleOnlyOne: "Este formato es para una sola persona.",
  editAddPerson: "Añadir a una persona",
  editAddPersonHow:
    "Escribe su dirección de correo. Recibe una invitación por correo, y figura en la propuesta cuando confirma.",
  editAddClose: "Cerrar",
  editCheckAddress: "Comprobar esta dirección",
  addressChecking: "Comprobando la dirección…",
  addressCheck_account:
    "Esta dirección ya tiene una cuenta en ELOchair. Recibirá la invitación por correo y la verá al entrar.",
  addressCheck_no_account:
    "Ninguna cuenta usa todavía esta dirección. Recibirá una invitación por correo, y creará su cuenta al aceptarla.",
  addressCheck_test_person:
    "Es uno de los usuarios de prueba de este congreso. No se envía ningún correo: la invitación se guarda en la página «Usuarios de prueba».",
  addressCheckYou: "Esta es tu propia dirección: ya estás en esta propuesta.",
  addressCheckConfirmed: "Esta persona ya está en esta propuesta, y ha confirmado.",
  addressCheckInvited: "Esta persona ya está en esta propuesta: su invitación espera respuesta.",
  addressCheckInvalid: "Escribe primero una dirección de correo completa, como nombre@example.org.",
  addressCheckLimited:
    "Demasiadas comprobaciones por ahora. Inténtalo dentro de unos minutos; puedes enviar la invitación sin comprobar.",
  editRoleNotOffered:
    "{name} tiene el rol «{role}», que este formato no ofrece. Elige uno de los roles de la lista.",
  editEmail: "Correo electrónico",
  editName: "Nombre (opcional)",
  editAffiliation: "Institución (opcional)",
  editRole: "Rol",
  editInviteLang: "Idioma del correo de invitación",
  editInviteSend: "Enviar invitación",
  editInviteSent: "Invitación enviada.",
  editRemoved: "Quitaste a {name} de esta propuesta.",
  editRemove: "Quitar",
  editResend: "Reenviar invitación",
  editMoveUp: "Subir",
  editMoveDown: "Bajar",
  editSaveDraft: "Guardar borrador",
  editSaveChanges: "Guardar cambios",
  editSaved: "Guardado.",
  editSubmit: "Enviar propuesta",
  editSubmitted: "Enviada. Quienes confirmaron recibirán un acuse de recibo.",
  editUnsubmit: "Volver a borrador",
  editWithdraw: "Retirar",
  editWithdrawConfirm: "¿Retirar esta propuesta? No se puede deshacer.",
  editWithdrawOver:
    "Esta propuesta ya no se puede retirar aquí. Para retirarla, escribe a {email}.",
  chairTakingPart: "Participación",
  chairSubmittedAt: "Enviada",
  chairUpdatedAt: "Último cambio",
  editDelete: "Eliminar borrador",
  editDeleteConfirm: "¿Eliminar este borrador? Se cancelarán las invitaciones pendientes.",
  editStale:
    "Esta propuesta cambió en otro lugar, por ejemplo cuando alguien respondió a una invitación. Carga la versión más reciente para continuar.",
  editStaleDirty:
    "Tus cambios sin guardar siguen en el formulario. Puedes conservarlos sobre la versión más reciente o descartarlos.",
  editStaleKeep: "Cargar la versión más reciente y conservar mis cambios",
  editStaleDiscard: "Descartar mis cambios y cargar la versión más reciente",
  editReload: "Cargar la versión más reciente",
  editReloaded: "Se cargó la versión más reciente.",
  editReloadedKept:
    "Se cargó la versión más reciente y se conservaron tus cambios. Revísalos y guarda.",
  editLeaveUnsaved: "Tienes cambios sin guardar. ¿Salir de esta página sin guardarlos?",
  editActionFor: "{action}: {name}",
  editClosed: "La convocatoria cerró: esta propuesta ya no se puede editar.",
  editUnsaved: "Tienes cambios sin guardar.",
  unsavedRestored:
    "Tus cambios sin guardar se restauraron desde este dispositivo. Revísalos y guarda.",
  unsavedRestoredStale: "Tus cambios sin guardar se restauraron desde este dispositivo.",
  unsavedDiscard: "Descartar los cambios sin guardar",
  unsavedDiscarded: "Cambios sin guardar descartados.",
  editAgreements: "Antes de enviar, lee y acepta:",
  invAgreements: "Antes de confirmar, lee y acepta:",
  editAgree: "Acepto: {title}",
  editRead: "Leer",
  editErrors: "Corrige lo siguiente antes de enviar:",
  formErrors: "Corrige lo siguiente:",
  editReadOnly: "Solo quien creó la propuesta puede editarla.",
  editWithdrawn: "Esta propuesta se retiró. Aquí se puede leer, y ya no se puede cambiar.",
  editReadOnlyCoauthor:
    "Solo quien creó la propuesta puede editarla. En Personas puedes corregir lo que imprimirá sobre ti.",
  editInviteeIntro: "Te han invitado a participar en esta propuesta.",
  reviewIntro: "Estás leyendo esta propuesta como una de las personas que la revisan.",
  reviewNamesHidden: "La revisión es anónima: no se muestran los nombres de quienes la presentan.",
  reviewGuidelines: "Pautas para quienes revisan",
  editLeave: "Dejar esta propuesta",
  editLeaveConfirm: "¿Dejar esta propuesta? Se avisará a quien la creó.",
  editConfirm: "Confirmar mi participación",
  editDecline: "Rechazar",
  editDeadline: "Los envíos cierran el {date}.",
  editDeadlinePast: "Los envíos cerraron el {date}.",
  editDeadlineYours: "tu hora: {when}",
  editDeadlineSoon: "Los envíos cierran en {hours} horas.",
  editYes: "Sí",
  editNo: "No",

  selfIdTitle: "Tu texto anonimizado podría identificarte",
  selfIdIntro: "Quienes revisan lo leen sin nombres. Considera reformular:",
  selfId_name: "{where} menciona el nombre de una persona autora.",
  selfId_citation: "{where} cita a una persona autora por su apellido.",
  selfId_affiliation: "{where} nombra la institución de una persona autora.",
  selfId_email: "{where} contiene el correo de una persona autora.",
  selfId_orcid: "{where} contiene el ORCID de una persona autora.",
  selfId_url: "{where} enlaza al sitio de una persona autora.",
  selfIdWhere_title: "El título",
  selfIdWhere_abstract: "El resumen",
  selfIdWhere_field: "Un campo",

  capNote:
    "Tienes {count} de un máximo de {max} roles de autoría principal o presentación en propuestas enviadas.",
  capOver:
    "Tienes {count} roles de autoría principal o presentación; como máximo {max} pueden estar en el programa. Si se aceptan más, la coordinación te pedirá que elijas.",
  capNoteDraft:
    "Si envías esta propuesta, tendrás {count} de un máximo de {max} roles de autoría principal o presentación en propuestas enviadas.",
  capOverDraft:
    "Si envías esta propuesta, tendrás {count} roles de autoría principal o presentación; como máximo {max} pueden estar en el programa. Si se aceptan más, la coordinación te pedirá que elijas.",
  missingBios:
    "Algunas personas aún no tienen biografía. Añádela en Personas, con «Editar nombre, biografía y enlace» junto a esa persona.",
  longBios:
    "Algunas biografías superan las {max} palabras. Acorta cada una en Personas, con «Editar nombre, biografía y enlace» junto a esa persona.",

  issue_too_few_words: "Se necesitan al menos {min} palabras (ahora {count}).",
  issue_too_many_words: "Se permiten como máximo {max} palabras (ahora {count}).",
  aboutWorkTitle: "Sobre la obra",
  aboutWorkIntro:
    "The NEXT, el archivo de ELO, describe cada obra con estos términos. Lo que digas aquí puede pasar al archivo sin que nadie lo vuelva a escribir. Todas las preguntas de esta parte son opcionales.",
  termsChosen: "Elegidos",
  termsNone: "Aún no hay nada elegido.",
  termsRemove: "Quitar {term}",
  termsRemoveShort: "Quitar",
  termsFind: "Buscar un término",
  termsFindHelp: "Escribe parte de un término o de su definición.",
  termsShowAll: "Mostrar los {n}",
  termsHideAll: "Ocultar la lista",
  termsShown: "{n} a la vista",
  termsType: "Añadir un término",
  termsTypeHelp:
    "Escríbelo y pulsa Intro, o toma una sugerencia. Lo que escribas se guarda tal como lo escribiste.",
  termsAdd: "Añadir",
  termsAdded: "Añadido: {term}",
  termsRemoved: "Quitado: {term}",
  termsAlready: "Ya está en la respuesta: {term}",
  termsSuggestions: "Sugerencias: {n}",
  termsNoSuggestion: "Ninguna sugerencia coincide. «Añadir» guarda lo que escribiste.",
  termsFull: "Es lo máximo que admite esta respuesta ({max}).",
  issue_too_many_terms: "Como máximo {max} términos (ahora {count}).",
  issue_term_too_long: "Un término tiene como máximo {max} caracteres.",
  issueLabel_too_many_terms: "Demasiados términos",
  issueLabel_term_too_long: "Un término es demasiado largo",
  entityTitle: "En la creación de esta obra",
  entityEdit: "Decir qué hizo {name} en la creación de la obra",
  entityType: "{name} es",
  entityPerson: "Una persona",
  entityGroup: "Un grupo",
  entityUnsaid: "Sin indicar",
  entityCountry: "País de origen",
  entityCreditedAs: "Figura como",
  entityCreditedHelp: "Solo si la obra los acredita con otro nombre que el de arriba.",
  entityRoles: "Qué hicieron",
  entityRolesHelp: "Elige hasta {max}, aquí y en «Otro papel».",
  entityAnotherRole: "Otro papel",
  entityFindRole: "Buscar un papel",
  entityFindRoleHelp: "Escribe parte de su nombre, en inglés como está en la lista.",
  entityAnotherRoleHelp:
    "La lista completa de papeles que usa el archivo (los relatores de la Biblioteca del Congreso).",
  entityPrimary: "Principal responsable de esta obra",
  entityPrimaryHelp: "Solo una persona: al guardar, deja de serlo quien lo fuera.",
  entitySave: "Guardar lo que hicieron",
  entityCancel: "Cancelar",
  entitySaved: "Se guardó lo que hizo {name} en la creación de la obra.",
  entityStale:
    "Alguien cambió esto mientras tanto. La página lo muestra como está ahora: míralo y vuelve a guardar si sigue siendo correcto.",
  entityFailed: "No se pudo guardar. No se cambió nada.",
  entityLead: "principal responsable",
  entityCredited: "figura como {name}",
  worksTitle: "Obras para The NEXT",
  worksGuide:
    "Lo que dijeron las y los artistas sobre sus obras y sobre quién las hizo, con los nombres de campo de ELMS, el esquema de The NEXT, el archivo de ELO: para que el archivo lo tome sin que nadie lo vuelva a escribir.",
  worksNone: "Ningún formato de este congreso pregunta por la obra con los términos del archivo.",
  worksNoAccess: "Solo quienes presiden el congreso pueden abrir esta página.",
  worksExportTitle: "Descargar",
  worksCount: "Obras enviadas: {all}. Aceptadas: {accepted}.",
  worksDownload_all_csv: "Todas las obras, en CSV",
  worksDownload_all_json: "Todas las obras, en JSON",
  worksDownload_accepted_csv: "Obras aceptadas, en CSV",
  worksDownload_accepted_json: "Obras aceptadas, en JSON",
  worksOwnNote:
    "Tus propias propuestas, y aquellas con las que tienes un conflicto, no están en lo que descargas.",
  worksReconcileTitle: "Términos por conciliar",
  worksReconcileIntro:
    "Términos que la gente escribió y no están en ninguna lista, con cuántas obras tienen cada uno. No se distinguen mayúsculas de minúsculas.",
  worksReconcileNone: "Todos los términos escritos están en alguna lista.",
  worksTermOne: "1 obra",
  worksTermMany: "{n} obras",
  issue_required: "Este campo es obligatorio.",
  issue_empty_title: "El título es obligatorio.",
  issue_team_size: "Este formato requiere entre {min} y {max} personas (ahora {count}).",
  issue_no_lead: "Alguien debe tener la autoría principal.",
  issue_multiple_leads: "Solo una persona puede tener la autoría principal.",
  issue_lead_unconfirmed: "La persona con la autoría principal debe haber confirmado.",
  issue_no_lead_as: "Alguien debe tener el rol «{role}».",
  issue_multiple_leads_as: "Solo una persona puede tener el rol «{role}».",
  issue_lead_unconfirmed_as: "La persona con el rol «{role}» debe haber confirmado.",
  issue_role_not_offered: "Este formato no ofrece ese rol. Elige uno de la lista.",
  issue_contributor_name_missing:
    "Cada persona necesita un nombre. Añádelo en Personas, con «Editar nombre, biografía y enlace» junto a esa persona.",
  issue_unknown_language: "Elige uno de los idiomas del congreso.",
  issue_too_long: "Demasiado largo (como máximo {max} caracteres).",
  issue_locked: "El formato solo puede cambiar mientras sea un borrador.",
  issue_agreements_required: "Acepta todos los acuerdos.",
  issue_already_contributor: "Esa persona ya figura en la propuesta.",
  issue_declined_cannot_reinvite: "Esa persona rechazó y no puede ser invitada de nuevo.",
  issue_cannot_be_invited: "Esa dirección no se puede invitar.",
  issue_test_people_only:
    "Una propuesta de prueba solo admite usuarios de prueba. Invita a uno con la dirección que aparece en la página «Usuarios de prueba».",
  issue_owner_cannot_be_removed: "No se puede quitar a quien creó la propuesta.",
  issue_unknown_field: "Este formato no tiene ese campo.",
  issue_out_of_range: "Escribe un número entre {min} y {max}.",
  issue_out_of_range_min: "Escribe un número igual o mayor que {min}.",
  issue_out_of_range_max: "Escribe un número igual o menor que {max}.",
  issue_not_integer: "Escribe un número entero.",
  issue_too_many_files: "Aquí caben como máximo {max} (ahora hay {count}). Quita uno.",
  issue_file_kind_not_taken:
    "Algunas imágenes de aquí ({count}) son de un tipo que este campo ya no admite. Quítalas y añádelas de nuevo en un tipo que admita.",
  issue_file_too_large:
    "Algunas imágenes de aquí ({count}) pesan más de lo que este campo admite ahora ({max} MB como máximo). Quítalas y añade copias más pequeñas.",

  // Imágenes en el formulario de una propuesta (spec 05, §1.5).
  filesLimitOne: "Una imagen ({kinds}), de hasta {megabytes} MB.",
  filesLimitMany: "Hasta {max} imágenes ({kinds}), de hasta {megabytes} MB cada una.",
  filesKinds2: "{a} o {b}",
  filesKinds3: "{a}, {b} o {c}",
  filesGuideAll:
    "Los datos ocultos de una imagen, como el lugar donde se tomó, se eliminan al añadirla; lo que la imagen muestra te toca comprobarlo a ti, y la verán las personas que figuran en esta propuesta, quienes presiden el congreso y quienes la revisan.",
  filesGuideNotReviewers:
    "Los datos ocultos de una imagen, como el lugar donde se tomó, se eliminan al añadirla; lo que la imagen muestra te toca comprobarlo a ti, y la verán las personas que figuran en esta propuesta y quienes presiden el congreso, pero no quienes la revisan, que no saben quién la presenta.",
  filesGuideAnonymized:
    "Los datos ocultos de una imagen, como el lugar donde se tomó, se eliminan al añadirla; lo que la imagen muestra te toca comprobarlo a ti, y la verán las personas que figuran en esta propuesta, quienes presiden el congreso y quienes la revisan: quienes revisan no saben quién la presenta, así que no muestres nada que te nombre.",
  filesNone: "Aún no hay ninguna imagen.",
  filesCount: "{count} de {max} añadidas.",
  filesFull: "Este campo ya tiene todas las imágenes que admite. Quita una para añadir otra.",
  filesFullOne: "Este campo admite una imagen. Quítala para añadir otra.",
  filesChoose: "Elige una imagen",
  filesDescribe: "Qué muestra la imagen",
  filesDescribeHelp:
    "Una línea. Se lee en voz alta en lugar de la imagen a quienes no pueden verla.",
  filesAdd: "Añadir esta imagen",
  filesSending: "Enviando la imagen…",
  filesAdded: "Imagen añadida.",
  filesRemove: "Quitar",
  filesRemoveConfirm:
    "¿Quitar de la propuesta la imagen «{says}»? No se puede recuperar: para tenerla otra vez tendrías que añadirla de nuevo.",
  filesRemoved: "Imagen quitada.",
  filesRequiredKept:
    "Una propuesta enviada tiene que conservar una imagen aquí. Para cambiarla, devuelve la propuesta a borrador, cambia la imagen y envíala de nuevo.",
  filesStale:
    "Esta propuesta se cambió en otro lugar, así que no se hizo nada con sus imágenes. Carga la última versión al principio de la página e inténtalo de nuevo.",
  filesDetails: "{kind}, {width} × {height} píxeles, {size}",
  filesSizeMB: "{size} MB",
  filesSizeKB: "{size} KB",
  filesSave: "Guardar esta imagen",
  filesNeedFile: "Elige primero una imagen.",
  filesNeedDescription: "Di qué muestra la imagen.",
  filesTooLargeSize:
    "Este archivo ocupa {size} MB. Aquí una imagen puede ocupar {megabytes} MB como máximo.",
  filesTooLarge:
    "Este archivo es demasiado grande. Aquí una imagen puede ocupar {megabytes} MB como máximo.",
  filesNotPicture:
    "Esto no es una imagen que la aplicación pueda leer. Admite imágenes JPEG, PNG y WebP: una en otro formato (HEIC, GIF, SVG, un PDF) hay que guardarla antes en uno de esos.",
  filesKindNotTaken: "Este campo solo admite imágenes {kinds}.",
  filesTooManyPixels:
    "Esta imagen tiene demasiados píxeles: {megapixels} millones como máximo. Guarda una copia más pequeña y añade esa.",
  filesAnimated: "Esta imagen está animada. Añade una imagen fija.",
  filesEmpty: "Este archivo está vacío.",
  filesFieldFull: "Este campo ya tiene todas las imágenes que admite ({max}). Quita una primero.",
  filesProposalFull:
    "Esta propuesta ya tiene todas las imágenes que una propuesta puede tener: {maxFiles} archivos, o {maxMegabytes} MB en total. Quita una primero.",
  filesSlow:
    "La imagen no llegó a tiempo. Inténtalo de nuevo, con una conexión más estable si puedes.",
  filesRateLimited:
    "Se enviaron demasiadas imágenes en poco tiempo. Espera {minutes} minutos e inténtalo de nuevo.",
  filesBusy: "El sitio está ocupado con otras imágenes. Inténtalo de nuevo en un momento.",
  filesUnavailable:
    "Este sitio no puede recibir imágenes en este momento. Escribe a {email}, por favor.",
  filesDescriptionRefused:
    "Escribe qué muestra la imagen en una sola línea de hasta {characters} caracteres.",
  filesShowLarge: "Ver más grande",
  filesShowSmall: "Ver más pequeña",
  filesLength: "{count} de {max} caracteres",
  filesTooLong:
    "Sobran {over}: tiene {count} caracteres y el máximo es {characters}. Acórtala y añade la imagen.",
  filesDescriptionKept:
    "Lo que escribiste aquí antes se guardó en este dispositivo. La imagen no: elígela otra vez.",
  filesSignedOut:
    "Tu sesión ha terminado, así que no se hizo nada. Vuelve a iniciar sesión al principio de esta página, con el código del correo: la imagen que elegiste y todo lo que escribiste siguen como están. Después inténtalo de nuevo.",
  filesSignInHere:
    "Tu sesión ha terminado. Vuelve a iniciar sesión aquí, con el código del correo, y esta página sigue como está, con la imagen que elegiste y todo lo que escribiste. Si usas el enlace del correo, la página se abre de nuevo con lo que escribiste, y eliges la imagen otra vez.",
  filesSignedInAgain: "Has vuelto a iniciar sesión y no se perdió nada. Sigue donde estabas.",
  filesNotYours:
    "Esta propuesta ya no se puede cambiar desde esta página, así que no se hizo nada con sus imágenes: puede que se haya retirado o decidido desde que la abriste. Vuelve a cargar la página para ver cómo está.",
  filesGone:
    "Esta propuesta, o esta pregunta de su formulario, ya no existe, así que no se hizo nada. Vuelve a cargar la página para ver cómo está la propuesta.",
  filesPageOld:
    "Esta página es más antigua que el sitio, y la imagen no se envió como el sitio la recibe ahora. Vuelve a cargar la página y añade la imagen otra vez: lo que escribiste se conserva. Si vuelve a pasar, escribe a {email}.",
  filesWouldBreak:
    "Esta propuesta ya está enviada y este cambio la dejaría incompleta, así que no se cambió nada. El formulario dice qué faltaría.",
  filesNoConnection:
    "No se pudo llegar al sitio, así que no se hizo nada: la conexión se perdió por el camino. Revisa tu conexión e inténtalo de nuevo.",
  filesBeforeSite:
    "El servidor que está delante del sitio rechazó este archivo antes de que llegara al sitio, por ser demasiado grande para él. Prueba con una imagen más pequeña, y dile a {email} qué tamaño tenía.",
  filesUnreachable:
    "El sitio no responde en este momento, así que no se hizo nada. Inténtalo de nuevo dentro de unos minutos.",
  filesDailyLimit:
    "Has añadido todas las imágenes que una persona puede añadir en un día ({dailyMegabytes} MB, contando las que quitaste después). Inténtalo de nuevo mañana; si necesitas más antes, escribe a {email}.",
  filesTooSlow:
    "La imagen tardó demasiado en prepararse, así que no se añadió. Guarda una copia más pequeña y añade esa.",
  filesFailed:
    "Algo falló en el sitio, no en tu imagen, y no se hizo nada. Inténtalo de nuevo dentro de unos minutos; si vuelve a pasar, escribe a {email}.",
  issue_generic: "Revisa este valor.",
  // La misma frase que tiene la ficha de una persona para su enlace (entryLinkInvalid).
  issue_wrong_kind_url:
    "Escribe una sola dirección web completa que empiece por https://, como https://example.org/portafolio, sin nombre de usuario ni contraseña.",
  issue_wrong_kind_number: "Escribe un número.",
  issue_unknown_option: "Elige una de las respuestas que se ofrecen.",
  issue_unknown_track: "Elige uno de los ejes del congreso, o ninguno.",
  issue_unknown_topic: "Elige entre los temas del congreso.",
  issue_unknown_type: "Elige uno de los formatos del congreso.",
  issue_profile_name_required: "Escribe tu nombre.",
  issue_profile_name_invalid:
    "Este nombre no se puede guardar así. Usa una sola línea con al menos una letra o un número, como máximo {max} caracteres, sin caracteres de formato ocultos.",
  issue_profile_affiliation_invalid:
    "Esta institución no se puede guardar así. Usa una sola línea con al menos una letra o un número, como máximo {max} caracteres, sin caracteres de formato ocultos.",
  issue_profile_pronouns_invalid:
    "Estos pronombres no se pueden guardar así. Usa una sola línea con al menos una letra, como máximo {max} caracteres, sin caracteres de formato ocultos.",
  issue_profile_orcid:
    "Un identificador ORCID son cuatro grupos de cuatro cifras separados por guiones, como 0000-0002-1825-0097. El último carácter puede ser una X.",
  issue_profile_bio_invalid:
    "Esta biografía no se puede guardar así. Usa texto sin formato, de {max} caracteres como máximo.",
  issue_choose_country: "Elige un país de la lista o deja el campo vacío.",
  issue_choose_language:
    "Elige un idioma de la lista, o escribe su nombre o su código ISO 639 y pulsa Añadir. Para no añadir ninguno, vacía el campo.",

  myTitle: "Mis envíos",
  myEmpty: "Aún no tienes propuestas.",
  myNeedSignIn: "Entra para ver tus propuestas.",
  myInvitations: "Invitaciones que esperan tu respuesta",
  myOpen: "Abrir",

  profileTitle: "Tu perfil",
  profileName: "Tu nombre, tal como debe aparecer",
  profileAffiliation: "Institución",
  profileCountry: "País",
  profileCountryHelp: "Empieza a escribir y elige tu país de la lista.",
  profileLanguages: "Idiomas en los que trabajas",
  profileLanguagesHelp:
    "Empieza a escribir y elige un idioma de la lista, o escribe su nombre y pulsa Añadir. Un idioma que no esté en la lista se puede añadir con su código ISO 639, como nah. Puedes añadir hasta {max}.",
  profileLanguagesFull:
    "Has elegido {max} idiomas, el máximo de un perfil. Quita uno para añadir otro.",
  profileLanguagesMail:
    "Los correos que recibes se escriben en el primero de los idiomas de esta lista que sea español, inglés o portugués. Si ninguno de ellos está en la lista, se escriben en el idioma en que usaste este sitio por última vez.",
  profileLanguagesChosen: "Idiomas que has elegido",
  profileAdd: "Añadir",
  profileLanguageAdd: "Añadir idioma",
  profileRemove: "Quitar",
  profileLanguageRemove: "Quitar {language}",
  profileLanguageAdded: "{language} está en tu lista.",
  profileLanguageRemoved: "{language} ya no está en tu lista.",
  profilePronouns: "Pronombres (opcional)",
  profileOrcid: "ORCID (opcional)",
  profileBio: "Biografía en {lang}",
  profileBioHelp:
    "Una propuesta que crees toma la biografía de su propio idioma como punto de partida de la tuya. Después la propuesta guarda la suya, que se cambia en la página de la propuesta.",
  profileSave: "Guardar perfil",
  profileSaving: "Guardando…",
  profileNoChanges: "No hay cambios que guardar.",
  profileSaved: "Perfil guardado.",
  profileConflict:
    "Tu perfil se guardó en otro lugar después de que escribieras estos cambios en este dispositivo. El formulario muestra la versión guardada. Puedes volver a poner tus cambios sobre ella o descartarlos.",
  profileConflictEmpty: "(vacío)",
  profileConflictKeep: "Volver a poner mis cambios en el formulario",
  profileConflictDiscard: "Descartar mis cambios y conservar la versión guardada",
  profileConflictKept: "Tus cambios están de nuevo en el formulario. Revísalos y guarda.",

  invTitle: "Invitación a una propuesta",
  invIntro: "{owner} te ha incluido con el rol de {role} en una propuesta para {conference}.",
  invFormat: "Formato",
  invProposal: "Propuesta",
  invCapCounts:
    "Este rol cuenta para el límite de {max} roles de autoría principal o presentación. Si confirmas, tendrías {count}.",
  invCapNot: "Este rol no cuenta para el límite de roles de presentación.",
  invYourName: "Tu nombre",
  invNameHelp: "Tu propio nombre, para tu cuenta.",
  invNameOwnerTyped:
    "Esta propuesta te nombra como «{name}». Cuando hayas confirmado, podrás corregirlo en la página de la propuesta.",
  invNameRequired: "Escribe tu nombre para confirmar.",
  invNameInvalid:
    "Usa letras o números, como máximo {max} caracteres, sin caracteres de formato ocultos.",
  invConfirmedInApp: "Tu participación está confirmada. Se avisó a quien creó la propuesta.",
  invLeft: "Dejaste esta propuesta. Se avisó a quien la creó.",
  invWithdrawn: "Esta propuesta fue retirada. Aún puedes rechazar la invitación.",
  invConfirmed:
    "Gracias: tu participación está confirmada. Entra cuando quieras para completar tu perfil.",
  invDeclined: "Rechazaste. No figurarás en esta propuesta.",
  invClosed: "La convocatoria cerró. Aún puedes rechazar.",
  invInvalid: "Este enlace de invitación caducó o ya se usó.",

  manageTitle: "Gestionar el congreso",
  manageMenuLabel: "Gestión del congreso",
  manageAllConferences: "Tus congresos",
  managedTitle: "Congresos que gestionas",
  managedNone: "No gestionas ningún congreso.",
  managedNeedSignIn: "Entra para ver los congresos que gestionas.",
  submissionsTitle: "Envíos",
  backToSubmissions: "Volver a los envíos",
  manageNoAccess: "No coordinas este congreso.",
  manageCsv: "Descargar propuestas (CSV)",
  manageContribCsv: "Descargar personas (CSV)",
  manageFilters: "Filtros",
  manageApply: "Aplicar filtros",
  manageStatus: "Estado",
  manageType: "Formato",
  manageAll: "Todos",
  manageSearch: "Buscar en títulos",
  manageReceived: "Propuestas recibidas: {n}",
  manageShowing: "Se muestran {shown} de {total}",
  manageShowMore: "Mostrar más",
  manageListChanged:
    "La lista cambió desde que se cargó. Recarga la página para verla como está ahora.",
  manageExcluded: "{n} que no puedes gestionar (propias o en conflicto)",
  manageShortAddress: "Dirección corta: {address}",
  manageCountsNote:
    "«Propuestas recibidas» cuenta todas las propuestas que se enviaron, también las que se retiraron después. En consideración ahora: {submitted}; la lista de Envíos se abre con estas. Los «borradores en curso» son propuestas que se empezaron y nunca se enviaron.",
  manageDrafts: "{n} borradores en curso",
  manageIncomplete: "{n} incompletas",
  managePending: "{n} con invitaciones pendientes",
  manageSelfId: "{n} con avisos de autoidentificación",
  manageOverCap: "{n} personas por encima del límite de presentaciones",
  manageNoChair: "{n} que ninguna persona coordinadora puede gestionar",
  manageIssues: "Problemas",
  phaseTitle: "Fase del congreso",
  phaseNow: "El congreso está en la fase «{phase}».",
  phaseNext: "Pasar a «{phase}»",
  phaseBack: "Volver a «{phase}»",
  phaseAskNext: "¿Pasar el congreso a «{phase}»?",
  phaseAskBack: "¿Devolver el congreso a «{phase}»?",
  phaseDoNext: "Sí, pasarlo",
  phaseDoBack: "Sí, devolverlo",
  phaseCancel: "Cancelar",
  phaseReason: "Motivo para volver atrás",
  phaseReasonHint: "Una línea. Queda registrado con el cambio.",
  phaseReasonNeeded: "Escribe el motivo en una línea, con al menos una letra o un número.",
  phaseMoved: "El congreso está ahora en la fase «{phase}».",
  phaseOutdated: "La fase no se cambió: ya había cambiado. Aquí se muestra como está ahora.",
  phaseNoAccess: "Solo quienes presiden este congreso pueden cambiar su fase.",
  phaseUnconfirmed: "El servidor no confirmó el cambio. Inténtalo de nuevo.",
  phaseDoes_draft:
    "El congreso queda oculto para todo el mundo salvo para quienes lo presiden y los agentes que hayan configurado para él, y nadie puede iniciar, editar, enviar ni retirar una propuesta; cada persona sigue viendo sus propias propuestas.",
  phaseDoes_cfp_open:
    "El congreso es público, y se pueden iniciar, editar y enviar propuestas entre las fechas de apertura y de cierre que figuran en la configuración. En esta fase, quienes revisan no pueden abrir las propuestas que tienen asignadas, y no se puede registrar ninguna decisión.",
  phaseDoes_reviewing:
    "La convocatoria está cerrada digan lo que digan las fechas: nadie puede iniciar, editar ni enviar una propuesta, ni confirmar una invitación, pero una propuesta enviada todavía se puede retirar. Quienes revisan pueden abrir las propuestas que tienen asignadas, y se les avisa por correo de las que ya lo estaban, con la frecuencia que cada cual haya elegido; en esta fase escriben, envían y cambian sus revisiones. La presidencia puede registrar decisiones, lo que no avisa a nadie; en esta fase no se pueden enviar.",
  phaseDoes_deciding:
    "La convocatoria está cerrada, y una propuesta enviada todavía se puede retirar. Las revisiones ya no se pueden escribir ni cambiar: quienes revisan siguen leyendo las propuestas que tienen asignadas y sus propias revisiones. La presidencia puede registrar una decisión en la página de cada propuesta, y enviar las decisiones desde la página Decisiones: enviarlas avisa a las personas autoras.",
  phaseDoes_confirming:
    "La convocatoria está cerrada y una propuesta enviada ya no se puede retirar. Las revisiones ya no se pueden escribir ni cambiar, y la presidencia todavía puede registrar decisiones y enviarlas.",
  phaseDoes_scheduling:
    "Lo que cada persona puede hacer es lo mismo que en «{confirming}»: la convocatoria está cerrada y una propuesta enviada no se puede retirar; la lista de congresos muestra la nueva fase.",
  phaseDoes_published:
    "Esto todavía no publica nada: lo que cada persona puede hacer es lo mismo que en «{confirming}», y la lista de congresos muestra la nueva fase.",
  phaseDoes_archived:
    "Esto todavía no oculta ni elimina nada: lo que cada persona puede hacer es lo mismo que en «{confirming}», y la lista de congresos muestra la nueva fase.",
  issueLabel_unknown_type: "Formato desconocido",
  issueLabel_unknown_track: "Eje desconocido",
  issueLabel_unknown_topic: "Tema desconocido",
  issueLabel_too_few_words: "Muy pocas palabras",
  issueLabel_too_many_words: "Demasiadas palabras",
  issueLabel_required: "Falta una respuesta obligatoria",
  issueLabel_wrong_kind: "Una respuesta de tipo incorrecto",
  issueLabel_unknown_option: "Opción desconocida",
  issueLabel_too_many_files: "Demasiados archivos",
  issueLabel_file_kind_not_taken: "Una imagen de un tipo que ya no se admite",
  issueLabel_file_too_large: "Una imagen más grande de lo que el campo admite",
  issueLabel_team_size: "Número de personas incorrecto",
  issueLabel_no_lead: "Nadie en el rol principal",
  issueLabel_multiple_leads: "Más de una persona en el rol principal",
  issueLabel_lead_unconfirmed: "Rol principal sin confirmar",
  issueLabel_role_not_offered: "Un rol que el formato no ofrece",
  issueLabel_contributor_name_missing: "Falta el nombre de alguien",
  issueLabel_unknown_language: "Idioma desconocido",
  issueLabel_too_long: "Demasiado largo",
  issueLabel_locked: "Formato bloqueado",
  issueLabel_agreements_required: "Acuerdos sin aceptar",
  issueLabel_already_contributor: "Persona incluida dos veces",
  issueLabel_declined_cannot_reinvite: "Persona que rechazó, invitada de nuevo",
  issueLabel_cannot_be_invited: "Dirección que no se puede invitar",
  issueLabel_test_people_only: "Alguien que no es usuario de prueba",
  issueLabel_owner_cannot_be_removed: "Se quitó a quien creó la propuesta",
  issueLabel_unknown_field: "Campo desconocido",
  issueLabel_out_of_range: "Un número fuera de rango",
  issueLabel_not_integer: "Un número que no es entero",
  issueLabel_empty_title: "Sin título",
  issueLabel_self_identification: "Aviso de autoidentificación",
};
