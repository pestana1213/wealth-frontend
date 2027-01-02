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
    badSnapshot: 'O servidor enviou dados que a app não consegue ler.',
    issuerHttps:
      'O fornecedor de identidade indicado pelo servidor tem de usar https (http só é aceite para localhost).',
    tokenRefusedAtLogin:
      'O servidor recusou o token do fornecedor de identidade. Confirma que os tokens do cliente público trazem a audiência definida em OIDC_AUDIENCE e o scope openid.',
    photoGone: 'Esta fotografia já não está neste dispositivo.',
    badPhoto:
      'Não foi possível abrir este ficheiro como fotografia. Escolhe outro.',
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
      completedOn: 'Data',
      'expense.amount': 'Montante',
      'expense.category': 'Categoria',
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
    refused: {
      amount: 'Indica um montante com duas casas decimais no máximo.',
      amountPositive: 'O montante tem de ser maior do que zero.',
      amountNotNegative: 'O montante não pode ser negativo.',
      name: 'Indica um nome.',
      tooLong: 'Usa no máximo 255 caracteres.',
      date: 'Indica uma data válida.',
      futureDate: 'A data não pode ser no futuro.',
      category: 'Escolhe uma das categorias.',
      accountType: 'Escolhe um tipo de conta.',
      id: 'Essa referência não é válida.',
      noSides: 'Um movimento precisa de uma origem ou de um destino.',
      sameSides: 'A origem e o destino são o mesmo.',
      accountOrBucket: 'Cada lado é uma conta ou uma finalidade, não ambas.',
      accountNotFound: 'Conta não encontrada.',
      bucketNotFound: 'Finalidade não encontrada.',
      goalNotFound: 'Objetivo não encontrado.',
      goalCompleted: 'Este objetivo já está marcado como gasto.',
      photoNotFound: 'Fotografia não encontrada.',
      photoLimit: 'Um objetivo pode ter no máximo 10 fotografias.',
      transactionNotFound: 'Movimento não encontrado.',
      bucketBelowZero: 'Uma finalidade não pode ficar abaixo de zero.',
      bucketElsewhere: 'A finalidade já não está nessa conta.',
      reversalOfReversal:
        'Uma reversão não pode ser revertida. Regista antes um movimento novo.',
      alreadyReversed: 'Este movimento já foi revertido.',
      reversalBucketArchived:
        'Uma finalidade deste movimento está arquivada, por isso já não pode ser revertido.',
      reversalBucketMoved:
        'Uma finalidade deste movimento mudou de conta desde então, por isso já não pode ser revertido.',
      bucketArchived: 'Esta finalidade está arquivada.',
      archiveNotEmpty:
        'A finalidade ainda tem dinheiro. Tira-o antes de a arquivar.',
      moveNotEmpty:
        'A finalidade ainda tem dinheiro. Tira-o antes de mudar a conta.',
      valuationNotInvestment:
        'Só se registam valores em contas de investimento.',
      valuationExists: 'Já há um valor registado para esta data.',
      frequency: 'Escolhe de quanto em quanto tempo se repete.',
      mode: 'Escolhe se o confirmas tu ou se é registado automaticamente.',
      day: 'Escolhe um dia do mês, de 1 a 31.',
      weekday: 'Num recorrente semanal, o dia é de segunda a domingo.',
      endsBeforeStart: 'O fim não pode ser antes do início.',
      recurringNotFound: 'Recorrente não encontrado.',
      recurringAuto:
        'Este recorrente é automático: não se confirma nem se salta.',
      recurringFinished: 'Este recorrente já terminou.',
      recurringNotDue: 'A próxima ocorrência ainda não chegou.',
      version: 'Essa referência de versão não é válida.',
      clientIdTaken: 'Este identificador já pertence a outro registo.',
      notAnOccurrence: 'Essa data não é uma ocorrência deste recorrente.',
      occurrenceNotDue: 'Essa ocorrência ainda não chegou.',
      occurrenceHandled: 'Essa ocorrência já foi tratada.',
      occurrenceOutOfOrder: 'Trata primeiro a ocorrência pendente mais antiga.',
      occurrenceSkipped:
        'Essa ocorrência foi saltada, por isso já não pode ser confirmada.',
      occurrenceRecorded:
        'Essa ocorrência foi registada, por isso já não pode ser saltada.',
    },
  },
  notices: {
    saved: 'Guardado',
    pullToRefresh: (done) => `${done}. Puxa para atualizar os saldos.`,
    movementRecorded: 'Movimento registado',
    movementReversed: 'Movimento revertido',
    categoryChanged: 'Categoria mudada',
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
    goalCompleted: 'Objetivo marcado como gasto',
    goalReopened: 'Objetivo reaberto',
    photosAdded: (count) =>
      count === 1
        ? 'Fotografia adicionada'
        : `${count} fotografias adicionadas`,
    photoRemoved: 'Fotografia removida',
    recurringCreated: 'Recorrente criado',
    recurringUpdated: 'Recorrente atualizado',
    recurringDeleted: 'Recorrente apagado',
    occurrenceSkipped: 'Ocorrência saltada',
    autoStuck: (name, due, reason) =>
      `«${name}», previsto para ${due}, não foi registado automaticamente. ${reason} Volta a ser tentado sempre que abres a app.`,
    autoStuckMany: (names) =>
      `Estes movimentos automáticos não foram registados: ${names}. Voltam a ser tentados sempre que abres a app.`,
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
    HOUSE: 'Habitação',
    EMERGENCY: 'Emergência',
    CAR: 'Carro',
    INVESTMENT: 'Investimento',
    SALARY: 'Salário',
    REFUND: 'Reembolso',
    SIDE_INCOME: 'Rendimento extra',
    UTILITIES: 'Água, luz e gás',
    HOUSEWARE: 'Artigos para a casa',
    GROCERIES: 'Supermercado',
    RESTAURANTS: 'Restaurantes',
    FUEL: 'Combustível',
    TRANSIT: 'Transportes públicos',
    LEISURE: 'Entretenimento',
    SUBSCRIPTIONS: 'Subscrições',
    TRAVEL: 'Viagens',
    CLOTHES: 'Roupa',
    HEALTH: 'Saúde',
    GIFTS: 'Prendas',
  },
  categoryGroups: {
    HOME: 'Casa',
    FOOD: 'Alimentação',
    TRANSPORT: 'Transportes',
    LEISURE: 'Lazer',
    PERSONAL: 'Pessoal',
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
    bucketShort: (name, amount) =>
      `${name} só tem ${amount}. Baixa o valor ou tira-o de outro sítio.`,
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
    // Which device recorded a movement, in server mode.
    thisDevice: 'Este dispositivo',
    anotherDevice: 'Outro dispositivo',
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
  common: {
    save: 'Guardar',
    saving: 'A guardar…',
    cancel: 'Cancelar',
    creating: 'A criar…',
    close: 'Fechar',
    retry: 'Tentar outra vez',
    loading: 'A carregar',
    today: 'Hoje',
    yesterday: 'Ontem',
    otherDay: 'Outro dia',
    name: 'Nome',
    amount: 'Montante',
    category: 'Categoria',
    note: 'Nota',
    date: 'Data',
    type: 'Tipo',
    account: 'Conta',
    route: 'Percurso',
    from: 'De',
    to: 'Para',
    outside: 'Fora',
    newMoney: 'Dinheiro novo',
    spent: 'Gasto',
    skip: 'Saltar',
    skipping: 'A saltar…',
    confirm: 'Confirmar',
    confirming: 'A confirmar…',
    never: 'Nunca',
    noDate: 'sem data',
    noRoute: 'Sem origem ou destino',
    transactionDate: 'Data do movimento',
    toConfirm: (count) => `${count} por confirmar`,
    toAllocate: (amount) => `${amount} por alocar`,
    bucketIn: (account) => `Finalidade em ${account}`,
    recentTransactions: 'Últimos movimentos',
    addAccount: 'Adicionar conta',
    createBucket: 'Criar finalidade',
    recordTransaction: 'Registar movimento',
    createRecurring: 'Criar recorrente',
    newRecurring: 'Novo recorrente',
    nameRecurring: 'Dá um nome ao recorrente',
    wantToSave: 'Quero juntar',
    byWhenOptional: 'Até quando (opcional)',
  },
  tabs: {
    inicio: 'Início',
    contas: 'Contas',
    finalidades: 'Finalidades',
    historico: 'Histórico',
  },
  shell: {
    signingIn: 'A entrar',
    settings: 'Definições',
    profileAndSettings: 'Perfil e definições',
    hello: 'Olá,',
    welcome: 'bem-vindo',
    refresh: 'Atualizar',
    settingsAndSession: 'Definições e sessão',
    navigation: 'Navegação',
    recordOrCreate: 'Registar ou criar',
    offline: 'Sem ligação',
    offlineKept:
      'As tuas alterações ficam guardadas neste dispositivo e são enviadas quando o servidor responder.',
    offlineWaiting: (count) =>
      `${count} ${count === 1 ? 'alteração está' : 'alterações estão'} à espera de envio.`,
    offlineSince: (when) => `A mostrar os teus dados de ${when}.`,
    syncing: 'A sincronizar',
    syncState: (state, waiting, refused) =>
      [
        state,
        waiting ? `${waiting} à espera` : '',
        refused ? `${refused} por sincronizar` : '',
      ]
        .filter(Boolean)
        .join(', '),
  },
  welcome: {
    hello: (name) => (name ? `Olá, ${name}.` : 'Olá.'),
    failed: 'Algo falhou.',
    couldNotLoad: 'Não foi possível carregar as tuas contas.',
    signOut: 'Terminar sessão',
    signInTitle: 'Entra na tua conta.',
    signInHint:
      'Indica o endereço do teu wealth-service e entra pelo teu fornecedor de identidade.',
    signingIn: 'A entrar…',
    signIn: 'Entrar',
  },
  mode: {
    question: 'Como queres guardar os teus dados?',
    hint: 'Podes mudar isto mais tarde nas Definições.',
    local: 'Neste dispositivo',
    localHint: 'Nada sai deste dispositivo. Sem conta nem servidor.',
    server: 'No meu servidor',
    serverHint: 'Liga-te ao teu wealth-service e entra na tua conta.',
    localInstead: 'Guardar antes os dados neste dispositivo',
    data: 'Dados',
    useServer: 'Usar antes o meu servidor',
    useServerHint: 'Os dados deste dispositivo ficam aqui, intactos.',
    useLocal: 'Usar antes este dispositivo',
    useLocalHint: 'O teu servidor e os dados dele ficam como estão.',
    elsewhere: 'A app está aberta noutro separador.',
    elsewhereHint:
      'Só um separador de cada vez pode mudar os teus dados, para nada se perder.',
    useHere: 'Usar aqui',
    autoOnDevice:
      'Registado automaticamente no dia certo, da próxima vez que abrires a app. Se não puder ser registado, a app avisa-te.',
    autoOnServer:
      'O teu servidor regista-o no dia certo, dentro de uma hora, com a app aberta ou não. Se não puder ser registado, a app avisa-te.',
  },
  move: {
    offer: 'Mover os meus dados para o meu servidor',
    offerHint:
      'Entra, vê o que vai ser enviado e envia. Este dispositivo fica com a sua cópia.',
    title: 'Mover os teus dados para o teu servidor',
    signInHint:
      'Entra na conta do servidor que vai guardar os teus dados. Tem de estar vazia.',
    signIn: 'Entrar',
    checking: 'A verificar o teu servidor…',
    preview: 'Vai ser enviado para o teu servidor:',
    accounts: 'Contas',
    buckets: 'Finalidades',
    goals: 'Objetivos',
    completed: 'Conquistas',
    photos: 'Fotografias',
    photosMissing: (count) =>
      count === 1
        ? '1 fotografia já não tem ficheiro neste dispositivo e não vai ser enviada.'
        : `${count} fotografias já não têm ficheiro neste dispositivo e não vão ser enviadas.`,
    recurrings: 'Movimentos recorrentes',
    movements: 'Movimentos',
    valuations: 'Valorizações',
    dates: 'Datas',
    resumes: (done, total) =>
      `Já começaste a mover os dados: ${done} de ${total} passos estão copiados. Continua a partir daí.`,
    keep: 'Os dados deste dispositivo ficam aqui, intactos.',
    start: 'Mover os meus dados',
    copying: (done, total) => `A copiar ${done} de ${total} alterações…`,
    sending: (done, total) => `A enviar ${done} de ${total} alterações…`,
    doNotClose:
      'Mantém a app aberta. Se parar, começa outra vez: continua onde estava.',
    done: 'Os teus dados estão no teu servidor.',
    doneHint:
      'A partir de agora a app usa o teu servidor. Os dados deste dispositivo ficam aqui.',
    useServer: 'Usar o meu servidor agora',
    useAnyway: 'Usar o meu servidor mesmo assim',
    differs:
      'Foi tudo enviado, mas o teu servidor não mostra os mesmos dados que este dispositivo:',
    tryAgain: 'Tentar outra vez',
    cancel: 'Agora não',
    interrupted:
      'O teu servidor deixou de responder. O que foi copiado fica guardado: tenta outra vez para continuares.',
    refused: {
      notEmpty:
        'Esta conta do servidor já tem dados. Os teus dados só podem ir para uma conta vazia: entra com outra.',
      unbalanced:
        'Alguns saldos deste dispositivo não batem certo com o seu histórico, por isso não podem ser refeitos no servidor:',
      differs:
        'Não foi possível refazer os teus dados no servidor exatamente como estão aqui:',
      refused: 'O teu servidor recusou parte dos teus dados:',
    },
  },
  backup: {
    title: 'Cópia de segurança',
    export: 'Exportar uma cópia',
    lastExport: (date) => `Última cópia a ${date}.`,
    neverExported: 'Ainda não há nenhuma cópia.',
    import: 'Importar uma cópia',
    importHint: 'Substitui tudo neste dispositivo.',
    notPersistent:
      'Este navegador pode apagar os dados deste dispositivo quando ficar sem espaço. Exporta uma cópia e guarda-a onde quiseres.',
    contents: (accounts, movements) =>
      `${accounts} ${accounts === 1 ? 'conta' : 'contas'} e ${movements} ${movements === 1 ? 'movimento' : 'movimentos'}`,
    holds: 'Na cópia',
    dates: 'Datas',
    range: (from, to) => `${from} a ${to}`,
    exportedOn: 'Exportada',
    replaceWarning:
      'Importar substitui todos os dados deste dispositivo pelos desta cópia. Não dá para desfazer.',
    replace: 'Substituir os meus dados',
    exported: 'Cópia exportada.',
    imported: 'Cópia importada.',
    refused: {
      unreadable:
        'Este ficheiro não é uma cópia do wealth: não foi possível lê-lo.',
      notBackup: 'Este ficheiro não é uma cópia do wealth.',
      version:
        'Esta cópia foi feita por outra versão da app e não pode ser lida aqui.',
      damaged: 'Esta cópia está danificada. Nada foi importado.',
    },
    importFailed: (detail) =>
      `A importação falhou e os teus dados ficaram como estavam. ${detail}`,
    reminderTitle: 'Hora de uma cópia',
    reminderNever:
      'Os teus dados só existem neste dispositivo. Exporta uma cópia para os guardares.',
    exportNow: 'Exportar',
    remindLater: 'Lembrar daqui a 30 dias',
  },
  intro: {
    label: 'Introdução',
    skip: 'Saltar',
    next: 'Seguinte',
    start: 'Começar',
    allTitle: 'Todo o teu dinheiro, num só sítio',
    allText:
      'Vê quanto tens, onde está e para que serve. Sem folhas de cálculo.',
    accountsTitle: 'Contas: onde está',
    accountsText:
      'Um banco, uma corretora, um mealheiro. Cada conta guarda o seu saldo — e, se investires, quanto vale hoje.',
    bucketsTitle: 'Finalidades: para que serve',
    bucketsText:
      'Cada conta divide o seu dinheiro por destinos como Casa ou Emergência, e cada destino pode ter vários objetivos. O total não muda — só fica organizado.',
    recurringTitle: 'Recorrentes: o que se repete',
    recurringText:
      'Renda, salário, subscrições. Regista uma vez e, quando chegar o dia, a app pede-te para confirmar ou saltar.',
    plusTitle: 'Tudo começa no +',
    plusText:
      'Escreve o montante, escolhe de onde sai e para onde vai, guarda. Se é entrada, saída, transferência ou alocação, a app percebe sozinha.',
    worth: ['24 850', ',00 €'],
    gain: '▲ + 1 240 € no mercado',
    bank: 'Banco',
    bankAmount: '8 200 €',
    broker: 'Corretora',
    brokerAmount: '16 400 €',
    piggy: 'Mealheiro',
    piggyAmount: '250 €',
    rent: 'Renda',
    rentAmount: '−750 €',
    salary: 'Salário',
    salaryAmount: '+1 800 €',
    netflixAmount: '−13,99 €',
  },
  presets: {
    INCOME: {
      title: 'Entrada',
      hint: 'Dinheiro novo: salário, reembolso, juros.',
    },
    EXPENSE: { title: 'Saída', hint: 'Dinheiro que gastaste ou saiu.' },
    TRANSFER: {
      title: 'Transferir',
      hint: 'Entre contas, ou para uma finalidade noutra conta.',
    },
    ALLOCATE: {
      title: 'Alocar',
      hint: 'Dar um destino ao dinheiro, sem sair da conta.',
    },
  },
  sheets: {
    quick: 'O que queres fazer?',
    newRecurringHint: 'Um movimento que se repete.',
    recurring: 'Recorrente',
    recurringSubtitle: 'Recorrente',
    due: 'Por confirmar',
    account: 'Conta',
    bucket: 'Finalidade',
    transaction: 'Movimento',
    newAccount: 'Nova conta',
    newAccountHint: 'Um sítio onde tens dinheiro.',
    newBucket: 'Nova finalidade',
    newBucketHint: 'Um destino para parte do dinheiro de uma conta.',
    newGoal: 'Novo objetivo',
    newGoalHint: 'Quanto queres juntar.',
    completeGoal: 'Marcar como gasto',
    achievement: 'Conquista',
    settings: 'Definições',
    sync: 'Sincronização',
  },
  quickAdd: {
    create: 'Criar',
    account: 'Conta',
    bucket: 'Finalidade',
    goal: 'Objetivo',
    recurring: 'Recorrente',
  },
  movementForm: {
    recent: 'Recentes',
    change: 'Alterar',
    typeFollows: 'O tipo segue a origem e o destino',
    whatHappens: 'O que vai acontecer',
    repeat: 'Repetir',
    repeatHint: 'Renda, salário, subscrições.',
    namePlaceholder: 'Ex.: Renda, Salário, Netflix',
    when: 'Quando?',
    notePlaceholder: 'Ex.: Salário de outubro',
    noteAndCategory: 'Nota e categoria',
    repeatPreview: (schedule, from, until, sentence) =>
      `${schedule}, a partir de ${from}${until ? ` até ${until}` : ''}: ${sentence}`,
  },
  newAccount: {
    namePlaceholder: 'Ex.: Banco, Corretora, Mealheiro',
    howMuch: 'Quanto tem hoje?',
    alreadyYours:
      'É dinheiro que já tens: não conta como entrada. Podes deixar a zero.',
    create: 'Criar conta',
  },
  newBucket: {
    suggestions: ['Emergência', 'Casa', 'Férias', 'Carro', 'Reforma'],
    needsAccount:
      'Uma finalidade é parte do dinheiro de uma conta. Adiciona primeiro uma conta.',
    namePlaceholder: 'Ex.: Emergência',
    whichAccount: 'Em que conta está o dinheiro?',
    howMuch: 'Quanto já tem?',
    overAllocates: (amount, account) =>
      `Fica alocado a mais ${amount} em ${account}: as finalidades vão somar mais do que o saldo. É permitido, mas fica assinalado.`,
    comesFrom: (account, free) =>
      `Sai do que está por alocar em ${account} (${free}).`,
    useAll: 'Usar tudo',
    setGoal: 'Definir um objetivo',
    setGoalHint: 'Acompanha quanto falta e até quando.',
    chooseAccount: 'Escolhe a conta',
  },
  newGoal: {
    whichBucket: 'Para que finalidade?',
    hint: 'O progresso conta o saldo da finalidade. Para o aumentares, aloca-lhe dinheiro.',
    create: 'Criar objetivo',
  },
  accountSheet: {
    newBucket: 'Nova',
    gone: 'Esta conta já não existe.',
    valueOn: (date) => `Valor a ${date}`,
    recordedBalance: 'Saldo registado',
    givePurpose: 'Dar um destino a parte deste dinheiro',
    allUnallocated: (amount) => `Os ${amount} estão todos por alocar.`,
    marketValue: 'Valor de mercado',
    worthToday: 'Quanto vale hoje?',
    valueDate: 'Data do valor',
    record: 'Registar',
    recordHint: 'Registar um valor não altera o saldo nem cria um movimento.',
    allValues: (count) => `Todos os valores (${count})`,
    trackMarket: 'Acompanhar valor de mercado',
    trackMarketHint: 'Para contas que sobem e descem, como fundos ou ações.',
    keep: 'Manter',
    edit: 'Editar nome ou tipo',
  },
  bucketSheet: {
    newGoal: 'Novo',
    gone: 'Esta finalidade já não existe.',
    of: (amount) => `de ${amount}`,
    noGoalSet: 'Sem objetivo definido',
    allocateHere: 'Alocar aqui',
    move: 'Mover',
    spend: 'Gastar',
    accountExceeded: (account, amount) =>
      `As finalidades de ${account} somam mais ${amount} do que o saldo da conta.`,
    goals: 'Objetivos',
    byWhen: 'Até quando',
    until: (date) => `até ${date}`,
    reached: ' · alcançado',
    progress: (done, left) => ` · ${done}% · faltam ${left}`,
    editGoal: 'Editar objetivo',
    removeGoal: 'Remover objetivo',
    markSpent: 'Marcar como gasto',
    markSpentOf: (amount) => `Marcar como gasto: objetivo de ${amount}`,
    setGoal: 'Definir objetivo',
    setGoalHint: 'Quanto queres juntar aqui, e até quando.',
    allocated: 'Valor alocado',
    correcting: (account) =>
      `Corrigir o valor não cria um movimento nem mexe no saldo da conta: só muda quanto fica por alocar${account ? ` em ${account}` : ''}.`,
    onlyEmptyMoves: (account, amount) =>
      `Está em ${account}. Só uma finalidade vazia muda de conta: tira-lhe primeiro os ${amount}.`,
    moveMoney: 'Mover o dinheiro',
    emptyCanMove: 'A finalidade está vazia, por isso pode mudar de conta.',
    edit: 'Editar nome, valor ou conta',
    archiveWarning:
      'Sai do mapa e deixa de aceitar movimentos. O histórico e as conquistas mantêm-se; os objetivos ainda em aberto vão com ela. Não dá para desfazer.',
    archive: 'Arquivar',
    archiveBucket: 'Arquivar finalidade',
    emptyFirst: (amount) =>
      `Tira os ${amount} desta finalidade antes de arquivar.`,
  },
  completeGoal: {
    gone: 'Este objetivo já não está em aberto.',
    recorded: 'Já registei este gasto',
    recordedHint: 'Assim, agora não se mexe em dinheiro.',
    howMuch: 'Quanto gastaste?',
    when: 'Quando gastaste?',
    onlyHas: (bucket, amount) =>
      `${bucket} só tem ${amount}. Baixa o valor ou indica que já registaste este gasto.`,
    empty: (bucket) =>
      `${bucket} está vazia, por isso não há nada para gastar.`,
    staysIn: (amount, bucket) => `Em ${bucket} ficam ${amount}.`,
    noMoney: 'Não se mexe em dinheiro: os saldos ficam como estão.',
    goesToAchieved: 'O objetivo passa para as Conquistas.',
    submit: 'Marcar como gasto',
    missingAmount: 'Indica o montante',
    missingDate: 'Escolhe a data',
  },
  achieved: {
    view: 'Ver',
    buckets: 'Finalidades',
    title: 'Conquistas',
    count: (count) => (count === 1 ? '1 conquista' : `${count} conquistas`),
    emptyTitle: 'Ainda sem conquistas',
    emptyText:
      'Quando gastares o que juntaste para um objetivo, abre a finalidade dele e marca-o como gasto. Fica guardado aqui, com as tuas fotografias.',
    gone: 'Este objetivo já não está nas conquistas.',
    congratulations: 'Conseguiste!',
    congratulationsHint:
      'Juntaste o dinheiro e já é teu. Adiciona uma fotografia para recordares.',
    spent: 'Gasto',
    goal: 'Objetivo',
    on: 'Conquistado em',
    bucket: 'Finalidade',
    archivedBucket: (name) => `${name} (arquivada)`,
    photos: 'Fotografias',
    photoOf: (index, total, bucket) =>
      `${bucket}: fotografia ${index} de ${total}`,
    noPhotos: 'Ainda sem fotografias.',
    addPhotos: 'Adicionar fotografias',
    addingPhotos: 'A adicionar…',
    photoLimit: (limit) =>
      `Um objetivo pode ter no máximo ${limit} fotografias.`,
    photosLeftOut: (count, limit) =>
      `${count === 1 ? '1 fotografia ficou' : `${count} fotografias ficaram`} de fora: um objetivo pode ter no máximo ${limit}.`,
    photoOffline: 'Esta fotografia aparece quando voltares a ter ligação.',
    photoMissing: 'Não foi possível carregar esta fotografia.',
    removePhoto: (index) => `Remover fotografia ${index}`,
    removePhotoWarning: (index) =>
      `Remover a fotografia ${index}? Não dá para desfazer.`,
    remove: 'Remover',
    reopen: 'Reabrir',
    reopenGoal: 'Reabrir objetivo',
    reopenWarning: (amount, bucket) =>
      `Os ${amount} que gastaste voltam para ${bucket} e o objetivo fica outra vez em aberto. As fotografias ficam guardadas para quando o voltares a marcar como gasto.`,
    reopenNoMoney: (bucket) =>
      `O objetivo fica outra vez em aberto em ${bucket}. Não se mexe em dinheiro. As fotografias ficam guardadas para quando o voltares a marcar como gasto.`,
    delete: 'Apagar',
    deleteGoal: 'Apagar objetivo',
    deleteWarning:
      'O objetivo e as suas fotografias são apagados. O gasto fica no histórico. Não dá para desfazer.',
  },
  transactionSheet: {
    recordedOn: 'Registado em',
    changeCategory: 'Mudar categoria',
    gone: 'Este movimento já não existe.',
    undoesEarlier: 'Este movimento anula um anterior.',
    alreadyReversed: 'Já foi revertido.',
    reverseWarning:
      'Regista o movimento contrário: os saldos voltam ao que eram. Os dois ficam no histórico.',
    reverse: 'Reverter',
    reverseTransaction: 'Reverter movimento',
  },
  due: {
    nothingLeft: 'Já não há nada por confirmar neste recorrente.',
    wasDue: (when) => `Era para ${when}`,
    amountHint:
      'Se desta vez foi diferente, como numa conta da luz, muda o valor só para esta ocorrência.',
    onDueDay: (day) => `No dia previsto (${day})`,
    moreAfter: (count) =>
      count === 1
        ? 'Depois desta fica mais uma por confirmar.'
        : `Depois desta ficam mais ${count} por confirmar, uma de cada vez, da mais antiga para a mais recente.`,
    title: 'A confirmar',
    overdue: (count) => ` · +${count} em atraso`,
    notRecorded: (reason) => `Não foi registado automaticamente: ${reason}`,
    triedAgain:
      'O servidor volta a tentar mais tarde. Resolve o que o impede ou muda o recorrente.',
  },
  recurringSheet: {
    gone: 'Este recorrente já não existe.',
    rescheduleWarning: (count) =>
      `Mudar a agenda recomeça-a a partir de hoje e descarta ${
        count === 1
          ? 'a ocorrência por confirmar'
          : `as ${count} ocorrências por confirmar`
      }.`,
    nextOn: (day) => ` · próxima a ${day}`,
    ended: ' · terminado',
    pending: (count) =>
      count === 1
        ? '1 ocorrência por confirmar'
        : `${count} ocorrências por confirmar`,
    oldestFrom: (day) => `A mais antiga é de ${day}.`,
    started: 'Começou',
    starts: 'Começa',
    ends: 'Termina',
    recording: 'Registo',
    edit: 'Editar recorrente',
    deleteWarning:
      'Deixa de se repetir e sai da lista. Os movimentos que já registou ficam no histórico.',
    delete: 'Apagar',
    deleteRecurring: 'Apagar recorrente',
  },
  schedule: {
    end: 'fim',
    repeats: 'Repete',
    frequency: 'Frequência',
    starts: 'Começa',
    startsInPast:
      'Começa no passado: as ocorrências desde essa data ficam por confirmar.',
    onWeekday: 'Ao dia da semana',
    onDay: 'Ao dia',
    day: (day) => `Dia ${day}`,
    shortMonths: 'Nos meses mais curtos, calha no último dia.',
    yearMonth: 'O mês é o da data de início.',
    ends: 'Termina',
    onADate: 'Numa data',
    endDate: 'Data do fim',
    howRecorded: 'Como se regista',
    mode: 'Modo',
    confirmMode: 'Confirmo eu',
    autoMode: 'Automático',
    confirmHint:
      'Quando chegar o dia, aparece no Início para confirmares ou saltares.',
  },
  recurringList: {
    seeAll: 'Ver todos',
    invite: 'Tens pagamentos fixos?',
    inviteHint:
      'Renda, salário, subscrições: regista-os uma vez e confirma com um toque quando chegar o dia.',
    upcoming: 'Próximos recorrentes',
    title: 'Recorrentes',
    automatic: 'automático',
    emptyTitle: 'Ainda sem recorrentes',
    emptyText:
      'Renda, salário, subscrições: regista uma vez e, quando chegar o dia, o wealth pede-te para confirmar.',
    inPerMonth: 'Entra por mês',
    outPerMonth: 'Sai por mês',
    ended: (count) => `Terminados (${count})`,
    perMonthNote:
      'Por mês: os semanais contam 52 vezes por ano e os anuais a dividir por 12. As transferências não entram nas contas.',
  },
  home: {
    seeAllBuckets: 'Ver todas',
    seeAllTransactions: 'Ver tudo',
    overAllocated: (account, amount) => `${account}: alocado a mais ${amount}`,
    bucketsExceed: 'As finalidades somam mais do que o saldo da conta.',
    steps: {
      account: 'Conta',
      accountTitle: 'Adiciona a tua primeira conta',
      accountWhy:
        'Diz onde está o teu dinheiro: um banco, uma corretora, um mealheiro.',
      bucket: 'Finalidade',
      bucketTitle: 'Cria uma finalidade',
      bucketWhy:
        'Dá um destino a parte do dinheiro, como Emergência ou Férias, e acompanha quanto falta.',
      movement: 'Movimento',
      movementTitle: 'Regista o primeiro movimento',
      movementWhy:
        'Sempre que recebes, gastas ou mudas dinheiro de sítio, regista-o para os saldos ficarem certos.',
      recurring: 'Recorrente',
      recurringTitle: 'Regista o que se repete',
      recurringWhy:
        'Renda, salário, subscrições: cria-os uma vez e, quando chegar o dia, confirmas com um toque.',
    },
    worth: 'Património',
    inMarket: 'no mercado',
    inBuckets: 'Com finalidade',
    unallocated: 'Por alocar',
    quickActions: 'Ações rápidas',
    setupStep: (step, total) =>
      `Configurar o wealth · passo ${step} de ${total}`,
    hideSetup: 'Esconder os primeiros passos',
    progress: 'Progresso',
    withoutBucket: (amount) => `${amount} sem finalidade`,
    allocateTo: (bucket, left) => `Alocar a ${bucket} — faltam ${left}`,
    givePurpose: 'Dá-lhes um destino em dois toques.',
  },
  year: {
    title: 'Ano',
    eyebrow: 'O teu ano em dinheiro',
    yours: (year) => `O teu ${year}`,
    cardText: 'Vê de onde veio o teu dinheiro e para onde foi.',
    see: 'Ver o meu ano',
    hideCard: 'Fechar',
    pick: 'Ano',
    period: (from, to) => `De ${from} a ${to}`,
    chartTitle: 'Para onde foi o dinheiro',
    chartOf: (year) =>
      `Gráfico de para onde foi o dinheiro em ${year}. Os mesmos valores estão na lista abaixo.`,
    show: 'Mostrar',
    amounts: 'Montantes',
    percentages: 'Percentagens',
    ofIncome: 'Percentagens das entradas',
    ofTotal: 'Percentagens do total',
    total: 'Total',
    tapGroup: 'Toca num grupo para veres as categorias.',
    openGroup: (group) => `Ver as categorias de ${group}`,
    allGroups: 'Todos os grupos',
    saved: 'Ficou em poupanças',
    fromSaved: 'Das poupanças',
    fromAccount: (account) => `De ${account}`,
    refund: (category) => `${category}: devoluções`,
    undone: (category) => `${category}: entradas revertidas`,
    cameFrom: 'De onde veio',
    wentTo: 'Para onde foi',
    noFlow: 'Não entrou nem saiu dinheiro.',
    savingsRate: 'Taxa de poupança',
    marketGain: 'Ganho no mercado',
    firstValued: (accounts, year, count) =>
      `${accounts}: primeiro valor registado em ${year}, por isso o que ${count === 1 ? 'tinha' : 'tinham'} ganho antes também conta neste ano.`,
    goals: 'Objetivos conquistados',
    share: 'Partilhar imagem',
    sharing: 'A preparar a imagem…',
    imageFailed: 'Não foi possível criar a imagem neste dispositivo.',
    emptyTitle: 'Ainda não há nada para mostrar',
    emptyText:
      'Regista o que recebes, gastas e investes, e o teu ano ganha forma aqui.',
  },
  accounts: {
    new: 'Nova',
    eyebrow: 'Onde está o dinheiro',
    total: 'Total nas contas',
    worthToday: (worth, gain) => `Valem ${worth} hoje (${gain})`,
    footnote:
      'As finalidades são fatias do saldo de cada conta. Toca numa conta de investimento para registares quanto vale hoje.',
    emptyTitle: 'Ainda sem contas',
    emptyText:
      'Começa por onde o dinheiro está: um banco, uma corretora, um mealheiro.',
  },
  buckets: {
    new: 'Nova',
    eyebrow: 'Para que serve o dinheiro',
    share: (percent) => `${percent}% do que tens nas contas`,
    bucketsIn: (account) => `Finalidades em ${account}`,
    over: (amount) => `${amount} a mais`,
    exceed: (amount) =>
      `Estas finalidades somam mais do que os ${amount} da conta.`,
    footnote:
      'Cada finalidade é uma fatia do saldo de uma conta, e os objetivos de uma finalidade leem todos o mesmo saldo. Alocar não muda o total.',
    emptyTitle: 'Dá um destino ao dinheiro',
    emptyText:
      'Casa, emergência, férias: cada finalidade é parte do dinheiro de uma conta. O total não muda, só fica organizado — e podes definir vários objetivos para cada uma.',
  },
  historyScreen: {
    new: 'Novo',
    all: 'Tudo',
    income: 'Entradas',
    expenses: 'Saídas',
    transfers: 'Transf.',
    transactions: 'Movimentos',
    recurring: 'Recorrentes',
    transactionCount: (count) => `${count} movimentos`,
    recurringCount: (count) =>
      `${count} ${count === 1 ? 'recorrente' : 'recorrentes'}`,
    view: 'Ver',
    searchLabel: 'Pesquisar movimentos',
    search: 'Pesquisar',
    filter: 'Filtrar por tipo',
    incomeIn: (month) => `Entradas em ${month}`,
    expensesIn: (month) => `Saídas em ${month}`,
    transfersIn: (month) => `Transferências em ${month}`,
    monthPartial: (month) =>
      `Conta os movimentos de ${month} carregados até agora. Os mais antigos carregam ao deslizar.`,
    dayNet: (amount) => `Saldo do dia ${amount}`,
    noMatchFor: (query) => `Nada corresponde a “${query}”`,
    noMatchType: 'Não há movimentos deste tipo',
    noMatchText:
      'A pesquisa procura nas descrições, categorias, contas e finalidades.',
    clearSearch: 'Limpar pesquisa',
    showMore: 'Mostrar mais',
    loadingMore: 'A carregar mais movimentos…',
    emptyTitle: 'Ainda não há movimentos',
    emptyText:
      'Regista a primeira entrada, saída ou transferência e ela aparece aqui.',
  },
  parts: {
    reversal: 'Reversão',
    reversed: 'Revertido · ',
    ofTotal: (percent) => `${percent}% do total`,
    allocated: 'Alocado',
    overAllocated: 'Alocado a mais',
    unallocated: 'Por alocar',
    more: (count) => `Mais ${count}`,
    accountShort: (amount) =>
      `As finalidades desta conta somam mais ${amount} do que o saldo. Retira de uma finalidade ou regista o dinheiro em falta.`,
  },
  chart: {
    all: 'Tudo',
    year: '1A',
    marketValue: 'Valor de mercado',
    invested: 'Investido',
    value: 'Valor',
    period: 'Período',
    needTwo: 'Regista pelo menos dois valores para veres a evolução.',
    notEnough:
      'Sem valores suficientes neste período. Escolhe um período maior.',
    recordedBalance: 'Saldo registado',
  },
  settings: {
    signedIn: 'Sessão iniciada',
    session: 'Sessão',
    signOutHere: 'Terminar sessão neste dispositivo?',
    signOut: 'Sair',
    signOutHint: 'Sai da tua conta. Tens de voltar a entrar.',
    signOutLoses: (count) =>
      count === 1
        ? 'Uma alteração ainda não chegou ao servidor. Se saíres, é apagada deste dispositivo.'
        : `${count} alterações ainda não chegaram ao servidor. Se saíres, são apagadas deste dispositivo.`,
    appearance: 'Aparência',
    language: 'Idioma',
    theme: 'Tema',
    system: 'Sistema',
    light: 'Claro',
    dark: 'Escuro',
    help: 'Ajuda',
    introAgain: 'Ver a introdução outra vez',
    introHint: 'Como funcionam contas, finalidades e movimentos.',
    server: 'Servidor',
    addressSaved: 'Endereço guardado.',
    addressSavedSignIn: 'Endereço guardado. Entra outra vez neste servidor.',
    httpsHint: 'Tem de ser HTTPS: cada pedido leva o teu token de sessão.',
    serverAddress: 'Endereço do wealth-service',
    reminders: 'Lembretes',
    updateInvestments: 'Atualizar investimentos',
    updateInvestmentsHint: 'Dia 1 de cada mês, às 10h.',
    goalDeadlines: 'Prazos dos objetivos',
    goalDeadlinesHint: '30 dias antes da data de um objetivo por atingir.',
    notificationsDenied:
      'O Android não deu permissão para notificações. Ativa-a nas definições do telemóvel.',
    push: 'Notificações push',
    pushNotSetUp: 'Ainda não configuradas nesta versão da app.',
    turnOnPush: 'Ativar notificações push',
  },
  couldntSync: {
    online: 'Com ligação',
    lastSynced: (when) => `Última sincronização ${when}.`,
    allSent: 'Todas as alterações chegaram ao servidor.',
    title: 'Por sincronizar',
    hint: 'O servidor recusou estas alterações, por isso não contam nos teus saldos. Refaz uma para a mudares e guardares outra vez, ou descarta-a.',
    redo: 'Refazer',
    discard: 'Descartar',
    discardThis: 'Descartar esta alteração?',
    discardAll: (count) =>
      count === 1
        ? 'Descartar esta alteração e a que depende dela?'
        : `Descartar esta alteração e as ${count} que dependem dela?`,
    discarded: 'Alteração descartada',
    dependants:
      'Estas dependem dela e vão com ela quando a refazes ou descartas:',
    dependsOn: 'Depende de uma alteração que não sincronizou.',
    stale: 'Mudou noutro dispositivo depois de fazeres esta alteração.',
    field: 'Campo',
    yours: 'A tua alteração',
    theirs: 'No servidor',
    noReason: 'O servidor não deu motivo.',
    onlyDiscard:
      'Aqui não há nada para mudar: se ainda a queres, faz outra vez no ecrã dela.',
    redoing:
      'A refazer uma alteração que não sincronizou. Ao guardar, substitui-a.',
    on: (day) => `Em ${day}`,
    reverse: 'Reverter um movimento',
    updateTransaction: (category) =>
      `Mudar a categoria de um movimento para “${category}”`,
    updateTransactionOf: (title, amount, category) =>
      `Mudar a categoria de “${title}” (${amount}) para “${category}”`,
    createAccount: (name, amount) => `Criar a conta «${name}» com ${amount}`,
    updateAccount: (name) => `Editar a conta «${name}»`,
    createValuation: (value, account) =>
      `Registar ${value} como valor de «${account}»`,
    createBucket: (name, account, amount) =>
      `Criar a finalidade «${name}» em «${account}» com ${amount}`,
    updateBucket: (name) => `Editar a finalidade «${name}»`,
    archiveBucket: (name) => `Arquivar a finalidade «${name}»`,
    createGoal: (amount, bucket) =>
      `Definir um objetivo de ${amount} para «${bucket}»`,
    updateGoal: (bucket) => `Editar um objetivo de «${bucket}»`,
    deleteGoal: (bucket) => `Remover um objetivo de «${bucket}»`,
    completeGoal: (bucket) => `Marcar um objetivo de «${bucket}» como gasto`,
    completeGoalFor: (bucket, amount) =>
      `Marcar um objetivo de «${bucket}» como gasto, por ${amount}`,
    reopenGoal: (bucket) => `Reabrir uma conquista de «${bucket}»`,
    createGoalPhoto: (bucket) =>
      `Adicionar uma fotografia a uma conquista de «${bucket}»`,
    deleteGoalPhoto: (bucket) =>
      `Remover uma fotografia de uma conquista de «${bucket}»`,
    createRecurring: (name) => `Criar o recorrente «${name}»`,
    updateRecurring: (name) => `Editar o recorrente «${name}»`,
    deleteRecurring: (name) => `Apagar o recorrente «${name}»`,
    confirm: (name, amount) => `Confirmar «${name}» por ${amount}`,
    skip: (name) => `Saltar «${name}»`,
    unknown: '…',
  },
  saved: {
    recorded: (what, amount) => `${what} de ${amount} registada`,
    recurring: (name) => `Recorrente «${name}» criado`,
    account: (name) => `Conta «${name}» criada`,
    bucket: (name) => `Finalidade «${name}» criada`,
    goal: (amount) => `Objetivo de ${amount} definido`,
  },
};
