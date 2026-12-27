/* Caderneta — extrato por conta e conferência com o saldo do banco.
   Carregado ANTES do app.js; usa byId, txs, put, openSheet etc. só na hora da chamada.

   A ideia: a pessoa digita o saldo que aparece no banco. Se for igual ao do app,
   fica gravado que a conta estava certa naquele dia; na próxima vez só é preciso
   olhar o que mudou depois. Se for diferente, o app aponta onde procurar.

   Cada conferência é um registro { t: 'conf', acct, date, cents, open, at, seq, who },
   um por conta e por dia, sincronizado como os outros. */

const confsDe = id => all('conf').filter(c => c.acct === id).sort((a, b) => (a.at || 0) - (b.at || 0));
const ultimaConf = id => confsDe(id).pop() || null;
const haDias = iso => { const n = diasEntre(iso, todayISO()); return n <= 0 ? 'hoje' : n === 1 ? 'ontem' : `há ${n} dias`; };
const comSinal = c => `${c > 0 ? '+' : c < 0 ? '−' : ''}${bare(Math.abs(c))}`;
const nomeTx = t => t.kind === 'pay' ? `Fatura ${acctName(t.to)}`
  : t.kind === 'xfer' ? `${acctName(t.acct)} → ${acctName(t.to)}` : t.note || catName(t.cat);

/* o banco só mostra o que aconteceu até hoje: data futura fica de fora, mesmo marcada como paga */
function saldoAte(id, iso) {
  let s = byId(id)?.openCents || 0;
  for (const t of txs()) if (isDone(t) && t.date <= iso) s += efeitoConta(t, id);
  return s;
}
const futurosDe = id => txs().filter(t => isDone(t) && t.date > todayISO() && efeitoConta(t, id))
  .sort((a, b) => a.date.localeCompare(b.date));

/* linha embaixo do nome da conta, na guia Contas */
function resumoConferencia(id) {
  const c = ultimaConf(id), fut = futurosDe(id).reduce((s, t) => s + efeitoConta(t, id), 0);
  const oc = byId(id)?.oculta ? ' · não aparece ao lançar' : '';
  return (c ? `conferida ${haDias(c.date)}` : 'ainda não conferida') + (fut ? ` · inclui ${comSinal(fut)} com data futura` : '') + oc;
}

