import type { submissionEn } from "./submission.en";

/** Machine-drafted; to be reviewed by Portuguese and Brazilian ELO members. */
export const submissionPt: Record<keyof typeof submissionEn, string> = {
  navMySubmissions: "As minhas submissões",
  confSubmitCta: "Submeter uma proposta",

  startTitle: "Começar uma proposta",
  startIntro: "Pode guardar um rascunho e voltar até ao prazo.",
  startChooseHeading: "Escolha um formato",
  startChangeFormat: "Escolher outro formato",
  startFormatCurrent: "Escolhido",
  startSignInFirst: "Entre para começar uma proposta.",
  startFormatChosen: "Formato escolhido:",
  startLanguage: "Idioma do resumo",
  startNameHelp:
    "A sua conta ainda não tem nome. É guardado na sua conta e posto nesta proposta; depois pode alterá-lo em qualquer das duas.",
  startMode: "Como pretende participar?",
  startOwnRole: "O seu papel nesta proposta",
  startPeopleRange:
    "Este formato admite de {min} a {max} pessoas. As restantes acrescentam-se na página seguinte.",
  startPeopleUpTo:
    "Este formato admite até {max} pessoas. As restantes acrescentam-se na página seguinte.",
  startPeopleExactly:
    "Este formato é para {max} pessoas. As restantes acrescentam-se na página seguinte.",
  startCounts:
    "Os papéis de autoria principal e de apresentação contam para o limite de {max} por pessoa.",
  capRolesNamed: "Estes papéis contam para o limite de {max} por pessoa: {roles}.",
  capFormatNot:
    "As propostas deste formato não contam para o limite de {max} papéis de autoria principal ou de apresentação por pessoa.",
  startButton: "Começar: {format}",
  startClosed: "Esta chamada não está aberta a submissões.",

  mode_in_person: "Presencial",
  mode_online: "Online",
  mode_undecided: "Ainda não sei",

  contrib_lead: "Autoria principal",
  contrib_presenter: "Apresentação",
  contrib_coauthor: "Coautoria",
  contrib_panelist: "Painelista",
  contrib_moderator: "Moderação",
  contrib_status_invited: "Convite pendente",
  contrib_status_confirmed: "Confirmada",
  contrib_status_declined: "Recusada",

  status_draft: "Rascunho: ainda não submetido",
  status_submitted: "Submetida",
  status_withdrawn: "Retirada",
  status_accepted: "Aceite",
  status_waitlisted: "Em lista de espera",
  status_rejected: "Não aceite",
  status_confirmed: "Confirmada",
  status_published: "Publicada",

  editUntitled: "Proposta sem título",
  editNotFound: "Não encontrámos essa proposta, ou não a pode ver.",
  editSignedOutTitle: "Proposta",
  editNeedSignIn:
    "Entre para ler esta proposta. As propostas só são mostradas às pessoas que nelas constam, a quem as revê e a quem preside ao respetivo congresso.",
  editTitleLabel: "Título",
  editWords: "{count} palavras (entre {min} e {max})",
  editWordsUnder: "{count} palavras: são necessárias pelo menos {min}",
  editWordsOver: "{count} palavras: no máximo {max}",
  editWordsMax: "{count} palavras (no máximo {max})",
  editTrack: "Eixo",
  editTopics: "Temas",
  editLanguage: "Idioma do resumo",
  editNone: "Nenhum",
  editPeople: "Pessoas",
  editOwnerNote: "quem a criou",
  entryGuideOwner:
    "Isto é o que o programa vai imprimir sobre cada pessoa: é mantido aqui por si, e quem tiver confirmado pode corrigir o que é seu.",
  entryGuideCoauthor:
    "Isto é o que o programa vai imprimir sobre cada pessoa: é mantido por quem criou a proposta, e pode corrigir o que é seu.",
  entryGuideInvitee:
    "Isto é o que o programa vai imprimir sobre cada pessoa: é mantido por quem criou a proposta, e poderá corrigir o que é seu depois de confirmar.",
  entryGuideChair:
    "Isto é o que o programa vai imprimir sobre cada pessoa: é mantido por quem criou a proposta, e quem tiver confirmado pode corrigir o que é seu.",
  entryGuideClosed:
    "Isto é o que o programa vai imprimir sobre cada pessoa. Já não pode ser alterado aqui.",
  entryNoName: "Ainda sem nome",
  entryNoBio: "Ainda sem biografia.",
  entryWords: "{count} palavras",
  entryWordsOfMax: "{count} palavras, de {max} no máximo",
  entrySavedBy: "Guardado pela última vez por {name} em {when}.",
  entrySavedByYou: "Guardado pela última vez por si em {when}.",
  entrySavedAt: "Guardado pela última vez em {when}.",
  entryEdit: "Editar nome, biografia e ligação",
  entryFormFor: "Nome, instituição, biografia e ligação: {name}",
  entryName: "Nome, tal como deve aparecer no programa",
  entryBio: "Biografia (opcional)",
  entryBioHelp: "Uma só biografia, no idioma em que a escrever.",
  entryBioHelpMax: "Uma só biografia, no idioma em que a escrever, com {max} palavras no máximo.",
  entryLink: "Ligação para um portefólio ou sítio web (opcional)",
  entryLinkHelp: "Um só endereço web que comece por https://",
  entryBioOver:
    "Esta biografia tem {count} palavras: mais {over} do que as {max} que o congresso permite agora. Encurte-a com «Editar nome, biografia e ligação», aqui.",
  entryUseAccount: "Usar o que diz a minha conta",
  entryUseAccountHelp:
    "Falta aqui alguma coisa. «Usar o que diz a minha conta» preenche o que está vazio (o seu nome, a sua instituição, a sua biografia) com o que diz a sua conta, e não substitui nada do que já está escrito aqui. Leia o texto antes de o guardar.",
  entryAccountFilled:
    "O que estava vazio aqui foi preenchido com o que diz a sua conta. Leia-o e prima Guardar.",
  entryAccountNothing:
    "A sua conta não tem nada para o que está vazio aqui. Escreva-o aqui, ou acrescente-o antes em «A sua conta».",
  entrySave: "Guardar",
  entryCancel: "Cancelar",
  entryNoChanges: "Não há alterações para guardar.",
  entrySaved: "Foi guardado o que o programa vai imprimir sobre {name}.",
  entryNameRequired: "Escreva o nome tal como deve aparecer.",
  entryNameInvalid:
    "Este nome não pode ser guardado assim. Use uma só linha com pelo menos uma letra ou um algarismo, no máximo {max} caracteres, sem caracteres de formatação ocultos.",
  entryAffiliationInvalid:
    "Esta instituição não pode ser guardada assim. Use uma só linha com pelo menos uma letra ou um algarismo, no máximo {max} caracteres, sem caracteres de formatação ocultos.",
  entryBioInvalid:
    "Esta biografia não pode ser guardada assim. Use texto simples, com {max} caracteres no máximo.",
  entryLinkInvalid:
    "Escreva um só endereço web completo que comece por https://, como https://example.org/portefolio, sem nome de utilizador nem palavra-passe.",
  entryLinkTooLong: "Este endereço é demasiado longo: no máximo {max} caracteres.",
  entryRestored:
    "O que escreveu aqui e não guardou foi restaurado a partir deste dispositivo. Reveja-o e guarde.",
  entryNewer:
    "Estes dados foram guardados de novo depois de ter escrito o que está no formulário abaixo. O que escreveu não substituiu nada. Escolha:",
  entrySavedNow: "Guardado agora:",
  entryUseSaved: "Usar o que está guardado",
  entryKeepTyped: "Manter o que escrevi",
  entryUsedSaved: "O que está guardado fica. O que tinha escrito foi retirado.",
  entryKeptTyped:
    "O que escreveu está no formulário e ainda não foi guardado. Prima Guardar para substituir com isso o que está guardado.",
  entryChooseFirst: "Escolha primeiro acima: usar o que está guardado ou manter o que escreveu.",
  entryBioAll: "Mostrar tudo",
  entryBioLess: "Mostrar menos",
  entryStale:
    "Esta proposta foi alterada noutro lugar e voltou a ser carregada. O que escreveu continua no formulário: reveja-o e guarde de novo.",
  peopleNeedsMore:
    "Esta proposta tem {count} das {min} pessoas de que precisa. Acrescente mais {missing} antes de a submeter.",
  peopleNeedsMoreSubmitted:
    "Esta proposta tem {count} das {min} pessoas de que precisa. Continua submetida, e quem preside vê-a como incompleta: acrescente mais {missing}.",
  peopleOfMax: "Esta proposta tem {count} das {max} pessoas que pode ter.",
  peopleFull: "Esta proposta já tem as {max} pessoas que pode ter.",
  peopleOnlyOne: "Este formato é para uma só pessoa.",
  editAddPerson: "Acrescentar uma pessoa",
  editAddPersonHow:
    "Escreva o endereço de email da pessoa. Ela recebe um convite por email, e passa a figurar na proposta quando confirmar.",
  editAddClose: "Fechar",
  editCheckAddress: "Verificar este endereço",
  addressChecking: "A verificar o endereço…",
  addressCheck_account:
    "Este endereço já tem uma conta no ELOchair. A pessoa receberá o convite por email e vê-lo-á quando entrar.",
  addressCheck_no_account:
    "Nenhuma conta usa ainda este endereço. A pessoa receberá um convite por email, e criará a sua conta ao aceitá-lo.",
  addressCheck_test_person:
    "É um dos utilizadores de teste deste congresso. Não é enviado nenhum email: o convite fica guardado na página «Utilizadores de teste».",
  addressCheckYou: "Este é o seu próprio endereço: já está nesta proposta.",
  addressCheckConfirmed: "Esta pessoa já está nesta proposta, e confirmou.",
  addressCheckInvited: "Esta pessoa já está nesta proposta: o convite aguarda resposta.",
  addressCheckInvalid: "Escreva primeiro um endereço de email completo, como nome@example.org.",
  addressCheckLimited:
    "Demasiadas verificações por agora. Tente novamente dentro de alguns minutos; pode enviar o convite sem verificar.",
  editRoleNotOffered:
    "{name} tem o papel «{role}», que este formato não oferece. Escolha um dos papéis da lista.",
  editEmail: "Email",
  editName: "Nome (opcional)",
  editAffiliation: "Instituição (opcional)",
  editRole: "Papel",
  editInviteLang: "Idioma do email de convite",
  editInviteSend: "Enviar convite",
  editInviteSent: "Convite enviado.",
  editRemoved: "Removeu {name} desta proposta.",
  editRemove: "Remover",
  editResend: "Reenviar convite",
  editMoveUp: "Subir",
  editMoveDown: "Descer",
  editSaveDraft: "Guardar rascunho",
  editSaveChanges: "Guardar alterações",
  editSaved: "Guardado.",
  editSubmit: "Submeter proposta",
  editSubmitted: "Submetida. Quem confirmou vai receber um recibo.",
  editUnsubmit: "Voltar a rascunho",
  editWithdraw: "Retirar",
  editWithdrawConfirm: "Retirar esta proposta? Não pode ser desfeito.",
  editWithdrawOver:
    "Esta proposta já não pode ser retirada aqui. Para a retirar, escreva para {email}.",
  chairTakingPart: "Participação",
  chairSubmittedAt: "Submetida",
  chairUpdatedAt: "Última alteração",
  editDelete: "Eliminar rascunho",
  editDeleteConfirm: "Eliminar este rascunho? Os convites pendentes serão cancelados.",
  editStale:
    "Esta proposta foi alterada noutro lugar, por exemplo quando alguém respondeu a um convite. Carregue a versão mais recente para continuar.",
  editStaleDirty:
    "As suas alterações por guardar continuam no formulário. Pode mantê-las sobre a versão mais recente ou descartá-las.",
  editStaleKeep: "Carregar a versão mais recente e manter as minhas alterações",
  editStaleDiscard: "Descartar as minhas alterações e carregar a versão mais recente",
  editReload: "Carregar a versão mais recente",
  editReloaded: "A versão mais recente foi carregada.",
  editReloadedKept:
    "A versão mais recente foi carregada e as suas alterações foram mantidas. Reveja-as e guarde.",
  editLeaveUnsaved: "Tem alterações por guardar. Sair desta página sem as guardar?",
  editActionFor: "{action}: {name}",
  editClosed: "A chamada encerrou: esta proposta já não pode ser editada.",
  editUnsaved: "Tem alterações por guardar.",
  unsavedRestored:
    "As suas alterações por guardar foram restauradas a partir deste dispositivo. Reveja-as e guarde.",
  unsavedRestoredStale:
    "As suas alterações por guardar foram restauradas a partir deste dispositivo.",
  unsavedDiscard: "Descartar as alterações por guardar",
  unsavedDiscarded: "Alterações por guardar descartadas.",
  editAgreements: "Antes de submeter, leia e aceite:",
  invAgreements: "Antes de confirmar, leia e aceite:",
  editAgree: "Aceito: {title}",
  editRead: "Ler",
  editErrors: "Corrija o seguinte antes de submeter:",
  formErrors: "Corrija o seguinte:",
  editReadOnly: "Só quem criou a proposta a pode editar.",
  editWithdrawn: "Esta proposta foi retirada. Pode ser lida aqui, e já não pode ser alterada.",
  editReadOnlyCoauthor:
    "Só quem criou a proposta a pode editar. Em Pessoas pode corrigir o que ela vai imprimir sobre si.",
  editInviteeIntro: "Foi convidado/a a participar nesta proposta.",
  reviewIntro: "Está a ler esta proposta como uma das pessoas que a reveem.",
  reviewNamesHidden: "A revisão é anónima: os nomes de quem a apresenta não são mostrados.",
  reviewGuidelines: "Orientações para quem revê",
  editLeave: "Sair desta proposta",
  editLeaveConfirm: "Sair desta proposta? Quem a criou será avisado/a.",
  editConfirm: "Confirmar a minha participação",
  editDecline: "Recusar",
  editDeadline: "As submissões encerram a {date}.",
  editDeadlinePast: "As submissões encerraram a {date}.",
  editDeadlineYours: "a sua hora: {when}",
  editDeadlineSoon: "As submissões encerram dentro de {hours} horas.",
  editYes: "Sim",
  editNo: "Não",

  selfIdTitle: "O seu texto anonimizado pode identificá-lo/a",
  selfIdIntro: "Quem revê lê-o sem nomes. Considere reformular:",
  selfId_name: "{where} menciona o nome de uma pessoa autora.",
  selfId_citation: "{where} cita uma pessoa autora pelo apelido.",
  selfId_affiliation: "{where} nomeia a instituição de uma pessoa autora.",
  selfId_email: "{where} contém o email de uma pessoa autora.",
  selfId_orcid: "{where} contém o ORCID de uma pessoa autora.",
  selfId_url: "{where} liga para o site de uma pessoa autora.",
  selfIdWhere_title: "O título",
  selfIdWhere_abstract: "O resumo",
  selfIdWhere_field: "Um campo",

  capNote:
    "Tem {count} de um máximo de {max} papéis de autoria principal ou apresentação em propostas submetidas.",
  capOver:
    "Tem {count} papéis de autoria principal ou apresentação; no máximo {max} podem estar no programa. Se forem aceites mais, a coordenação vai pedir-lhe que escolha.",
  capNoteDraft:
    "Se submeter esta proposta, ficará com {count} de um máximo de {max} papéis de autoria principal ou apresentação em propostas submetidas.",
  capOverDraft:
    "Se submeter esta proposta, ficará com {count} papéis de autoria principal ou apresentação; no máximo {max} podem estar no programa. Se forem aceites mais, a coordenação vai pedir-lhe que escolha.",
  missingBios:
    "Algumas pessoas ainda não têm biografia. Acrescente-a em Pessoas, com «Editar nome, biografia e ligação» junto dessa pessoa.",
  longBios:
    "Algumas biografias têm mais de {max} palavras. Encurte cada uma em Pessoas, com «Editar nome, biografia e ligação» junto dessa pessoa.",

  issue_too_few_words: "São necessárias pelo menos {min} palavras (agora {count}).",
  issue_too_many_words: "No máximo {max} palavras (agora {count}).",
  aboutWorkTitle: "Sobre a obra",
  aboutWorkIntro:
    "The NEXT, o arquivo da ELO, descreve cada obra com estes termos. O que disser aqui pode passar para o arquivo sem que ninguém o volte a escrever. Todas as perguntas desta parte são opcionais.",
  termsChosen: "Escolhidos",
  termsNone: "Ainda não há nada escolhido.",
  termsRemove: "Remover {term}",
  termsRemoveShort: "Remover",
  termsFind: "Procurar um termo",
  termsFindHelp: "Escreva parte de um termo ou da sua definição.",
  termsShowAll: "Mostrar os {n}",
  termsHideAll: "Ocultar a lista",
  termsShown: "{n} à vista",
  termsType: "Acrescentar um termo",
  termsTypeHelp:
    "Escreva-o e prima Enter, ou escolha uma sugestão. O que escrever é guardado tal como o escreveu.",
  termsAdd: "Acrescentar",
  termsAdded: "Acrescentado: {term}",
  termsRemoved: "Removido: {term}",
  termsAlready: "Já está na resposta: {term}",
  termsSuggestions: "Sugestões: {n}",
  termsNoSuggestion: "Nenhuma sugestão coincide. «Acrescentar» guarda o que escreveu.",
  termsFull: "É o máximo que esta resposta admite ({max}).",
  issue_too_many_terms: "No máximo {max} termos (agora {count}).",
  issue_term_too_long: "Um termo tem no máximo {max} caracteres.",
  issueLabel_too_many_terms: "Demasiados termos",
  issueLabel_term_too_long: "Um termo é demasiado longo",
  entityTitle: "Na criação desta obra",
  entityEdit: "Dizer o que {name} fez na criação da obra",
  entityType: "{name} é",
  entityPerson: "Uma pessoa",
  entityGroup: "Um grupo",
  entityUnsaid: "Não indicado",
  entityCountry: "País de origem",
  entityCreditedAs: "Creditado como",
  entityCreditedHelp: "Só se a obra os creditar com outro nome que não o de cima.",
  entityRoles: "O que fizeram",
  entityRolesHelp: "Escolha até {max}, aqui e em «Outro papel».",
  entityAnotherRole: "Outro papel",
  entityFindRole: "Procurar um papel",
  entityFindRoleHelp: "Escreva parte do seu nome, em inglês como está na lista.",
  entityAnotherRoleHelp:
    "A lista completa de papéis que o arquivo usa (os relatores da Biblioteca do Congresso).",
  entityPrimary: "Principal responsável por esta obra",
  entityPrimaryHelp: "Só uma pessoa: ao guardar, deixa de o ser quem o era.",
  entitySave: "Guardar o que fizeram",
  entityCancel: "Cancelar",
  entitySaved: "Guardou-se o que {name} fez na criação da obra.",
  entityStale:
    "Alguém alterou isto entretanto. A página mostra-o como está agora: veja e guarde de novo se continuar certo.",
  entityFailed: "Não foi possível guardar. Nada foi alterado.",
  entityLead: "principal responsável",
  entityCredited: "creditado como {name}",
  worksTitle: "Obras para The NEXT",
  worksGuide:
    "O que as e os artistas disseram das suas obras e de quem as fez, com os nomes de campo do ELMS, o esquema do The NEXT, o arquivo da ELO: para o arquivo o receber sem que ninguém o volte a escrever.",
  worksNone: "Nenhum formato deste congresso pergunta pela obra com os termos do arquivo.",
  worksNoAccess: "Só quem preside ao congresso pode abrir esta página.",
  worksExportTitle: "Descarregar",
  worksCount: "Obras enviadas: {all}. Aceites: {accepted}.",
  worksDownload_all_csv: "Todas as obras, em CSV",
  worksDownload_all_json: "Todas as obras, em JSON",
  worksDownload_accepted_csv: "Obras aceites, em CSV",
  worksDownload_accepted_json: "Obras aceites, em JSON",
  worksOwnNote:
    "As suas próprias propostas, e aquelas com que tem um conflito, não estão no que descarrega.",
  worksReconcileTitle: "Termos a conciliar",
  worksReconcileIntro:
    "Termos que as pessoas escreveram e não estão em nenhuma lista, com quantas obras têm cada um. Não se distinguem maiúsculas de minúsculas.",
  worksReconcileNone: "Todos os termos escritos estão numa lista.",
  worksTermOne: "1 obra",
  worksTermMany: "{n} obras",
  issue_required: "Este campo é obrigatório.",
  issue_empty_title: "O título é obrigatório.",
  issue_team_size: "Este formato requer entre {min} e {max} pessoas (agora {count}).",
  issue_no_lead: "Alguém tem de ter a autoria principal.",
  issue_multiple_leads: "Só uma pessoa pode ter a autoria principal.",
  issue_lead_unconfirmed: "A pessoa com a autoria principal tem de ter confirmado.",
  issue_no_lead_as: "Alguém tem de ter o papel «{role}».",
  issue_multiple_leads_as: "Só uma pessoa pode ter o papel «{role}».",
  issue_lead_unconfirmed_as: "A pessoa com o papel «{role}» tem de ter confirmado.",
  issue_role_not_offered: "Este formato não oferece esse papel. Escolha um da lista.",
  issue_contributor_name_missing:
    "Cada pessoa precisa de um nome. Acrescente-o em Pessoas, com «Editar nome, biografia e ligação» junto dessa pessoa.",
  issue_unknown_language: "Escolha um dos idiomas do congresso.",
  issue_too_long: "Demasiado longo (no máximo {max} caracteres).",
  issue_locked: "O formato só pode mudar enquanto for um rascunho.",
  issue_agreements_required: "Aceite todos os acordos.",
  issue_already_contributor: "Essa pessoa já consta da proposta.",
  issue_declined_cannot_reinvite: "Essa pessoa recusou e não pode ser convidada novamente.",
  issue_cannot_be_invited: "Esse endereço não pode ser convidado.",
  issue_test_people_only:
    "Uma proposta de teste só aceita utilizadores de teste. Convide um pelo endereço indicado na página «Utilizadores de teste».",
  issue_owner_cannot_be_removed: "Não é possível remover quem criou a proposta.",
  issue_unknown_field: "Este formato não tem esse campo.",
  issue_out_of_range: "Escreva um número entre {min} e {max}.",
  issue_out_of_range_min: "Escreva um número igual ou superior a {min}.",
  issue_out_of_range_max: "Escreva um número igual ou inferior a {max}.",
  issue_not_integer: "Escreva um número inteiro.",
  issue_too_many_files: "Aqui cabem no máximo {max} (agora há {count}). Retire um.",
  issue_file_kind_not_taken:
    "Algumas imagens daqui ({count}) são de um tipo que este campo já não aceita. Retire-as e junte-as de novo num tipo que aceite.",
  issue_file_too_large:
    "Algumas imagens daqui ({count}) são maiores do que este campo aceita agora ({max} MB no máximo). Retire-as e junte cópias mais pequenas.",

  // Imagens no formulário de uma proposta (spec 05, §1.5).
  filesLimitOne: "Uma imagem ({kinds}), até {megabytes} MB.",
  filesLimitMany: "Até {max} imagens ({kinds}), cada uma até {megabytes} MB.",
  filesKinds2: "{a} ou {b}",
  filesKinds3: "{a}, {b} ou {c}",
  filesGuideAll:
    "Os dados ocultos numa imagem, como o local onde foi tirada, são removidos quando a adiciona; o que a imagem mostra cabe-lhe a si verificar, e será vista pelas pessoas que constam desta proposta, por quem preside ao congresso e por quem a revê.",
  filesGuideNotReviewers:
    "Os dados ocultos numa imagem, como o local onde foi tirada, são removidos quando a adiciona; o que a imagem mostra cabe-lhe a si verificar, e será vista pelas pessoas que constam desta proposta e por quem preside ao congresso, mas não por quem a revê, que não sabe quem a apresenta.",
  filesGuideAnonymized:
    "Os dados ocultos numa imagem, como o local onde foi tirada, são removidos quando a adiciona; o que a imagem mostra cabe-lhe a si verificar, e será vista pelas pessoas que constam desta proposta, por quem preside ao congresso e por quem a revê: quem revê não sabe quem a apresenta, por isso não mostre nada que o identifique.",
  filesNone: "Ainda não há nenhuma imagem.",
  filesCount: "{count} de {max} adicionadas.",
  filesFull: "Este campo já tem todas as imagens que aceita. Retire uma para adicionar outra.",
  filesFullOne: "Este campo aceita uma imagem. Retire-a para adicionar outra.",
  filesChoose: "Escolha uma imagem",
  filesDescribe: "O que a imagem mostra",
  filesDescribeHelp: "Uma linha. É lida em voz alta em vez da imagem a quem não a pode ver.",
  filesAdd: "Adicionar esta imagem",
  filesSending: "A enviar a imagem…",
  filesAdded: "Imagem adicionada.",
  filesRemove: "Retirar",
  filesRemoveConfirm:
    "Retirar da proposta a imagem «{says}»? Não é possível recuperá-la: para a ter outra vez, teria de a juntar de novo.",
  filesRemoved: "Imagem retirada.",
  filesRequiredKept:
    "Uma proposta submetida tem de manter uma imagem aqui. Para a mudar, devolva a proposta a rascunho, mude a imagem e submeta de novo.",
  filesStale:
    "Esta proposta foi alterada noutro lugar, por isso nada foi feito às suas imagens. Carregue a versão mais recente no cimo da página e tente de novo.",
  filesDetails: "{kind}, {width} × {height} píxeis, {size}",
  filesSizeMB: "{size} MB",
  filesSizeKB: "{size} KB",
  filesSave: "Guardar esta imagem",
  filesNeedFile: "Escolha primeiro uma imagem.",
  filesNeedDescription: "Diga o que a imagem mostra.",
  filesTooLargeSize:
    "Este ficheiro tem {size} MB. Aqui uma imagem pode ter no máximo {megabytes} MB.",
  filesTooLarge:
    "Este ficheiro é demasiado grande. Aqui uma imagem pode ter no máximo {megabytes} MB.",
  filesNotPicture:
    "Isto não é uma imagem que a aplicação consiga ler. Aceita imagens JPEG, PNG e WebP: uma noutro formato (HEIC, GIF, SVG, um PDF) tem de ser guardada antes num desses.",
  filesKindNotTaken: "Este campo só aceita imagens {kinds}.",
  filesTooManyPixels:
    "Esta imagem tem demasiados píxeis: {megapixels} milhões no máximo. Guarde uma cópia mais pequena e adicione essa.",
  filesAnimated: "Esta imagem é animada. Adicione uma imagem fixa.",
  filesEmpty: "Este ficheiro está vazio.",
  filesFieldFull: "Este campo já tem todas as imagens que aceita ({max}). Retire uma primeiro.",
  filesProposalFull:
    "Esta proposta já tem todas as imagens que uma proposta pode ter: {maxFiles} ficheiros, ou {maxMegabytes} MB no total. Retire uma primeiro.",
  filesSlow: "A imagem não chegou a tempo. Tente de novo, com uma ligação mais estável se puder.",
  filesRateLimited:
    "Foram enviadas demasiadas imagens em pouco tempo. Aguarde {minutes} minutos e tente de novo.",
  filesBusy: "O sítio está ocupado com outras imagens. Tente de novo dentro de momentos.",
  filesUnavailable:
    "Este sítio não pode receber imagens neste momento. Escreva para {email}, por favor.",
  filesDescriptionRefused:
    "Escreva o que a imagem mostra numa só linha com até {characters} caracteres.",
  filesShowLarge: "Ver maior",
  filesShowSmall: "Ver mais pequena",
  filesLength: "{count} de {max} caracteres",
  filesTooLong:
    "Tem {over} a mais: são {count} caracteres e o máximo é {characters}. Encurte o texto e junte a imagem.",
  filesDescriptionKept:
    "O que escreveu aqui antes ficou guardado neste dispositivo. A imagem não: escolha-a outra vez.",
  filesSignedOut:
    "A sua sessão terminou, por isso nada foi feito. Inicie sessão de novo no cimo desta página, com o código do email: a imagem que escolheu e tudo o que escreveu ficam como estão. Depois tente de novo.",
  filesSignInHere:
    "A sua sessão terminou. Inicie sessão de novo aqui, com o código do email, e esta página fica como está, com a imagem que escolheu e tudo o que escreveu. Se usar a ligação do email, a página abre de novo com o que escreveu, e escolhe a imagem outra vez.",
  filesSignedInAgain: "Iniciou sessão de novo e nada se perdeu. Continue onde estava.",
  filesNotYours:
    "Esta proposta já não pode ser alterada a partir desta página, por isso nada foi feito às suas imagens: pode ter sido retirada ou decidida desde que a abriu. Recarregue a página para ver como está.",
  filesGone:
    "Esta proposta, ou esta pergunta do seu formulário, já não existe, por isso nada foi feito. Recarregue a página para ver como está a proposta.",
  filesPageOld:
    "Esta página é mais antiga do que o sítio, e a imagem não foi enviada como o sítio a recebe agora. Recarregue a página e junte a imagem outra vez: o que escreveu fica guardado. Se voltar a acontecer, escreva para {email}.",
  filesWouldBreak:
    "Esta proposta já foi submetida e esta alteração deixá-la-ia incompleta, por isso nada foi alterado. O formulário diz o que ficaria em falta.",
  filesNoConnection:
    "Não foi possível chegar ao sítio, por isso nada foi feito: a ligação perdeu-se pelo caminho. Verifique a sua ligação e tente de novo.",
  filesBeforeSite:
    "O servidor que está à frente do sítio recusou este ficheiro antes de ele chegar ao sítio, por ser demasiado grande para ele. Experimente uma imagem mais pequena, e diga a {email} que tamanho tinha.",
  filesUnreachable:
    "O sítio não está a responder neste momento, por isso nada foi feito. Tente de novo dentro de alguns minutos.",
  filesDailyLimit:
    "Juntou todas as imagens que uma pessoa pode juntar num dia ({dailyMegabytes} MB, contando as que retirou depois). Tente de novo amanhã; se precisar de mais antes disso, escreva para {email}.",
  filesTooSlow:
    "A imagem demorou demasiado a preparar, por isso não foi junta. Guarde uma cópia mais pequena e junte essa.",
  filesFailed:
    "Algo falhou no sítio, não na sua imagem, e nada foi feito. Tente de novo dentro de alguns minutos; se voltar a acontecer, escreva para {email}.",
  issue_generic: "Verifique este valor.",
  // A mesma frase que a ficha de uma pessoa tem para a sua ligação (entryLinkInvalid).
  issue_wrong_kind_url:
    "Escreva um só endereço web completo que comece por https://, como https://example.org/portefolio, sem nome de utilizador nem palavra-passe.",
  issue_wrong_kind_number: "Escreva um número.",
  issue_unknown_option: "Escolha uma das respostas oferecidas.",
  issue_unknown_track: "Escolha um dos eixos do congresso, ou nenhum.",
  issue_unknown_topic: "Escolha entre os temas do congresso.",
  issue_unknown_type: "Escolha um dos formatos do congresso.",
  issue_profile_name_required: "Escreva o seu nome.",
  issue_profile_name_invalid:
    "Este nome não pode ser guardado assim. Use uma só linha com pelo menos uma letra ou um algarismo, no máximo {max} caracteres, sem caracteres de formatação ocultos.",
  issue_profile_affiliation_invalid:
    "Esta instituição não pode ser guardada assim. Use uma só linha com pelo menos uma letra ou um algarismo, no máximo {max} caracteres, sem caracteres de formatação ocultos.",
  issue_profile_pronouns_invalid:
    "Estes pronomes não podem ser guardados assim. Use uma só linha com pelo menos uma letra, no máximo {max} caracteres, sem caracteres de formatação ocultos.",
  issue_profile_orcid:
    "Um identificador ORCID são quatro grupos de quatro algarismos separados por hífenes, como 0000-0002-1825-0097. O último carácter pode ser um X.",
  issue_profile_bio_invalid:
    "Esta biografia não pode ser guardada assim. Use texto simples, com {max} caracteres no máximo.",
  issue_choose_country: "Escolha um país da lista ou deixe o campo vazio.",
  issue_choose_language:
    "Escolha um idioma da lista, ou escreva o nome ou o código ISO 639 e prima Acrescentar. Para não acrescentar nenhum, esvazie o campo.",

  myTitle: "As minhas submissões",
  myEmpty: "Ainda não tem propostas.",
  myNeedSignIn: "Entre para ver as suas propostas.",
  myInvitations: "Convites à espera da sua resposta",
  myOpen: "Abrir",

  profileTitle: "O seu perfil",
  profileName: "O seu nome, tal como deve aparecer",
  profileAffiliation: "Instituição",
  profileCountry: "País",
  profileCountryHelp: "Comece a escrever e escolha o seu país na lista.",
  profileLanguages: "Idiomas em que trabalha",
  profileLanguagesHelp:
    "Comece a escrever e escolha um idioma na lista, ou escreva o nome e prima Acrescentar. Um idioma que não esteja na lista pode ser acrescentado pelo seu código ISO 639, como nah. Pode acrescentar até {max}.",
  profileLanguagesFull:
    "Escolheu {max} idiomas, o máximo de um perfil. Remova um para acrescentar outro.",
  profileLanguagesMail:
    "Os emails que recebe são escritos no primeiro dos idiomas desta lista que seja português, inglês ou espanhol. Se nenhum deles estiver na lista, são escritos no idioma em que usou este site pela última vez.",
  profileLanguagesChosen: "Idiomas que escolheu",
  profileAdd: "Acrescentar",
  profileLanguageAdd: "Acrescentar idioma",
  profileRemove: "Remover",
  profileLanguageRemove: "Remover {language}",
  profileLanguageAdded: "{language} está na sua lista.",
  profileLanguageRemoved: "{language} já não está na sua lista.",
  profilePronouns: "Pronomes (opcional)",
  profileOrcid: "ORCID (opcional)",
  profileBio: "Biografia em {lang}",
  profileBioHelp:
    "Uma proposta que criar toma a biografia do idioma dela como ponto de partida da sua. Depois a proposta guarda a sua própria, que se altera na página da proposta.",
  profileSave: "Guardar perfil",
  profileSaving: "A guardar…",
  profileNoChanges: "Não há alterações para guardar.",
  profileSaved: "Perfil guardado.",
  profileConflict:
    "O seu perfil foi guardado noutro lugar depois de ter escrito estas alterações neste dispositivo. O formulário mostra a versão guardada. Pode voltar a pôr as suas alterações sobre ela ou descartá-las.",
  profileConflictEmpty: "(vazio)",
  profileConflictKeep: "Voltar a pôr as minhas alterações no formulário",
  profileConflictDiscard: "Descartar as minhas alterações e manter a versão guardada",
  profileConflictKept: "As suas alterações estão de novo no formulário. Reveja-as e guarde.",

  invTitle: "Convite para uma proposta",
  invIntro: "{owner} incluiu-o/a com o papel de {role} numa proposta para {conference}.",
  invFormat: "Formato",
  invProposal: "Proposta",
  invCapCounts:
    "Este papel conta para o limite de {max} papéis de autoria principal ou apresentação. Se confirmar, ficaria com {count}.",
  invCapNot: "Este papel não conta para o limite de papéis de apresentação.",
  invYourName: "O seu nome",
  invNameHelp: "O seu próprio nome, para a sua conta.",
  invNameOwnerTyped:
    "Esta proposta indica o seu nome como «{name}». Depois de confirmar, pode corrigi-lo na página da proposta.",
  invNameRequired: "Escreva o seu nome para confirmar.",
  invNameInvalid:
    "Use letras ou algarismos, no máximo {max} caracteres, sem caracteres de formatação ocultos.",
  invConfirmedInApp: "A sua participação está confirmada. Quem criou a proposta foi avisado/a.",
  invLeft: "Saiu desta proposta. Quem a criou foi avisado/a.",
  invWithdrawn: "Esta proposta foi retirada. Ainda pode recusar o convite.",
  invConfirmed:
    "Obrigado: a sua participação está confirmada. Entre quando quiser para completar o seu perfil.",
  invDeclined: "Recusou. Não constará desta proposta.",
  invClosed: "A chamada encerrou. Ainda pode recusar.",
  invInvalid: "Este link de convite expirou ou já foi usado.",

  manageTitle: "Gerir o congresso",
  manageMenuLabel: "Gestão do congresso",
  manageAllConferences: "Os seus congressos",
  managedTitle: "Congressos que gere",
  managedNone: "Não gere nenhum congresso.",
  managedNeedSignIn: "Entre para ver os congressos que gere.",
  submissionsTitle: "Submissões",
  backToSubmissions: "Voltar às submissões",
  manageNoAccess: "Não coordena este congresso.",
  manageCsv: "Descarregar propostas (CSV)",
  manageContribCsv: "Descarregar pessoas (CSV)",
  manageFilters: "Filtros",
  manageApply: "Aplicar filtros",
  manageStatus: "Estado",
  manageType: "Formato",
  manageAll: "Todos",
  manageSearch: "Pesquisar títulos",
  manageReceived: "Propostas recebidas: {n}",
  manageShowing: "A mostrar {shown} de {total}",
  manageShowMore: "Mostrar mais",
  manageListChanged:
    "A lista mudou desde que foi carregada. Recarregue a página para a ver como está agora.",
  manageExcluded: "{n} que não pode gerir (próprias ou em conflito)",
  manageShortAddress: "Endereço curto: {address}",
  manageCountsNote:
    "«Propostas recebidas» conta todas as propostas que foram submetidas, incluindo as que foram retiradas depois. Em apreciação agora: {submitted}; a lista de Submissões abre com estas. Os «rascunhos em curso» são propostas que foram começadas e nunca submetidas.",
  manageDrafts: "{n} rascunhos em curso",
  manageIncomplete: "{n} incompletas",
  managePending: "{n} com convites pendentes",
  manageSelfId: "{n} com avisos de autoidentificação",
  manageOverCap: "{n} pessoas acima do limite de apresentações",
  manageNoChair: "{n} que nenhuma pessoa da coordenação pode gerir",
  manageIssues: "Problemas",
  phaseTitle: "Fase do congresso",
  phaseNow: "O congresso está na fase «{phase}».",
  phaseNext: "Passar para «{phase}»",
  phaseBack: "Voltar a «{phase}»",
  phaseAskNext: "Passar o congresso para «{phase}»?",
  phaseAskBack: "Fazer o congresso voltar a «{phase}»?",
  phaseDoNext: "Sim, passar",
  phaseDoBack: "Sim, voltar atrás",
  phaseCancel: "Cancelar",
  phaseReason: "Motivo para voltar atrás",
  phaseReasonHint: "Uma linha. Fica registado com a alteração.",
  phaseReasonNeeded: "Escreva o motivo numa linha, com pelo menos uma letra ou um algarismo.",
  phaseMoved: "O congresso está agora na fase «{phase}».",
  phaseOutdated: "A fase não foi alterada: já tinha mudado. Aqui é mostrada como está agora.",
  phaseNoAccess: "Só quem preside a este congresso pode alterar a sua fase.",
  phaseUnconfirmed: "O servidor não confirmou a alteração. Tente novamente.",
  phaseDoes_draft:
    "O congresso fica oculto para toda a gente, exceto para quem o preside e para os agentes que tenha configurado para ele, e ninguém pode iniciar, editar, submeter ou retirar uma proposta; cada pessoa continua a ver as suas próprias propostas.",
  phaseDoes_cfp_open:
    "O congresso é público, e podem ser iniciadas, editadas e submetidas propostas entre as datas de abertura e de encerramento indicadas na configuração. Nesta fase, quem revê não pode abrir as propostas que lhe estão atribuídas, e não é possível registar nenhuma decisão.",
  phaseDoes_reviewing:
    "A chamada está fechada, digam as datas o que disserem: ninguém pode iniciar, editar ou submeter uma proposta, nem confirmar um convite, mas uma proposta submetida ainda pode ser retirada. Quem revê pode abrir as propostas que lhe estão atribuídas, e é avisado por email das que já o estavam, com a frequência que cada pessoa tiver escolhido; nesta fase escreve, envia e altera as suas revisões. A presidência pode registar decisões, o que não avisa ninguém; nesta fase não podem ser enviadas.",
  phaseDoes_deciding:
    "A chamada está fechada, e uma proposta submetida ainda pode ser retirada. As revisões já não podem ser escritas nem alteradas: quem revê continua a ler as propostas que lhe estão atribuídas e as suas próprias revisões. A presidência pode registar uma decisão na página de cada proposta, e enviar as decisões a partir da página Decisões: enviá-las informa as pessoas autoras.",
  phaseDoes_confirming:
    "A chamada está fechada e uma proposta submetida já não pode ser retirada. As revisões já não podem ser escritas nem alteradas, e a presidência ainda pode registar decisões e enviá-las.",
  phaseDoes_scheduling:
    "O que cada pessoa pode fazer é o mesmo que em «{confirming}»: a chamada está fechada e uma proposta submetida não pode ser retirada; a lista de congressos mostra a nova fase.",
  phaseDoes_published:
    "Isto ainda não publica nada: o que cada pessoa pode fazer é o mesmo que em «{confirming}», e a lista de congressos mostra a nova fase.",
  phaseDoes_archived:
    "Isto ainda não oculta nem elimina nada: o que cada pessoa pode fazer é o mesmo que em «{confirming}», e a lista de congressos mostra a nova fase.",
  issueLabel_unknown_type: "Formato desconhecido",
  issueLabel_unknown_track: "Eixo desconhecido",
  issueLabel_unknown_topic: "Tema desconhecido",
  issueLabel_too_few_words: "Palavras a menos",
  issueLabel_too_many_words: "Palavras a mais",
  issueLabel_required: "Falta uma resposta obrigatória",
  issueLabel_wrong_kind: "Uma resposta do tipo errado",
  issueLabel_unknown_option: "Opção desconhecida",
  issueLabel_too_many_files: "Ficheiros a mais",
  issueLabel_file_kind_not_taken: "Uma imagem de um tipo que já não se aceita",
  issueLabel_file_too_large: "Uma imagem maior do que o campo aceita",
  issueLabel_team_size: "Número de pessoas errado",
  issueLabel_no_lead: "Ninguém no papel principal",
  issueLabel_multiple_leads: "Mais de uma pessoa no papel principal",
  issueLabel_lead_unconfirmed: "Papel principal por confirmar",
  issueLabel_role_not_offered: "Um papel que o formato não oferece",
  issueLabel_contributor_name_missing: "Falta o nome de alguém",
  issueLabel_unknown_language: "Idioma desconhecido",
  issueLabel_too_long: "Demasiado longo",
  issueLabel_locked: "Formato bloqueado",
  issueLabel_agreements_required: "Acordos por aceitar",
  issueLabel_already_contributor: "Pessoa incluída duas vezes",
  issueLabel_declined_cannot_reinvite: "Pessoa que recusou, convidada de novo",
  issueLabel_cannot_be_invited: "Endereço que não pode ser convidado",
  issueLabel_test_people_only: "Alguém que não é utilizador de teste",
  issueLabel_owner_cannot_be_removed: "Foi removida quem criou a proposta",
  issueLabel_unknown_field: "Campo desconhecido",
  issueLabel_out_of_range: "Um número fora do intervalo",
  issueLabel_not_integer: "Um número que não é inteiro",
  issueLabel_empty_title: "Sem título",
  issueLabel_self_identification: "Aviso de autoidentificação",
};
