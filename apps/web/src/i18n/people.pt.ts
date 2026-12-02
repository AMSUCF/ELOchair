import type { peopleEn } from "./people.en";

/** Machine-drafted; to be reviewed by Portuguese and Brazilian ELO members. */
export const peoplePt: Record<keyof typeof peopleEn, string> = {
  managePeopleLink: "Pessoas",
  peopleTitle: "Pessoas",
  peopleNoAccess: "Só quem preside a este congresso pode ver e alterar quem tem um papel nele.",
  peopleIntro:
    "Esta página mostra quem tem um papel neste congresso e os convites que ninguém aceitou. Uma pessoa recebe um papel ao aceitar um convite enviado a partir daqui. Pode voltar a retirar um papel.",
  peopleNoName: "Ainda sem nome",
  peopleYou: "É a sua conta",
  peopleInviteTitle: "Convidar alguém",
  peopleInviteIntro:
    "A pessoa recebe um email com um link. Nada muda até abrir o link e aceitar: nesse momento o endereço que escreveu recebe o papel, seja quem for que tenha aberto o link. O link funciona durante {days} dias. Convida-se um endereço de cada vez.",
  peopleInviteEmail: "Endereço de email",
  peopleInviteName: "Nome (opcional)",
  peopleInviteNameHint:
    "Só quem preside vê este nome, nesta página. Não é posto no email, e a pessoa indica o seu próprio nome ao aceitar.",
  peopleInviteRole: "Papel",
  peopleInviteRole_reviewer: "Revisão",
  peopleInviteRoleDoes_reviewer:
    "Vê apenas as propostas que a presidência lhe atribui, e escreve uma revisão de cada uma.",
  peopleInviteRole_chair: "Presidência",
  peopleInviteRoleDoes_chair:
    "Pode fazer tudo o que a presidência pode: ver todas as propostas e todas as pessoas que nelas constam, alterar a configuração do congresso, convidar e retirar pessoas, e passar o congresso de uma fase para a seguinte.",
  peopleInvitePools: "Comissões",
  peopleInvitePoolsHint:
    "Escolha pelo menos uma. A esta pessoa poderão ser atribuídas propostas dos formatos que estas comissões reveem.",
  peopleInviteLang: "Idioma do email",
  peopleInviteSend: "Enviar o convite",
  peopleInviteLimits:
    "Pode enviar {perInviter} convites por dia, e a um mesmo endereço podem ser enviados {perRecipient} por dia.",
  peopleEmailInvalid: "Introduza um único endereço de email válido.",
  peopleNameInvalid:
    "Use uma única linha de letras ou algarismos, no máximo {max} caracteres, sem caracteres de formatação ocultos.",
  peoplePoolsRequired: "Escolha pelo menos uma comissão.",
  peopleInvited: "O convite foi enviado para {email}.",
  peopleAlreadyInvited:
    "Já há um convite pendente para este endereço e este papel. Pode voltar a enviá-lo a partir da lista de convites.",
  peopleAlreadyHasRole: "Este endereço já tem esse papel neste congresso.",
  peopleInviteLimited:
    "Não foi enviado: hoje saíram demasiados convites. Pode enviar {perInviter} por dia, e a um mesmo endereço podem ser enviados {perRecipient} por dia. Tente amanhã.",
  peopleChairsTitle: "Presidência",
  peopleChairsIntro:
    "Quem preside dirige o congresso: vê todas as propostas, altera a configuração e gere esta página. Não pode retirar o seu próprio papel, para que o congresso tenha sempre quem o presida.",
  peopleReviewersTitle: "Quem revê",
  peopleReviewersIntro:
    "Quem revê aparece em cada comissão a que pertence, com o número de propostas que lhe estão atribuídas. Não são contadas as suas próprias propostas nem aquelas com que tem um conflito.",
  peoplePoolEmpty: "Ainda ninguém revê nesta comissão.",
  peoplePoolGone: "Sem uma comissão atual",
  peopleAssignedNone: "Nenhuma proposta atribuída",
  peopleAssignedOne: "1 proposta atribuída",
  peopleAssignedMany: "{n} propostas atribuídas",
  peopleSentOne: "1 revisão enviada",
  peopleSentMany: "{n} revisões enviadas",
  peopleOffers: "Aceita até {max}. Revê em: {languages}.",
  peopleTrackChairsTitle: "Coordenação de eixo",
  peopleTrackChairsIntro:
    "A coordenação de eixo não faz parte desta versão da aplicação. Estas pessoas receberam o papel anteriormente. Pode retirá-lo; não é possível convidar ninguém para ele.",
  peopleTracks: "Eixos: {tracks}",
  peopleAllTracks: "Todos os eixos",
  peopleInvitationsTitle: "Convites",
  peopleInvitationsIntro:
    "Convites que aguardam resposta, que foram recusados ou que expiraram. Cada um é mostrado tal como o escreveu. Não é enviado nenhum email quando alguém responde: é nesta lista que o vê. «Enviar de novo» envia um novo email com um novo link, e o link do email anterior deixa de funcionar.",
  peopleInvitationsNone: "Não há nenhum convite pendente, recusado ou expirado.",
  peopleInvitationRole_reviewer: "Convite para rever: {pools}",
  peopleInvitationRole_chair: "Convite para presidir",
  peopleInvState_waiting: "A aguardar resposta",
  peopleInvState_declined: "Recusado",
  peopleInvState_expired: "Expirado",
  peopleInvSent: "Enviado a {date}",
  peopleInvExpires: "O link funciona até {date}",
  peopleInvDeclined: "Recusado a {date}",
  peopleInvExpired: "O link deixou de funcionar a {date}",
  peopleResend: "Enviar de novo",
  peopleResendFor: "Enviar de novo o convite para {email}",
  peopleCancel: "Cancelar o convite",
  peopleCancelFor: "Cancelar o convite para {email}",
  peopleDismiss: "Retirar desta lista",
  peopleDismissFor: "Retirar desta lista o convite para {email}",
  peopleResent: "Foi enviado um novo email para {email}. O link do email anterior já não funciona.",
  peopleResendLimited:
    "Não foi enviado. Um convite pode ser enviado de novo uma vez por hora, e aplicam-se os limites diários: {perInviter} seus, {perRecipient} para um mesmo endereço.",
  peoplePoolsGone:
    "Não foi enviado: as comissões deste convite já não fazem parte do congresso, pelo que o seu link não dá nada. Cancele-o e convide a pessoa de novo.",
  peopleInvitationChanged:
    "Nada foi feito: este convite tinha mudado entretanto. A lista foi carregada de novo.",
  peopleAskCancel: "Cancelar o convite para {email}?",
  peopleCancelDoes:
    "O link do email deixa de funcionar e o convite sai desta lista. Ninguém é avisado.",
  peopleDoCancel: "Sim, cancelar",
  peopleAskDismiss: "Retirar desta lista o convite para {email}?",
  peopleDismissDoes: "Nada mais muda e ninguém é avisado. Pode voltar a convidar este endereço.",
  peopleDoDismiss: "Sim, retirar",
  peopleGoBack: "Não, voltar",
  peopleCancelled: "O convite para {email} foi cancelado. O seu link já não funciona.",
  peopleDismissed: "O convite para {email} foi retirado da lista.",
  peopleRemove: "Retirar",
  peopleRemoveFor_chair: "Retirar {name} da presidência",
  peopleRemoveFor_reviewer: "Retirar {name} da revisão",
  peopleRemoveFor_track_chair: "Retirar {name} da coordenação de eixo",
  peopleAskRemove_chair: "Retirar {name} da presidência?",
  peopleAskRemove_reviewer: "Retirar {name} da revisão?",
  peopleAskRemove_track_chair: "Retirar {name} da coordenação de eixo?",
  peopleRemoveDoes_chair:
    "{name} deixará de poder ver as propostas como presidência, alterar a configuração, convidar ou retirar pessoas e alterar a fase do congresso. Não é avisado/a por email. Os convites que enviou ficam como estão: pode cancelar qualquer um na lista abaixo. Para que volte a presidir, convide-o/a de novo.",
  peopleRemoveDoes_reviewer:
    "{name} deixará de rever neste congresso, em todas as comissões, e deixará de ver as propostas que lhe estavam atribuídas. Não é avisado/a por email. Para que volte a rever, convide-o/a de novo.",
  peopleRemoveDoes_track_chair:
    "{name} deixará de gerir as propostas dos seus eixos. Não é avisado/a por email. Nesta versão da aplicação não é possível convidar ninguém para este papel.",
  peopleRemoveAssignedNone: "Não lhe está atribuída nenhuma das propostas que gere.",
  peopleRemoveAssignedOne:
    "Está-lhe atribuída 1 proposta das que gere, que perderá esta pessoa como revisora.",
  peopleRemoveAssignedMany:
    "Estão-lhe atribuídas {n} propostas das que gere, que perderão esta pessoa como revisora.",
  peopleRemoveKeepOne:
    "1 proposta das que gere tem uma revisão sua já enviada: essa revisão continua a fazer parte do processo da proposta, e esta pessoa continua a aparecer nela.",
  peopleRemoveKeepMany:
    "{n} propostas das que gere têm uma revisão sua já enviada: essas revisões continuam a fazer parte do processo de cada proposta, e esta pessoa continua a aparecer nelas.",
  peopleRemoveLoseNone: "Não lhe está atribuída mais nenhuma proposta das que gere.",
  peopleRemoveLoseOne:
    "Está-lhe atribuída mais 1 proposta das que gere, que perderá esta pessoa como revisora.",
  peopleRemoveLoseMany:
    "Estão-lhe atribuídas mais {n} propostas das que gere, que perderão esta pessoa como revisora.",
  peopleRemoveDrafts: "As revisões que começou e não enviou são descartadas.",
  peopleDoRemove: "Sim, retirar",
  peopleRemoved_chair: "{name} já não preside a este congresso.",
  peopleRemoved_reviewer: "{name} já não revê neste congresso.",
  peopleRemoved_track_chair: "{name} já não coordena nenhum eixo deste congresso.",
  peopleRemoveStale:
    "Nada foi retirado: o número de propostas atribuídas a esta pessoa, ou o de revisões que enviou, mudou. Leia os novos números e confirme de novo.",
  peopleRemoveGone:
    "Nada foi retirado: esta pessoa já não tem esse papel. A lista foi carregada de novo.",
  peopleUnconfirmed: "O servidor não confirmou. Tente novamente.",
  roleInvTitle: "Convite",
  roleInvTitle_reviewer: "Tem um convite para rever",
  roleInvTitle_chair: "Tem um convite para integrar a presidência",
  roleInvFrom: "O convite é de quem preside a {conference}.",
  roleInvCommittees: "Comissões",
  roleInvFor: "Convite para",
  roleInvMeans_reviewer:
    "Se aceitar: a presidência atribui-lhe propostas; lê-as e escreve uma breve revisão de cada uma.",
  roleInvMeans_chair:
    "Se aceitar: poderá ver todas as propostas e todas as pessoas que nelas constam, alterar a configuração do congresso, convidar pessoas e passar o congresso de uma fase para a seguinte.",
  roleInvBound:
    "Este convite é para {email}. Se aceitar, esse endereço recebe o papel, seja quem for que abra este link. Aceitar não inicia sessão.",
  roleInvExpires: "Pode responder até {date}.",
  roleInvLanguages: "Idiomas em que pode rever",
  roleInvLanguagesHint: "Escolha pelo menos um.",
  roleInvLanguagesRequired: "Escolha pelo menos um idioma para aceitar.",
  roleInvLoad: "O máximo de propostas que está disponível para rever",
  roleInvLoadHint:
    "Um número inteiro de {min} a {max}. A presidência vê-o quando atribui propostas.",
  roleInvLoadInvalid: "Introduza um número inteiro de {min} a {max}.",
  roleInvYourName: "O seu nome",
  roleInvNameHelp: "O seu próprio nome, tal como a presidência o verá.",
  roleInvNameRequired: "Introduza o seu nome para aceitar.",
  roleInvAccept: "Aceitar",
  roleInvDecline: "Recusar",
  roleInvDeclineNote:
    "Recusar não exige mais nada. A presidência verá que recusou; não é enviado nenhum email.",
  roleInvAccepted_reviewer:
    "Obrigado: {email} já revê para {conference}. Pode entrar com esse endereço quando quiser.",
  roleInvAccepted_chair:
    "Obrigado: {email} já preside a {conference}. Entre com esse endereço para gerir o congresso.",
  roleInvDeclined: "Recusou. Não foi atribuído nenhum papel, e a presidência verá a sua resposta.",
  roleInvInvalid:
    "Este link de convite já não funciona: expirou, já foi respondido ou foi cancelado. Se recebeu um email mais recente, use o link desse email. Caso contrário, peça a quem preside ao congresso que o/a convide de novo.",
  testUsersTitle: "Utilizadores de teste",
  testUsersNoAccess: "Só quem preside a este congresso pode usar os seus utilizadores de teste.",
  testUsersIntro:
    "Os utilizadores de teste são pessoas incluídas neste congresso que só quem o preside pode usar. Prima «Ver como» para ver o congresso como uma delas o vê: é essa pessoa em todas as páginas, até premir «Voltar a ser quem é» no topo.",
  testUsersApart:
    "O que um utilizador de teste faz são dados de teste. Ficam à parte das propostas reais do congresso: não são contados em lado nenhum, não estão em nenhuma exportação e só são mostrados a quem preside, com a etiqueta «Teste». Nenhum email sobre eles sai do sistema: o correio para um utilizador de teste fica guardado nesta página. As datas da chamada e a fase do congresso não limitam um utilizador de teste.",
  testStepsTitle: "Experimente todo o percurso, em três passos",
  testStep1:
    "Seja um autor de teste: prima «Ver como» junto a um e submeta uma proposta. Depois volte a ser quem é.",
  testStep2:
    "Atribua uma pessoa revisora de teste e seja essa pessoa: abra a proposta a partir de «Submissões», em «Propostas de teste», atribua na sua página uma pessoa revisora de teste, e depois prima aqui «Ver como» junto a ela e escreva a revisão.",
  testStep3:
    "Decida, envie e leia o que é comunicado a quem a escreveu: registe uma decisão na página da proposta, prima mais abaixo «Enviar as decisões de teste» e leia o email em «Correio para as pessoas de teste». Vendo como o autor de teste, a página da proposta também mostra a decisão.",
  testAuthorsTitle: "Autores de teste",
  testAuthorsHint:
    "Para juntar um autor de teste à proposta do outro, convide-o pelo endereço aqui indicado. Uma proposta de teste só aceita utilizadores de teste.",
  testReviewersTitle: "Pessoas revisoras de teste",
  testReviewersIntro:
    "Duas por cada comissão de revisão. Uma pessoa revisora de teste só revê propostas de teste, para a sua própria comissão, em qualquer fase do congresso. «Ver como» abre «As minhas revisões» tal como essa pessoa as tem.",
  testViewAs: "Ver como {name}",
  testMailTitle: "Correio para as pessoas de teste",
  testMailIntro:
    "O que foi enviado às pessoas de teste, primeiro o mais recente. Nada disto saiu do sistema.",
  testMailNone: "Ainda não foi guardado nenhum email.",
  testMailTo: "Para {name} · {when}",
  testMailMore: "Mostrar mais",
  testResetTitle: "Apagar os dados de teste",
  testResetIntro:
    "Isto remove todas as propostas de teste deste congresso, com tudo o que lhes pertence, e o correio guardado para as suas pessoas de teste. As pessoas de teste ficam, como no início. Nada de real é tocado.",
  testResetButton: "Apagar os dados de teste",
  testResetAsk: "Remover os dados de teste deste congresso?",
  testResetWhat:
    "Propostas de teste: {proposals}. Emails guardados: {mail}. Não podem ser recuperados.",
  testResetYes: "Sim, remover",
  testResetDone: "Removidos. Propostas de teste: {proposals}. Emails guardados: {mail}.",
  testResetNothing: "Não há dados de teste para remover.",
  actingAs: "A ver como {name}",
  actingReturn: "Voltar a ser quem é",
  actingReturnFailed: "Não funcionou. Tente de novo, ou termine a sessão.",
  testLabel: "Teste",
  testProposalNote:
    "Esta é uma proposta de teste, feita por um utilizador de teste. Não é contada em lado nenhum e só aceita pessoas revisoras de teste. A sua decisão é de teste e é enviada a partir da página «Utilizadores de teste». «Apagar os dados de teste» nessa página remove-a.",
  submissionsTestTitle: "Propostas de teste",
  submissionsTestWhat:
    "Foram submetidas pelos utilizadores de teste deste congresso. Não são contadas em lado nenhum e não estão em nenhuma exportação. O rascunho de um autor de teste aparece aqui depois de submetido.",
  submissionsTestReset:
    "Para as remover: «Apagar os dados de teste», na página «Utilizadores de teste»",
  submissionsTestShowing: "A mostrar as {shown} mais recentes de {total}.",
};