/* ========================= extrato da conta ========================= */
function linhaConta(t, id) {
  const e = efeitoConta(t, id);
  const sub = [t.kind === 'in' || t.kind === 'out' ? (t.note ? catName(t.cat) : '') : t.note, t.who].filter(Boolean).join(' · ');
  return `<button class="row" data-ct="${t.id}">
    <span class="mid"><span class="t1" style="display:block">${esc(nomeTx(t))}</span><span class="t2" style="display:block">${esc(sub)}</span>${registroHTML(t)}</span>
    <span class="amt ${e < 0 ? 'o' : 'i'}">${comSinal(e)}</span></button>`;
}
function extratoConta(id, ym) {
  const td = todayISO(), ini = saldoAte(id, isoAdd(ym + '-01', -1));
  const lista = txs().filter(t => isDone(t) && ymOf(t.date) === ym && t.date <= td && efeitoConta(t, id))
    .sort((a, b) => a.date.localeCompare(b.date) || a.updatedAt - b.updatedAt);
  const dias = [];
  let s = ini, entrou = 0, saiu = 0;
  for (const t of lista) {
    const e = efeitoConta(t, id); s += e;
    if (e > 0) entrou += e; else saiu -= e;
    let d = dias[dias.length - 1];
    if (!d || d.date !== t.date) dias.push(d = { date: t.date, itens: [], saldo: 0 });
    d.itens.push(t); d.saldo = s;
  }
  return { ini, entrou, saiu, fim: s, dias: dias.reverse() };
}
function openConta(id, ym) {
  const a = byId(id); if (!a || a.deleted) return closeSheet();
  const cur = ymOf(todayISO());
  if (!ym || ym > cur) ym = cur;
  const x = extratoConta(id, ym), hoje = saldoAte(id, todayISO()), c = ultimaConf(id);
  const fut = futurosDe(id), somaFut = fut.reduce((s, t) => s + efeitoConta(t, id), 0);
  const certos = new Set(confsDe(id).map(k => k.date));
  openSheet({
    title: a.name, left: 'Fechar',
    html: `
      <div class="card" style="padding:12px 13px">
        <div style="font-size:11px;color:var(--muted)">Quanto deveria ter hoje no banco</div>
        <div class="num" style="font-size:26px;font-weight:600;letter-spacing:-.03em;${hoje < 0 ? 'color:var(--out)' : ''}">${money(hoje)}</div>
        <p class="note">${c ? `Última conferência ${haDias(c.date)}, com ${money(c.cents)}${c.ajuste ? `, depois de um ajuste de ${comSinal(c.ajuste)}` : ''}.` : 'Esta conta ainda não foi conferida com o banco.'}${somaFut
          ? ` Fora deste valor: ${comSinal(somaFut)} já marcado como pago ou recebido, mas com data futura.` : ''}</p>
      </div>
      <button class="btn" id="ct-conf" style="margin:10px 0 14px">Conferir com o banco</button>
      <div style="display:flex;justify-content:space-between;align-items:center;margin:0 0 9px">
        <button class="chip sm" id="ct-prev">‹ ${ymShort(shiftYM(ym, -1))}</button>
        <b style="font-size:12.5px">${ymLabel(ym)}</b>
        ${ym < cur ? `<button class="chip sm" id="ct-next">${ymShort(shiftYM(ym, 1))} ›</button>` : '<span style="width:62px"></span>'}</div>
      <div class="card" style="padding:4px 13px 11px"><div class="orc" style="border-top:0;margin-top:0">
        <div><span>Saldo no início do mês</span><span class="num">${bare(x.ini)}</span></div>
        <div><span>Entrou</span><span class="num">+${bare(x.entrou)}</span></div>
        <div><span>Saiu</span><span class="num">−${bare(x.saiu)}</span></div>
        <div class="tot"><span>${ym === cur ? 'Saldo hoje' : 'Saldo no fim do mês'}</span><span class="num">${money(x.fim)}</span></div></div></div>
      ${ym === cur && fut.length ? `<div class="daysep"><span>Com data futura</span><span class="s">não conta hoje</span></div>
        <div class="rows">${fut.map(t => linhaConta(t, id)).join('')}</div>` : ''}
      ${x.dias.length ? x.dias.map(d => `<div class="daysep"><span>${dateLabel(d.date)}${certos.has(d.date) ? ' · ✓ conferido' : ''}</span><span class="s">saldo ${bare(d.saldo)}</span></div>
        <div class="rows">${d.itens.reverse().map(t => linhaConta(t, id)).join('')}</div>`).join('')
        : '<div class="empty"><div class="e1">Nada neste mês</div><div class="e2">Nenhum lançamento realizado mexeu nesta conta.</div></div>'}
      <p class="note">Só o que já entrou ou saiu desta conta. Compra no cartão não aparece aqui: quem mexe na conta é o pagamento da fatura.</p>
      <button class="btn ghost" id="ct-edit" style="margin-top:12px">Editar conta</button>
      <div style="height:8px"></div>`,
    after: () => {
      $('#ct-conf').onclick = () => conferir(id);
      $('#ct-prev').onclick = () => openConta(id, shiftYM(ym, -1));
      $('#ct-next')?.addEventListener('click', () => openConta(id, shiftYM(ym, 1)));
      $('#ct-edit').onclick = () => openAcct(byId(id), () => openConta(id, ym));
      $('#sh-body').querySelectorAll('[data-ct]').forEach(b => b.onclick = () => dali(() => openEntry(byId(b.dataset.ct)), () => openConta(id, ym)));
    }
  });
}
/* abre outra tela e, quando ela fechar, volta para cá */
function dali(abrir, volta) { _aoFechar = volta; abrir(); }

