const screen = document.querySelector('#screen');
const header = document.querySelector('#header');
const progress = document.querySelector('#progress');
function parseRoute() {
  const h = location.hash.slice(1).toLowerCase();
  const g = h.match(/^grupo(?:-w(\d{10,15}))?$/);
  if (g) {
    let saved = null;
    try { saved = JSON.parse(sessionStorage.getItem('seiva-grupo') || 'null'); } catch (e) { saved = null; }
    if (!saved || saved.fim) {
      const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
      saved = { variant: Math.random() < 0.5 ? 'a' : 'b', participante: 'R' + Array.from({ length: 4 }, () => abc[Math.floor(Math.random() * abc.length)]).join('') };
      try { sessionStorage.setItem('seiva-grupo', JSON.stringify(saved)); } catch (e) { /* sem armazenamento */ }
    }
    return { variant: saved.variant, participante: saved.participante, remoto: true, grupo: true, phone: g[1] || '', pending: false };
  }
  const m = h.match(/^([ab])-p(\d{1,3})((?:-[a-z0-9]+)*)$/);
  if (!m) return { variant: null };
  const flags = m[3].split('-');
  const w = flags.find(f => /^w\d{10,15}$/.test(f));
  return { variant: m[1], participante: 'P' + Number(m[2]), remoto: flags.includes('r'), pending: flags.includes('pendente'), phone: w ? w.slice(1) : '' };
}
let route = parseRoute();
let variant = route.variant || 'a';
let pendingReview = !!route.pending;
const partner = 'Cooperativa Ipê';

const currency = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const dayFormat = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'long' });
const fullDate = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'long' });
const rates = { standard: 0.049, shared: 0.025 };
const terms = [6, 12, 18, 24];
const examples = ['Equipamento ou máquina', 'Material para produzir', 'Contratar um serviço', 'Reforma do espaço', 'Celular ou computador para trabalhar'];
const groups = [
  ['Seu pedido', ['purpose', 'amount', 'budget', 'review']],
  ['Seus dados', ['compare', 'consent', 'institution', 'permission', 'bankConfirm', 'sharedDone']],
  ['Pagamento', ['terms', 'due', 'chatSummary', 'handoff']],
  ['Contratação', ['summary', 'profile', 'documents', 'documentReview', 'biometry', 'capture', 'captureReview', 'analysis', 'pending', 'result', 'account', 'termsOfUse', 'sign', 'done', 'receipt']]
];
function buildFlow() { return [
  ...(route.remoto ? ['intro', 'pre'] : []),
  'welcome', 'purpose', 'amount', 'budget', 'review',
  'consent', 'compare',
  'terms', 'due', 'chatSummary', 'handoff', 'summary', 'profile', 'documents', 'documentReview', 'biometry', 'capture', 'captureReview', 'analysis', 'result', 'account', 'termsOfUse', 'sign', 'done'
]; }
let flow = buildFlow();
const chatSteps = new Set([
  'welcome', 'purpose', 'amount', 'budget', 'review', 'compare', 'consent',
  'institution', 'permission', 'bankConfirm', 'sharedDone', 'terms', 'due', 'chatSummary'
]);

function newSession() {
  const start = new Date();
  const dueDates = [30, 37, 44].map(days => {
    const date = new Date(start);
    date.setDate(date.getDate() + days);
    return date;
  });
  return { step: 'welcome', purpose: '', amount: '', budget: '', shared: false, shareOk: false, term: 12, due: 0, dueDates, start, document: '', accepted: false, institution: '', activity: '', account: '' };
}

let state = newSession();
let analysisTimer;
const institutions = { bank: 'Banco Horizonte', cooperative: 'Cooperativa Raiz' };
const activities = { products: 'Produzo ou vendo produtos', services: 'Presto serviços', mixed: 'Vendo produtos e presto serviços' };
const accounts = { partner: 'Conta na cooperativa parceira · final 0421', own: 'Conta de minha titularidade · final 0892' };
const documentNames = { rg: 'Carteira de identidade', cnh: 'Carteira de motorista' };

function escapeHTML(value) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

function parseMoney(value) {
  const input = value.trim().replace(/^R\$\s*/i, '');
  if (/^\d+(?:[,.]\d{1,2})?$/.test(input)) return Number(input.replace(',', '.'));
  if (/^\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?$/.test(input)) {
    return Number(input.replaceAll('.', '').replace(',', '.'));
  }
  return NaN;
}

function estimate(rate = activeRate(), term = state.term) {
  const amount = parseMoney(state.amount);
  const cents = Math.round(amount * 100);
  const payment = Math.round(cents * rate / (1 - (1 + rate) ** -term));
  const total = payment * term;
  return { amount: cents / 100, payment: payment / 100, total: total / 100, interest: (total - cents) / 100 };
}

function activeRate() {
  return state.shared ? rates.shared : rates.standard;
}

