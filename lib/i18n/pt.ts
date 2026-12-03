import type { Messages } from '@/lib/i18n';

// The app's copy in Portuguese (Portugal), key for key with lib/i18n/en.ts.
export const pt: Messages = {
  errors: {
    signedOut: 'Sessão terminada. Entra outra vez para continuares.',
    cannotReach: (what) => `Não foi possível contactar ${what}.`,
    cspHint: (origin) =>
      `Se a app corre na imagem Docker, confirma também que CSP_CONNECT_SRC inclui ${origin}.`,
    serverCheck:
      'Confirma o endereço e que o servidor aceita esta origem (CORS_ALLOWED_ORIGINS).',
    identityProvider: 'o fornecedor de identidade',
    providerCheck:
      'Confirma a ligação à rede e que o fornecedor aceita esta origem.',
    providerStatus: (status) =>
      `O fornecedor de identidade respondeu ${status} ao pedir a sua configuração.`,
    serverMoved: 'O endereço do servidor mudou entretanto. Tenta outra vez.',
    loginCancelled: 'O início de sessão foi cancelado.',
    noCode: 'O fornecedor de identidade não devolveu um código de acesso.',
    renewFailed:
      'Não foi possível renovar a sessão. Confirma a ligação à rede.',
    invalidAddress: 'Endereço do servidor inválido.',
    httpsOnly:
      'O endereço tem de usar https (http só é aceite para localhost).',
    noLogin:
      'Este servidor não tem o login da app configurado: falta definir OIDC_PUBLIC_CLIENT_ID no wealth-service.',
    addressFirst: 'Indica primeiro o endereço do servidor.',
    configStatus: (status) =>
      `O servidor respondeu ${status} ao pedir a configuração de login.`,
    badConfig: 'O servidor devolveu uma configuração de login inválida.',
    badIssuer: 'O servidor indicou um fornecedor de identidade inválido.',
    issuerHttps:
      'O fornecedor de identidade indicado pelo servidor tem de usar https (http só é aceite para localhost).',
    tokenRefusedAtLogin:
      'O servidor recusou o token do fornecedor de identidade. Confirma que os tokens do cliente público trazem a audiência definida em OIDC_AUDIENCE e o scope openid.',
    requestFailed: (status) => `O pedido falhou (${status}).`,
    status: {
      400: 'Verifica os dados e tenta outra vez.',
      401: 'Sessão terminada. Entra outra vez para continuares.',
      404: 'Registo não encontrado.',
      409: 'Conflito com o estado atual. Atualiza e tenta outra vez.',
      502: 'Não foi possível contactar o wealth-service. Verifica se está a correr.',
    },
    fields: {
      transactionAmount: 'Montante',
      occurredAt: 'Data',
      category: 'Categoria',
      description: 'Nota',
      name: 'Nome',
      currentAmount: 'Valor',
      goalAmount: 'Objetivo',
      goalObjective: 'Data do objetivo',
      accountId: 'Conta',
      value: 'Valor',
      valuedAt: 'Data',
      type: 'Tipo',
      frequency: 'Frequência',
      day: 'Dia',
      startsOn: 'Início',
      endsOn: 'Fim',
      mode: 'Modo',
    },
  },
  notices: {
    saved: 'Guardado',
    pullToRefresh: (done) => `${done}. Puxa para atualizar os saldos.`,
    movementRecorded: 'Movimento registado',
    movementReversed: 'Movimento revertido',
    reverseMoved:
      'Uma finalidade deste movimento mudou de conta desde então, por isso já não pode ser revertido.',
    accountCreated: 'Conta criada',
    accountUpdated: 'Conta atualizada',
    valueRecorded: 'Valor registado',
    bucketCreated: 'Finalidade criada',
    accountGone: 'Essa conta já não existe. Atualiza e escolhe outra.',
    bucketMoved: 'Finalidade mudada de conta',
    bucketUpdated: 'Finalidade atualizada',
    onlyEmptyMoves:
      'Só uma finalidade vazia pode mudar de conta. Tira-lhe primeiro o dinheiro (Mover ou Gastar) e depois muda a conta.',
    bucketArchived: 'Finalidade arquivada',
    goalCreated: 'Objetivo criado',
    goalUpdated: 'Objetivo atualizado',
    goalRemoved: 'Objetivo removido',
    recurringCreated: 'Recorrente criado',
    recurringUpdated: 'Recorrente atualizado',
    recurringDeleted: 'Recorrente apagado',
    occurrenceSkipped: 'Ocorrência saltada',
  },
  notifications: {
    channelName: 'Lembretes',
    channelDescription:
      'Lembretes para registar valores e acompanhar objetivos.',
    valuationTitle: 'Hora de atualizar os investimentos',
    valuationBody: 'Regista quanto valem hoje as tuas contas de investimento.',
    goalFallbackName: 'objetivo',
    goalTitle: (days, name) => `Faltam ${days} dias para ${name}`,
    goalBody: (left, target) =>
      `Ainda faltam ${left} para chegares a ${target}.`,
    pushNotConfigured: 'As notificações push ainda não estão configuradas.',
    pushDenied: 'Sem permissão para notificações.',
  },
  accountTypes: {
    SAVINGS: { label: 'Poupança', hint: 'Banco, depósitos, contas à ordem.' },
    INVESTMENT: {
      label: 'Investimento',
      hint: 'Corretoras, fundos, ações. Podes registar quanto vale.',
    },
  },
  categories: {
    OTHER: 'Outra',
    HOUSE: 'Casa',
    EMERGENCY: 'Emergência',
    CAR: 'Carro',
    INVESTMENT: 'Investimento',
  },
  effects: {
    INCOME: 'Entrada',
    EXPENSE: 'Saída',
    TRANSFER: 'Transferência',
    ALLOCATE: 'Alocação',
    DEALLOCATE: 'Desalocação',
    REALLOCATE: 'Realocação',
  },
  movement: {
    noAccount: 'Adiciona primeiro uma conta.',
    transferNeedsMore:
      'Precisas de outra conta ou de uma finalidade para transferir.',
    allocateNeedsBucket:
      'Cria primeiro uma finalidade para lhe dares dinheiro.',
    missingAmount: 'Indica o montante',
    missingFrom: 'Escolhe de onde sai',
    missingTo: 'Escolhe para onde vai',
    missingPlace: 'Escolhe uma conta ou finalidade',
    sameSides: 'A origem e o destino são iguais',
    onlyHas: (name, amount) => `${name} só tem ${amount}`,
    outside: 'fora',
    theAmount: 'O montante',
    pickSides: 'Escolhe de onde sai e para onde vai o dinheiro.',
    incomeToBucket: (value, account, bucket) =>
      `${value} entra em ${account} e fica para ${bucket}. O total sobe.`,
    income: (value, to) => `${value} entra em ${to}. O total sobe.`,
    expenseFromBucket: (value, account, bucket) =>
      `${value} sai de ${account}, pago por ${bucket}. O total desce.`,
    expense: (value, from) => `${value} sai de ${from}. O total desce.`,
    transfer: (value, from, to) =>
      `${value} passa de ${from} para ${to}. O total fica igual.`,
    allocate: (value, from, to) =>
      `${value} de ${from} fica para ${to}. O saldo da conta não muda.`,
    deallocate: (value, from, to) =>
      `${value} sai de ${from} e fica livre em ${to}. O saldo da conta não muda.`,
    reallocate: (value, from, to, account) =>
      `${value} passa de ${from} para ${to}, dentro de ${account}. O saldo da conta não muda.`,
  },
  goals: {
    noGoal: 'Sem objetivo',
    goalReached: 'Objetivo alcançado',
    goalsReached: 'Objetivos alcançados',
    left: (amount) => `Faltam ${amount}`,
  },
  history: {
    today: 'Hoje',
    yesterday: 'Ontem',
  },
  recurring: {
    unknownAccount: 'Conta',
    archivedBucket: 'Finalidade arquivada',
    frequencies: { WEEKLY: 'Semanal', MONTHLY: 'Mensal', YEARLY: 'Anual' },
    weekdays: [
      { short: 'Seg', long: 'segunda', on: 'à segunda' },
      { short: 'Ter', long: 'terça', on: 'à terça' },
      { short: 'Qua', long: 'quarta', on: 'à quarta' },
      { short: 'Qui', long: 'quinta', on: 'à quinta' },
      { short: 'Sex', long: 'sexta', on: 'à sexta' },
      { short: 'Sáb', long: 'sábado', on: 'ao sábado' },
      { short: 'Dom', long: 'domingo', on: 'ao domingo' },
    ],
    everyWeek: (on) => `Todas as semanas, ${on}`,
    everyMonth: (day) => `Todos os meses, ao dia ${day}`,
    everyMonthLast: 'No último dia de cada mês',
    everyYear: (day, month) => `Todos os anos, a ${day} de ${month}`,
    weekly: (on) => `Semanal, ${on}`,
    monthly: (day) => `Mensal, dia ${day}`,
    monthlyLast: 'Mensal, último dia',
    yearly: (day, month) => `Anual, ${day} de ${month}`,
    today: 'hoje',
    yesterday: 'ontem',
    daysAgo: (days) => `há ${days} dias`,
    tomorrow: 'amanhã',
    inDays: (days) => `em ${days} dias`,
    onDay: (day) => `a ${day}`,
    notDueYet: (day) => `A próxima ocorrência é só a ${day}.`,
    alreadyHandled:
      'Esta ocorrência já tinha sido tratada noutro dispositivo. A lista foi atualizada.',
    changedMeanwhile:
      'Este recorrente foi alterado noutro dispositivo entretanto. Os dados foram atualizados: revê e tenta outra vez.',
    busy: 'A conta ou a finalidade estava ocupada com outro movimento. Tenta outra vez.',
    checkDetails: 'Verifica os dados',
    known: {
      'Give an account or a bucket, not both':
        'Em cada lado escolhe uma conta ou uma finalidade, não as duas.',
      'A recurring needs an origin or a destination':
        'Escolhe pelo menos uma conta ou finalidade, de onde sai ou para onde vai.',
      'Origin and destination are the same': 'A origem e o destino são iguais.',
      'day must be between 1 and 7 for WEEKLY':
        'Num recorrente semanal, o dia é de segunda a domingo.',
      'endsOn must not be before startsOn':
        'O fim não pode ser antes do início.',
      'Account not found':
        'Essa conta já não existe. Atualiza e escolhe outra.',
      'Bucket not found':
        'Essa finalidade já não existe ou foi arquivada. Atualiza e escolhe outra.',
      'Recurring not found': 'Este recorrente já não existe.',
      'This recurring is recorded automatically':
        'Este recorrente é automático: não se confirma nem se salta.',
      'This recurring has finished': 'Este recorrente já terminou.',
    },
  },
};