/* ========================= conferir ========================= */
function conferir(id) {
  const a = byId(id);
  let neg = false;
  _aoFechar = null;
  openSheet({
    title: 'Conferir ' + a.name, left: 'Voltar', onLeft: () => openConta(id), right: 'Comparar', onRight: comparar,
    html: `
      <p class="note" style="margin:0 2px 12px;font-size:12.5px">Abra o app do banco e digite aqui o saldo que aparece agora nesta conta.
        Não some o limite do cheque especial nem dinheiro investido.</p>
      <div class="field"><label>Saldo no banco agora (R$)</label>
        <input id="cf-val" type="text" inputmode="decimal" placeholder="0,00" autocomplete="off"></div>
      <div class="seg" id="cf-sinal">
        <button data-s="0" aria-pressed="true">Positivo</button>
        <button data-s="1" aria-pressed="false">Negativo</button></div>
      <button class="btn" id="cf-ok">Comparar</button><div style="height:8px"></div>`,
    after: () => {
      $('#cf-sinal').querySelectorAll('button').forEach(b => b.onclick = () => {
        neg = b.dataset.s === '1';
        $('#cf-sinal').querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b));
      });
      $('#cf-ok').onclick = comparar;
      $('#cf-val').onkeydown = e => { if (e.key === 'Enter') comparar(); };
      setTimeout(() => $('#cf-val')?.focus(), 120);
    }
  });
  async function comparar() {
    const txt = $('#cf-val').value.trim(), b = $('#cf-ok');
    if (!/\d/.test(txt)) return toast('Digite o saldo que aparece no banco.');
    if (b.disabled) return;
    const v = Math.abs(toCentsBR(txt)), banco = neg || txt.startsWith('-') ? -v : v;
    /* traz antes o que o outro celular lançou; sem internet, compara com o que há aqui */
    if (CFG.scriptUrl && CFG.autoSync) {
      b.disabled = true; b.textContent = 'Buscando lançamentos do outro celular…';
      await Promise.race([sync(), new Promise(r => setTimeout(r, 8000))]);
      if (!b.isConnected || !$('#sheet').classList.contains('on')) return;
    }
    resultado(id, banco);
  }
}

/* Onde a diferença pode estar. "delta" é quanto o saldo do app mudaria se o item
   fosse corrigido; quando ele é igual à diferença, o item sozinho explica tudo.
   Depois da primeira conferência, o que já estava lançado e não mudou está
   provado: só entram os lançamentos criados ou alterados desde então. */
