import type { peopleEn } from "./people.en";

/** Machine-drafted; to be reviewed by the ELO 2027 team. */
export const peopleEs: Record<keyof typeof peopleEn, string> = {
  managePeopleLink: "Personas",
  peopleTitle: "Personas",
  peopleNoAccess:
    "Solo quienes presiden este congreso pueden ver y cambiar quién tiene un rol en él.",
  peopleIntro:
    "Esta página muestra quién tiene un rol en este congreso y las invitaciones que nadie ha aceptado. Una persona recibe un rol al aceptar una invitación enviada desde aquí. Puedes volver a quitar un rol.",
  peopleNoName: "Aún sin nombre",
  peopleYou: "Tú",
  peopleInviteTitle: "Invitar a alguien",
  peopleInviteIntro:
    "La persona recibe un correo con un enlace. Nada cambia hasta que abre el enlace y acepta: entonces la dirección que escribiste recibe el rol, sea quien sea quien abrió el enlace. El enlace funciona durante {days} días. Invita aquí una dirección, o pega una lista de personas para revisar.",
  peopleInviteEmail: "Dirección de correo",
  peopleInviteName: "Nombre (opcional)",
  peopleInviteNameHint:
    "Solo quienes presiden ven este nombre, en esta página. No se pone en el correo, y la persona da su propio nombre al aceptar.",
  peopleInviteRole: "Rol",
  peopleInviteRole_reviewer: "Revisión",
  peopleInviteRoleDoes_reviewer:
    "Ve solo las propuestas que la presidencia le asigna, y escribe una revisión de cada una.",
  peopleInviteRole_chair: "Presidencia",
  peopleInviteRoleDoes_chair:
    "Puede hacer todo lo que tú puedes: ver todas las propuestas y a todas las personas que figuran en ellas, cambiar la configuración del congreso, invitar y quitar personas, y pasar el congreso de una fase a la siguiente.",
  peopleInvitePools: "Comités",
  peopleInvitePoolsHint:
    "Elige al menos uno. A esta persona se le podrán asignar propuestas de los formatos que revisan estos comités.",
  peopleInviteLang: "Idioma del correo",
  peopleInviteSend: "Enviar la invitación",
  peopleInviteLimits:
    "Puedes enviar {perInviter} invitaciones al día, y a una misma dirección se le pueden enviar {perRecipient} al día.",
  peopleEmailInvalid: "Escribe una sola dirección de correo válida.",
  peopleNameInvalid:
    "Usa una sola línea de letras o números, como máximo {max} caracteres, sin caracteres de formato ocultos.",
  peoplePoolsRequired: "Elige al menos un comité.",
  peopleInvited: "La invitación se envió a {email}.",
  peopleAlreadyInvited:
    "Ya hay una invitación pendiente a esta dirección para este rol. Puedes volver a enviarla desde la lista de invitaciones.",
  peopleAlreadyHasRole: "Esta dirección ya tiene ese rol en este congreso.",
  peopleInviteLimited:
    "No se envió: hoy han salido demasiadas invitaciones. Puedes enviar {perInviter} al día, y a una misma dirección se le pueden enviar {perRecipient} al día. Inténtalo mañana.",
  /* Quienes revisan, incorporados como lista (spec 05, §1.7). */
  peopleListOpen: "Pegar una lista",
  peopleListHow:
    "Pega filas copiadas de una hoja de cálculo, o pon una persona en cada línea: una dirección de correo y, si los tienes, un nombre, una afiliación, un país y los idiomas en que trabaja. No se envía nada, y nada sale de esta página, hasta que hayas comprobado lo que se entendió y lo confirmes.",
  peopleListText: "La lista",
  peopleListExample:
    "Por ejemplo: Ana Pérez <ana@example.org>, Universidad del Norte, Colombia, español; inglés",
  peopleListRead: "Leer la lista",
  peopleListClose: "Cerrar",
  peopleListEmpty: "Pega o escribe primero una lista.",
  peopleListTooMany:
    "Esta lista tiene {rows} filas. Una lista puede tener {max} como máximo: pégala por partes.",
  peopleListTooWide:
    "Esta lista tiene {columns} columnas. Una lista puede tener {max} como máximo: pega solo las columnas que hablan de las personas.",
  peopleListTooLong:
    "Un trozo de este texto tiene {characters} caracteres. Nada sobre una persona pasa de {max}, así que esto no se lee como una lista. Pon una persona en cada línea, con comas o tabuladores entre sus datos.",
  peopleListUnderstoodTitle: "Lo que se entendió",
  peopleListSummary:
    "Filas leídas: {rows}. Personas que se pueden invitar: {usable}. Filas que no se pueden usar: {unusable}.",
  peopleListHeadings:
    "La primera fila se leyó como encabezados. Dice qué es cada columna, y no se invita.",
  peopleListUnclear:
    "Filas con un país o un idioma que no se entendió: {n}. Cada una lo dice más abajo. Lo que no se entiende se deja fuera, nunca se adivina.",
  peopleListColumnsTitle: "Columnas",
  peopleListColumnsHint:
    "Cada columna se usa como dice aquí. Cambia una si se tomó por lo que no es.",
  peopleListUnsure_name_affiliation:
    "No pudimos saber cuál de las columnas es el nombre: revisa las columnas {a} y {b}. Se tomaron en el orden habitual, primero el nombre y después la afiliación.",
  peopleListUnsure_given_family:
    "No pudimos saber qué son las columnas {a} y {b}: revísalas. Cada una tiene palabras sueltas, así que se tomaron por un nombre de pila y unos apellidos.",
  peopleListCountriesTitle: "¿Qué país?",
  peopleListCountriesHint:
    "Un nombre que corresponde a más de un país no se adivina. Lo que elijas aquí se usa en todas las filas que dicen ese nombre.",
  peopleListCountryAsk:
    "«{typed}» corresponde a más de un país. ¿A cuál se refieren las filas que lo dicen? (Filas: {n})",
  peopleListCountryNotChosen: "Sin elegir: el país se deja fuera",
  peopleListCountryChoose:
    "«{typed}» corresponde a más de un país ({countries}). Di cuál es en «¿Qué país?», más arriba. Hasta entonces se deja fuera.",
  peopleListName: "Nombre: {value}",
  peopleListColumn: "Columna {n}: {sample}",
  peopleListColumnEmpty: "Columna {n}",
  peopleListRole_email: "Dirección de correo",
  peopleListRole_name: "Nombre",
  peopleListRole_givenName: "Nombre de pila",
  peopleListRole_familyName: "Apellidos",
  peopleListRole_affiliation: "Afiliación",
  peopleListRole_country: "País",
  peopleListRole_languages: "Idiomas",
  peopleListRole_none: "No se usa",
  peopleListPool: "Comité",
  peopleListPoolHint: "Se invita a toda la lista a revisar para este comité.",
  peopleListPoolRequired: "Elige un comité.",
  peopleListLang: "Idioma de los correos",
  peopleListOwnLang:
    "Escribir a cada persona en su propio idioma, cuando la lista dice que trabaja en inglés, español o portugués",
  peopleListOwnLangHint:
    "Se usa el primero de los tres que nombra una fila. Las demás personas reciben el idioma elegido arriba.",
  peopleListRowsTitle: "Personas a las que se invitará: {n}",
  peopleListRowsNone: "No se puede invitar a nadie de esta lista.",
  peopleListCountry: "País: {country}",
  peopleListLanguages: "Idiomas: {languages}",
  peopleListMailIn: "Correo en: {language}",
  peopleListCountryUnknown:
    "No se entendió el país: «{typed}». Se deja fuera a menos que lo corrijas.",
  peopleListLanguagesUnknown: "No se entendió como idioma, y se deja fuera: {typed}.",
  peopleListEdit: "Editar",
  peopleListEditFor: "Editar la fila de {who}",
  peopleListRemove: "Quitar",
  peopleListRemoveFor: "Quitar la fila de {who}",
  peopleListRemoved: "La fila de {who} se quitó de la lista.",
  peopleListEdited: "La fila de {who} se cambió.",
  peopleListMore: "Mostrar {n} más",
  peopleListEditEmail: "Dirección de correo",
  peopleListEditName: "Nombre",
  peopleListEditAffiliation: "Afiliación",
  peopleListEditCountry: "País",
  peopleListEditLanguages: "Idiomas",
  peopleListEditLanguagesHint: "Sus nombres o códigos, separados por comas.",
  peopleListEditDone: "Listo",
  peopleListEditCancel: "Cancelar",
  peopleListLine: "Línea {line}",
  peopleListNoAddress: "sin dirección",
  peopleListUnusableTitle: "Filas que no se pueden usar: {n}",
  peopleListUnusableHint: "Estas no se envían. Corrige una fila para usarla, o déjala.",
  peopleListWhy_no_address: "Esta fila no tiene dirección de correo.",
  peopleListWhy_bad_address:
    "Esta no es una dirección de correo a la que la aplicación pueda escribir.",
  peopleListWhy_several_addresses: "Esta fila tiene más de una dirección de correo. Deja solo una.",
  peopleListWhy_twice:
    "Esta dirección está dos veces en la lista. Se usa la primera fila que la tiene.",
  peopleListWhy_already_reviewer: "Esta dirección ya revisa para este congreso.",
  peopleListWhy_already_invited:
    "Ya hay una invitación para revisar pendiente para esta dirección.",
  peopleListWhy_test_address:
    "Es la dirección de una persona de prueba. No se puede invitar a nadie en ella.",
  peopleListWhy_too_long:
    "El nombre o la afiliación son demasiado largos: {name} y {affiliation} caracteres como máximo.",
  peopleListLeft: "Hoy puedes enviar {left} invitaciones más, de {perInviter} al día.",
  peopleListOver:
    "Esta lista tiene {n} personas. Las primeras {now} se enviarán ahora. Las otras {over} superan el límite de hoy: no se envían ni se guardan. Recibes esas filas como texto, para pegarlas de nuevo mañana.",
  peopleListNoneToday:
    "Hoy has enviado {perInviter} invitaciones, así que ahora no se puede enviar nada de esta lista. No se guarda nada. Aquí tienes sus filas como texto, con tus correcciones: pégalas de nuevo mañana.",
  peopleListSendOne: "Enviar 1 invitación",
  peopleListSendMany: "Enviar {n} invitaciones",
  peopleListStartOver: "Empezar de nuevo desde el texto",
  peopleListStartOverHint:
    "«Empezar de nuevo desde el texto» vuelve a lo que pegaste. Las correcciones hechas aquí a las filas no se conservan.",
  peopleListAskOne: "¿Enviar 1 invitación ahora?",
  peopleListAskMany: "¿Enviar {n} invitaciones ahora?",
  peopleListAskDoes:
    "Cada persona recibe un correo con un enlace, que la invita a revisar para {committee}. Nada cambia hasta que abre el enlace y acepta. Lo que escribiste sobre ella es solo para quienes presiden: no está en el correo, y no se le muestra.",
  peopleListAskLang: "Los correos están en {language}.",
  peopleListAskOwnLang:
    "Cada correo está en el idioma de la persona cuando la lista lo da, y en {language} en los demás casos.",
  peopleListAskOver:
    "Por encima del límite de hoy, y sin enviar: {over}. Recibes esas filas como texto, para pegarlas de nuevo mañana.",
  peopleListYesOne: "Sí, enviarla",
  peopleListYesMany: "Sí, enviar {n}",
  peopleListSent: "Invitaciones enviadas: {sent}.",
  peopleListSentNote:
    "Los correos salen en los próximos minutos. Cada invitación está en la lista de invitaciones, más abajo.",
  peopleListResult_already_has_role: "Ya revisa aquí, y no se le invitó de nuevo:",
  peopleListResult_already_invited: "Ya tenía una invitación, y no se le escribió de nuevo:",
  peopleListResult_refused: "El servidor no lo aceptó, y no se envió:",
  peopleListRefused_invalid: "el servidor no acepta esta fila tal como se envió",
  peopleListRefused_cannot_be_invited: "no se puede invitar a nadie en esta dirección",
  peopleListRefused_twice: "la dirección estaba dos veces en la lista",
  peopleListBackTitle: "Sin enviar por el límite de hoy: {n}",
  peopleListBackHint:
    "No se enviaron y no se guardan en ninguna parte. Copia este texto, y pégalo aquí de nuevo mañana.",
  peopleListBackLabel: "Filas para pegar de nuevo",
  peopleListCopy: "Copiar el texto",
  peopleListCopied: "Copiado.",
  peopleListSelected: "El texto está seleccionado. Cópialo.",
  peopleListAnother: "Pegar otra lista",
  peopleListFailed:
    "El servidor no lo confirmó. La lista de invitaciones, más abajo, muestra lo que se envió, si se envió algo. Las filas que se enviaron dicen ahora que hay una invitación pendiente.",
  peopleListPoolGone: "Ese comité ya no forma parte del congreso. Elige otro.",
  /* Lo que se muestra a la presidencia de quien revisa, y lo que ella misma escribió. */
  peopleAffiliation: "Afiliación: {value}",
  peopleCountry: "País: {value}",
  peopleWorksIn: "Trabaja en: {value}",
  peopleTypedMark: "Escrito por la presidencia",
  peopleTypedHint:
    "«Escrito por la presidencia» marca lo que alguien de la presidencia escribió al invitar a la persona. Se muestra hasta que su propio perfil diga otra cosa, y solo a quienes presiden.",
  peopleChairsTitle: "Presidencia",
  peopleChairsIntro:
    "Quienes presiden dirigen el congreso: ven todas las propuestas, cambian la configuración y gestionan esta página. No puedes quitarte tu propio rol, para que el congreso siempre tenga quien lo presida.",
  peopleReviewersTitle: "Quienes revisan",
  peopleReviewersIntro:
    "Quienes revisan aparecen en cada comité al que pertenecen, con el número de propuestas que tienen asignadas. No se cuentan tus propias propuestas ni aquellas con las que tienes un conflicto.",
  peoplePoolEmpty: "Todavía nadie revisa en este comité.",
  peoplePoolGone: "Sin un comité actual",
  peopleAssignedNone: "Ninguna propuesta asignada",
  peopleAssignedOne: "1 propuesta asignada",
  peopleAssignedMany: "{n} propuestas asignadas",
  peopleSentOne: "1 revisión enviada",
  peopleSentMany: "{n} revisiones enviadas",
  peopleOffers: "Acepta hasta {max}. Revisa en: {languages}.",
  peopleTrackChairsTitle: "Coordinación de eje",
  peopleTrackChairsIntro:
    "La coordinación de eje no forma parte de esta versión de la aplicación. Estas personas recibieron el rol antes. Puedes quitarlo; no se puede invitar a nadie a él.",
  peopleTracks: "Ejes: {tracks}",
  peopleAllTracks: "Todos los ejes",
  peopleInvitationsTitle: "Invitaciones",
  peopleInvitationsIntro:
    "Invitaciones que esperan respuesta, que se rechazaron o que caducaron. Cada una se muestra como la escribiste. No se envía ningún correo cuando alguien responde: lo ves en esta lista. «Volver a enviar» envía un correo nuevo con un enlace nuevo, y el enlace del correo anterior deja de funcionar.",
  peopleInvitationsNone: "No hay ninguna invitación pendiente, rechazada o caducada.",
  peopleInvitationRole_reviewer: "Invitación para revisar: {pools}",
  peopleInvitationRole_chair: "Invitación para presidir",
  peopleInvState_waiting: "Esperando respuesta",
  peopleInvState_declined: "Rechazada",
  peopleInvState_expired: "Caducada",
  peopleInvSent: "Enviada el {date}",
  peopleInvExpires: "El enlace funciona hasta el {date}",
  peopleInvDeclined: "Rechazada el {date}",
  peopleInvExpired: "El enlace dejó de funcionar el {date}",
  peopleResend: "Volver a enviar",
  peopleResendFor: "Volver a enviar la invitación a {email}",
  peopleCancel: "Cancelar la invitación",
  peopleCancelFor: "Cancelar la invitación a {email}",
  peopleDismiss: "Quitar de esta lista",
  peopleDismissFor: "Quitar de esta lista la invitación a {email}",
  peopleResent: "Se envió un correo nuevo a {email}. El enlace del correo anterior ya no funciona.",
  peopleResendLimited:
    "No se envió. Una invitación se puede volver a enviar una vez por hora, y se aplican los límites diarios: {perInviter} tuyas, {perRecipient} a una misma dirección.",
  peoplePoolsGone:
    "No se envió: los comités de esta invitación ya no forman parte del congreso, así que su enlace no da nada. Cancélala y vuelve a invitar a la persona.",
  peopleInvitationChanged:
    "No se hizo nada: esta invitación había cambiado entretanto. La lista se volvió a cargar.",
  peopleAskCancel: "¿Cancelar la invitación a {email}?",
  peopleCancelDoes:
    "El enlace del correo deja de funcionar y la invitación sale de esta lista. No se avisa a nadie.",
  peopleDoCancel: "Sí, cancelarla",
  peopleAskDismiss: "¿Quitar de esta lista la invitación a {email}?",
  peopleDismissDoes:
    "No cambia nada más y no se avisa a nadie. Puedes volver a invitar a esta dirección.",
  peopleDoDismiss: "Sí, quitarla",
  peopleGoBack: "No, volver",
  peopleCancelled: "Se canceló la invitación a {email}. Su enlace ya no funciona.",
  peopleDismissed: "La invitación a {email} se quitó de la lista.",
  peopleRemove: "Quitar",
  peopleRemoveFor_chair: "Quitar a {name} de la presidencia",
  peopleRemoveFor_reviewer: "Quitar a {name} de la revisión",
  peopleRemoveFor_track_chair: "Quitar a {name} de la coordinación de eje",
  peopleAskRemove_chair: "¿Quitar a {name} de la presidencia?",
  peopleAskRemove_reviewer: "¿Quitar a {name} de la revisión?",
  peopleAskRemove_track_chair: "¿Quitar a {name} de la coordinación de eje?",
  peopleRemoveDoes_chair:
    "{name} ya no podrá ver las propuestas desde la presidencia, cambiar la configuración, invitar o quitar personas ni cambiar la fase del congreso. No se le avisa por correo. Las invitaciones que envió siguen como están: puedes cancelar cualquiera en la lista de abajo. Para que vuelva a presidir, envíale una nueva invitación.",
  peopleRemoveDoes_reviewer:
    "{name} dejará de revisar en este congreso, en todos los comités, y ya no verá las propuestas que tenía asignadas. No se le avisa por correo. Para que vuelva a revisar, envíale una nueva invitación.",
  peopleRemoveDoes_track_chair:
    "{name} dejará de gestionar las propuestas de sus ejes. No se le avisa por correo. En esta versión de la aplicación no se puede invitar a nadie a este rol.",
  peopleRemoveAssignedNone: "No tiene asignada ninguna de las propuestas que gestionas.",
  peopleRemoveAssignedOne:
    "Tiene asignada 1 propuesta de las que gestionas, que perderá a esta persona como revisora.",
  peopleRemoveAssignedMany:
    "Tiene asignadas {n} propuestas de las que gestionas, que perderán a esta persona como revisora.",
  peopleRemoveKeepOne:
    "1 propuesta de las que gestionas tiene una revisión suya ya enviada: esa revisión sigue formando parte del expediente de la propuesta, y esta persona sigue apareciendo en ella.",
  peopleRemoveKeepMany:
    "{n} propuestas de las que gestionas tienen una revisión suya ya enviada: esas revisiones siguen formando parte del expediente de cada propuesta, y esta persona sigue apareciendo en ellas.",
  peopleRemoveLoseNone: "No tiene asignada ninguna otra propuesta de las que gestionas.",
  peopleRemoveLoseOne:
    "Tiene asignada 1 propuesta más de las que gestionas, que perderá a esta persona como revisora.",
  peopleRemoveLoseMany:
    "Tiene asignadas {n} propuestas más de las que gestionas, que perderán a esta persona como revisora.",
  peopleRemoveDrafts: "Las revisiones que empezó y no envió se descartan.",
  peopleDoRemove: "Sí, quitar",
  peopleRemoved_chair: "{name} ya no preside este congreso.",
  peopleRemoved_reviewer: "{name} ya no revisa en este congreso.",
  peopleRemoved_track_chair: "{name} ya no coordina ningún eje de este congreso.",
  peopleRemoveStale:
    "No se quitó nada: ha cambiado el número de propuestas asignadas a esta persona, o el de revisiones que ha enviado. Lee los números nuevos y confirma otra vez.",
  peopleRemoveGone:
    "No se quitó nada: esta persona ya no tiene ese rol. La lista se volvió a cargar.",
  peopleUnconfirmed: "El servidor no lo confirmó. Inténtalo de nuevo.",
  roleInvTitle: "Invitación",
  roleInvTitle_reviewer: "Te invitan a revisar",
  roleInvTitle_chair: "Te invitan a formar parte de la presidencia",
  roleInvFrom: "La invitación es de quienes presiden {conference}.",
  roleInvCommittees: "Comités",
  roleInvFor: "Invitación para",
  roleInvMeans_reviewer:
    "Si aceptas: la presidencia te asignará propuestas; las lees y escribes una breve revisión de cada una.",
  roleInvMeans_chair:
    "Si aceptas: podrás ver todas las propuestas y a todas las personas que figuran en ellas, cambiar la configuración del congreso, invitar a personas y pasar el congreso de una fase a la siguiente.",
  roleInvBound:
    "Esta invitación es para {email}. Si aceptas, esa dirección recibe el rol, sea quien sea quien abra este enlace. Aceptar no inicia sesión.",
  roleInvExpires: "Puedes responder hasta el {date}.",
  roleInvLanguages: "Idiomas en los que puedes revisar",
  roleInvLanguagesHint: "Elige al menos uno.",
  roleInvLanguagesRequired: "Elige al menos un idioma para aceptar.",
  roleInvLoad: "El máximo de propuestas que quieres revisar",
  roleInvLoadHint:
    "Un número entero de {min} a {max}. La presidencia lo ve cuando asigna propuestas.",
  roleInvLoadInvalid: "Escribe un número entero de {min} a {max}.",
  roleInvYourName: "Tu nombre",
  roleInvNameHelp: "Tu propio nombre, tal como lo verá la presidencia.",
  roleInvNameRequired: "Escribe tu nombre para aceptar.",
  roleInvAccept: "Aceptar",
  roleInvDecline: "Rechazar",
  roleInvDeclineNote:
    "Rechazar no requiere nada más. La presidencia verá que rechazaste; no se envía ningún correo.",
  roleInvAccepted_reviewer:
    "Gracias: {email} ya revisa para {conference}. Puedes entrar con esa dirección cuando quieras.",
  roleInvAccepted_chair:
    "Gracias: {email} ya preside {conference}. Entra con esa dirección para gestionar el congreso.",
  roleInvDeclined: "Has rechazado. No se dio ningún rol, y la presidencia verá tu respuesta.",
  roleInvInvalid:
    "Este enlace de invitación ya no funciona: caducó, ya se respondió o se canceló. Si te enviaron un correo más reciente, usa el enlace de ese correo. Si no, pide a quienes presiden el congreso que te inviten de nuevo.",
  testUsersTitle: "Usuarios de prueba",
  testUsersNoAccess: "Solo quienes presiden este congreso pueden usar sus usuarios de prueba.",
  testUsersIntro:
    "Los usuarios de prueba son personas incluidas en este congreso que solo pueden usar quienes lo presiden. Pulsa «Ver como» para ver el congreso como lo ve una de ellas: eres esa persona en todas las páginas, hasta que pulses «Volver a ser tú» en la parte superior.",
  testUsersApart:
    "Lo que hace un usuario de prueba son datos de prueba. Se guardan aparte de las propuestas reales del congreso: no se cuentan en ningún sitio, no están en ninguna exportación y solo los ven quienes presiden, con la etiqueta «Prueba». Ningún correo sobre ellos sale del sistema: el correo para un usuario de prueba se guarda en esta página. Las fechas de la convocatoria y la fase del congreso no limitan a un usuario de prueba.",
  testStepsTitle: "Prueba todo el recorrido, en tres pasos",
  testStep1:
    "Sé un autor de prueba: pulsa «Ver como» junto a uno y envía una propuesta. Después vuelve a ser tú.",
  testStep2:
    "Asigna a una persona revisora de prueba y sé esa persona: abre la propuesta desde «Envíos», en «Propuestas de prueba», asigna en su página a una persona revisora de prueba, y después pulsa aquí «Ver como» junto a ella y escribe la revisión.",
  testStep3:
    "Decide, envía y lee lo que se le comunica a quien la escribió: registra una decisión en la página de la propuesta, pulsa más abajo «Enviar las decisiones de prueba» y lee el correo en «Correo para las personas de prueba». Viendo como el autor de prueba, la página de la propuesta también muestra la decisión.",
  testAuthorsTitle: "Autores de prueba",
  testAuthorsHint:
    "Para añadir un autor de prueba a la propuesta del otro, invítalo con la dirección que aparece aquí. Una propuesta de prueba solo admite usuarios de prueba.",
  testReviewersTitle: "Personas revisoras de prueba",
  testReviewersIntro:
    "Dos por cada comité de revisión. Una persona revisora de prueba solo revisa propuestas de prueba, para su propio comité, en cualquier fase del congreso. «Ver como» abre «Mis revisiones» tal como las tiene esa persona.",
  testViewAs: "Ver como {name}",
  testMailTitle: "Correo para las personas de prueba",
  testMailIntro:
    "Lo que se envió a las personas de prueba, primero lo más reciente. Nada de ello salió del sistema.",
  testMailNone: "Aún no se ha guardado ningún correo.",
  testMailTo: "Para {name} · {when}",
  testMailMore: "Mostrar más",
  testResetTitle: "Borrar los datos de prueba",
  testResetIntro:
    "Esto elimina todas las propuestas de prueba de este congreso, con todo lo que les pertenece, y el correo guardado para sus personas de prueba. Las personas de prueba se quedan, como al principio. No se toca nada real.",
  testResetButton: "Borrar los datos de prueba",
  testResetAsk: "¿Eliminar los datos de prueba de este congreso?",
  testResetWhat:
    "Propuestas de prueba: {proposals}. Correos guardados: {mail}. No se pueden recuperar.",
  testResetYes: "Sí, eliminarlos",
  testResetDone: "Eliminados. Propuestas de prueba: {proposals}. Correos guardados: {mail}.",
  testResetNothing: "No hay datos de prueba que eliminar.",
  actingAs: "Viendo como {name}",
  actingReturn: "Volver a ser tú",
  actingReturnFailed: "No funcionó. Inténtalo de nuevo o cierra la sesión.",
  testLabel: "Prueba",
  testProposalNote:
    "Esta es una propuesta de prueba, hecha por un usuario de prueba. No se cuenta en ningún sitio y solo admite personas revisoras de prueba. Su decisión es de prueba y se envía desde la página «Usuarios de prueba». «Borrar los datos de prueba» en esa página la elimina.",
  submissionsTestTitle: "Propuestas de prueba",
  submissionsTestWhat:
    "Las enviaron los usuarios de prueba de este congreso. No se cuentan en ningún sitio y no están en ninguna exportación. El borrador de un autor de prueba aparece aquí una vez enviado.",
  submissionsTestReset:
    "Para eliminarlas: «Borrar los datos de prueba», en la página «Usuarios de prueba»",
  submissionsTestShowing: "Se muestran las {shown} más recientes de {total}.",
};