function percentage(rate) {
  return (rate * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '% ao mês';
}

function open(step) {
  if (['purpose', 'terms', 'account', 'result'].includes(step)) state.accepted = false;
  clearTimeout(analysisTimer);
  state.step = step;
  track(step);
  render();
  window.scrollTo(0, 0);
  screen.querySelector('h1').focus({ preventScroll: true });
  if (step === 'analysis') analysisTimer = setTimeout(() => open(pendingReview ? 'pending' : 'result'), 1500);
}

function next() {
  open(flow[flow.indexOf(state.step) + 1]);
}

function back() {
  if (tlog) tlog.voltas++;
  const previous = {
    institution: 'consent', permission: 'institution', bankConfirm: 'permission', sharedDone: 'bankConfirm',
    pending: 'captureReview', result: 'captureReview', receipt: 'done'
  };
  open(previous[state.step] ?? flow[flow.indexOf(state.step) - 1]);
}

function title(text, detail = '') {
  return '<h1 tabindex="-1">' + text + '</h1>' + (detail ? '<p class="lead">' + detail + '</p>' : '');
}

function question(text, detail) {
  return '<div class="message incoming">' + title(text, detail) + '</div>';
}

function reply(label, value) {
  return '<p class="message outgoing"><span class="sr-only">' + label + ': </span>' + escapeHTML(value) + '</p>';
}

function button(label, action, style = 'primary') {
  return '<button type="button" data-action="' + action + '" class="' + style + '">' + label + '</button>';
}

function footer(...actions) {
  return '<div class="bottom-actions">' + actions.join('') + '</div>';
}

function notice(text) {
  return '<p class="notice">' + text + '</p>';
}

function details(rows) {
  return '<dl class="details">' + rows.map(([label, value]) =>
    '<div><dt>' + label + '</dt><dd>' + value + '</dd></div>'
  ).join('') + '</dl>';
}

function chip(value, label, action) {
  return '<button type="button" class="chip" data-action="' + action + '" data-value="' + escapeHTML(value) + '">' + label + '</button>';
}

function errorSlot() {
  return '<p class="error" id="field-error" role="alert" hidden></p>';
}

function form(step, contents, label) {
  return '<form data-step="' + step + '" novalidate>' + contents + errorSlot() +
    footer('<button type="submit" class="primary">' + label + '</button>') + '</form>';
}

function moneyInput(key, label, suggestions) {
  return '<label class="field-label" for="' + key + '">' + label + '</label><div class="money-field">' +
    '<span aria-hidden="true">R$</span><input id="' + key + '" name="' + key + '" inputmode="decimal" autocomplete="off" ' +
    'aria-describedby="field-error" maxlength="14" placeholder="0,00" value="' + escapeHTML(state[key]) + '"></div>' +
    '<div class="chips" aria-label="Valores sugeridos">' + suggestions.map(value =>
      chip(String(value), currency.format(value).replace(',00', ''), 'money-chip')
    ).join('') + '</div>';
}

function offer(label, rate, mine) {
  const quote = estimate(rate, 12);
  return '<section class="offer' + (mine ? ' mine' : '') + '">' + (mine ? '<p class="pill">Sua condição</p>' : '') + '<h2>' + label + '</h2>' +
    '<p class="offer-number">' + currency.format(quote.payment) + '<span> / mês</span></p>' +
    details([['Juros', percentage(rate)], ['Total a pagar', currency.format(quote.total)]]) +
    '<p class="extra-cost">Você paga <strong>' + currency.format(quote.interest) + ' a mais</strong> do que pegou</p></section>';
}

function overBudget() {
  return estimate().payment - parseMoney(state.budget) > 0.004;
}

function fitTerm() {
  return terms.find(term => estimate(activeRate(), term).payment <= parseMoney(state.budget));
}

function maxAmount() {
  const rate = activeRate();
  return Math.floor(parseMoney(state.budget) * (1 - (1 + rate) ** -24) / rate / 100) * 100;
}

function budgetWarning(withActions) {
  const budget = parseMoney(state.budget);
  const difference = Math.round((estimate().payment - budget) * 100) / 100;
  const fit = fitTerm();
  let help;
  if (fit) help = 'Em ' + fit + ' vezes a parcela fica em ' + currency.format(estimate(activeRate(), fit).payment) + '.';
  else help = 'Nem em 24 vezes cabe. Para caber em ' + currency.format(budget) + ' por mês, o valor máximo seria uns ' + currency.format(maxAmount()) + '.';
  const action = !withActions ? '' : fit
    ? '<button type="button" class="secondary small" data-action="fit-term" data-value="' + fit + '">Ver em ' + fit + ' vezes</button>'
    : '<button type="button" class="secondary small" data-action="amount">Mudar o valor</button>';
  return '<div class="warning"><strong>Atenção: esta parcela não cabe no seu mês</strong><p>Ela passa ' + currency.format(difference) +
    ' do que você disse que consegue pagar (' + currency.format(budget) + '). ' + help + '</p>' + action + '</div>';
}

function budgetMessage() {
  if (overBudget()) {
    if (tlog) tlog.alertaOrcamento = (tlog.alertaOrcamento || 0) + 1;
    return budgetWarning(true);
  }
  return '<p class="notice ok">Esta parcela cabe no valor que você informou (' + currency.format(parseMoney(state.budget)) + ' por mês).</p>';
}

function quoteSummary() {
  const quote = estimate();
  return '<section class="total-card"><span>Total a pagar</span><strong>' + currency.format(quote.total) + '</strong><p>' +
    state.term + ' parcelas de ' + currency.format(quote.payment) + '</p>' +
    '<p class="extra-cost light">São <strong>' + currency.format(quote.interest) + ' a mais</strong> do que os ' + currency.format(quote.amount) + ' que você pegou</p></section>' +
    '<section class="panel" aria-label="Dados da simulação">' + details([
      ['Vou usar em', escapeHTML(state.purpose)], ['Valor do crédito', currency.format(quote.amount)],
      ['Juros', percentage(activeRate())], ['Total de juros', currency.format(quote.interest)],
      ['Primeira parcela', fullDate.format(state.dueDates[state.due])],
      ['Dados da conta', state.shared ? 'Autorização simulada' : 'Sem compartilhamento']
    ]) + '</section>' +
    notice('O cálculo usa juros mensais e parcelas fixas. Impostos e tarifas ficam fora deste exemplo.');
}

const views = {
  welcome: () => '<p class="chat-notice">Conversa de demonstração. Use dados fictícios.</p>' +
    '<article class="invite"><img src="dona-maria-solidaria.webp" width="1536" height="1024" alt="Dona Maria coloca um bolo na bancada da sua padaria.">' +
    '<div class="invite-copy">' + title('Crédito para investir no seu trabalho',
      'Oi! Aqui é a Seiva, da ' + partner + '. Se você precisa de um forno, uma máquina ou outra ferramenta, posso ajudar a simular quanto ficaria por mês.') +
    footer(button('Começar simulação', 'next')) + '</div></article>',

  purpose: () => question('O que você quer comprar ou contratar com o crédito?', 'Pode ser um equipamento, material, serviço ou reforma. Conte com suas palavras ou toque numa ideia.') +
    form('purpose', '<label class="field-label" for="purpose">Para que você vai usar o crédito?</label>' +
      '<textarea id="purpose" name="purpose" maxlength="100" rows="3" aria-describedby="field-error" placeholder="Ex.: um forno maior para fazer mais pães">' +
      escapeHTML(state.purpose) + '</textarea>' +
      '<div class="chips" aria-label="Ideias de uso do crédito">' + examples.map(example => chip(example, example, 'purpose-chip')).join('') + '</div>',
    'Continuar'),

  amount: () => reply('Vou usar o crédito em', state.purpose) +
    question('Quanto você precisa?', 'Informe o valor que gostaria de pegar emprestado.') +
    form('amount', moneyInput('amount', 'Valor do crédito', [1000, 2000, 3500, 5000]), 'Continuar'),

  budget: () => reply('Preciso de', currency.format(parseMoney(state.amount))) +
    question('Quanto cabe no seu mês?', 'Pense num valor que conseguiria pagar mesmo em um mês mais apertado.') +
    form('budget', moneyInput('budget', 'Valor por mês', [150, 250, 350, 500]), 'Revisar meu pedido'),

  review: () => reply('Cabe no meu mês', currency.format(parseMoney(state.budget))) +
    question('Confira seu pedido', 'Você pode ajustar os valores antes de ver as condições.') +
    '<section class="panel">' + details([
      ['Vou usar em', escapeHTML(state.purpose)],
      ['Preciso de', currency.format(parseMoney(state.amount))],
      ['Cabe no meu mês', currency.format(parseMoney(state.budget))]
    ]) + '</section>' + footer(button('Confirmar meu pedido', 'next'), button('Editar meu pedido', 'purpose', 'secondary')),

  compare: () => question('Veja quanto vai custar', 'Exemplo para ' + currency.format(parseMoney(state.amount)) + ' em 12 parcelas. ' +
      (state.shared ? 'Como você autorizou o uso dos dados, a sua condição é a com juros menores.' : 'Como você seguiu sem compartilhar, a sua condição é a sem dados compartilhados.')) +
    '<div class="offers">' + offer('Sem compartilhar dados', rates.standard, !state.shared) +
    offer('Com dados compartilhados', rates.shared, state.shared) + '</div>' +
    notice('As condições são fictícias. Na prática, a taxa depende da análise da instituição.') +
    footer(button(variant === 'a' ? 'Continuar' : 'Escolher parcelas', 'next')),

  consent: () => {
    const without = estimate(rates.standard, 12);
    const withData = estimate(rates.shared, 12);
    return question('Quer usar os dados da sua conta para pagar menos juros?', 'Com sua autorização, a ' + partner + ' consulta as entradas e saídas de uma conta sua pelo Open Finance, o sistema do Banco Central para compartilhar dados com segurança.') +
    '<section class="panel share-panel"><h2>O que você compartilha</h2><ul class="share-list">' +
    '<li class="yes">O dinheiro que entra e sai da conta</li>' +
    '<li class="yes">Por 30 dias, só para avaliar este crédito</li>' +
    '<li class="no">Não vê sua senha</li>' +
    '<li class="no">Não movimenta seu dinheiro nem faz pagamentos</li>' +
    '<li class="no">Não é acesso total: investimentos e cartões ficam de fora</li>' +
    '</ul><p class="fine">Você pode cancelar quando quiser.</p></section>' +
    '<section class="panel savings"><h2>O que você ganha</h2><p>Juros de <strong>' + percentage(rates.shared) + '</strong> em vez de ' + percentage(rates.standard) + ' (exemplo).</p>' +
    '<p>Para ' + currency.format(withData.amount) + ' em 12 vezes, você economiza <strong>' + currency.format(without.total - withData.total) + '</strong>.</p></section>' +
    notice('Nesta simulação, nenhuma conta será conectada. Você pode continuar sem compartilhar.') +
    footer(button('Quero compartilhar', 'institution'), button('Seguir sem compartilhar', 'decline', 'secondary'));
  },

  institution: () => question('De onde vêm seus dados?', 'Escolha uma instituição de exemplo.') +
    selectList('institution', 'Instituição que enviaria os dados', institutions) +
    footer(continueWhen('institution', 'Revisar autorização', 'permission')),

  permission: () => question('Confira o que você vai autorizar', 'Leia com calma. Só segue se estiver tudo certo para você.') +
    '<section class="panel">' + details([
      ['De onde', institutions[state.institution]], ['Para quem', partner],
      ['O que', 'O dinheiro que entra e sai da conta'], ['Para quê', 'Avaliar este pedido de crédito'],
      ['Não inclui', 'Senha, investimentos e cartões. Ninguém movimenta seu dinheiro.'],
      ['Por quanto tempo', '30 dias. Você pode cancelar antes.']
    ]) + '</section>' +
    '<label class="choice acceptance"><input type="checkbox" name="shareOk"' + (state.shareOk ? ' checked' : '') +
    '><span>Entendi: vou compartilhar só as entradas e saídas da minha conta em ' + institutions[state.institution] + ' com a ' + partner + ', por 30 dias, para avaliar este crédito.</span></label>' +
    footer('<button type="button" class="primary" id="accept-share" data-action="bankConfirm"' + (state.shareOk ? '' : ' disabled') + '>Ir para minha instituição</button>',
      button('Seguir sem compartilhar', 'decline', 'secondary')),

  bankConfirm: () => question('Confirme na instituição de origem', institutions[state.institution] + ' · Ambiente de exemplo') +
    notice('Na jornada real, a confirmação ocorre no app ou site da instituição que envia os dados. Aqui, use apenas o botão de demonstração.') +
    footer(button('Confirmar compartilhamento simulado', 'authorize'), button('Seguir sem compartilhar', 'decline', 'secondary')),

  sharedDone: () => question('Compartilhamento confirmado', 'Você voltou à conversa. Agora podemos continuar a simulação.') +
    footer(button('Continuar', 'after-consent')),

  terms: () => question('Escolha suas parcelas', 'Seu orçamento é de ' + currency.format(parseMoney(state.budget)) + ' por mês.') +
    '<div class="amount-tag"><span>Valor do crédito</span><strong>' + currency.format(parseMoney(state.amount)) + '</strong>' +
    '<span>Juros</span><strong>' + percentage(activeRate()) + '</strong></div>' +
    '<fieldset class="choices"><legend>Em quantas vezes?</legend>' + terms.map(term => {
      const quote = estimate(activeRate(), term);
      return radio('term', term, state.term === term, term + ' × ' + currency.format(quote.payment), 'Total de ' + currency.format(quote.total) + ' · ' + currency.format(quote.interest) + ' a mais');
    }).join('') + '</fieldset><div id="budget-note" role="status">' + budgetMessage() + '</div>' +
    footer(button('Escolher vencimento', 'next')),

  due: () => question('Quando pagar a primeira?', 'Escolha a data que faz mais sentido para o seu mês.') +
    '<fieldset class="choices"><legend>Primeira parcela</legend>' + state.dueDates.map((date, index) =>
      radio('due', index, state.due === index, dayFormat.format(date), ['Daqui a 30 dias', 'Daqui a 37 dias', 'Daqui a 44 dias'][index])
    ).join('') + '</fieldset>' +
    notice('Neste teste, escolher outra data não muda o valor das parcelas.') +
    footer(button('Ver resumo', 'next')),

  chatSummary: () => question('Confira sua simulação', 'A conversa serve só para simular. Por segurança, a contratação termina no app da cooperativa.') +
    (overBudget() ? budgetWarning(false) : '') + quoteSummary() +
    footer(button('Continuar no app', 'next'), button('Alterar parcelas', 'terms', 'secondary'), button('Editar pedido', 'purpose', 'quiet')),

  handoff: () => '<section class="handoff-card">' +
    '<div class="handoff-route" aria-label="Da conversa para o app da cooperativa"><span>Conversa</span><span aria-hidden="true">→</span><strong>App da cooperativa</strong></div>' +
    title('Agora a contratação continua no app da ' + partner, 'Por segurança, nada é contratado pela conversa. Sua simulação vai junto com você.') +
    '<ol class="handoff-steps"><li class="ok"><strong>Simulação na conversa</strong><span>Feito</span></li>' +
    '<li><strong>Contratação no app</strong><span>Conferir valores, documento, biometria e assinatura</span></li></ol>' +
    notice('Esta é uma demonstração do app. Nenhuma conta será conectada.') +
    footer(button('Abrir app de demonstração', 'next'), button('Voltar à conversa', 'chatSummary', 'secondary')) + '</section>',

  summary: () => title('Sua simulação chegou ao app', 'É aqui que você termina a contratação, com segurança. Confira o pedido que você fez na conversa.') +
    quoteSummary() +
    footer(button('Continuar para contratação', 'next'), button('Voltar à conversa', 'chatSummary', 'secondary')),

  profile: () => title('Como você trabalha?', 'Isso ajuda a entender para que o crédito será usado e como a renda é gerada.') +
    selectList('activity', 'Atividade principal', activities) +
    notice('Escolha a opção mais próxima do seu trabalho.') +
    footer(continueWhen('activity', 'Continuar para documento')),

  documents: () => title('Envie seu documento', 'Escolha qual documento você usaria para confirmar sua identidade.') +
    '<fieldset class="choices"><legend>Documento de identificação</legend>' +
    Object.entries(documentNames).map(([value, label]) =>
      radio('document', value, state.document === value, label, 'Frente e verso do documento')
    ).join('') + '</fieldset>' +
    '<section class="upload-preview"><div class="document-icon" aria-hidden="true"></div><div><strong>Documento de exemplo</strong><p>O protótipo usa um arquivo fictício.</p></div></section>' +
    footer('<button type="button" class="primary" id="send-document" data-action="next"' + (state.document ? '' : ' disabled') + '>Conferir documento de exemplo</button>'),

  documentReview: () => title('Confira frente e verso', documentNames[state.document] + ' · Documento fictício') +
    '<div class="document-pair"><div><strong>Frente</strong><span>Foto e identificação</span></div><div><strong>Verso</strong><span>Dados do documento</span></div></div>' +
    notice('Confira se as duas faces estão legíveis. Esta demonstração usa imagens de exemplo.') +
    footer(button('Enviar para verificação', 'next'), button('Trocar documento', 'documents', 'secondary')),

  biometry: () => title('Vamos confirmar que é você', 'A biometria facial é uma etapa de segurança para proteger o seu pedido.') +
    '<section class="panel verification-guide"><h2>Prepare-se para a foto</h2><ul><li>Fique em um lugar bem iluminado.</li><li>Retire acessórios que cubram o rosto.</li><li>Posicione o rosto no centro da tela.</li></ul></section>' +
    notice('Neste protótipo, a captura é demonstrativa e a câmera permanece desligada.') +
    footer(button('Iniciar biometria facial', 'next')),

  capture: () => title('Posicione o rosto na moldura', 'Mantenha o rosto centralizado e olhe para a frente.') +
    cameraFrame('Câmera demonstrativa') +
    footer(button('Capturar foto de exemplo', 'next')),

  captureReview: () => title('Confira a captura', 'O rosto aparece centralizado e com iluminação suficiente?') +
    cameraFrame('Captura de exemplo pronta para envio') +
    footer(button('Usar captura de exemplo', 'next'), button('Refazer captura', 'capture', 'secondary')),

  analysis: () => '<div class="analysis-mark" aria-hidden="true"></div>' +
    title('Estamos analisando seu pedido', 'Aguarde enquanto conferimos o documento e as condições escolhidas.') +
    '<p class="notice" role="status">Análise simulada em andamento.</p>',

  pending: () => title('Seu pedido está em análise', 'Neste cenário, a instituição precisa de mais tempo para revisar o pedido antes de liberar uma proposta.') +
    '<section class="panel">' + details([['Documento', 'Recebido na simulação'], ['Biometria', 'Captura de exemplo recebida'], ['Próximo passo', 'Aguardar atualização da proposta']]) + '</section>' +
    endFooter(),

  result: () => {
    const quote = estimate();
    return '<p class="pill result-label">Análise concluída</p>' +
      title('Seu crédito foi aprovado na simulação', 'Confira as condições antes de decidir.') +
      '<section class="total-card"><span>Valor do crédito</span><strong>' + currency.format(quote.amount) + '</strong><p>' +
      state.term + ' parcelas de ' + currency.format(quote.payment) + '</p></section>' +
      '<section class="panel">' + details([
        ['Primeira parcela', fullDate.format(state.dueDates[state.due])], ['Juros', percentage(activeRate())],
        ['Total de juros', currency.format(quote.interest)], ['CET ilustrativo', annualCost(quote)], ['Total a pagar', currency.format(quote.total)]
      ]) + '</section>' +
      notice('O CET ilustrativo considera as datas e parcelas deste exemplo. Impostos e tarifas ficaram fora do cálculo.') +
      footer(button('Escolher conta de recebimento', 'next'));
  },

  account: () => title('Onde você quer receber?', 'Escolha uma conta fictícia de sua titularidade para receber o crédito.') +
    selectList('account', 'Conta de recebimento', accounts) +
    footer(continueWhen('account', 'Revisar termos')),

  termsOfUse: () => title('Termos da contratação', 'Leia as condições e confirme se quer concluir a contratação simulada.') +
    '<section class="panel verification-guide"><h2>O que você está aceitando</h2><ul>' +
    '<li>Valor do crédito de ' + currency.format(estimate().amount) + ' em ' + state.term + ' parcelas fixas.</li>' +
    '<li>Primeiro vencimento em ' + fullDate.format(state.dueDates[state.due]) + '.</li>' +
    '<li>Total de ' + currency.format(estimate().total) + ', já com os juros deste exemplo.</li>' +
    '<li>Custo efetivo total ilustrativo de ' + annualCost(estimate()) + '.</li>' +
    '<li>Recebimento em: ' + accounts[state.account] + '.</li>' +
    '</ul></section>' +
    '<label class="choice acceptance"><input type="checkbox" name="accepted"' + (state.accepted ? ' checked' : '') +
    '><span>Li e aceito os termos desta contratação simulada.</span></label>' +
    footer('<button type="button" class="primary" id="accept-contract" data-action="next"' +
    (state.accepted ? '' : ' disabled') + '>Aceitar e continuar</button>'),

  sign: () => title('Confirme a contratação', 'Em uma contratação real, a instituição pediria uma confirmação de segurança neste ponto.') +
    '<section class="panel">' + details([['Valor', currency.format(estimate().amount)], ['Conta', accounts[state.account]]]) + '</section>' +
    notice('Use o botão de demonstração. Nenhuma senha ou código é solicitado.') +
    footer(button('Confirmar contratação simulada', 'sign-demo')),

  done: () => '<div class="done-mark" aria-hidden="true">✓</div>' +
    title('Contratação simulada concluída', 'Seu comprovante já está disponível para consulta.') +
    notice('A contratação foi demonstrativa. Nenhum valor será depositado ou cobrado.') +
    endFooter(button('Ver comprovante', 'receipt', 'secondary')),

  receipt: () => title('Comprovante da simulação', 'Guarde as condições que você escolheu neste teste.') +
    '<section class="panel">' + details([
      ['Status', 'Contratação simulada concluída'], ['Finalidade', escapeHTML(state.purpose)],
      ['Valor do crédito', currency.format(estimate().amount)], ['Conta de recebimento', accounts[state.account]],
      ['Parcelas', state.term + ' × ' + currency.format(estimate().payment)],
      ['Primeira parcela', fullDate.format(state.dueDates[state.due])],
      ['Total a pagar', currency.format(estimate().total)], ['CET ilustrativo', annualCost(estimate())]
    ]) + '</section>' +
    endFooter()
};

function cameraFrame(label) {
  return '<div class="camera-preview" aria-hidden="true"><svg viewBox="0 0 104 140" fill="none"><ellipse cx="52" cy="70" rx="48" ry="66" stroke="#d9ecd9" stroke-width="2" stroke-dasharray="4 5"/><circle cx="52" cy="56" r="19" fill="#85ad94"/><path d="M22 105c4-19 15-29 30-29s26 10 30 29" fill="#85ad94"/></svg><span>' + label + '</span></div>';
}

function annualCost(quote) {
  const start = state.start;
  const first = state.dueDates[state.due];
  const days = Array.from({ length: state.term }, (_, i) => {
    const year = first.getFullYear();
    const month = first.getMonth() + i;
    const day = Math.min(first.getDate(), new Date(year, month + 1, 0).getDate());
    return (Date.UTC(year, month, day) - Date.UTC(start.getFullYear(), start.getMonth(), start.getDate())) / 86400000;
  });
  let low = 0;
  let high = 10;
  for (let i = 0; i < 45; i++) {
    const rate = (low + high) / 2;
    const presentValue = days.reduce((sum, day) => sum + quote.payment / (1 + rate) ** (day / 365), 0);
    if (presentValue > quote.amount) low = rate;
    else high = rate;
  }
  return ((low + high) / 2).toLocaleString('pt-BR', { style: 'percent', minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ao ano';
}

function selectList(name, legend, items) {
  return '<fieldset class="choices"><legend>' + legend + '</legend>' +
    Object.entries(items).map(([value, label]) => radio(name, value, state[name] === value, label, '')).join('') +
    '</fieldset>';
}

function continueWhen(name, label, action = 'next') {
  return '<button type="button" class="primary" id="continue-choice" data-action="' + action + '"' +
    (state[name] ? '' : ' disabled') + '>' + label + '</button>';
}

function radio(name, value, checked, label, detail) {
  return '<label class="choice"><input type="radio" name="' + name + '" value="' + value + '"' +
    (checked ? ' checked' : '') + '><span><strong>' + label + '</strong><small>' + detail + '</small></span></label>';
}

function render() {
  const chat = chatSteps.has(state.step);
  const invite = state.step === 'welcome';
  const done = state.step === 'done';
  const handoff = state.step === 'handoff';
  const group = groups.findIndex(([, steps]) => steps.includes(state.step));
  const brand = '<span class="channel-brand">' +
    (chat ? '<img src="seiva.svg" alt="" width="38" height="38">' : '') +
    '<span><strong>' + (chat ? 'Seiva' : partner) + '</strong><small>' +
    (chat ? 'WhatsApp de demonstração' : 'App de demonstração') + '</small></span></span>';
  const backButton = button('<span aria-hidden="true">‹</span><span class="sr-only">Voltar</span>', 'back', 'back');
  const extra = ['feedback', 'thanks', 'intro', 'pre'].includes(state.step);
  header.innerHTML = (invite || done || handoff || extra ? '' : backButton) + (handoff ? '<span class="header-label">Troca de canal</span>' : extra ? '<span class="header-label">Pesquisa rápida</span>' : brand);
  document.querySelector('.shell').dataset.channel = chat ? 'chat' : handoff ? 'handoff' : 'app';
  progress.hidden = chat || handoff || done || extra;
  progress.innerHTML = groups.map(([label], index) =>
    '<span class="' + (index === group ? 'current' : index < group ? 'past' : '') + '"' +
    (index === group ? ' aria-current="step"' : '') + '>' + label + '</span>'
  ).join('');
  screen.className = chat ? 'chat-screen' : handoff ? 'handoff-screen' : 'step';
  screen.innerHTML = views[state.step]();
}

function showError(field, message) {
  if (tlog) tlog.erros++;
  const error = document.querySelector('#field-error');
  error.textContent = message;
  error.hidden = false;
  field.setAttribute('aria-invalid', 'true');
  field.focus();
}

function clearError(field) {
  document.querySelector('#field-error').hidden = true;
  field.removeAttribute('aria-invalid');
}

screen.addEventListener('submit', event => {
  event.preventDefault();
  if (event.target.dataset.step === 'feedback') { saveFeedback(event.target); return; }
  if (event.target.dataset.step === 'pre') { savePre(event.target); return; }
  const key = event.target.dataset.step;
  const field = event.target.elements[key];
  const value = field.value.trim();
  if (key === 'purpose' && !value) {
    showError(field, 'Conte para que vai usar o crédito ou toque numa das ideias.');
    return;
  }
  if (key !== 'purpose') {
    const amount = parseMoney(value);
    if (!(amount >= 1 && amount <= 100000)) {
      showError(field, 'Digite um valor de R$ 1 a R$ 100.000. Para centavos, use vírgula.');
      return;
    }
  }
  state[key] = value;
  next();
});

screen.addEventListener('input', event => {
  const field = event.target;
  if (!['purpose', 'amount', 'budget'].includes(field.name)) return;
  clearError(field);
  screen.querySelectorAll('.chip.chosen').forEach(option => option.classList.remove('chosen'));
});

screen.addEventListener('change', event => {
  const { name, value } = event.target;
  if (name === 'term') {
    state.term = Number(value);
    document.querySelector('#budget-note').innerHTML = budgetMessage();
  } else if (name === 'due') {
    state.due = Number(value);
  } else if (name === 'document') {
    state.document = value;
    document.querySelector('#send-document').disabled = false;
  } else if (['activity', 'institution', 'account'].includes(name)) {
    state[name] = value;
    document.querySelector('#continue-choice').disabled = false;
  } else if (name === 'shareOk') {
    state.shareOk = event.target.checked;
    document.querySelector('#accept-share').disabled = !state.shareOk;
  } else if (name === 'accepted') {
    state.accepted = event.target.checked;
    document.querySelector('#accept-contract').disabled = !state.accepted;
  }
});

document.querySelector('.shell').addEventListener('click', event => {
  const target = event.target.closest('button[data-action]');
  if (!target || target.disabled) return;
  const { action, value } = target.dataset;
  if (action === 'next') next();
  else if (action === 'back') back();
  else if (action === 'reset') {
    if (tlog) tlog.reinicios++;
    state = newSession();
    open('welcome');
  } else if (action === 'authorize') {
    state.shared = true;
    if (tlog) tlog.compartilhou = true;
    open('sharedDone');
  } else if (action === 'decline' || action === 'after-consent') {
    if (action === 'decline') { state.shared = false; if (tlog) tlog.compartilhou = false; }
    open(flow[flow.indexOf('consent') + 1]);
  } else if (action === 'fit-term') {
    state.term = Number(value);
    if (tlog) tlog.ajustouParcela = true;
    render();
  } else if (action === 'sign-demo' && state.accepted) {
    open('done');
  } else if (action === 'materials' || action === 'painel') {
    location.hash = 'painel';
  } else if (action === 'purpose-chip' || action === 'money-chip') {
    const field = document.getElementById(state.step);
    field.value = value;
    clearError(field);
    screen.querySelectorAll('.chip').forEach(chip => chip.classList.toggle('chosen', chip === target));
  } else {
    open(action);
  }
});


/* ---------- Registro do teste (tempo por tela, escolhas, voltas e erros) ---------- */

let tlog = null;
let db = null;
let dbState = 'waiting'; // waiting | ok | off
let writing = false;
let dirty = false;
let lastSaved = false;

const secs = ms => Math.round(ms / 100) / 10;

function newLog() {
  if (!route.participante) return null;
  return {
    id: 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    participante: route.participante,
    variante: 'V2', versao: 'v2', ordem: 'dados antes do custo', alertaOrcamento: 0, ajustouParcela: false,
    cenario: pendingReview ? 'em análise' : 'aprovado',
    modo: route.grupo ? 'grupo' : route.remoto ? 'remoto' : 'presencial',
    aparelho: matchMedia('(pointer: coarse)').matches ? 'celular' : 'computador',
    inicio: Date.now(), fim: null, status: 'em andamento', ultimaTela: 'welcome',
    passos: [], voltas: 0, erros: 0, reinicios: 0,
    compartilhou: null, compra: null, valor: null, orcamento: null, parcelas: null,
    chegouApp: null, respostas: null, pre: null, valorParcela: null, valorTotal: null, taxa: null
  };
}

function track(step) {
  if (!tlog) return;
  const now = Date.now();
  const t = secs(now - tlog.inicio);
  const last = tlog.passos[tlog.passos.length - 1];
  if (last && last.dur == null) last.dur = Math.round((t - last.ini) * 10) / 10;
  if (step !== 'thanks') tlog.passos.push({ tela: step, ini: t, dur: null });
  tlog.ultimaTela = step;
  tlog.compra = state.purpose || null;
  tlog.valor = state.amount ? parseMoney(state.amount) : null;
  tlog.orcamento = state.budget ? parseMoney(state.budget) : null;
  tlog.parcelas = state.term;
  if (step === 'handoff' && tlog.chegouApp == null) tlog.chegouApp = t;
  if (state.amount && ['chatSummary', 'summary', 'result', 'done', 'pending'].includes(step)) {
    const q = estimate();
    tlog.valorParcela = q.payment; tlog.valorTotal = q.total; tlog.taxa = activeRate();
  }
  if (step === 'thanks' && route.grupo) {
    try { sessionStorage.setItem('seiva-v2-grupo', JSON.stringify({ variant: variant, participante: tlog.participante, fim: true })); } catch (e) { /* sem armazenamento */ }
  }
  if (step === 'done') { tlog.status = 'concluiu'; tlog.fim = t; }
  if (step === 'pending') { tlog.status = 'em análise'; tlog.fim = t; }
  if (step === 'thanks' && tlog.fim == null) tlog.fim = t;
  persist();
}

function snapshot() {
  const total = tlog.fim != null ? tlog.fim : secs(Date.now() - tlog.inicio);
  return JSON.parse(JSON.stringify(Object.assign({}, tlog, {
    tempoTotal: total,
    tempoConversa: tlog.chegouApp,
    tempoApp: tlog.chegouApp != null && tlog.fim != null ? Math.round((tlog.fim - tlog.chegouApp) * 10) / 10 : null,
    atualizado: Date.now()
  })));
}

function persist() {
  if (!tlog || tlog.passos.length < 2) return; // só registra depois do primeiro toque
  try { localStorage.setItem('seiva-ultimo-teste', JSON.stringify(snapshot())); } catch (e) { /* sem armazenamento local */ }
  if (dbState === 'ok') flush();
}

async function flush() {
  if (writing) { dirty = true; return; }
  writing = true;
  try {
    await db.doc('sessoes/' + tlog.id).set(snapshot());
    lastSaved = true;
  } catch (e) {
    lastSaved = false;
    if (!e || e.code !== 'unavailable') dbState = 'off';
  }
  writing = false;
  if (dirty && dbState === 'ok') { dirty = false; flush(); }
  if (state.step === 'thanks') render();
}

(async () => {
  try {
    db = window.claude && window.claude.use ? await window.claude.use('db') : null;
  } catch (e) { db = null; }
  dbState = db ? 'ok' : 'off';
  if (db && tlog) persist();
  if (state.step === 'thanks') render();
})();

function resultCode() {
  const snap = snapshot();
  snap.p = snap.passos.map(x => [x.tela, x.ini, x.dur]);
  delete snap.passos; delete snap.atualizado;
  const json = JSON.stringify(snap);
  const b64 = btoa(unescape(encodeURIComponent(json))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return 'SEIVA1.' + b64;
}

function endFooter(extra = '') {
  if (!tlog) return footer(extra, button('Começar nova simulação', 'reset', extra ? 'quiet' : 'secondary'));
  if (tlog.modo !== 'presencial' && !tlog.respostas) return footer(button('Responder as perguntas finais', 'feedback'));
  const nextStep = 'thanks';
  return footer(button(nextStep === 'feedback' ? 'Responder 5 perguntas rápidas' : 'Finalizar teste', nextStep), extra);
}

function scale(name, legend, low, high) {
  return '<fieldset class="choices"><legend>' + legend + '</legend><div class="scale">' +
    [1, 2, 3, 4, 5, 6, 7].map(n => '<label><input type="radio" name="' + name + '" value="' + n + '"><span>' + n + '</span></label>').join('') +
    '</div><p class="scale-ends"><span>' + low + '</span><span>' + high + '</span></p></fieldset>';
}

function options(name, legend, items) {
  return '<fieldset class="choices"><legend>' + legend + '</legend>' +
    items.map(item => '<label class="choice"><input type="radio" name="' + name + '" value="' + item + '"><span><strong>' + item + '</strong></span></label>').join('') +
    '</fieldset>';
}

views.feedback = () => title('Só mais 8 perguntas', 'Responda do seu jeito. Não existe resposta certa.') +
  '<form data-step="feedback" novalidate class="feedback">' +
  scale('facilidade', '1. Foi fácil ou difícil fazer a simulação?', 'Muito difícil', 'Muito fácil') +
  '<label class="field-label" for="fb-mes">2. Quanto você pagaria por mês? E no total?</label>' +
  '<input id="fb-mes" name="custo" maxlength="120" autocomplete="off" placeholder="Ex.: uns 500 por mês, uns 6 mil no total">' +
  '<label class="field-label" for="fb-dados">3. Na parte de compartilhar dados da conta: o que você estaria autorizando?</label>' +
  '<textarea id="fb-dados" name="autorizacao" rows="2" maxlength="300"></textarea>' +
  options('fimContratacao', '4. Onde você terminaria a contratação?', ['Na conversa', 'No app da cooperativa', 'Não sei']) +
  options('usaria', '5. Você usaria isso de verdade?', ['Sim', 'Talvez', 'Não']) +
  options('whatsapp', '6. Você se sentiria seguro em começar um pedido de crédito pelo WhatsApp?', ['Sim', 'Talvez', 'Não']) +
  options('clarezaDados', '7. A explicação sobre os dados da conta ficou clara?', ['Sim, entendi', 'Mais ou menos', 'Não entendi']) +
  '<label class="field-label" for="fb-duvida">8. Em algum momento você ficou em dúvida ou travou? Onde?</label>' +
  '<textarea id="fb-duvida" name="duvida" rows="2" maxlength="300"></textarea>' +
  '<label class="field-label" for="fb-obs">Quer comentar alguma coisa? (opcional)</label>' +
  '<textarea id="fb-obs" name="comentario" rows="2" maxlength="400"></textarea>' +
  footer('<button type="submit" class="primary">Enviar respostas</button>') + '</form>';

function saveFeedback(form) {
  const f = form.elements;
  const val = name => (f[name] && f[name].value ? String(f[name].value).trim() : '') || null;
  tlog.respostas = {
    facilidade: val('facilidade') ? Number(val('facilidade')) : null,
    custo: val('custo'), autorizacao: val('autorizacao'),
    fimContratacao: val('fimContratacao'), usaria: val('usaria'), whatsapp: val('whatsapp'), clarezaDados: val('clarezaDados'), duvida: val('duvida'), comentario: val('comentario')
  };
  open('thanks');
}

views.thanks = () => {
  if (!tlog) return title('Obrigado!') + footer(button('Começar nova simulação', 'reset'));
  const head = '<div class="done-mark" aria-hidden="true">✓</div>' + title('Obrigado por testar!', 'Sua participação ajuda a melhorar esta ideia.');
  if (dbState === 'waiting' || (dbState === 'ok' && !lastSaved)) {
    return head + '<p class="notice" role="status">Salvando o registro…</p>';
  }
  if (dbState === 'ok') {
    return head + '<p class="notice" role="status">Registro ' + escapeHTML(tlog.participante + '-' + tlog.variante) + ' salvo no painel.</p>' +
      footer(button('Abrir painel de testes', 'painel'));
  }
  const code = resultCode();
  const text = 'Resultado do teste Seiva ' + tlog.participante + '-' + tlog.variante + ':\n' + code;
  return head +
    '<section class="panel info-panel"><h2>Falta um passo</h2><p>Toque no botão abaixo e envie a mensagem que vai abrir no WhatsApp' + (route.phone ? '' : ' para quem te convidou') + '. Ela leva só o tempo de cada tela e as suas respostas, sem nome nem contato.</p></section>' +
    footer('<a class="button-link primary" href="https://wa.me/' + (route.phone || '') + '?text=' + encodeURIComponent(text) + '">Enviar resultado pelo WhatsApp</a>',
      '<button type="button" class="secondary" id="copy-code">Copiar resultado</button>') +
    '<textarea class="result-code" readonly rows="3" aria-label="Código do resultado">' + escapeHTML(code) + '</textarea>';
};

document.querySelector('.shell').addEventListener('click', async event => {
  if (!event.target.closest('#copy-code')) return;
  const box = document.querySelector('.result-code');
  try { await navigator.clipboard.writeText(box.value); event.target.textContent = 'Copiado'; }
  catch (e) { box.focus(); box.select(); event.target.textContent = 'Selecione e copie o texto abaixo'; }
});

function startFromRoute() {
  route = parseRoute();
  const isTest = !!route.variant;
  const painel = document.getElementById('painel');
  const shell = document.querySelector('.shell');
  if (painel) painel.hidden = isTest;
  shell.hidden = !isTest && !!painel;
  if (!isTest) {
    document.title = 'Seiva · painel de testes';
    if (!painel) { tlog = null; state = newSession(); open('welcome'); }
    return;
  }
  document.title = 'Seiva';
  variant = route.variant;
  pendingReview = !!route.pending;
  flow = buildFlow();
  state = newSession();
  tlog = newLog();
  dirty = false; lastSaved = false;
  open(flow[0]);
}


function checks(name, legend, items) {
  return '<fieldset class="choices"><legend>' + legend + '</legend>' +
    items.map(item => '<label class="choice"><input type="checkbox" name="' + name + '" value="' + item + '"><span><strong>' + item + '</strong></span></label>').join('') +
    '</fieldset>';
}

views.intro = () => title('Me ajuda a testar um app de crédito?', 'É para o meu trabalho de conclusão do MBA. Leva de 5 a 7 minutos.') +
  '<section class="panel verification-guide"><h2>Como funciona</h2><ul>' +
  '<li>4 perguntas rápidas sobre o seu trabalho.</li>' +
  '<li>Uma simulação de crédito, como se você quisesse comprar algo para trabalhar.</li>' +
  '<li>7 perguntas sobre o que você achou.</li>' +
  '<li>No fim, você me manda o resultado pelo WhatsApp com um toque.</li></ul></section>' +
  notice('É tudo simulado: use dados inventados. Não pedimos nome, documento nem dados bancários. As respostas são usadas só neste trabalho, sem identificar você. Se aparecer um pedido de login do Claude, pode fechar.') +
  footer(button('Começar', 'next'));

views.pre = () => title('Antes de começar, conta pra mim', 'Responda do seu jeito. Pode pular o que não souber.') +
  '<form data-step="pre" novalidate class="feedback">' +
  options('atuacao', '1. Como você trabalha hoje?', ['Por conta própria ou MEI', 'Tenho empresa com funcionários', 'Tenho emprego e faço renda extra', 'Não trabalho por conta própria']) +
  '<label class="field-label" for="pre-trab">Com o que você trabalha?</label>' +
  '<input id="pre-trab" name="trabalho" maxlength="100" autocomplete="off" placeholder="Ex.: confeitaria, oficina, salão">' +
  checks('recebe', '2. Como seus clientes te pagam? (pode marcar mais de um)', ['Pix', 'Dinheiro', 'Cartão', 'Fiado ou boleto']) +
  '<label class="field-label" for="pre-compra">3. Que compra ajudaria você a produzir mais ou atender melhor? Quanto custa mais ou menos?</label>' +
  '<input id="pre-compra" name="compra" maxlength="140" autocomplete="off" placeholder="Ex.: um forno de uns 5 mil">' +
  options('credito', '4. Já pediu empréstimo ou crédito para o trabalho?', ['Nunca pedi', 'Pedi e consegui', 'Pedi e foi negado', 'Pensei, mas desisti']) +
  options('openFinance', 'Você já ouviu falar de Open Finance?', ['Já usei', 'Já ouvi falar, nunca usei', 'Nunca ouvi falar']) +
  footer('<button type="submit" class="primary">Ir para a simulação</button>') + '</form>';

function savePre(form) {
  const f = form.elements;
  const val = name => (f[name] && f[name].value ? String(f[name].value).trim() : '') || null;
  tlog.pre = {
    atuacao: val('atuacao'), trabalho: val('trabalho'),
    recebe: [...form.querySelectorAll('input[name=recebe]:checked')].map(x => x.value),
    compra: val('compra'), credito: val('credito'), openFinance: val('openFinance')
  };
  next();
}

startFromRoute();
window.addEventListener('hashchange', startFromRoute);

/* ---------- Versão pública (GitHub Pages): registro no Supabase ---------- */
const ENDPOINT = 'https://fqpyvooepmuvjrpsogkk.supabase.co/functions/v1/registrar';
const QUEUE_KEY = 'seiva-v2-pendentes';
let lastSent = '';
let sendFailed = false;
let confirmed = '';
let sending = false;

function readQueue() {
  try { return JSON.parse(localStorage.getItem(QUEUE_KEY) || '{}') || {}; } catch (e) { return {}; }
}
function writeQueue(q) {
  try { localStorage.setItem(QUEUE_KEY, JSON.stringify(q)); } catch (e) { /* sem armazenamento */ }
}
function postBody(body) {
  return fetch(ENDPOINT, { method: 'POST', headers: { 'content-type': 'text/plain' }, body, keepalive: body.length < 60000 })
    .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return true; });
}
/* Reenvia o que ficou pendente em visitas anteriores (sem internet, aba fechada...). */
function flushQueue() {
  const q = readQueue();
  Object.keys(q).forEach(id => {
    if (tlog && id === tlog.id) return;
    postBody(q[id]).then(() => { const cur = readQueue(); if (cur[id] === q[id]) { delete cur[id]; writeQueue(cur); } }).catch(() => {});
  });
}

function parseRoute() {
  const h = location.hash.slice(1).toLowerCase();
  let saved = null;
  try { saved = JSON.parse(sessionStorage.getItem('seiva-v2-grupo') || 'null'); } catch (e) { saved = null; }
  if (!saved || saved.fim) {
    const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    saved = { variant: 'b', participante: 'V' + Array.from({ length: 4 }, () => abc[Math.floor(Math.random() * abc.length)]).join('') };
    try { sessionStorage.setItem('seiva-v2-grupo', JSON.stringify(saved)); } catch (e) { /* sem armazenamento */ }
  }
  return { variant: saved.variant, participante: saved.participante, remoto: true, grupo: true, phone: '', pending: false };
}

function payload() {
  const snap = snapshot();
  snap.p = snap.passos.map(x => [x.tela, x.ini, x.dur]);
  delete snap.passos;
  snap.enviado = Date.now();
  snap.origem = 'site';
  return JSON.stringify(snap);
}

function send(beacon) {
  if (!tlog || tlog.passos.length < 2) return;
  const sig = tlog.passos.length + '|' + (tlog.alertaOrcamento ? 1 : 0) + '|' + tlog.status + '|' + (tlog.pre ? 1 : 0) + '|' + (tlog.respostas ? 1 : 0);
  if (sig === lastSent) return;
  lastSent = sig;
  const body = payload();
  const id = tlog.id;
  const q = readQueue(); q[id] = body; writeQueue(q);
  const done = () => {
    const cur = readQueue(); if (cur[id] === body) { delete cur[id]; writeQueue(cur); }
    confirmed = sig; sendFailed = false; sending = false;
    if (state.step === 'thanks') render();
  };
  if (beacon && navigator.sendBeacon) {
    /* Página sendo fechada: o navegador entrega depois. Fica na fila até a próxima visita confirmar. */
    navigator.sendBeacon(ENDPOINT, new Blob([body], { type: 'text/plain' }));
    return;
  }
  sending = true;
  const attempt = n => postBody(body).then(done).catch(() => {
    if (n < 3) { setTimeout(() => attempt(n + 1), 1500 * (n + 1)); return; }
    sending = false; sendFailed = true; lastSent = '';
    if (state.step === 'thanks') render();
  });
  attempt(1);
}

function persist() {
  if (!tlog) return;
  if (['welcome', 'terms', 'handoff', 'done', 'pending', 'thanks'].includes(state.step)) send(false);
}

document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') send(true); });
window.addEventListener('pagehide', () => send(true));
setTimeout(flushQueue, 2000);

views.intro = () => title('Me ajuda a testar um app de crédito?', 'É para o meu trabalho de conclusão do MBA. Leva de 5 a 7 minutos.') +
  '<section class="panel verification-guide"><h2>Como funciona</h2><ul>' +
  '<li>4 perguntas rápidas sobre o seu trabalho.</li>' +
  '<li>Uma simulação de crédito, como se você quisesse comprar algo para trabalhar.</li>' +
  '<li>8 perguntas sobre o que você achou.</li></ul></section>' +
  notice('É tudo simulado: use dados inventados. Não pedimos nome, documento nem dados bancários. As respostas são usadas só neste trabalho, sem identificar você.') +
  footer(button('Começar', 'next'));

views.thanks = () => {
  const head = '<div class="done-mark" aria-hidden="true">✓</div>' + title('Obrigado por testar!', 'Sua participação ajuda a melhorar esta ideia.');
  if (!sendFailed && confirmed && confirmed === lastSent) return head + '<p class="notice" role="status">Pronto! Suas respostas foram gravadas. Pode fechar esta página.</p>';
  if (!sendFailed) return head + '<p class="notice" role="status">Enviando suas respostas… não feche esta página ainda.</p>';
  const code = resultCode();
  const text = 'Resultado do teste Seiva ' + tlog.participante + '-' + tlog.variante + ':\n' + code;
  return head +
    '<section class="panel info-panel"><h2>Não conseguimos enviar</h2><p>Confira a internet e toque em "Tentar de novo". Se não der, mande o resultado pelo WhatsApp para quem te convidou.</p></section>' +
    footer('<button type="button" class="primary" id="retry-send">Tentar de novo</button>',
      '<a class="button-link secondary" href="https://wa.me/?text=' + encodeURIComponent(text) + '">Enviar pelo WhatsApp</a>') +
    '<textarea class="result-code" readonly rows="3" aria-label="Código do resultado">' + escapeHTML(code) + '</textarea>';
};

screen.addEventListener('click', event => {
  if (event.target.id !== 'retry-send') return;
  sendFailed = false; lastSent = ''; render(); send(false);
});

/* Mantém o botão de continuar visível acima do teclado nos campos curtos. */
screen.addEventListener('focusin', event => {
  const form = event.target.closest('form');
  if (!form || !['purpose', 'amount', 'budget'].includes(form.dataset.step)) return;
  const submit = form.querySelector('button[type=submit]');
  setTimeout(() => { if (submit) submit.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, 350);
});