function suspeitos(id, banco) {
  const td = todayISO(), desde = isoAdd(td, -ATRASO_DIAS), a = byId(id), c = ultimaConf(id);
  const app = saldoAte(id, td), dif = banco - app;
  const novo = t => !c || (t.updatedAt || 0) > (c.at || 0) || (t._seq || 0) > (c.seq || Infinity) || t.date > c.date;
  const L = [], vistos = new Set();
  const add = x => {
    if (x.t) { if (vistos.has(x.t.id)) return; vistos.add(x.t.id); }
    x.exato = x.delta === dif; L.push(x);
  };
  if (!dif) return { app, dif, conf: c, itens: L, novos: [], juntos: 0 };
  const T = txs(), feitos = T.filter(t => isDone(t) && t.date <= td && efeitoConta(t, id) && novo(t));

  /* o saldo inicial mudou depois da última conferência */
  if (c && c.open !== undefined && c.open !== (a.openCents || 0)) add({
    tipo: 'inicial', delta: c.open - (a.openCents || 0), soma: true, titulo: 'O saldo inicial da conta mudou',
    texto: `Era ${money(c.open)} na última conferência e agora é ${money(a.openCents || 0)}.` });
  /* passou da data e ninguém deu baixa */
  for (const t of T) {
    const e = efeitoConta(t, id);
    if (isDone(t) || !e) continue;
    if (t.date <= td && t.date >= desde) add({ tipo: 'previsto', t, delta: e, soma: true, titulo: 'Previsto sem baixa',
      texto: `Era para ${fmtD(t.date)}. Se já ${e > 0 ? 'entrou' : 'saiu'} no banco, dê baixa.` });
    else if (e === dif) add({ tipo: 'previsto', t, delta: e, titulo: t.date > td ? 'Previsto que pode ter sido adiantado' : 'Previsto antigo sem baixa',
      texto: `Está previsto para ${fmtD(t.date)} com o valor da diferença.` });
  }
  /* marcado como pago ou recebido, mas com data que ainda não chegou */
  for (const t of futurosDe(id)) add({ tipo: 'futuro', t, delta: efeitoConta(t, id), soma: true, titulo: 'Marcado como feito com data futura',
    texto: `Está em ${fmtD(t.date)}, por isso não conta no saldo de hoje. Se já aconteceu no banco, use a data de hoje.` });
  /* fatura vencida sem pagamento lançado (débito automático costuma ser esquecido) */
  for (const k of cards()) for (let i = -4; i <= 0; i++) {
    const comp = compFor(k, shiftYM(ymOf(td), i)), v = venceISO(k, comp), ab = faturaAberta(k, comp);
    if (ab > 0 && v <= td && v >= desde) add({ tipo: 'fatura', card: k.id, comp, delta: -ab, soma: true, nome: `Fatura ${k.name}`,
      titulo: 'Fatura vencida sem pagamento lançado', texto: `Venceu em ${fmtD(v)}. Se saiu desta conta, lance o pagamento.` });
  }
  /* dois lançamentos iguais em datas próximas */
  const g = {};
  for (const t of T) if (isDone(t) && t.date <= td && t.date >= desde && efeitoConta(t, id)) (g[[t.kind, t.acct, t.to || '', t.cents].join('|')] ||= []).push(t);
  for (const l of Object.values(g)) {
    l.sort((x, y) => x.date.localeCompare(y.date) || (x.updatedAt || 0) - (y.updatedAt || 0));
    for (let i = 1; i < l.length; i++) {
      if (diasEntre(l[i - 1].date, l[i].date) > 3 || !(novo(l[i]) || novo(l[i - 1]))) continue;
      add({ tipo: 'duplicado', t: l[i], delta: -efeitoConta(l[i], id), titulo: 'Pode estar em dobro',
        texto: `Mesmo valor de "${nomeTx(l[i - 1])}", de ${fmtD(l[i - 1].date)}. Se foi um só no banco, exclua um deles.` });
    }
  }
  /* valor igual à diferença (ou à metade, quando entrada e saída foram trocadas) */
  const rec = (x, y) => y.date.localeCompare(x.date);
  feitos.filter(t => -efeitoConta(t, id) === dif).sort(rec).slice(0, 5).forEach(t => add({ tipo: 'valor', t, delta: dif, titulo: 'Tem o valor da diferença',
    texto: 'Se ele não aparece no extrato do banco, volte para previsto, troque a conta ou exclua.' }));
  feitos.filter(t => (t.kind === 'in' || t.kind === 'out') && -2 * efeitoConta(t, id) === dif).sort(rec).slice(0, 3).forEach(t => add({ tipo: 'sinal', t, delta: dif,
    titulo: 'Receita e despesa podem estar trocadas', texto: `Está como ${t.kind === 'in' ? 'receita' : 'despesa'}, e é metade da diferença. Confira no banco se entrou ou saiu.` }));
  T.filter(t => isDone(t) && t.kind !== 'xfer' && t.acct !== id && t.date <= td && t.date >= desde && novo(t) && (t.kind === 'in' ? t.cents : -t.cents) === dif)
    .sort(rec).slice(0, 3).forEach(t => add({ tipo: 'outra', t, delta: dif, titulo: `Está lançado em ${acctName(t.acct)}`,
      texto: 'Tem o valor da diferença. Se foi nesta conta, troque a conta do lançamento.' }));

  /* excluído depois da última conferência, quando a conta batia com ele */
  if (c) Object.values(DB.recs).filter(t => t.t === 'tx' && t.deleted && isDone(t) && t.date <= c.date && (t.updatedAt || 0) > (c.at || 0) && efeitoConta(t, id) === dif)
    .slice(0, 3).forEach(t => add({ tipo: 'excluido', t, delta: dif, titulo: 'Excluído depois da última conferência',
      texto: 'Tem o valor da diferença. Se ele está no extrato do banco, restaure.' }));

  /* esquecimentos que, somados, dão a diferença: fica com o menor conjunto */
  let juntos = 0;
  if (!L.some(x => x.exato)) {
    const S = L.filter(x => x.soma).slice(0, 14);
    let melhor = 0, nm = 99;
    for (let m = 1; m < 1 << S.length; m++) {
      let s = 0, n = 0;
      for (let i = 0; i < S.length; i++) if (m >> i & 1) { s += S[i].delta; n++; }
      if (s === dif && n < nm) { melhor = m; nm = n; }
    }
    S.forEach((x, i) => { if (melhor >> i & 1) { x.junto = true; juntos++; } });
  }
  const peso = x => x.exato ? 0 : x.junto ? 1 : x.soma ? 2 : 3;
  L.sort((x, y) => peso(x) - peso(y));
  /* o que mudou na conta desde a última conferência, inclusive o que foi excluído */
  const novos = c ? Object.values(DB.recs).filter(t => t.t === 'tx' && isDone(t) && t.date <= td && efeitoConta(t, id) && novo(t)
    && (!t.deleted || (t.updatedAt || 0) > (c.at || 0))).sort(rec) : [];
  return { app, dif, conf: c, itens: L, novos, juntos };
}

function gravarConf(id, banco, ajuste) {
  const td = todayISO(), a = byId(id), rid = `conf-${id}-${td}`;
  /* "at" fica acima do carimbo de tudo o que entrou na conta, mesmo que o outro celular esteja com o relógio adiantado */
  const at = txs().reduce((m, t) => efeitoConta(t, id) ? Math.max(m, t.updatedAt || 0) : m, now());
  put({ id: rid, t: 'conf', acct: id, date: td, cents: banco, open: a.openCents || 0, at, seq: CFG.lastSeq || 0, who: CFG.who,
    ...(ajuste ? { ajuste } : {}), updatedAt: byId(rid)?.updatedAt || 0, deleted: false });
}

function resultado(id, banco) {
  _aoFechar = null;
  const a = byId(id); if (!a || a.deleted) return closeSheet();
  const r = suspeitos(id, banco), { dif } = r;
  if (!dif) { const hj = byId(`conf-${id}-${todayISO()}`); gravarConf(id, banco, hj?.ajuste); render(); return bateu(id, banco); }
  const volta = () => resultado(id, banco);
  const atrasado = CFG.scriptUrl && (Object.keys(DIRTY).length || now() - (CFG.lastSync || 0) > 10 * 60000);
  const itens = r.itens.slice(0, 15);
  const nExato = itens.filter(x => x.exato).length;
  const item = (x, i) => {
    const nome = x.t ? nomeTx(x.t) : x.nome || '', valor = x.t ? efeitoConta(x.t, id) || (x.t.kind === 'in' ? x.t.cents : -x.t.cents) : x.delta;
    const acao = { previsto: 'Dar baixa', futuro: 'Usar a data de hoje', fatura: 'Lançar pagamento', inicial: 'Editar conta', excluido: 'Restaurar' }[x.tipo];
    return `<div class="pend"${x.exato || x.junto ? ' style="border-color:var(--in)"' : ''}>
      <div class="ph">${esc(x.titulo)}${x.exato ? '<span class="pill">fecha a diferença</span>' : x.junto ? '<span class="pill">juntos fecham</span>' : ''}</div>
      ${nome ? `<div style="display:flex;justify-content:space-between;gap:10px;margin-top:5px;font-size:13px"><span>${esc(nome)}${x.t ? ` · ${fmtD(x.t.date)}` : ''}</span><span class="num">${comSinal(valor)}</span></div>` : ''}
      <div class="pt">${esc(x.texto)}</div>
      <div class="pa">${acao ? `<button class="chip sm" data-ac="${i}">${acao}</button>` : ''}${x.t && !x.t.deleted ? `<button class="${acao ? 'link' : 'chip sm'}" data-ab="${i}">Abrir lançamento</button>` : ''}</div></div>`;
  };
  openSheet({
    title: 'Conferir ' + a.name, left: 'Fechar',
    html: `
      <div class="card" style="padding:4px 13px 12px"><div class="orc" style="border-top:0;margin-top:0">
        <div><span>No banco</span><span class="num">${money(banco)}</span></div>
        <div><span>No app, até hoje</span><span class="num">${money(r.app)}</span></div>
        <div class="tot"><span>Diferença</span><span class="num neg">${comSinal(dif)}</span></div></div>
        <p class="note">O banco tem <b>${money(Math.abs(dif))} ${dif > 0 ? 'a mais' : 'a menos'}</b> do que o app.
        ${dif > 0 ? 'Falta lançar alguma entrada, ou há saída a mais no app.' : 'Falta lançar alguma saída, ou há entrada a mais no app.'}</p></div>
      ${atrasado ? '<p class="note" style="color:var(--out)">A sincronização não está em dia. Se o outro celular lançou algo há pouco, pode ainda não ter chegado aqui.</p>' : ''}
      <div class="sect"><div class="sect-h"><h2>Onde procurar</h2></div>
      ${itens.length ? `<p class="note" style="margin:0 2px 9px">${nExato ? (nExato > 1 ? 'Qualquer um dos marcados explica a diferença sozinho.' : 'O marcado explica a diferença sozinho.')
        : r.juntos ? `Os ${r.juntos} marcados, juntos, dão exatamente a diferença.` : 'Nenhum destes explica a diferença sozinho, mas vale conferir.'}
        Confirme no extrato do banco antes de mudar.</p>${itens.map(item).join('')}`
        : `<p class="note" style="margin:0 2px 9px">Não encontrei nenhum lançamento suspeito. O mais provável é algo que ${dif > 0 ? 'entrou' : 'saiu'} no banco e não foi lançado.</p>`}</div>
      ${r.conf ? `<p class="note">A conta bateu ${haDias(r.conf.date)}. ${r.novos.length ? `Desde então ${r.novos.length === 1 ? 'mudou 1 lançamento: o erro está nele' : `mudaram ${r.novos.length} lançamentos: o erro está entre eles`} ou em algo que faltou lançar.` : 'Desde então nenhum lançamento mudou: o que falta é algo não lançado.'}</p>` : ''}
      ${r.conf && r.novos.length ? '<button class="btn ghost" id="cr-novos" style="margin-top:10px">Ver o que mudou</button>' : ''}
      <button class="btn ghost" id="cr-ext" style="margin-top:8px">Ver o extrato da conta</button>
      <button class="btn ghost" id="cr-lanc">Lançar o que faltou</button>
      <button class="btn ghost" id="cr-outro">Digitar o saldo de novo</button>
      <button class="btn ghost" id="cr-aj" style="margin-top:22px">Não achei: criar ajuste de ${comSinal(dif)}</button>
      <p class="note">O ajuste entra hoje como ${dif > 0 ? 'receita' : 'despesa'} em "Ajuste de saldo" e conta no mês. Se depois achar a causa, exclua o ajuste.</p>
      <div style="height:8px"></div>`,
    after: () => {
      const corpo = $('#sh-body');
      corpo.querySelectorAll('[data-ab]').forEach(b => b.onclick = () => dali(() => openEntry(byId(itens[+b.dataset.ab].t.id)), volta));
      corpo.querySelectorAll('[data-ac]').forEach(b => b.onclick = () => {
        const x = itens[+b.dataset.ac];
        if (x.tipo === 'previsto') return dali(() => openBaixa(byId(x.t.id)), volta);
        if (x.tipo === 'fatura') return dali(() => openPay(byId(x.card), x.comp, id), volta);
        if (x.tipo === 'inicial') return openAcct(byId(id), volta);
        const t = byId(x.t.id), antes = t.date;
        if (x.tipo === 'excluido') { t.deleted = false; put(t); render(); volta(); return toast('Restaurado.'); }
        t.date = todayISO(); put(t); render(); volta();
        toast(`Data mudada de ${fmtD(antes)} para hoje.`);
      });
      $('#cr-novos')?.addEventListener('click', () => mudancas(id, r, volta));
      $('#cr-ext').onclick = () => dali(() => openConta(id), volta);
      $('#cr-lanc').onclick = () => dali(() => openEntry(null, { acct: id, kind: dif > 0 ? 'in' : 'out' }), volta);
      $('#cr-outro').onclick = () => conferir(id);
      $('#cr-aj').onclick = () => ajustar(id, banco);
    }
  });
}

/* tudo o que mexeu na conta desde a última conferência */
function mudancas(id, r, volta) {
  const vivos = r.novos.filter(t => !t.deleted), mortos = r.novos.filter(t => t.deleted);
  openSheet({
    title: 'O que mudou', left: 'Voltar', onLeft: volta,
    html: `<p class="note" style="margin:0 2px 10px;font-size:12px">Criados ou alterados depois da conferência de ${fmtD(r.conf.date)}. Compare um a um com o extrato do banco.</p>
      ${vivos.length ? `<div class="rows">${vivos.map(t => linhaConta(t, id)).join('')}</div>` : ''}
      ${mortos.length ? `<div class="daysep"><span>Excluídos depois da conferência</span></div>
        <div class="rows">${mortos.map(t => `<div class="row"><span class="mid"><span class="t1" style="display:block">${esc(nomeTx(t))}</span>
          <span class="t2" style="display:block">${fmtD(t.date)} · dá para restaurar na Lixeira, em Ajustes</span></span><span class="amt">${comSinal(efeitoConta(t, id))}</span></div>`).join('')}</div>` : ''}
      <div style="height:8px"></div>`,
    after: () => $('#sh-body').querySelectorAll('[data-ct]').forEach(b => b.onclick = () => dali(() => openEntry(byId(b.dataset.ct)), volta))
  });
}

function ajustar(id, banco) {
  const dif = banco - saldoAte(id, todayISO()); if (!dif) return resultado(id, banco);
  const kind = dif > 0 ? 'in' : 'out';
  if (!confirm(`Criar um ajuste de ${money(Math.abs(dif))} como ${dif > 0 ? 'receita' : 'despesa'}? O saldo do app passa a ser igual ao do banco, mas a causa da diferença continua sem explicação.`)) return;
  const cid = 'cat-ajuste-' + kind, cat = byId(cid);
  if (!cat || cat.deleted) put({ ...(cat || {}), id: cid, t: 'cat', name: 'Ajuste de saldo', kind, budgetCents: 0, res: false, deleted: false });
  put({ t: 'tx', kind, cents: Math.abs(dif), mainCents: Math.abs(dif), date: todayISO(), status: 'done', cat: cid, acct: id, to: '', who: CFG.who,
    note: 'Ajuste da conferência com o banco', serie: '', parts: [], useParts: false, res: false, proj: '', deleted: false });
  gravarConf(id, banco, (byId(`conf-${id}-${todayISO()}`)?.ajuste || 0) + dif);
  render(); bateu(id, banco, dif);
}

function bateu(id, banco, ajuste) {
  openSheet({
    title: byId(id).name, left: 'Fechar',
    html: `<div class="card" style="padding:18px 14px;text-align:center;background:var(--in-soft);border-color:transparent">
        <div style="font-family:var(--disp);font-weight:700;font-size:17px;color:var(--in)">${ajuste ? 'Ajustada' : 'Bateu'}</div>
        <div class="num" style="font-size:24px;font-weight:600;margin-top:4px">${money(banco)}</div>
        <p class="note">${ajuste ? `Com o ajuste de ${comSinal(ajuste)}, o app e o banco têm o mesmo saldo.` : 'O app e o banco têm o mesmo saldo.'} Conferida em ${fmtD(todayISO())}.</p></div>
      <p class="note" style="margin:12px 2px">Na próxima conferência, você só precisa olhar o que mudar depois de hoje. Uma vez por semana costuma bastar.</p>
      <button class="btn ghost" id="bt-ext">Ver o extrato da conta</button><div style="height:8px"></div>`,
    after: () => { $('#bt-ext').onclick = () => openConta(id); }
  });
}

/* ========================= juntar contas ========================= */
/* Duas contas do app que na vida real são uma só. Os lançamentos da que sai passam
   para a que fica, inclusive os previstos; transferência entre as duas não existiu
   no banco e é excluída. O saldo inicial não é somado: a conta é a mesma, então
   vale um só, e a pessoa confirma qual. */
function planoJuntar(sai, fica) {
  const mudam = [], entre = [];
  for (const t of txs()) {
    const de = t.acct === sai, para = t.to === sai, antes = t.pagoCartao?.conta === sai;
    if (t.kind === 'xfer' && ((de && t.to === fica) || (para && t.acct === fica))) entre.push(t);
    else if (de || para || antes) mudam.push(t);
  }
  const a = byId(sai).openCents || 0, b = byId(fica).openCents || 0, td = todayISO();
  const efeito = [...mudam, ...entre].reduce((s, t) => isDone(t) && t.date <= td && !entre.includes(t) ? s + efeitoConta(t, sai) : s, 0)
    + txs().reduce((s, t) => isDone(t) && t.date <= td && !entre.includes(t) ? s + efeitoConta(t, fica) : s, 0);
  return { mudam, entre, a, b, inicial: b || a, efeito };
}
function aplicarJuntar(sai, fica, inicial) {
  const { mudam, entre } = planoJuntar(sai, fica), A = byId(sai), B = byId(fica), confs = confsDe(sai), ids = l => l.map(x => x.id);
  /* guarda o que mudou, para o Desfazer: importar a cópia em JSON não volta lançamento alterado depois dela */
  const rid = 'junta-' + sai, reg = { id: rid, t: 'junta', sai, fica, at: now(), inicial, openAntes: B.openCents || 0, ordAntes: B.ord ?? 0,
    acct: ids(mudam.filter(t => t.acct === sai)), to: ids(mudam.filter(t => t.to === sai)), pago: ids(mudam.filter(t => t.pagoCartao?.conta === sai)),
    entre: ids(entre), confs: ids(confs), updatedAt: byId(rid)?.updatedAt || 0, deleted: false };
  for (const t of mudam) {
    if (t.acct === sai) t.acct = fica;
    if (t.to === sai) t.to = fica;
    if (t.pagoCartao?.conta === sai) t.pagoCartao = { ...t.pagoCartao, conta: fica };
  }
  for (const t of entre) t.deleted = true;
  B.openCents = inicial;
  B.ord = Math.min(A.ord ?? 0, B.ord ?? 0);   /* se a que sai era a primeira, a que fica passa a ser a sugerida ao lançar */
  A.deleted = true;
  confs.forEach(c => { c.deleted = true; });
  putMany([...mudam, ...entre, B, A, ...confs, reg]);
  return mudam.length;
}
/* junções feitas numa conta, da mais nova para a mais antiga */
const juncoesDe = id => all('junta').filter(j => j.fica === id && byId(j.sai)?.deleted).sort((a, b) => b.at - a.at);
/* volta só o que a junção mudou e ainda está na conta que ficou; o que foi lançado
   ou trocado de conta depois continua como está */
function desfazerJuntar(j) {
  const A = byId(j.sai), B = byId(j.fica), muda = new Set();
  const volta = (l, f) => l.forEach(i => { const t = byId(i); if (t && f(t)) muda.add(t); });
  volta(j.acct, t => t.acct === j.fica && (t.acct = j.sai, true));
  volta(j.to, t => t.to === j.fica && (t.to = j.sai, true));
  volta(j.pago, t => t.pagoCartao?.conta === j.fica && (t.pagoCartao = { ...t.pagoCartao, conta: j.sai }, true));
  volta([...j.entre, ...j.confs], t => t.deleted && !(t.deleted = false));
  if ((B.openCents || 0) === j.inicial) B.openCents = j.openAntes;
  B.ord = j.ordAntes; A.deleted = false; j.deleted = true;
  putMany([...muda, A, B, j]);
}
function juntarContas(sai, voltar) {
  const A = byId(sai), outras = banks().filter(x => x.id !== sai);
  let fica = outras.length === 1 ? outras[0].id : '';
  desenha();
  function desenha() {
    const B = byId(fica), p = B && planoJuntar(sai, fica);
    openSheet({
      title: 'Juntar contas', left: 'Voltar', onLeft: voltar,
      html: `
        <p class="note" style="margin:0 2px 12px;font-size:12.5px"><b>${esc(A.name)}</b> deixa de existir, e tudo o que está nela passa para a conta que você escolher.</p>
        <div class="field"><label>Conta que fica</label>
          <div class="chips" id="jc-para" style="flex-wrap:wrap">${outras.map(x => `<button class="chip sm" data-jc="${x.id}" aria-pressed="${x.id === fica}">${esc(x.name)}</button>`).join('')}</div></div>
        ${p ? `<div class="card" style="padding:4px 13px 11px"><div class="orc" style="border-top:0;margin-top:0">
            <div><span>Lançamentos que mudam de conta</span><span class="num">${p.mudam.length}</span></div>
            ${p.entre.length ? `<div><span>Transferências entre as duas, excluídas</span><span class="num">${p.entre.length}</span></div>` : ''}
            <div><span>Saldo hoje em ${esc(A.name)}</span><span class="num">${bare(saldoAte(sai, todayISO()))}</span></div>
            <div><span>Saldo hoje em ${esc(B.name)}</span><span class="num">${bare(saldoAte(fica, todayISO()))}</span></div>
            <div class="tot"><span>Saldo depois de juntar</span><span class="num" id="jc-saldo"></span></div></div></div>
          <div class="field" style="margin-top:12px"><label>Saldo inicial da conta (R$)</label>
            <input id="jc-ini" type="text" inputmode="decimal" value="${fmtCents(p.inicial)}">
            <p class="note">${p.a && p.b ? `As duas têm saldo inicial: ${esc(A.name)} ${money(p.a)} e ${esc(B.name)} ${money(p.b)}. Como é a mesma conta, vale um só: sugeri o de ${esc(B.name)}.`
              : p.a || p.b ? `Só ${esc(p.b ? B.name : A.name)} tinha saldo inicial, então mantive esse.` : 'Nenhuma das duas tem saldo inicial.'}</p></div>
          <button class="btn" id="jc-ok">Juntar em ${esc(B.name)}</button>
          <p class="note">Vale para todos os celulares deste orçamento. Se errar, dá para desfazer em Editar conta, em ${esc(B.name)}.</p>` : ''}
        <div style="height:8px"></div>`,
      after: () => {
        $('#jc-para').querySelectorAll('[data-jc]').forEach(b => b.onclick = () => { fica = b.dataset.jc; desenha(); });
        if (!p) return;
        const conta = () => { $('#jc-saldo').textContent = money(toCentsBR($('#jc-ini').value) + p.efeito); };
        $('#jc-ini').oninput = conta; conta();
        $('#jc-ok').onclick = () => {
          if (!confirm(`Juntar ${A.name} em ${B.name}? ${p.mudam.length} lançamento${p.mudam.length === 1 ? ' muda' : 's mudam'} de conta.`)) return;
          const n = aplicarJuntar(sai, fica, toCentsBR($('#jc-ini').value));
          render(); openConta(fica); toast(`Contas juntas. ${n} lançamento${n === 1 ? '' : 's'} em ${B.name}.`);
        };
      }
    });
  }
}
