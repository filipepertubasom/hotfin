/* Caderneta v2 — planejamento e controle financeiro do casal.
   Dados no próprio aparelho. O Apps Script é só o correio entre os celulares.

   Modelo: todo lançamento nasce previsto ou realizado.
   - saldo das contas conta SÓ o realizado
   - a projeção soma o previsto mês a mês
   - gasto no cartão não mexe na conta; quem mexe é o pagamento da fatura */

   
'use strict';

/* ========================= util ========================= */
const $ = (s, r = document) => r.querySelector(s);
const uid = () => (crypto.randomUUID ? crypto.randomUUID()
  : 'x' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10));
const now = () => Date.now();
const esc = s => String(s ?? '').replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const money = c => BRL.format((c || 0) / 100);
const bare = c => money(c).replace(/^(-?)R\$\s*/, '$1');
const moneyShort = c => {
  const v = Math.abs(c / 100);
  if (v >= 1000) return (c < 0 ? '-' : '') + 'R$ ' + (v / 1000).toFixed(v >= 10000 ? 0 : 1).replace('.', ',') + 'k';
  return money(c);
};
const MES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

const pad2 = n => String(n).padStart(2, '0');
const todayISO = () => { const d = new Date(); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; };
const ymOf = iso => iso.slice(0, 7);
const dayOf = iso => +iso.slice(8, 10);
const parseISO = iso => new Date(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
const daysInMonth = ym => new Date(+ym.slice(0, 4), +ym.slice(5, 7), 0).getDate();
const shiftYM = (ym, n) => {
  const d = new Date(+ym.slice(0, 4), +ym.slice(5, 7) - 1 + n, 1);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
};
const ymDiff = (a, b) => (+b.slice(0, 4) - +a.slice(0, 4)) * 12 + (+b.slice(5, 7) - +a.slice(5, 7));
const dateIn = (ym, day) => `${ym}-${pad2(Math.min(day, daysInMonth(ym)))}`;
const ymLabel = ym => `${MES[+ym.slice(5, 7) - 1]} ${ym.slice(0, 4)}`;
const ymShort = ym => `${MES[+ym.slice(5, 7) - 1].slice(0, 3)}/${ym.slice(2, 4)}`;
const dateLabel = iso => {
  if (iso === todayISO()) return 'hoje';
  const y = new Date(); y.setDate(y.getDate() - 1);
  if (iso === `${y.getFullYear()}-${pad2(y.getMonth() + 1)}-${pad2(y.getDate())}`) return 'ontem';
  const d = parseISO(iso);
  return `${DIAS[d.getDay()].slice(0, 3)}, ${dayOf(iso)} ${MES[d.getMonth()].slice(0, 3)}`;
};

let toastT;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('on');
  clearTimeout(toastT);
  toastT = setTimeout(() => el.classList.remove('on'), 2400);
}

/* ========================= estado ========================= */
const LS_DB = 'caderneta.db.v2';
const LS_CFG = 'caderneta.cfg.v1';
const HORIZONTE = 12;           /* meses da projeção e teto da recorrência */

let DB = { recs: {} };
let CFG = {
  schema: 0, deviceId: '', deviceName: '', who: 'Filipe', people: ['Filipe', 'Mariana'],
  scriptUrl: '', pass: '', book: '', lastSeq: 0, pushedAt: 0, lastSync: 0, autoSync: true,
  theme: 'auto'
};

function loadLocal() {
  try { DB = JSON.parse(localStorage.getItem(LS_DB)) || { recs: {} }; } catch (e) { DB = { recs: {} }; }
  if (!DB.recs) DB.recs = {};
  try { Object.assign(CFG, JSON.parse(localStorage.getItem(LS_CFG)) || {}); } catch (e) { }
  if (!CFG.deviceId) CFG.deviceId = uid().slice(0, 8);
  if (!CFG.deviceName) CFG.deviceName = 'Celular';
  /* v1 -> v2: arquivo novo no servidor, então recomeça a contagem */
  if (CFG.schema !== 2) { CFG.schema = 2; CFG.lastSeq = 0; CFG.pushedAt = 0; }
  saveCfg();
}
const saveDB = () => localStorage.setItem(LS_DB, JSON.stringify(DB));
const saveCfg = () => localStorage.setItem(LS_CFG, JSON.stringify(CFG));

function put(rec) {
  rec.updatedAt = now();
  if (!rec.id) rec.id = uid();
  DB.recs[rec.id] = rec;
  saveDB(); scheduleSync();
  return rec;
}
function putMany(list) {
  const t = now();
  list.forEach(r => { r.updatedAt = t; if (!r.id) r.id = uid(); DB.recs[r.id] = r; });
  saveDB(); scheduleSync();
  return list;
}
function softDelete(id) {
  const r = DB.recs[id];
  if (!r) return;
  r.deleted = true; r.updatedAt = now();
  saveDB(); scheduleSync();
}
const all = t => Object.values(DB.recs).filter(r => r.t === t && !r.deleted);
const byId = id => DB.recs[id];

const txs = () => all('tx');
const accts = () => all('acct').sort((a, b) => (a.ord ?? 0) - (b.ord ?? 0));
const cards = () => accts().filter(a => a.kind === 'cartao');
const banks = () => accts().filter(a => a.kind !== 'cartao');
const cats = k => all('cat').filter(c => !k || c.kind === k).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
const acctName = id => byId(id)?.name || '—';
const catName = id => byId(id)?.name || 'Sem categoria';
const isCard = id => byId(id)?.kind === 'cartao';

function seed() {
  if (Object.keys(DB.recs).length) return;
  /* id fixo por nome: cada aparelho novo cria os mesmos registros, e a
     sincronização junta em vez de duplicar contas e categorias padrão */
  const slug = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const mk = (t, o) => { const r = { id: `seed-${t}-${o.kind}-${slug(o.name)}`, t, updatedAt: 1, deleted: false, ...o }; DB.recs[r.id] = r; return r; };
  ['Conta corrente', 'Dinheiro'].forEach((n, i) => mk('acct', { name: n, kind: 'conta', ord: i, openCents: 0 }));
  mk('acct', { name: 'Cartão de crédito', kind: 'cartao', ord: 2, closeDay: 28, dueDay: 5, limitCents: 0 });
  ['Moradia', 'Mercado', 'Restaurante', 'Transporte', 'Combustível', 'Contas de casa',
    'Saúde', 'Educação', 'Lazer', 'Assinaturas', 'Vestuário', 'Pets', 'Financiamento',
    'Presentes', 'Outros'].forEach(n => mk('cat', { name: n, kind: 'out', budgetCents: 0 }));
  ['Salário', 'Extra', 'Reembolso', 'Rendimento'].forEach(n => mk('cat', { name: n, kind: 'in' }));
  saveDB();
}

/* ========================= merge ========================= */
function mergeRecs(incoming) {
  let changed = 0;
  for (const r of incoming) {
    if (!r || !r.id) continue;
    const cur = DB.recs[r.id];
    if (!cur || (r.updatedAt || 0) > (cur.updatedAt || 0)) { DB.recs[r.id] = r; changed++; }
  }
  if (changed) saveDB();
  return changed;
}

/* ========================= sincronização ========================= */
let syncing = false, syncTimer = null;

async function sync({ interactive = false } = {}) {
  if (syncing) return;
  if (!CFG.scriptUrl) { if (interactive) toast('Falta o endereço do script em Ajustes.'); return; }
  syncing = true; paintSyncState();
  try {
    const pend = Object.values(DB.recs).filter(r => (r.updatedAt || 0) > (CFG.pushedAt || 0));
    const maxSent = pend.reduce((m, r) => Math.max(m, r.updatedAt || 0), CFG.pushedAt || 0);

    const res = await fetch(CFG.scriptUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ pass: CFG.pass, since: CFG.lastSeq || 0, recs: pend, ...(CFG.book ? { book: CFG.book } : {}) })
    });
    if (!res.ok) throw new Error('o servidor respondeu ' + res.status);
    const j = await res.json();
    if (!j.ok) throw new Error({ 'senha invalida': 'Senha de sincronização errada.', 'senha curta': 'A senha precisa ter pelo menos 6 caracteres.',
      'orcamento nao encontrado': 'Este orçamento não existe mais no servidor.' }[j.error] || j.error || 'erro no servidor');

    const recv = Array.isArray(j.recs) ? j.recs : [];
    const n = mergeRecs(recv);
    const maxRecv = recv.reduce((m, r) => Math.max(m, r.updatedAt || 0), 0);

    CFG.lastSeq = j.seq || CFG.lastSeq;
    CFG.pushedAt = Math.max(maxSent, Math.min(maxRecv, now()));
    CFG.lastSync = now();
    saveCfg();

    if (n) { render(); toast(`Sincronizado — ${n} atualizaç${n > 1 ? 'ões' : 'ão'} recebida${n > 1 ? 's' : ''}.`); }
    else if (interactive) toast('Sincronizado. Tudo em dia.');
  } catch (e) {
    console.error(e);
    if (interactive) toast(String(e.message || e).slice(0, 90));
  } finally {
    syncing = false; paintSyncState();
  }
}
function scheduleSync() {
  if (!CFG.autoSync || !CFG.scriptUrl) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => sync(), 15000);
}
function paintSyncState() { if (state.tab === 'ajustes') renderAjustes(); }

/* ========================= cálculos ========================= */
const isDone = t => t.status !== 'plan';
const toCentsBR = s => { const n = parseFloat(String(s || '').replace(/\s|R\$/g, '').replace(/\./g, '').replace(',', '.')); return isNaN(n) ? 0 : Math.round(n * 100); };
const partsSum = t => (t.parts || []).reduce((s, p) => s + (p.cents || 0), 0);

/* mês do orçamento: compra no cartão pertence ao mês em que a fatura vence,
   igual à planilha; o resto pertence ao mês da data */
function bm(t) {
  if ((t.kind === 'out' || t.kind === 'in') && isCard(t.acct)) {
    const a = byId(t.acct);
    return venceYM(a, txFat(a, t));
  }
  return ymOf(t.date);
}
/* competência que vence no mês ym */
const compFor = (a, ym) => (a.dueDay || 5) > (a.closeDay || 28) ? ym : shiftYM(ym, -1);

function txOfMonth(ym) {
  return txs().filter(t => bm(t) === ym)
    .sort((a, b) => b.date.localeCompare(a.date) || b.updatedAt - a.updatedAt);
}

/* ---------- reserva de outras despesas ---------- */
/* Um valor reservado por mês. Todo lançamento marcado "abate das outras despesas"
   consome a reserva, esteja na conta ou no cartão. A projeção desconta só o que
   ainda resta, para o mesmo gasto não contar duas vezes. */
const RES_ID = 'reserva-outras';
const reserva = () => { const r = byId(RES_ID); return r && !r.deleted ? r : null; };
function reservaInfo(ym) {
  const r = reserva();
  if (!r) return null;
  const m = r.byYM?.[ym];
  const cents = m ? m.cents : (ym >= (r.startYM || '0000-00') ? (r.defaultCents || 0) : 0);
  if (!cents && !m) return null;
  const abatido = m?.abatido || 0;
  let usado = 0;
  for (const t of txs()) if (t.res && t.kind === 'out' && bm(t) === ym) usado += t.cents;
  const gasto = abatido + usado;
  return { cents, abatido, usado, gasto, restante: Math.max(0, cents - gasto), estouro: Math.max(0, gasto - cents) };
}
const reservaRestante = ym => reservaInfo(ym)?.restante || 0;

/* ---------- fluxo + mensais (igual à linha 52 da planilha) ---------- */
/* Saldo planejado acumulado: parte de um valor conhecido no fim de um mês e soma,
   mês a mês, o total orçado (receitas − despesas) menos o que resta da reserva. */
const PLANO_ID = 'plano-base';
const plano = () => { const r = byId(PLANO_ID); return r && !r.deleted ? r : null; };
function fluxoMensais(ym) {
  const p = plano();
  if (!p || !p.anchorYM || ym <= p.anchorYM) return null;
  let s = p.anchorCents || 0;
  for (let m = shiftYM(p.anchorYM, 1); m <= ym; m = shiftYM(m, 1))
    s += totals(txOfMonth(m)).netAll - reservaRestante(m);
  return s;
}
/* totais do mês: gasto no cartão conta como despesa do mês (regime de competência
   do seu bolso), mas não mexe em saldo de conta. */
function totals(list) {
  let i = 0, o = 0, pi = 0, po = 0;
  for (const t of list) {
    if (t.kind === 'in') { if (isDone(t)) i += t.cents; else pi += t.cents; }
    else if (t.kind === 'out') { if (isDone(t)) o += t.cents; else po += t.cents; }
  }
  return { in: i, out: o, planIn: pi, planOut: po, net: i - o, netAll: (i + pi) - (o + po) };
}

/* saldo de uma conta: só o que já aconteceu */
function acctBalance(id) {
  const a = byId(id); if (!a) return 0;
  let b = a.openCents || 0;
  for (const t of txs()) {
    if (!isDone(t)) continue;
    if (t.kind === 'in' && t.acct === id) b += t.cents;
    if (t.kind === 'out' && t.acct === id) b -= t.cents;
    if (t.kind === 'xfer') { if (t.acct === id) b -= t.cents; if (t.to === id) b += t.cents; }
    if (t.kind === 'pay' && t.acct === id) b -= t.cents;   /* pagamento de fatura */
  }
  return b;
}
const saldoContas = () => banks().reduce((s, a) => s + acctBalance(a.id), 0);

/* ---------- cartão ---------- */
/* competência: compra até o dia de fechamento cai na fatura do próprio mês */
function faturaYM(a, iso) {
  return dayOf(iso) <= (a.closeDay || 28) ? ymOf(iso) : shiftYM(ymOf(iso), 1);
}
/* competência de um lançamento no cartão; a importação da planilha fixa a fatura */
const txFat = (a, t) => t.fatYM || faturaYM(a, t.date);
/* em que mês a fatura de competência C é paga */
function venceYM(a, ym) {
  return (a.dueDay || 5) > (a.closeDay || 28) ? ym : shiftYM(ym, 1);
}
const venceISO = (a, ym) => dateIn(venceYM(a, ym), a.dueDay || 5);
const fmtD = iso => `${pad2(dayOf(iso))}/${iso.slice(5, 7)}/${iso.slice(2, 4)}`;
/* texto da fatura em que uma compra cai: "cai na fatura que vence em 08/01/27" */
const faturaTexto = (a, iso, fat) => `cai na fatura que vence em ${fmtD(venceISO(a, fat || faturaYM(a, iso)))}`;
const isoAdd = (iso, n) => { const d = parseISO(iso); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; };
const diasEntre = (a, b) => Math.round((parseISO(b) - parseISO(a)) / 86400000);

/* quanto foi lançado na fatura; onlyDone ignora o que ainda é previsão */
function faturaTotal(a, ym, onlyDone) {
  let s = 0;
  for (const t of txs()) {
    if (t.acct !== a.id) continue;
    if (t.kind !== 'out' && t.kind !== 'in') continue;
    if (onlyDone && !isDone(t)) continue;
    if (txFat(a, t) !== ym) continue;
    s += t.kind === 'out' ? t.cents : -t.cents;
  }
  return s;
}
function faturaPaga(a, ym) {
  let s = 0;
  for (const t of txs()) if (t.kind === 'pay' && t.to === a.id && t.faturaYM === ym && isDone(t)) s += t.cents;
  return s;
}
const faturaAberta = (a, ym) => faturaTotal(a, ym, false) - faturaPaga(a, ym);

/* ---------- projeção ---------- */
/* Para cada mês: entra o previsto, sai o previsto, e vencem as faturas do cartão.
   O mês corrente parte do saldo real de hoje. */
function projetar(meses = HORIZONTE) {
  const base = ymOf(todayISO());
  let saldo = saldoContas();
  const out = [];
  for (let k = 0; k < meses; k++) {
    const ym = shiftYM(base, k);
    let ent = 0, sai = 0, fat = 0;
    const res = reservaRestante(ym);

    for (const t of txs()) {
      if (isDone(t)) continue;
      if (ymOf(t.date) !== ym) continue;
      if (t.kind === 'in') ent += t.cents;
      else if (t.kind === 'out') { if (!isCard(t.acct)) sai += t.cents; }
      else if (t.kind === 'xfer' || t.kind === 'pay') { /* não altera o total das contas */ }
    }
    for (const a of cards()) {
      const aberto = faturaAberta(a, compFor(a, ym));
      if (aberto > 0) fat += aberto;
    }

    const ini = saldo;
    saldo = ini + ent - sai - fat - res;
    out.push({ ym, ini, ent, sai, fat, res, fim: saldo });
  }
  return out;
}

/* ========================= tema ========================= */
const mq = window.matchMedia('(prefers-color-scheme: dark)');
function applyTheme() {
  const dark = CFG.theme === 'dark' || (CFG.theme === 'auto' && mq.matches);
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
  const tc = $('#tc'); if (tc) tc.setAttribute('content', dark ? '#171C1A' : '#F5F6F4');
  /* com tema escolhido, o celular não pode escurecer a página por conta própria */
  const cs = $('#cs'); if (cs) cs.setAttribute('content', CFG.theme === 'auto' ? 'light dark' : dark ? 'only dark' : 'only light');
}
mq.addEventListener?.('change', () => { if (CFG.theme === 'auto') applyTheme(); });

/* ========================= navegação ========================= */
const state = { tab: 'mes', ym: todayISO().slice(0, 7), selDay: 0, who: 'todos', q: '', filtro: 'todos' };
const TITLES = { mes: 'Mês', extrato: 'Extrato', projecao: 'Projeção', contas: 'Contas', ajustes: 'Ajustes' };

function go(tab) {
  state.tab = tab;
  document.querySelectorAll('nav.tabs button[data-tab]').forEach(b =>
    b.setAttribute('aria-current', b.dataset.tab === tab ? 'page' : 'false'));
  document.querySelectorAll('.view').forEach(v => v.classList.remove('on'));
  $('#v-' + tab).classList.add('on');
  $('#vtitle').textContent = TITLES[tab];
  $('#monthbar').classList.toggle('hide', tab === 'ajustes' || tab === 'projecao');
  window.scrollTo({ top: 0 });
  render();
}
function render() {
  ({ mes: renderMes, extrato: renderExtrato, projecao: renderProjecao,
     contas: renderContas, ajustes: renderAjustes }[state.tab])();
  $('#mlabel').textContent = ymLabel(state.ym).replace(/^./, c => c.toUpperCase());
}

/* ========================= linha de lançamento ========================= */
const CHECK = '<svg viewBox="0 0 24 24"><path d="M20 6L9 17l-5-5"/></svg>';
const SETA = '<svg viewBox="0 0 24 24"><path d="M4 12h16M14 6l6 6-6 6"/></svg>';

/* etiqueta de data: vencido, hoje, ou o dia previsto; sem data, "a definir" */
function dtTag(x) {
  if (!x.date) return '<span class="dt">a definir</span>';
  const td = todayISO();
  if (!isDone(x) && x.date < td) {
    const n = diasEntre(x.date, td);
    return `<span class="dt late">vencido ${n === 1 ? 'ontem' : `há ${n} dias`}</span>`;
  }
  if (x.date === td) return '<span class="dt soon">hoje</span>';
  return `<span class="dt">${pad2(dayOf(x.date))}/${x.date.slice(5, 7)}</span>`;
}
const rowTxD = x => rowTx(x, true);

function rowTx(x, comData) {
  const done = isDone(x);
  const sign = x.kind === 'in' ? 'i' : x.kind === 'out' ? 'o' : 'x';
  const label = x.kind === 'pay'
    ? `Fatura ${acctName(x.to)} · ${ymShort(x.faturaYM || ymOf(x.date))}`
    : x.kind === 'xfer' ? `${acctName(x.acct)} → ${acctName(x.to)}` : catName(x.cat);
  const ajust = x.planCents && x.planCents !== x.cents ? `previsto ${bare(x.planCents)}` : '';
  const sub = [x.note, (x.kind === 'xfer' || x.kind === 'pay') ? '' : acctName(x.acct), x.who, ajust]
    .filter(Boolean).join(' · ');
  const pills = (x.parcOf ? `<span class="pill">${x.parcN}/${x.parcOf}</span>` : x.serie ? '<span class="pill">série</span>' : '')
    + (x.useParts && x.parts?.length ? `<span class="pill">${x.parts.length} itens</span>` : '')
    + (x.res ? '<span class="pill">reserva</span>' : '');
  const pre = x.kind === 'in' ? '+' : (x.kind === 'out' || x.kind === 'pay') ? '−' : '';
  return `<div class="row${done ? '' : ' plan'}">
    <button class="mark ${done ? 'done ' + sign : ''}" data-toggle="${x.id}"
      aria-label="${done ? 'Marcar como previsto' : 'Marcar como feito'}">${x.kind === 'in' ? CHECK : x.kind === 'out' || x.kind === 'pay' ? CHECK : SETA}</button>
    <button class="mid" data-open="${x.id}" style="text-align:left;background:none">
      <span class="t1" style="display:block">${comData === true ? dtTag(x) : ''}${esc(label)}${pills}</span>
      <span class="t2" style="display:block">${esc(sub)}</span>
    </button>
    <button class="amt ${sign}" data-open="${x.id}">${pre}${bare(x.cents)}</button>
  </div>`;
}
function wireRows(root) {
  root.querySelectorAll('[data-toggle]').forEach(b => b.onclick = e => {
    e.stopPropagation();
    const t = byId(b.dataset.toggle); if (!t) return;
    if (!isDone(t) && t.kind !== 'pay') return openBaixa(t);
    t.status = isDone(t) ? 'plan' : 'done';
    put(t); render();
    toast(isDone(t) ? 'Marcado como feito.' : 'Voltou para previsto.');
  });
  root.querySelectorAll('[data-open]').forEach(b => b.onclick = () => openEntry(byId(b.dataset.open)));
}

/* Baixar: confirma o valor que de fato saiu ou entrou. Se for diferente do
   previsto, o orçado do mês passa a usar o valor real e o previsto fica guardado. */
function openBaixa(t) {
  const prev = t.cents;
  const verbo = t.kind === 'in' ? 'recebido' : 'pago';
  openSheet({
    title: 'Baixar', right: 'Confirmar', onRight: salvar,
    html: `
      <p class="note" style="margin:0 2px 12px;font-size:12.5px"><b>${esc(t.note || catName(t.cat))}</b> · previsto ${money(t.planCents || prev)}${t.useParts && t.parts?.length ? ` (soma de ${t.parts.length} itens)` : ''}</p>
      <div class="field"><label>Valor ${verbo}</label>
        <input id="b-val" type="text" inputmode="decimal" value="${fmtCents(prev)}"></div>
      <div class="field"><label>Data</label><input type="date" id="b-date" value="${t.date}"></div>
      <button class="btn" id="b-ok">Confirmar ${verbo}</button>
      <div style="height:8px"></div>`,
    after: () => {
      $('#b-ok').onclick = salvar;
      setTimeout(() => { const i = $('#b-val'); i.focus(); i.select(); }, 120);
    }
  });
  function salvar() {
    const c = toCentsBR($('#b-val').value);
    if (!c) return toast('Informe o valor.');
    if (c !== prev) {
      if (!t.planCents) t.planCents = prev;
      t.cents = c;
      /* o valor digitado vira a verdade: o detalhe fica guardado, mas não manda mais */
      if (t.useParts) { t.useParts = false; }
      t.mainCents = c;
    }
    t.date = $('#b-date').value || t.date;
    t.status = 'done';
    put(t); closeSheet(); render();
    toast(c !== prev ? `Baixado com ${money(c)}. Orçado ajustado.` : `Marcado como ${verbo}.`);
  }
}

/* ========================= avisos do dia ========================= */
/* O que passou da data e segue como previsto (pode ter sido esquecido) e o que
   vence ou entra nos próximos 7 dias. Compras no cartão entram pela fatura. */
function avisos() {
  const td = todayISO(), ate = isoAdd(td, 7), desde = isoAdd(td, -90);
  const it = [];
  for (const t of txs()) {
    if (isDone(t) || t.kind === 'pay') continue;
    if (isCard(t.acct) && (t.kind === 'out' || t.kind === 'in')) continue;
    if (t.date >= desde && t.date <= ate)
      it.push({ id: t.id, date: t.date, kind: t.kind, label: t.note || catName(t.cat), cents: t.cents });
  }
  for (const a of cards()) for (let k = -3; k <= 1; k++) {
    const comp = compFor(a, shiftYM(ymOf(td), k));
    const v = venceISO(a, comp), ab = faturaAberta(a, comp);
    if (ab > 0 && v >= desde && v <= ate && !it.some(x => x.card === a.id && x.comp === comp))
      it.push({ card: a.id, comp, date: v, kind: 'out', label: 'Fatura ' + a.name, cents: ab });
  }
  it.sort((a, b) => a.date.localeCompare(b.date));
  return { td, atrasados: it.filter(x => x.date < td), proximos: it.filter(x => x.date >= td) };
}
function avisosHTML() {
  const { td, atrasados, proximos } = avisos();
  const soma = (l, k) => l.filter(x => x.kind === k).reduce((s, x) => s + x.cents, 0);
  const pagar = proximos.filter(x => x.kind === 'out'), receber = proximos.filter(x => x.kind === 'in');
  const li = x => {
    const quando = x.date < td ? `<span class="late">${diasEntre(x.date, td) === 1 ? 'ontem' : `há ${diasEntre(x.date, td)} dias`}</span>`
      : x.date === td ? 'hoje' : fmtD(x.date).slice(0, 5);
    return `<li><button ${x.id ? `data-av="${x.id}"` : `data-avc="${x.card}" data-comp="${x.comp}"`}>
      <span>${quando} · ${esc(x.label)}</span><span class="v">${x.kind === 'in' ? '+' : '−'}${bare(x.cents)}</span></button></li>`;
  };
  const partes = [];
  if (atrasados.length) partes.push(`<b>${atrasados.length}</b> ${atrasados.length === 1 ? 'item passou' : 'itens passaram'} da data sem baixa`);
  if (pagar.length) partes.push(`<b>${pagar.length}</b> a pagar nos próximos 7 dias (${money(soma(pagar, 'out'))})`);
  if (receber.length) partes.push(`<b>${receber.length}</b> a receber (${money(soma(receber, 'in'))})`);
  const frase = !partes.length ? 'Nada vence nos próximos 7 dias e não há nada atrasado.'
    : (partes.length > 1 ? partes.slice(0, -1).join('; ') + ' e ' + partes[partes.length - 1] : partes[0]) + '.';
  return `<div class="alerta${atrasados.length ? ' warn' : ''}" id="avisos">
    <div class="ah">Hoje, ${fmtD(td).slice(0, 5)}</div>
    <div>${frase}${atrasados.length ? ' Confira: se já pagou ou recebeu, toque para baixar; se esqueceu de lançar, lance agora.' : ''}</div>
    ${atrasados.length || proximos.length ? `<ul>${[...atrasados, ...proximos].slice(0, 7).map(li).join('')}</ul>` : ''}
  </div>`;
}
function wireAvisos(root) {
  root.querySelectorAll('[data-av]').forEach(b => b.onclick = () => openBaixa(byId(b.dataset.av)));
  root.querySelectorAll('[data-avc]').forEach(b => b.onclick = () => openPay(byId(b.dataset.avc), b.dataset.comp));
}

/* ========================= view: mês ========================= */
function renderMes() {
  const list = txOfMonth(state.ym);
  const t = totals(list);
  const dim = daysInMonth(state.ym);
  const td = todayISO();
  const isCur = ymOf(td) === state.ym;

  const perDay = Array.from({ length: dim + 1 }, () => ({ i: 0, o: 0 }));
  for (const x of list) {
    if (x.kind !== 'in' && x.kind !== 'out') continue;
    const d = dayOf(x.date);
    if (x.kind === 'in') perDay[d].i += x.cents; else perDay[d].o += x.cents;
  }
  const peak = Math.max(1, ...perDay.map(d => Math.max(d.i, d.o)));
  const H = 18;
  let fita = '';
  for (let d = 1; d <= dim; d++) {
    const p = perDay[d];
    const hi = p.i ? Math.max(2, Math.round(p.i / peak * H)) : 0;
    const ho = p.o ? Math.max(2, Math.round(p.o / peak * H)) : 0;
    fita += `<button class="day${isCur && d === dayOf(td) ? ' today' : ''}${state.selDay === d ? ' sel' : ''}" data-day="${d}" aria-label="Dia ${d}">
      <span class="col">
        <span style="height:${H}px;display:flex;align-items:flex-end;width:100%"><span class="bar i" style="height:${hi}px;width:100%"></span></span>
        <span class="base"></span>
        <span style="height:${H}px;display:flex;align-items:flex-start;width:100%"><span class="bar o" style="height:${ho}px;width:100%"></span></span>
      </span><span class="n">${d}</span></button>`;
  }

  const byCat = {};
  for (const x of list) if (x.kind === 'out') byCat[x.cat] = (byCat[x.cat] || 0) + x.cents;
  const catRows = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
  const totOut = t.out + t.planOut;

  const catHTML = catRows.length ? catRows.map(([cid, v]) => {
    const c = byId(cid);
    const bud = c?.budgetCents || 0;
    const pct = bud ? Math.min(100, Math.round(v / bud * 100)) : Math.round(v / Math.max(1, totOut) * 100);
    const over = bud && v > bud;
    return `<div class="catline">
      <div class="h"><span class="nm">${esc(catName(cid))}</span><span class="vv">${money(v)}</span></div>
      <div class="track"><i style="width:${pct}%" class="${over ? 'over' : ''}"></i></div>
      <div class="sub">${bud ? (over ? `${money(v - bud)} acima do limite` : `${pct}% do limite de ${money(bud)}`)
      : `${pct}% dos gastos do mês`}</div></div>`;
  }).join('') : `<div class="empty"><div class="e1">Mês em branco</div><div class="e2">Toque no + para cadastrar o que já está planejado.</div></div>`;

  /* compras no cartão aparecem no bloco Cartões, não na lista de pendentes */
  const pend = list.filter(x => !isDone(x) && !(isCard(x.acct) && (x.kind === 'out' || x.kind === 'in')))
    .sort((a, b) => a.date.localeCompare(b.date));
  /* o que já foi baixado no mês, do mais recente para o mais antigo */
  const feitos = list.filter(isDone).sort((a, b) => b.date.localeCompare(a.date) || b.updatedAt - a.updatedAt);

  const res = reservaInfo(state.ym);
  const orcIn = t.in + t.planIn, orcOut = t.out + t.planOut;
  const restante = res?.restante || 0;
  const sobra = orcIn - orcOut - restante;
  const fm = fluxoMensais(state.ym);

  const pctBar = (v, tot) => tot ? Math.min(100, Math.round(v / tot * 100)) : 0;
  const resHTML = res ? `
    <div class="sect">
      <div class="sect-h"><h2>Outras despesas</h2><button class="link" id="res-edit">reserva ${bare(res.cents)}</button></div>
      <div class="rows"><div class="catline">
        <div class="h"><span class="nm">${res.estouro ? 'Estourou' : 'Ainda reservado'}</span>
          <span class="vv">${money(res.estouro ? -res.estouro : res.restante)}</span></div>
        <div class="track"><i style="width:${pctBar(res.gasto, res.cents)}%" class="${res.estouro ? 'over' : ''}"></i></div>
        <div class="sub">gasto ${money(res.gasto)} de ${money(res.cents)}${res.abatido ? ` · ${money(res.abatido)} abatidos na planilha` : ''}${res.usado ? ` · ${money(res.usado)} em lançamentos` : ''}</div>
      </div></div>
      <p class="note">Toda despesa nova abate da reserva do mês em que cai (no cartão, o mês em que a fatura vence), a não ser que você marque "Não" no lançamento ou na categoria. A projeção desconta só o que ainda resta.</p>
    </div>` : '';

  const cardHTML = cards().map(a => {
    const comp = compFor(a, state.ym);
    const orc = faturaTotal(a, comp, false);
    const real = faturaTotal(a, comp, true);
    const pago = faturaPaga(a, comp);
    if (!orc && !pago) return '';
    const aberto = orc - pago;
    const venc = venceISO(a, comp);
    const st = pago >= orc && orc > 0 ? 'paga' : (venc < todayISO() && aberto > 0 ? `<b style="color:var(--out)">vencida em ${fmtD(venc).slice(0, 5)}</b>` : `vence ${fmtD(venc).slice(0, 5)}`) + (pago && pago < orc ? ` · pago ${bare(pago)}` : '');
    return `<div class="row">
      <button class="mid" data-cardym="${a.id}" style="text-align:left;background:none">
        <span class="t1" style="display:block">${esc(a.name)}</span>
        <span class="t2" style="display:block">orçado ${bare(orc)} · realizado ${bare(real)} · ${st}</span></button>
      <span class="amt ${aberto > 0 ? 'o' : ''}">${bare(aberto > 0 ? aberto : orc)}</span>
      ${aberto > 0 ? `<button class="chip sm" data-pay="${a.id}" style="margin-left:6px">Pagar</button>` : ''}
    </div>`;
  }).join('');

  const obra = all('cat').find(c => c.proj);
  let obraHTML = '';
  if (obra) {
    const gasto = obraGasto(obra);
    const orc = obra.proj.orcCents || 0;
    obraHTML = `<div class="sect">
      <div class="sect-h"><h2>${esc(obra.name)}</h2><button class="link" id="obra-open">detalhar</button></div>
      <div class="rows"><div class="catline">
        <div class="h"><span class="nm">${gasto > orc ? 'Acima do orçado' : 'Falta gastar'}</span><span class="vv">${money(orc - gasto)}</span></div>
        <div class="track"><i style="width:${pctBar(gasto, orc)}%" class="${gasto > orc ? 'over' : ''}"></i></div>
        <div class="sub">gasto ${money(gasto)} de ${money(orc)} orçados · ${pctBar(gasto, orc)}%</div>
      </div></div></div>`;
  }

  $('#v-mes').innerHTML = `
    ${avisosHTML()}
    <div class="card hero">
      <div class="lbl">Realizado em ${ymLabel(state.ym)}</div>
      <div class="big num ${t.net < 0 ? 'neg' : 'pos'}">${money(t.net)}</div>
      <div class="split">
        <div class="in-b"><div class="k">Entrou</div><div class="v">${bare(t.in)}</div></div>
        <div class="out-b"><div class="k">Saiu</div><div class="v">${bare(t.out)}</div></div>
        <div class="ac-b"><div class="k">Sobra prevista</div><div class="v">${bare(sobra)}</div></div>
      </div>
      <div class="orc">
        <div><span>Receitas</span><span class="num">${bare(t.in)} <em>de ${bare(orcIn)}</em></span></div>
        <div><span>Despesas</span><span class="num">${bare(t.out)} <em>de ${bare(orcOut)}</em></span></div>
        ${res ? `<div><span>Reserva outras despesas</span><span class="num">${bare(restante)} <em>restante</em></span></div>` : ''}
        <div class="tot"><span>Sobra para guardar ou investir</span><span class="num ${sobra < 0 ? 'neg' : 'pos'}">${money(sobra)}</span></div>
        ${fm !== null ? `<div class="tot"><span>Fluxo + mensais (acumulado)</span><span class="num ${fm < 0 ? 'neg' : 'pos'}">${money(fm)}</span></div>` : ''}
      </div>
      <div class="fita-wrap">
        <div class="fita" id="fita">${fita}</div>
        <div class="note">${state.selDay
      ? `Dia ${state.selDay}: ${money(perDay[state.selDay].o)} em gastos · <button id="clear-day" style="color:var(--accent);font-weight:600">ver o mês</button>`
      : 'Cada coluna é um dia. Toque para filtrar.'}</div>
      </div>
    </div>

    ${pend.length ? `<div class="sect">
      <div class="sect-h"><h2>A acontecer</h2><button class="link" data-ver="plan">${pend.length > 8 ? 'ver todos os ' + pend.length : pend.length}</button></div>
      <div class="rows" id="pend">${pend.slice(0, 8).map(rowTxD).join('')}</div>
      <p class="note">Toque no círculo à esquerda para baixar. Se o valor for diferente, o orçado se ajusta.</p>
    </div>` : ''}

    ${feitos.length ? `<div class="sect">
      <div class="sect-h"><h2>Já aconteceu</h2><button class="link" data-ver="done">${feitos.length > 8 ? 'ver todos os ' + feitos.length : feitos.length}</button></div>
      <div class="rows">${feitos.slice(0, 8).map(rowTxD).join('')}</div>
    </div>` : ''}

    ${cardHTML ? `<div class="sect">
      <div class="sect-h"><h2>Cartões</h2><span class="link">faturas que vencem no mês</span></div>
      <div class="rows">${cardHTML}</div>
    </div>` : ''}

    ${resHTML}
    ${obraHTML}

    <div class="sect">
      <div class="sect-h"><h2>Para onde foi</h2><span class="link">${catRows.length} categoria${catRows.length === 1 ? '' : 's'}</span></div>
      <div class="rows">${catHTML}</div>
    </div>`;

  const f = $('#fita');
  f?.querySelectorAll('.day').forEach(b => b.onclick = () => {
    const d = +b.dataset.day;
    state.selDay = state.selDay === d ? 0 : d;
    if (state.selDay) { go('extrato'); } else renderMes();
  });
  if (isCur && f) { const el = f.querySelector('.today'); if (el) f.scrollLeft = Math.max(0, el.offsetLeft - f.clientWidth / 2); }
  $('#clear-day')?.addEventListener('click', () => { state.selDay = 0; renderMes(); });
  $('#v-mes').querySelectorAll('[data-pay]').forEach(b =>
    b.onclick = e => { e.stopPropagation(); const a = byId(b.dataset.pay); openPay(a, compFor(a, state.ym)); });
  $('#v-mes').querySelectorAll('[data-cardym]').forEach(b => b.onclick = () => {
    state.q = acctName(b.dataset.cardym); state.filtro = 'todos'; go('extrato');
  });
  $('#res-edit')?.addEventListener('click', () => editReservaMes(state.ym));
  $('#v-mes').querySelectorAll('[data-ver]').forEach(b => b.onclick = () => { state.filtro = b.dataset.ver; state.selDay = 0; go('extrato'); });
  wireAvisos($('#v-mes'));
  $('#obra-open')?.addEventListener('click', () => openObra(obra));
  wireRows($('#v-mes'));
}

function editReservaMes(ym) {
  const r = reserva(); if (!r) return;
  const info = reservaInfo(ym);
  askText(`Reserva de ${ymLabel(ym)}`, fmtCents(info?.cents || r.defaultCents || 0),
    `Valor reservado para outras despesas neste mês. Padrão: ${money(r.defaultCents || 0)}.`, v => {
      const c = toCentsBR(v);
      r.byYM = { ...(r.byYM || {}), [ym]: { cents: c, abatido: r.byYM?.[ym]?.abatido || 0 } };
      put(r); render(); toast('Reserva do mês salva.');
    });
}

/* O "já pago" da guia obra inclui as parcelas comprometidas e o que veio da planilha.
   Por isso só somam os lançamentos de Obra criados depois, aqui na Caderneta. */
const obraNovo = x => !String(x.id).startsWith('imp-');
const obraGasto = c => (c.proj?.baseCents || 0) +
  txs().filter(x => x.cat === c.id && x.kind === 'out' && isDone(x) && obraNovo(x)).reduce((s, x) => s + x.cents, 0);

function openObra(c) {
  const p = c.proj || {};
  const novos = txs().filter(x => x.cat === c.id && x.kind === 'out' && obraNovo(x)).sort((a, b) => b.date.localeCompare(a.date));
  openSheet({
    title: c.name, left: 'Fechar',
    html: `
      <div class="sect-h"><h2>Orçamento</h2><span class="link">${money(p.orcCents || 0)}</span></div>
      <div class="rows">${(p.items || []).map(i => `<div class="catline">
        <div class="h"><span class="nm">${esc(i.name)}</span><span class="vv">${money(i.pagoCents)} <span style="color:var(--muted)">de ${money(i.orcCents)}</span></span></div>
        <div class="track"><i style="width:${i.orcCents ? Math.min(100, Math.round(i.pagoCents / i.orcCents * 100)) : 0}%" class="${i.pagoCents > i.orcCents ? 'over' : ''}"></i></div></div>`).join('')}</div>
      <p class="note">${esc(p.note || '')}: ${money(p.baseCents || 0)}.</p>
      <div class="sect-h" style="margin-top:14px"><h2>Lançamentos na Caderneta</h2><span class="link">${novos.length}</span></div>
      <div class="rows">${novos.length ? novos.map(rowTx).join('') : '<div class="empty"><div class="e2">Lance gastos da obra na categoria Obra.</div></div>'}</div>
      <div style="height:10px"></div>`,
    after: () => wireRows($('#sh-body'))
  });
}

/* ========================= view: extrato ========================= */
function renderExtrato() {
  let list = txOfMonth(state.ym);
  if (state.selDay) list = list.filter(x => dayOf(x.date) === state.selDay);
  if (state.filtro === 'plan') list = list.filter(x => !isDone(x));
  if (state.filtro === 'done') list = list.filter(isDone);
  if (state.who !== 'todos') list = list.filter(x => x.who === state.who);
  if (state.q) {
    const q = state.q.toLowerCase();
    list = list.filter(x => (x.note || '').toLowerCase().includes(q)
      || catName(x.cat).toLowerCase().includes(q) || acctName(x.acct).toLowerCase().includes(q));
  }

  const groups = {};
  for (const x of list) (groups[x.date] ||= []).push(x);

  const fchips = [['todos', 'Tudo'], ['plan', 'Previsto'], ['done', 'Realizado']]
    .map(([k, l]) => `<button class="chip" data-f="${k}" aria-pressed="${state.filtro === k}">${l}</button>`).join('');
  const pchips = ['todos', ...CFG.people]
    .map(p => `<button class="chip" data-who="${esc(p)}" aria-pressed="${state.who === p}">${p === 'todos' ? 'Todos' : esc(p)}</button>`).join('');

  const body = Object.keys(groups).length ? Object.entries(groups).map(([d, arr]) => {
    const tt = totals(arr);
    return `<div class="daysep"><span>${dateLabel(d)}</span><span class="s">${tt.netAll >= 0 ? '+' : '−'}${bare(Math.abs(tt.netAll))}</span></div>
      <div class="rows">${arr.map(rowTx).join('')}</div>`;
  }).join('') : `<div class="empty"><div class="e1">Nada por aqui</div><div class="e2">Nenhum lançamento com esses filtros.</div></div>`;

  const t = totals(list);
  $('#v-extrato').innerHTML = `
    <div class="field" style="margin-top:5px">
      <input id="q" type="search" placeholder="Buscar categoria, conta ou observação" value="${esc(state.q)}">
    </div>
    <div class="chips">${fchips}${state.selDay ? `<button class="chip" data-clearday aria-pressed="true">Dia ${state.selDay} ✕</button>` : ''}</div>
    <div class="chips">${pchips}</div>
    <div class="card" style="display:flex;justify-content:space-between;align-items:center;padding:10px 13px">
      <span style="font-size:12px;color:var(--muted)">${list.length} lançamento${list.length === 1 ? '' : 's'}</span>
      <span class="num" style="font-size:14px;font-weight:600">${money(t.netAll)}</span>
    </div>
    ${body}`;

  const q = $('#q');
  q.oninput = () => { state.q = q.value; const p = q.selectionStart; renderExtrato(); const n = $('#q'); n.focus(); n.setSelectionRange(p, p); };
  $('#v-extrato').querySelectorAll('[data-f]').forEach(b => b.onclick = () => { state.filtro = b.dataset.f; renderExtrato(); });
  $('#v-extrato').querySelectorAll('[data-who]').forEach(b => b.onclick = () => { state.who = b.dataset.who; renderExtrato(); });
  $('#v-extrato').querySelector('[data-clearday]')?.addEventListener('click', () => { state.selDay = 0; renderExtrato(); });
  wireRows($('#v-extrato'));
}

/* ========================= view: projeção ========================= */
function renderProjecao() {
  const p = projetar(HORIZONTE);
  p.forEach(x => { x.fm = fluxoMensais(x.ym); });
  const menor = p.reduce((m, x) => x.fim < m.fim ? x : m, p[0]);
  const maxAbs = Math.max(1, ...p.map(x => Math.abs(x.fim)));
  const spark = p.map(x => {
    const h = Math.max(2, Math.round(Math.abs(x.fim) / maxAbs * 32));
    return `<i class="${x.fim < 0 ? 'neg' : ''}" style="height:${h}px" title="${ymShort(x.ym)}"></i>`;
  }).join('');

  const rows = p.map((x, k) => `
    <button class="pm${k === 0 ? ' now' : ''}" data-ym="${x.ym}">
      <span class="mn">${ymShort(x.ym)}</span>
      <span class="flow">
        <span class="l1">+${bare(x.ent)} · −${bare(x.sai)}${x.fat ? ` · fatura ${bare(x.fat)}` : ''}${x.res ? ` · reserva ${bare(x.res)}` : ''}</span>
        ${x.fm !== null ? `<span class="l1" style="display:block">fluxo + mensais ${bare(x.fm)}</span>` : ''}
      </span>
      <span class="sal ${x.fim < 0 ? 'neg' : ''}">${bare(x.fim)}</span>
    </button>`).join('');

  $('#v-projecao').innerHTML = `
    <div class="card hero">
      <div class="lbl">Saldo hoje nas contas</div>
      <div class="big num ${saldoContas() < 0 ? 'neg' : ''}">${money(saldoContas())}</div>
      <div class="spark">${spark}</div>
      <div class="split">
        <div class="${menor.fim < 0 ? 'out-b' : 'ac-b'}"><div class="k">Pior mês</div>
          <div class="v">${ymShort(menor.ym)} · ${bare(menor.fim)}</div></div>
        <div class="ac-b"><div class="k">Em ${HORIZONTE} meses</div><div class="v">${bare(p[p.length - 1].fim)}</div></div>
      </div>
    </div>
    <div class="sect">
      <div class="sect-h"><h2>Saldo esperado</h2><span class="link">fim de cada mês</span></div>
      <div class="rows proj">${rows}</div>
      <p class="note">O número à direita parte do saldo real de hoje nas contas e aplica o que ainda está previsto. O "fluxo + mensais" é o da planilha: acumula o total orçado de cada mês menos a reserva que resta, a partir do ponto de partida em Ajustes.</p>
    </div>`;

  $('#v-projecao').querySelectorAll('[data-ym]').forEach(b => b.onclick = () => {
    state.ym = b.dataset.ym; state.selDay = 0; state.filtro = 'todos'; go('extrato');
  });
}

/* ========================= view: contas ========================= */
function renderContas() {
  const rows = accts().map(a => {
    if (a.kind === 'cartao') {
      const comp = compFor(a, state.ym);
      const tot = faturaTotal(a, comp, false);
      const pago = faturaPaga(a, comp);
      const aberto = tot - pago;
      const prev = tot - faturaTotal(a, comp, true);
      const pct = a.limitCents ? Math.min(100, Math.round(tot / a.limitCents * 100)) : 0;
      const sub = [
        `orçado ${bare(tot)}`,
        `vence ${dayOf(venceISO(a, comp))}/${venceYM(a, comp).slice(5, 7)}`,
        pago ? `pago ${bare(pago)}` : null,
        prev ? `${bare(prev)} previsto` : null,
        a.limitCents ? `${pct}% do limite` : null
      ].filter(Boolean).join(' · ');
      return `<div class="row">
        <button class="mid" data-acct="${a.id}" style="text-align:left;background:none">
          <span class="t1" style="display:block">${esc(a.name)}</span>
          <span class="t2" style="display:block">${sub}</span></button>
        <button class="amt ${aberto > 0 ? 'o' : ''}" data-acct="${a.id}">${bare(aberto)}</button>
        ${aberto > 0 ? `<button class="chip sm" data-pay="${a.id}" style="margin-left:6px">Pagar</button>` : ''}
      </div>`;
    }
    const b = acctBalance(a.id);
    return `<button class="row" data-acct="${a.id}">
      <span class="mid"><span class="t1">${esc(a.name)}</span><span class="t2">saldo realizado</span></span>
      <span class="amt ${b < 0 ? 'o' : ''}">${bare(b)}</span></button>`;
  }).join('');

  const faturas = cards().reduce((s, a) => s + Math.max(0, faturaAberta(a, compFor(a, state.ym))), 0);
  const saldo = saldoContas();

  $('#v-contas').innerHTML = `
    <div class="card hero">
      <div class="lbl">Saldo somado das contas</div>
      <div class="big num ${saldo < 0 ? 'neg' : ''}">${money(saldo)}</div>
      <div class="split">
        <div class="out-b"><div class="k">Faturas ${ymShort(state.ym)}</div><div class="v">${bare(faturas)}</div></div>
        <div class="ac-b"><div class="k">Depois de pagar</div><div class="v">${bare(saldo - faturas)}</div></div>
      </div>
    </div>
    <div class="sect">
      <div class="sect-h"><h2>Contas e cartões</h2></div>
      <div class="rows">${rows || '<div class="empty"><div class="e2">Nenhuma conta cadastrada.</div></div>'}</div>
    </div>
    <div class="sect"><button class="btn ghost" id="add-acct">Adicionar conta ou cartão</button></div>`;

  $('#v-contas').querySelectorAll('[data-acct]').forEach(b =>
    b.onclick = () => openAcct(byId(b.dataset.acct)));
  $('#v-contas').querySelectorAll('[data-pay]').forEach(b =>
    b.onclick = e => { e.stopPropagation(); const a = byId(b.dataset.pay); openPay(a, compFor(a, state.ym)); });
  $('#add-acct').onclick = () => openAcct(null);
}

/* ========================= view: ajustes ========================= */
function renderAjustes() {
  const ok = !!(CFG.scriptUrl && CFG.pass);
  const last = CFG.lastSync
    ? new Date(CFG.lastSync).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
    : 'nunca';
  const TL = { auto: 'automático', light: 'claro', dark: 'escuro' };

  $('#v-ajustes').innerHTML = `
    <div class="sect" style="margin-top:6px">
      <div class="sect-h"><h2>Aparência</h2></div>
      <div class="rows"><button class="set-row" id="s-theme">
        <div><div class="k">Tema</div><div class="d">automático segue o celular</div></div>
        <span class="v">${TL[CFG.theme]}</span></button></div>
    </div>

    <div class="sect">
      <div class="sect-h"><h2>Sincronizar</h2></div>
      <div class="rows">
        <div class="set-row">
          <div><div class="k"><span class="dot ${syncing ? '' : ok ? 'ok' : 'err'}"></span>${syncing ? 'Sincronizando' : ok ? 'Ligado' : 'Não configurado'}</div>
            <div class="d">Última troca: ${last}</div></div>
          ${syncing ? '<span class="spin"></span>' : ''}
        </div>
        <button class="set-row" id="s-url">
          <div><div class="k">Endereço do script</div><div class="d">a URL que o Apps Script gerou</div></div>
          <span class="v">${CFG.scriptUrl ? '…' + CFG.scriptUrl.slice(-12) : 'definir'}</span></button>
        <button class="set-row" id="s-pass">
          <div><div class="k">Senha</div><div class="d">a mesma nos dois celulares</div></div>
          <span class="v">${CFG.pass ? '••••••••' : 'definir'}</span></button>
        <button class="set-row" id="s-share">
          <div><div class="k">Compartilhar</div><div class="d">${CFG.book ? 'QR code para outro celular usar este orçamento' : 'QR code: mesmo orçamento, ou um separado para amigos'}</div></div>
          <span class="v">abrir</span></button>
        <button class="set-row" id="s-device">
          <div><div class="k">Nome deste aparelho</div><div class="d">só para você se localizar</div></div>
          <span class="v">${esc(CFG.deviceName)}</span></button>
        <button class="set-row" id="s-auto">
          <div><div class="k">Sincronizar sozinho</div><div class="d">15s depois de cada alteração</div></div>
          <span class="v">${CFG.autoSync ? 'ligado' : 'desligado'}</span></button>
      </div>
      <div style="margin-top:9px">
        <button class="btn" id="s-sync">${syncing ? 'Sincronizando…' : 'Sincronizar agora'}</button>
        <button class="btn ghost" id="s-reset">Baixar tudo de novo</button>
      </div>
    </div>

    <div class="sect">
      <div class="sect-h"><h2>Quem lança</h2></div>
      <div class="rows">
        <button class="set-row" id="s-people">
          <div><div class="k">Pessoas</div><div class="d">separadas por vírgula</div></div>
          <span class="v">${CFG.people.map(esc).join(', ')}</span></button>
        <button class="set-row" id="s-who">
          <div><div class="k">Padrão neste aparelho</div><div class="d">já vem marcado ao lançar</div></div>
          <span class="v">${esc(CFG.who)}</span></button>
      </div>
    </div>

    <div class="sect">
      <div class="sect-h"><h2>Categorias e limites</h2></div>
      <div class="rows">
        <button class="set-row" id="s-cats-out">
          <div><div class="k">Categorias de gasto</div><div class="d">e o limite mensal de cada uma</div></div>
          <span class="v">${cats('out').length}</span></button>
        <button class="set-row" id="s-cats-in">
          <div><div class="k">Categorias de entrada</div><div class="d">salário, extras, reembolsos</div></div>
          <span class="v">${cats('in').length}</span></button>
      </div>
    </div>

    <div class="sect">
      <div class="sect-h"><h2>Outras despesas</h2></div>
      <div class="rows">
        <button class="set-row" id="s-res">
          <div><div class="k">Reserva mensal padrão</div><div class="d">${reserva() ? `a partir de ${ymShort(reserva().startYM || ymOf(todayISO()))}; muda um mês só na tela do mês` : 'desligada'}</div></div>
          <span class="v">${reserva() ? bare(reserva().defaultCents || 0) : 'ligar'}</span></button>
        <button class="set-row" id="s-plano">
          <div><div class="k">Fluxo + mensais: ponto de partida</div><div class="d">${plano() ? `saldo planejado no fim de ${ymShort(plano().anchorYM)}` : 'defina para ver o acumulado'}</div></div>
          <span class="v">${plano() ? bare(plano().anchorCents || 0) : 'definir'}</span></button>
      </div>
    </div>

    <div class="sect">
      <div class="sect-h"><h2>Backup</h2></div>
      <div class="rows"><div class="set-row">
        <div><div class="k">Registros guardados</div><div class="d">lançamentos, contas, categorias</div></div>
        <span class="v">${Object.keys(DB.recs).length}</span></div></div>
      <div style="margin-top:9px">
        <button class="btn" id="s-xlsx">Exportar para Excel</button>
        <button class="btn ghost" id="s-export">Baixar cópia em JSON</button>
        <button class="btn ghost" id="s-import">Restaurar de um arquivo</button>
        <button class="btn danger" id="s-wipe">Apagar tudo deste aparelho</button>
      </div>
      <p class="note">Apagar aqui não apaga do servidor: na próxima sincronização os dados voltam.</p>
    </div>`;

  $('#s-theme').onclick = () => {
    CFG.theme = { auto: 'light', light: 'dark', dark: 'auto' }[CFG.theme];
    saveCfg(); applyTheme(); renderAjustes();
  };
  $('#s-url').onclick = () => askText('Endereço do script', CFG.scriptUrl, 'termina em /exec', v => {
    const u = v.trim();
    if (u && !/^https:\/\/script\.google(usercontent)?\.com\//.test(u))
      return toast('Esse endereço não parece ser do Apps Script.');
    CFG.scriptUrl = u; CFG.lastSeq = 0; CFG.pushedAt = 0; saveCfg(); renderAjustes();
  });
  $('#s-pass').onclick = () => askText('Senha de sincronização', CFG.pass,
    'exatamente a mesma do script', v => { CFG.pass = v.trim(); saveCfg(); renderAjustes(); });
  $('#s-share').onclick = () => openShare();
  $('#s-device').onclick = () => askText('Nome deste aparelho', CFG.deviceName,
    'ex.: Celular do Filipe', v => { CFG.deviceName = v.trim() || 'Celular'; saveCfg(); renderAjustes(); });
  $('#s-auto').onclick = () => { CFG.autoSync = !CFG.autoSync; saveCfg(); renderAjustes(); };
  $('#s-sync').onclick = () => sync({ interactive: true });
  $('#s-reset').onclick = () => { CFG.lastSeq = 0; CFG.pushedAt = 0; saveCfg(); sync({ interactive: true }); };
  $('#s-people').onclick = () => askText('Pessoas', CFG.people.join(', '), 'separe por vírgula', v => {
    const p = v.split(',').map(s => s.trim()).filter(Boolean);
    if (p.length) { CFG.people = p; if (!p.includes(CFG.who)) CFG.who = p[0]; saveCfg(); renderAjustes(); }
  });
  $('#s-who').onclick = () => {
    CFG.who = CFG.people[(CFG.people.indexOf(CFG.who) + 1) % CFG.people.length];
    saveCfg(); renderAjustes();
  };
  $('#s-res').onclick = () => askText('Reserva de outras despesas', fmtCents(reserva()?.defaultCents || 450000),
    'Valor reservado todo mês. Deixe 0 para desligar.', v => {
      const c = toCentsBR(v);
      const r = reserva() || { id: RES_ID, t: 'res', name: 'Outras despesas', byYM: {}, startYM: ymOf(todayISO()), deleted: false };
      r.defaultCents = c; r.deleted = c === 0 && !Object.keys(r.byYM || {}).length;
      put(r); renderAjustes();
    });
  $('#s-plano').onclick = () => {
    const p = plano() || { id: PLANO_ID, t: 'plano', anchorYM: shiftYM(ymOf(todayISO()), -1), anchorCents: 0, deleted: false };
    askText('Ponto de partida', `${p.anchorYM} ${fmtCents(p.anchorCents || 0)}`,
      'Mês (AAAA-MM) e o "fluxo + mensais" no fim dele, como na planilha. Ex.: 2026-08 -4737,82', v => {
        const m = String(v).trim().match(/^(\d{4}-\d{2})\s+(-?[\d.,]+)$/);
        if (!m) return toast('Use o formato 2026-08 -4737,82');
        p.anchorYM = m[1];
        p.anchorCents = (m[2].startsWith('-') ? -1 : 1) * toCentsBR(m[2].replace('-', ''));
        put(p); renderAjustes(); toast('Ponto de partida salvo.');
      });
  };
  $('#s-cats-out').onclick = () => openCats('out');
  $('#s-cats-in').onclick = () => openCats('in');
  $('#s-export').onclick = doExport;
  $('#s-xlsx').onclick = doExportXlsx;
  $('#s-import').onclick = doImport;
  $('#s-wipe').onclick = () => {
    if (confirm('Apagar todos os dados deste aparelho?')) {
      localStorage.removeItem(LS_DB); DB = { recs: {} }; seed(); render(); toast('Dados apagados.');
    }
  };
}

/* ========================= sheet ========================= */
function openSheet({ title, right, onRight, html, after, left = 'Cancelar', onLeft }) {
  $('#sh-title').textContent = title;
  $('#sh-left').textContent = left;
  $('#sh-right').textContent = right || '';
  $('#sh-right').classList.toggle('hide', !right);
  $('#sh-body').innerHTML = html;
  $('#sh-left').onclick = onLeft || closeSheet;
  $('#sh-right').onclick = onRight || null;
  $('#scrim').classList.add('on');
  $('#sheet').classList.add('on');
  document.body.style.overflow = 'hidden';
  $('#sh-body').scrollTop = 0;
  after?.();
}
function closeSheet() {
  $('#scrim').classList.remove('on');
  $('#sheet').classList.remove('on');
  document.body.style.overflow = '';
}
$('#scrim').onclick = closeSheet;

function askText(title, value, hint, onSave) {
  openSheet({
    title, right: 'Salvar',
    html: `<div class="field"><input id="ask" value="${esc(value)}" autocomplete="off" autocapitalize="off">
      <p class="note">${esc(hint)}</p></div><div style="height:6px"></div>`,
    onRight: () => { onSave($('#ask').value); closeSheet(); },
    after: () => setTimeout(() => $('#ask').focus(), 120)
  });
}
/* escolha entre opções, usada para séries */
function askChoice(title, msg, opts) {
  openSheet({
    title, left: 'Cancelar',
    html: `<p class="note" style="margin:0 2px 14px;font-size:12.5px">${esc(msg)}</p>
      ${opts.map((o, i) => `<button class="btn ${i ? 'ghost' : ''}" data-c="${i}">${esc(o.label)}</button>`).join('')}
      <div style="height:8px"></div>`,
    after: () => $('#sh-body').querySelectorAll('[data-c]').forEach(b =>
      b.onclick = () => { closeSheet(); opts[+b.dataset.c].run(); })
  });
}

/* ========================= lançar / editar ========================= */
let draft = null, draftRepeat = 1, draftMode = 'one', draftParc = { n: 1, of: 2 };

function openEntry(existing) {
  draftRepeat = 1; draftMode = 'one'; draftParc = { n: 1, of: 2 };
  draft = existing ? { ...existing } : {
    id: null, t: 'tx', kind: 'out', cents: 0, date: todayISO(), status: 'plan',
    cat: cats('out')[0]?.id || '', acct: banks()[0]?.id || accts()[0]?.id || '',
    to: '', who: CFG.who, note: '', serie: '', deleted: false, parts: [], useParts: false, res: false
  };
  if (existing) draft.parts = (existing.parts || []).map(p => ({ ...p }));
  if (!existing) {
    /* toda despesa nova abate da reserva, a não ser que a categoria diga que não */
    draft.res = resPadrao(draft.cat);
    if (state.selDay) draft.date = dateIn(state.ym, state.selDay);
    else if (ymOf(todayISO()) !== state.ym) draft.date = dateIn(state.ym, 1);
    /* no mês corrente o normal é lançar o que já aconteceu */
    if (ymOf(draft.date) === ymOf(todayISO()) && draft.date <= todayISO()) draft.status = 'done';
  }
  existing ? stepDetails(true) : stepAmount();
}

const resPadrao = catId => byId(catId)?.res !== false;

/* parcelas que o lançamento cria: da atual até a última, uma por mês */
function parcPlano(d, p) {
  const n = clamp(p.n | 0, 1, 360), of = clamp(p.of | 0, n, 360);
  const base = ymOf(d.date), dia = dayOf(d.date);
  const datas = []; for (let k = 0; k <= of - n; k++) datas.push(dateIn(shiftYM(base, k), dia));
  return { n, of, datas };
}
function parcResumo(d, p) {
  const { n, of, datas } = parcPlano(d, p);
  const ult = datas[datas.length - 1];
  const a = byId(d.acct);
  const quando = isCard(d.acct) && d.kind === 'out' ? `última ${faturaTexto(a, ult)}` : `${d.kind === 'in' ? 'último recebimento' : 'última parcela'} em ${fmtD(ult)}`;
  return `${datas.length} parcela${datas.length > 1 ? 's' : ''} (${n}/${of} até ${of}/${of}) · ${quando} · total ${money(d.cents * datas.length)}`;
}

const fmtCents = c => (c / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function stepAmount() {
  const kinds = [['out', 'Despesa', 'o'], ['in', 'Receita', 'i'], ['xfer', 'Transferência', '']];
  openSheet({
    title: draft.id ? 'Alterar valor' : 'Novo lançamento',
    right: 'Próximo', onRight: () => { if (draft.cents) stepDetails(!!draft.id); },
    html: `
      <div class="seg" id="kseg">${kinds.map(([k, l, c]) =>
      `<button class="${c}" data-k="${k}" aria-pressed="${draft.kind === k}">${l}</button>`).join('')}</div>
      <div class="amount"><span class="cur">R$</span>
        <div class="val ${draft.kind === 'in' ? 'i' : draft.kind === 'out' ? 'o' : ''}" id="amt">${fmtCents(draft.cents)}</div></div>
      <div class="pad" id="pad">
        ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => `<button data-n="${n}">${n}</button>`).join('')}
        <button data-n="00">00</button><button data-n="0">0</button>
        <button data-n="del" aria-label="Apagar">⌫</button>
        <button class="ok" id="next" ${draft.cents ? '' : 'disabled'}>Próximo</button>
      </div>`,
    after: () => {
      $('#kseg').querySelectorAll('button').forEach(b => b.onclick = () => {
        draft.kind = b.dataset.k;
        const need = draft.kind === 'in' ? 'in' : 'out';
        if (draft.kind !== 'xfer' && !cats(need).some(c => c.id === draft.cat)) draft.cat = cats(need)[0]?.id || '';
        stepAmount();
      });
      $('#pad').querySelectorAll('[data-n]').forEach(b => b.onclick = () => {
        const n = b.dataset.n;
        if (n === 'del') draft.cents = Math.floor(draft.cents / 10);
        else draft.cents = Math.min(99999999999, draft.cents * (n === '00' ? 100 : 10) + (+n || 0));
        /* digitar o valor principal faz ele voltar a valer */
        draft.useParts = false; draft.mainCents = draft.cents;
        $('#amt').textContent = fmtCents(draft.cents);
        $('#next').disabled = !draft.cents;
        if (navigator.vibrate) navigator.vibrate(8);
      });
      $('#next').onclick = () => { if (draft.cents) stepDetails(!!draft.id); };
    }
  });
}

function stepDetails(isEdit) {
  const isX = draft.kind === 'xfer';
  const catList = cats(draft.kind === 'in' ? 'in' : 'out');
  const done = isDone(draft);
  const cardWarn = !isX && isCard(draft.acct) && draft.kind === 'out';
  const temRes = !!reserva() && draft.kind === 'out';
  const parts = draft.parts || [];
  const soma = parts.reduce((s, p) => s + (p.cents || 0), 0);
  const principal = draft.useParts ? (draft.mainCents ?? draft.cents) : draft.cents;

  openSheet({
    title: isEdit ? 'Editar' : 'Detalhes',
    left: isEdit ? 'Fechar' : 'Voltar',
    onLeft: isEdit ? closeSheet : stepAmount,
    right: 'Salvar', onRight: saveDraft,
    html: `
      <button id="amt-edit" style="display:block;width:100%;text-align:center;padding:2px 0 12px">
        <span class="num" style="font-size:12px;color:var(--muted)">R$</span>
        <div class="num" style="font-size:32px;font-weight:600;letter-spacing:-.03em;${draft.kind === 'in' ? 'color:var(--in)' : draft.kind === 'out' ? 'color:var(--out)' : ''}">${fmtCents(draft.cents)}</div>
        <span style="font-size:11px;color:var(--muted)">${draft.useParts ? 'soma do detalhe · toque para digitar o valor principal' : 'toque para mudar o valor'}</span>
      </button>
      ${draft.planCents && draft.planCents !== draft.cents ? `<p class="note" style="text-align:center;margin:-6px 0 10px">Previsto era ${money(draft.planCents)}.</p>` : ''}

      <div class="field"><label>${draft.kind === 'in' ? 'Data do recebimento' : isX ? 'Data' : 'Data da compra ou do pagamento'}</label>
        <div class="datebar"><input type="date" id="f-date" value="${draft.date}">
          <button class="chip sm" data-dq="0" aria-pressed="${draft.date === todayISO()}">Hoje</button>
          <button class="chip sm" data-dq="-1" aria-pressed="${draft.date === isoAdd(todayISO(), -1)}">Ontem</button></div>
        ${!isX && isCard(draft.acct) ? `<p class="hint">${draft.fatYM && isEdit ? 'Fatura fixada na importação: ' + faturaTexto(byId(draft.acct), draft.date, draft.fatYM) : 'Esta compra ' + faturaTexto(byId(draft.acct), draft.date)} · orçamento de ${ymShort(bm(draft))}.</p>` : ''}
        ${draft.parcOf ? `<p class="hint">Parcela ${draft.parcN} de ${draft.parcOf}.</p>` : ''}
      </div>

      ${isX ? '' : `<div class="field"><label>O que compõe este valor <span style="font-weight:400;color:var(--faint)">(opcional)</span></label>
        <div class="parts" id="parts">${parts.map((p, i) => `<div class="part">
          <input data-pn="${i}" value="${esc(p.note || '')}" placeholder="item ${i + 1}">
          <input data-pv="${i}" inputmode="decimal" value="${p.cents ? fmtCents(p.cents) : ''}" placeholder="0,00">
          <button data-px="${i}" aria-label="Remover item">✕</button></div>`).join('')}</div>
        <button class="chip sm" id="addpart" style="margin-top:6px">+ item</button>
        ${parts.length ? `<div class="seg" id="useg" style="margin-top:9px">
          <button data-u="main" aria-pressed="${!draft.useParts}">Vale o principal · ${bare(principal)}</button>
          <button data-u="parts" aria-pressed="${!!draft.useParts}">Vale o detalhe · ${bare(soma)}</button></div>
          ${soma !== principal ? `<p class="note">Diferença entre principal e detalhe: ${money(principal - soma)}.</p>` : ''}` : ''}
      </div>`}

      <div class="seg" id="stseg">
        <button data-s="plan" aria-pressed="${!done}">Previsto</button>
        <button data-s="done" aria-pressed="${done}">${draft.kind === 'in' ? 'Recebido' : 'Pago'}</button>
      </div>

      ${isX ? '' : `<div class="field"><label>Categoria</label>
        <div class="chips" id="catchips">${catList.map(c =>
      `<button class="chip sm" data-cat="${c.id}" aria-pressed="${draft.cat === c.id}">${esc(c.name)}</button>`).join('')}
        <button class="chip sm" id="newcat">+ nova</button></div></div>`}

      <div class="field"><label>${isX ? 'Sai de' : 'Conta ou cartão'}</label>
        <div class="chips" id="acctchips">${accts().map(a =>
      `<button class="chip sm" data-acct="${a.id}" aria-pressed="${draft.acct === a.id}">${esc(a.name)}</button>`).join('')}</div>
        ${cardWarn ? '<p class="note">Compra no cartão não mexe no saldo da conta. Ela entra na fatura, e a conta só cai quando você pagar a fatura em Contas.</p>' : ''}</div>

      ${temRes ? `<div class="field"><label>Abate das outras despesas</label>
        <div class="seg" id="resseg">
          <button data-r="0" aria-pressed="${!draft.res}">Não</button>
          <button data-r="1" aria-pressed="${!!draft.res}">Sim, sai da reserva</button></div></div>` : ''}

      ${isX ? `<div class="field"><label>Entra em</label>
        <div class="chips" id="tochips">${accts().filter(a => a.id !== draft.acct).map(a =>
      `<button class="chip sm" data-to="${a.id}" aria-pressed="${draft.to === a.id}">${esc(a.name)}</button>`).join('')}</div></div>` : ''}

      <div class="field"><label>Quem</label>
        <div class="chips" id="whochips">${CFG.people.map(p =>
      `<button class="chip sm" data-who="${esc(p)}" aria-pressed="${draft.who === p}">${esc(p)}</button>`).join('')}</div></div>

      <div class="field"><label>Observação</label><input id="f-note" value="${esc(draft.note || '')}" placeholder="opcional"></div>

      ${isEdit || isX ? '' : `<div class="field"><label>Repetição</label>
        <div class="seg" id="repmode">
          <button data-m="one" aria-pressed="${draftMode === 'one'}">Uma vez</button>
          <button data-m="rep" aria-pressed="${draftMode === 'rep'}">Todo mês</button>
          <button data-m="parc" aria-pressed="${draftMode === 'parc'}">Parcelado</button></div>
        ${draftMode === 'rep' ? `<div class="chips" id="repchips">${[3, 6, 12, 24].map(n =>
          `<button class="chip sm" data-rep="${n}" aria-pressed="${draftRepeat === n}">${n}×</button>`).join('')}</div>
          <p class="note">Cria um lançamento previsto por mês, na mesma data. Depois dá para editar só um deles.</p>` : ''}
        ${draftMode === 'parc' ? `<div class="parc">
            <input id="pc-n" type="number" inputmode="numeric" min="1" value="${draftParc.n}" aria-label="Parcela atual">
            <span>de</span>
            <input id="pc-of" type="number" inputmode="numeric" min="1" value="${draftParc.of}" aria-label="Total de parcelas"></div>
          <p class="hint" id="pc-res">${parcResumo(draft, draftParc)}</p>
          <p class="note">O valor é o de cada ${draft.kind === 'in' ? 'recebimento' : 'parcela'}, e a data é a da parcela atual. As próximas caem uma por mês.</p>` : ''}
      </div>`}

      <button class="btn" id="save">${isEdit ? 'Salvar' : draftMode === 'rep' ? `Criar ${draftRepeat} lançamentos`
        : draftMode === 'parc' ? 'Criar parcelas' : 'Salvar lançamento'}</button>
      ${draft.id ? '<button class="btn danger" id="del">Excluir</button>' : ''}
      <div style="height:8px"></div>`,
    after: () => {
      $('#amt-edit').onclick = stepAmount;
      $('#stseg').querySelectorAll('[data-s]').forEach(b => b.onclick = () => {
        draft.status = b.dataset.s; readFields(); stepDetails(isEdit);
      });
      $('#catchips')?.querySelectorAll('[data-cat]').forEach(b => b.onclick = () => {
        draft.cat = b.dataset.cat;
        if (!isEdit) draft.res = resPadrao(draft.cat);
        readFields(); stepDetails(isEdit);
      });
      $('#resseg')?.querySelectorAll('[data-r]').forEach(b => b.onclick = () => {
        draft.res = b.dataset.r === '1'; readFields(); stepDetails(isEdit);
      });
      $('#addpart')?.addEventListener('click', () => {
        readFields();
        draft.parts = [...(draft.parts || []), { id: uid(), note: '', cents: 0 }];
        stepDetails(isEdit);
        setTimeout(() => $(`[data-pn="${draft.parts.length - 1}"]`)?.focus(), 60);
      });
      $('#parts')?.querySelectorAll('[data-px]').forEach(b => b.onclick = () => {
        readFields();
        draft.parts.splice(+b.dataset.px, 1);
        if (!draft.parts.length && draft.useParts) { draft.useParts = false; draft.cents = draft.mainCents ?? draft.cents; }
        applyParts(); stepDetails(isEdit);
      });
      /* mudar um valor do detalhe atualiza a soma na hora, sem redesenhar enquanto digita */
      $('#parts')?.querySelectorAll('[data-pv]').forEach(i => i.onchange = () => { readFields(); applyParts(); stepDetails(isEdit); });
      $('#useg')?.querySelectorAll('[data-u]').forEach(b => b.onclick = () => {
        readFields();
        if (b.dataset.u === 'parts') { if (!draft.useParts) draft.mainCents = draft.cents; draft.useParts = true; }
        else { draft.useParts = false; draft.cents = draft.mainCents ?? draft.cents; }
        applyParts(); stepDetails(isEdit);
      });
      $('#newcat')?.addEventListener('click', () => askText('Nova categoria', '', 'ex.: Farmácia', v => {
        const n = v.trim(); if (!n) return;
        const r = put({ t: 'cat', name: n, kind: draft.kind === 'in' ? 'in' : 'out', budgetCents: 0, deleted: false });
        draft.cat = r.id; stepDetails(isEdit);
      }));
      $('#acctchips').querySelectorAll('[data-acct]').forEach(b => b.onclick = () => {
        draft.acct = b.dataset.acct; if (draft.to === draft.acct) draft.to = '';
        readFields(); stepDetails(isEdit);
      });
      $('#tochips')?.querySelectorAll('[data-to]').forEach(b => b.onclick = () => {
        draft.to = b.dataset.to; readFields(); stepDetails(isEdit);
      });
      $('#whochips').querySelectorAll('[data-who]').forEach(b => b.onclick = () => {
        draft.who = b.dataset.who; readFields(); stepDetails(isEdit);
      });
      $('#repmode')?.querySelectorAll('[data-m]').forEach(b => b.onclick = () => {
        readFields(); draftMode = b.dataset.m;
        draftRepeat = draftMode === 'rep' ? (draftRepeat > 1 ? draftRepeat : 12) : 1;
        stepDetails(isEdit);
      });
      $('#repchips')?.querySelectorAll('[data-rep]').forEach(b => b.onclick = () => {
        draftRepeat = +b.dataset.rep; readFields(); stepDetails(isEdit);
      });
      ['#pc-n', '#pc-of'].forEach(s => $(s)?.addEventListener('input', () => {
        readFields(); $('#pc-res').textContent = parcResumo(draft, draftParc);
      }));
      /* data: atalhos e troca; num lançamento novo, data até hoje já nasce como feito */
      const setDate = iso => {
        readFields(); draft.date = iso;
        if (!isEdit) draft.status = iso <= todayISO() ? 'done' : 'plan';
        stepDetails(isEdit);
      };
      $('#sh-body').querySelectorAll('[data-dq]').forEach(b => b.onclick = () => setDate(isoAdd(todayISO(), +b.dataset.dq)));
      $('#f-date').onchange = () => { if ($('#f-date').value) setDate($('#f-date').value); };
      $('#save').onclick = saveDraft;
      $('#del')?.addEventListener('click', delDraft);
    }
  });

  function readFields() {
    const d = $('#f-date'); if (d) draft.date = d.value || draft.date;
    const n = $('#f-note'); if (n) draft.note = n.value.trim();
    const pn = $('#pc-n'), po = $('#pc-of');
    if (pn) draftParc.n = Math.max(1, +pn.value || 1);
    if (po) draftParc.of = Math.max(draftParc.n, +po.value || draftParc.n);
    (draft.parts || []).forEach((p, i) => {
      const pn = $(`[data-pn="${i}"]`), pv = $(`[data-pv="${i}"]`);
      if (pn) p.note = pn.value.trim();
      if (pv) p.cents = toCentsBR(pv.value);
    });
  }
  /* com o detalhe valendo, o valor do lançamento é a soma dos itens */
  function applyParts() {
    if (draft.useParts) draft.cents = partsSum(draft);
  }

  function saveDraft() {
    readFields();
    draft.parts = (draft.parts || []).filter(p => p.cents || p.note);
    if (!draft.parts.length) draft.useParts = false;
    applyParts();
    if (!draft.useParts) draft.mainCents = draft.cents;
    if (!draft.cents) return toast('Informe o valor.');
    if (draft.kind === 'xfer' && !draft.to) return toast('Escolha a conta de destino.');
    if (draft.kind !== 'xfer' && !draft.cat) return toast('Escolha uma categoria.');

    /* compra no cartão: mudou a data ou o cartão, a fatura volta a ser calculada pelo dia que vira */
    if (draft.id && draft.fatYM) {
      const old = byId(draft.id);
      if (old && (old.date !== draft.date || old.acct !== draft.acct)) delete draft.fatYM;
    }

    if (!draft.id && draftMode === 'parc') {
      const { n, of, datas } = parcPlano(draft, draftParc);
      const serie = uid();
      const cartao = isCard(draft.acct);
      const lote = datas.map((date, k) => ({
        ...draft, id: null, serie, date, parcN: n + k, parcOf: of,
        parts: (draft.parts || []).map(p => ({ ...p, id: uid() })),
        /* no cartão a compra já aconteceu: as parcelas seguintes só caem nas próximas faturas */
        status: k === 0 || cartao ? draft.status : 'plan'
      }));
      putMany(lote); closeSheet(); render();
      return toast(`${lote.length} parcela${lote.length > 1 ? 's' : ''} criada${lote.length > 1 ? 's' : ''}; a última em ${fmtD(datas[datas.length - 1])}.`);
    }

    if (!draft.id && draftMode === 'rep' && draftRepeat > 1) {
      const serie = uid();
      const dia = dayOf(draft.date), base = ymOf(draft.date);
      const lote = [];
      for (let k = 0; k < draftRepeat; k++) {
        lote.push({
          ...draft, id: null, serie,
          date: dateIn(shiftYM(base, k), dia),
          status: k === 0 ? draft.status : 'plan'
        });
      }
      putMany(lote); closeSheet(); render();
      return toast(`${draftRepeat} lançamentos criados.`);
    }

    if (draft.id && draft.serie) {
      const irmaos = txs().filter(x => x.serie === draft.serie && x.date > draft.date);
      if (irmaos.length) {
        return askChoice('Série', `Este lançamento se repete. Há ${irmaos.length} depois dele.`, [
          { label: 'Alterar só este', run: () => { put(draft); closeSheet(); render(); toast('Salvo.'); } },
          {
            label: `Alterar este e os ${irmaos.length} próximos`, run: () => {
              put(draft);
              irmaos.forEach(x => {
                x.cents = draft.cents; x.cat = draft.cat; x.acct = draft.acct;
                x.who = draft.who; x.note = draft.note; x.kind = draft.kind; x.res = draft.res;
                x.parts = (draft.parts || []).map(p => ({ ...p, id: uid() }));
                x.useParts = draft.useParts; x.mainCents = draft.mainCents;
              });
              putMany(irmaos); closeSheet(); render(); toast(`${irmaos.length + 1} lançamentos atualizados.`);
            }
          }
        ]);
      }
    }
    put(draft); closeSheet(); render(); toast('Salvo.');
  }

  function delDraft() {
    const irmaos = draft.serie ? txs().filter(x => x.serie === draft.serie && x.date > draft.date) : [];
    if (irmaos.length) {
      return askChoice('Excluir da série', `Há ${irmaos.length} lançamentos depois deste.`, [
        { label: 'Excluir só este', run: () => { softDelete(draft.id); closeSheet(); render(); toast('Excluído.'); } },
        {
          label: `Excluir este e os ${irmaos.length} próximos`, run: () => {
            softDelete(draft.id); irmaos.forEach(x => softDelete(x.id));
            closeSheet(); render(); toast(`${irmaos.length + 1} excluídos.`);
          }
        }
      ]);
    }
    if (confirm('Excluir este lançamento?')) { softDelete(draft.id); closeSheet(); render(); toast('Excluído.'); }
  }
}

/* ========================= pagar fatura ========================= */
function openPay(card, ym) {
  const aberto = faturaAberta(card, ym);
  const origem = banks();
  let sel = origem[0]?.id || '';
  let cents = Math.max(0, aberto);
  const dv = venceISO(card, ym);

  openSheet({
    title: 'Pagar fatura', right: 'Confirmar', onRight: salvar,
    html: `
      <p class="note" style="margin:0 2px 12px;font-size:12.5px">Fatura de <b>${esc(card.name)}</b>, competência ${ymShort(ym)}, vencimento ${dayOf(dv)}/${dv.slice(5, 7)}.</p>
      <div class="field"><label>Valor pago</label>
        <input id="p-val" type="text" inputmode="decimal" value="${(cents / 100).toFixed(2).replace('.', ',')}">
        <p class="note">Em aberto: ${money(aberto)}. Dá para pagar parcial.</p></div>
      <div class="field"><label>Sai de qual conta</label>
        <div class="chips" id="p-acct">${origem.map(a =>
      `<button class="chip sm" data-a="${a.id}" aria-pressed="${sel === a.id}">${esc(a.name)}</button>`).join('')}</div></div>
      <div class="field"><label>Data do pagamento</label><input type="date" id="p-date" value="${dv}"></div>
      <button class="btn" id="p-save">Confirmar pagamento</button>
      <div style="height:8px"></div>`,
    after: () => {
      $('#p-acct').querySelectorAll('[data-a]').forEach(b => b.onclick = () => {
        sel = b.dataset.a;
        $('#p-acct').querySelectorAll('[data-a]').forEach(x => x.setAttribute('aria-pressed', x.dataset.a === sel));
      });
      $('#p-save').onclick = salvar;
    }
  });

  function salvar() {
    const v = parseFloat(String($('#p-val').value || '').replace(/\./g, '').replace(',', '.'));
    const c = isNaN(v) ? 0 : Math.round(v * 100);
    if (!c) return toast('Informe o valor pago.');
    if (!sel) return toast('Escolha a conta de origem.');
    put({
      t: 'tx', kind: 'pay', cents: c, date: $('#p-date').value || dv, status: 'done',
      acct: sel, to: card.id, faturaYM: ym, cat: '', who: CFG.who,
      note: `Fatura ${card.name} ${ymShort(ym)}`, deleted: false
    });
    closeSheet(); render(); toast('Fatura paga.');
  }
}

/* ========================= contas ========================= */
function openAcct(a) {
  const isNew = !a;
  const d = a ? { ...a } : {
    t: 'acct', name: '', kind: 'conta', openCents: 0, closeDay: 28, dueDay: 5,
    limitCents: 0, ord: accts().length, deleted: false
  };
  const toCents = s => { const n = parseFloat(String(s || '').replace(/\./g, '').replace(',', '.')); return isNaN(n) ? 0 : Math.round(n * 100); };

  openSheet({
    title: isNew ? 'Nova conta' : 'Editar conta', right: 'Salvar', onRight: save,
    html: `
      <div class="seg" id="aseg">
        <button data-k="conta" aria-pressed="${d.kind === 'conta'}">Conta</button>
        <button data-k="cartao" aria-pressed="${d.kind === 'cartao'}">Cartão de crédito</button>
      </div>
      <div class="field"><label>Nome</label><input id="a-name" value="${esc(d.name)}" placeholder="ex.: Nubank"></div>
      <div id="a-extra"></div>
      <button class="btn" id="a-save">Salvar</button>
      ${isNew ? '' : '<button class="btn danger" id="a-del">Remover</button>'}
      <div style="height:8px"></div>`,
    after: () => {
      paint();
      $('#aseg').querySelectorAll('button').forEach(b => b.onclick = () => {
        d.kind = b.dataset.k;
        $('#aseg').querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x.dataset.k === d.kind));
        paint();
      });
      $('#a-save').onclick = save;
      $('#a-del')?.addEventListener('click', () => {
        if (confirm('Remover esta conta? Os lançamentos antigos continuam no extrato.')) {
          softDelete(d.id); closeSheet(); render(); toast('Conta removida.');
        }
      });
    }
  });

  function paint() {
    $('#a-extra').innerHTML = d.kind === 'cartao'
      ? `<div class="grid2">
          <div class="field"><label>Dia que vira</label><input id="a-close" type="number" inputmode="numeric" min="1" max="31" value="${d.closeDay || 28}"></div>
          <div class="field"><label>Dia do pagamento</label><input id="a-due" type="number" inputmode="numeric" min="1" max="31" value="${d.dueDay || 5}"></div>
        </div>
        <p class="hint" id="a-prev"></p>
        <p class="note" style="margin-top:2px">Compra até o dia que vira entra na fatura aberta. Depois dele, vai para a fatura seguinte.</p>
        <div class="field"><label>Limite (R$)</label>
          <input id="a-limit" type="text" inputmode="decimal" value="${d.limitCents ? (d.limitCents / 100).toFixed(2).replace('.', ',') : ''}" placeholder="opcional"></div>`
      : `<div class="field"><label>Saldo inicial (R$)</label>
          <input id="a-open" type="text" inputmode="decimal" value="${d.openCents ? (d.openCents / 100).toFixed(2).replace('.', ',') : ''}" placeholder="0,00">
          <p class="note">O saldo é este valor mais o que já entrou e menos o que já saiu.</p></div>`;
    if (d.kind === 'cartao') {
      const prev = () => {
        const fake = { closeDay: clamp(+$('#a-close').value || 28, 1, 31), dueDay: clamp(+$('#a-due').value || 5, 1, 31) };
        $('#a-prev').textContent = 'Compra hoje: ' + faturaTexto(fake, todayISO()) + '.';
      };
      $('#a-close').oninput = prev; $('#a-due').oninput = prev; prev();
    }
  }
  function save() {
    d.name = $('#a-name').value.trim();
    if (!d.name) return toast('Dê um nome para a conta.');
    if (d.kind === 'cartao') {
      d.closeDay = clamp(+$('#a-close').value || 28, 1, 31);
      d.dueDay = clamp(+$('#a-due').value || 5, 1, 31);
      d.limitCents = toCents($('#a-limit').value);
    } else d.openCents = toCents($('#a-open').value);
    put(d); closeSheet(); render(); toast('Conta salva.');
  }
}

/* ========================= categorias ========================= */
function openCats(kind) {
  const list = cats(kind);
  openSheet({
    title: kind === 'out' ? 'Categorias de gasto' : 'Categorias de entrada',
    left: 'Fechar',
    right: 'Nova', onRight: () => askText('Nova categoria', '', 'ex.: Farmácia', v => {
      const n = v.trim(); if (!n) return;
      put({ t: 'cat', name: n, kind, budgetCents: 0, deleted: false });
      openCats(kind); render();
    }),
    html: `<div class="rows">${list.map(c => `
      <button class="set-row" data-cat="${c.id}">
        <div><div class="k">${esc(c.name)}</div>
          <div class="d">${kind === 'out' ? (c.budgetCents ? 'limite de ' + money(c.budgetCents) : 'sem limite') : 'entrada'}</div></div>
        <span class="v">editar</span></button>`).join('')}</div>
      <div style="height:12px"></div>`,
    after: () => $('#sh-body').querySelectorAll('[data-cat]').forEach(b =>
      b.onclick = () => editCat(byId(b.dataset.cat), kind))
  });
}
function editCat(c, kind) {
  openSheet({
    title: 'Categoria', left: 'Voltar', onLeft: () => openCats(kind),
    right: 'Salvar', onRight: save,
    html: `<div class="field"><label>Nome</label><input id="c-name" value="${esc(c.name)}"></div>
      ${kind === 'out' ? `<div class="field"><label>Limite mensal (R$)</label>
        <input id="c-bud" type="text" inputmode="decimal" value="${c.budgetCents ? (c.budgetCents / 100).toFixed(2).replace('.', ',') : ''}" placeholder="sem limite"></div>
        <div class="field"><label>Lançamentos novos desta categoria</label>
          <div class="seg" id="c-res">
            <button data-r="0" aria-pressed="${c.res === false}">Não abatem</button>
            <button data-r="1" aria-pressed="${c.res !== false}">Abatem da reserva (padrão)</button></div></div>` : ''}
      <button class="btn" id="c-save">Salvar</button>
      <button class="btn danger" id="c-del">Remover</button><div style="height:8px"></div>`,
    after: () => {
      $('#c-res')?.querySelectorAll('[data-r]').forEach(b => b.onclick = () => {
        c._res = b.dataset.r === '1';
        $('#c-res').querySelectorAll('[data-r]').forEach(x => x.setAttribute('aria-pressed', String((x.dataset.r === '1') === c._res)));
      });
      $('#c-save').onclick = save;
      $('#c-del').onclick = () => {
        if (confirm('Remover esta categoria? Lançamentos antigos ficam sem categoria.')) {
          softDelete(c.id); openCats(kind); render();
        }
      };
    }
  });
  function save() {
    const n = $('#c-name').value.trim(); if (!n) return toast('Informe o nome.');
    c.name = n;
    if (kind === 'out') {
      const v = parseFloat(String($('#c-bud').value || '').replace(/\./g, '').replace(',', '.'));
      c.budgetCents = isNaN(v) ? 0 : Math.round(v * 100);
      if (c._res !== undefined) c.res = c._res;
    }
    delete c._res;
    put(c); openCats(kind); render(); toast('Categoria salva.');
  }
}

/* ========================= backup ========================= */
function doExport() {
  const blob = new Blob([JSON.stringify({ app: 'caderneta', v: 3, at: now(), recs: Object.values(DB.recs) }, null, 1)],
    { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `caderneta-${todayISO()}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
/* Excel: uma aba por assunto, com valores em número e datas de verdade,
   prontos para filtro e tabela dinâmica */
function planilhaExcel() {
  const R = c => Math.round(c) / 100;
  const TIPO = { in: 'Receita', out: 'Despesa', xfer: 'Transferência', pay: 'Pagamento de fatura' };
  const lista = txs().slice().sort((a, b) => a.date.localeCompare(b.date) || a.updatedAt - b.updatedAt);

  const lanc = lista.map(t => {
    const a = byId(t.acct), card = isCard(t.acct) && (t.kind === 'out' || t.kind === 'in');
    const efeito = t.kind === 'in' ? t.cents : t.kind === 'out' ? -t.cents : 0;
    return [t.date, bm(t), TIPO[t.kind] || t.kind, isDone(t) ? 'Realizado' : 'Previsto',
      t.kind === 'pay' || t.kind === 'xfer' ? '' : catName(t.cat), acctName(t.acct), t.to ? acctName(t.to) : '',
      R(t.cents), R(efeito), t.planCents ? R(t.planCents) : '', t.who || '', t.note || '',
      t.parcOf ? `${t.parcN}/${t.parcOf}` : '', t.kind === 'out' ? (t.res ? 'Sim' : 'Não') : '',
      card ? venceISO(a, txFat(a, t)) : t.kind === 'pay' ? venceISO(byId(t.to) || {}, t.faturaYM || ymOf(t.date)) : '',
      (t.parts || []).filter(p => p.cents).map(p => `${p.note || 'item'} ${fmtCents(p.cents)}`).join('; ')];
  });

  const meses = [...new Set(lista.map(bm))].sort();
  const resumo = meses.map(ym => {
    const t = totals(txOfMonth(ym)), r = reservaInfo(ym);
    const sobra = (t.in + t.planIn) - (t.out + t.planOut) - (r?.restante || 0);
    const fm = fluxoMensais(ym);
    return [ym, R(t.in + t.planIn), R(t.in), R(t.out + t.planOut), R(t.out),
      r ? R(r.cents) : '', r ? R(r.gasto) : '', r ? R(r.restante) : '', R(sobra), R(t.net), fm === null ? '' : R(fm)];
  });

  const porCat = [];
  for (const ym of meses) {
    const acc = {};
    for (const t of txOfMonth(ym)) {
      if (t.kind !== 'in' && t.kind !== 'out') continue;
      const k = t.kind + '|' + t.cat;
      (acc[k] ||= { kind: t.kind, cat: t.cat, orc: 0, real: 0 });
      acc[k].orc += t.cents; if (isDone(t)) acc[k].real += t.cents;
    }
    Object.values(acc).sort((a, b) => a.kind.localeCompare(b.kind) || b.orc - a.orc).forEach(x =>
      porCat.push([ym, TIPO[x.kind], catName(x.cat), R(x.orc), R(x.real), R(x.orc - x.real), byId(x.cat)?.budgetCents ? R(byId(x.cat).budgetCents) : '']));
  }

  const fat = [];
  for (const a of cards()) {
    const comps = new Set();
    for (const t of txs()) {
      if (t.acct === a.id && (t.kind === 'out' || t.kind === 'in')) comps.add(txFat(a, t));
      if (t.kind === 'pay' && t.to === a.id && t.faturaYM) comps.add(t.faturaYM);
    }
    [...comps].sort().forEach(c => {
      const orc = faturaTotal(a, c, false), pago = faturaPaga(a, c);
      fat.push([a.name, c, venceISO(a, c), R(orc), R(faturaTotal(a, c, true)), R(pago), R(orc - pago)]);
    });
  }

  const contas = accts().map(a => a.kind === 'cartao'
    ? [a.name, 'Cartão de crédito', '', a.closeDay || '', a.dueDay || '', a.limitCents ? R(a.limitCents) : '']
    : [a.name, 'Conta', R(acctBalance(a.id)), '', '', '']);

  return [
    { name: 'Lançamentos', rows: lanc, cols: [
      { h: 'Data', t: 'd', w: 11 }, { h: 'Mês do orçamento', t: 's', w: 12 }, { h: 'Tipo', t: 's', w: 13 },
      { h: 'Situação', t: 's', w: 10 }, { h: 'Categoria', t: 's', w: 20 }, { h: 'Conta ou cartão', t: 's', w: 20 },
      { h: 'Destino', t: 's', w: 16 }, { h: 'Valor', t: 'm', w: 12 }, { h: 'Efeito no orçamento', t: 'm', w: 12 },
      { h: 'Previsto antes da baixa', t: 'm', w: 12 }, { h: 'Quem', t: 's', w: 10 }, { h: 'Observação', t: 's', w: 30 },
      { h: 'Parcela', t: 's', w: 8 }, { h: 'Abate da reserva', t: 's', w: 9 }, { h: 'Vencimento da fatura', t: 'd', w: 11 },
      { h: 'Itens que compõem', t: 's', w: 40 }] },
    { name: 'Resumo mensal', rows: resumo, cols: [
      { h: 'Mês', t: 's', w: 9 }, { h: 'Receitas orçadas', t: 'm' }, { h: 'Receitas realizadas', t: 'm' },
      { h: 'Despesas orçadas', t: 'm' }, { h: 'Despesas realizadas', t: 'm' }, { h: 'Reserva do mês', t: 'm' },
      { h: 'Reserva usada', t: 'm' }, { h: 'Reserva restante', t: 'm' }, { h: 'Sobra para guardar', t: 'm' },
      { h: 'Resultado realizado', t: 'm' }, { h: 'Fluxo + mensais', t: 'm' }] },
    { name: 'Categorias por mês', rows: porCat, cols: [
      { h: 'Mês', t: 's', w: 9 }, { h: 'Tipo', t: 's', w: 9 }, { h: 'Categoria', t: 's', w: 22 },
      { h: 'Orçado', t: 'm' }, { h: 'Realizado', t: 'm' }, { h: 'Falta', t: 'm' }, { h: 'Limite da categoria', t: 'm' }] },
    { name: 'Faturas', rows: fat, cols: [
      { h: 'Cartão', t: 's', w: 20 }, { h: 'Competência', t: 's', w: 11 }, { h: 'Vencimento', t: 'd', w: 11 },
      { h: 'Orçado', t: 'm' }, { h: 'Realizado', t: 'm' }, { h: 'Pago', t: 'm' }, { h: 'Em aberto', t: 'm' }] },
    { name: 'Contas', rows: contas, cols: [
      { h: 'Nome', t: 's', w: 22 }, { h: 'Tipo', t: 's', w: 16 }, { h: 'Saldo realizado', t: 'm' },
      { h: 'Dia que vira', t: 'i', w: 10 }, { h: 'Dia do pagamento', t: 'i', w: 10 }, { h: 'Limite', t: 'm' }] }
  ];
}
function doExportXlsx() {
  try {
    const blob = xlsxBlob(planilhaExcel());
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `caderneta-${todayISO()}.xlsx`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    toast('Planilha gerada.');
  } catch (e) { console.error(e); toast('Não consegui gerar a planilha.'); }
}

function doImport() {
  const i = document.createElement('input');
  i.type = 'file'; i.accept = 'application/json,.json';
  i.onchange = async () => {
    const f = i.files?.[0]; if (!f) return;
    try {
      const j = JSON.parse(await f.text());
      const recs = Array.isArray(j) ? j : j.recs;
      if (!Array.isArray(recs)) throw new Error('formato');
      const n = restoreRecs(recs);
      render(); toast(`${n} registro${n === 1 ? '' : 's'} restaurado${n === 1 ? '' : 's'}.`);
      if (n && CFG.scriptUrl) sync({ interactive: true });
    } catch (e) { console.error(e); toast('Arquivo não reconhecido.'); }
  };
  i.click();
}
/* Restaurar entra como alteração nova deste aparelho: ganha updatedAt de agora,
   senão a sincronização acha que o outro celular já tem e não envia.
   Conta e categoria com o mesmo nome de uma que já existe aqui são a mesma:
   os lançamentos passam a apontar para a daqui, sem criar duplicada. */
function restoreRecs(incoming) {
  const norm = s => String(s || '').trim().toLowerCase();
  const local = {};
  for (const r of Object.values(DB.recs)) {
    if (r.deleted) continue;
    if (r.t === 'cat') local['cat|' + r.kind + '|' + norm(r.name)] = r.id;
    if (r.t === 'acct') local['acct|' + norm(r.name)] = r.id;
  }
  const remap = {};
  for (const r of incoming) {
    if (!r || !r.id || DB.recs[r.id]) continue;
    const k = r.t === 'cat' ? 'cat|' + r.kind + '|' + norm(r.name) : r.t === 'acct' ? 'acct|' + norm(r.name) : null;
    if (k && local[k]) remap[r.id] = local[k];
  }
  const t = now();
  let n = 0;
  for (const src of incoming) {
    if (!src || !src.id) continue;
    if (remap[src.id]) {
      /* mesma conta/categoria: leva só o que a daqui não tem (saldo inicial, limites, obra) */
      const cur = DB.recs[remap[src.id]];
      const extra = {};
      for (const f of ['openCents', 'closeDay', 'dueDay', 'proj', 'res'])
        if (src[f] !== undefined && JSON.stringify(src[f]) !== JSON.stringify(cur[f])) extra[f] = src[f];
      if (Object.keys(extra).length) { Object.assign(cur, extra, { updatedAt: t }); n++; }
      continue;
    }
    const r = { ...src };
    for (const f of ['acct', 'to', 'cat']) if (r[f] && remap[r[f]]) r[f] = remap[r[f]];
    const cur = DB.recs[r.id];
    if (cur && (cur.updatedAt || 0) >= (r.updatedAt || 0)) continue;
    r.updatedAt = t;
    DB.recs[r.id] = r;
    n++;
  }
  if (n) { saveDB(); scheduleSync(); }
  return n;
}

/* ========================= compartilhar por QR ========================= */
/* O convite leva o endereço do script e quem vai usar o aparelho, depois do #
   (o # não vai para o servidor). A senha nunca vai no convite: é digitada lá. */
const SCRIPT_RE = /^https:\/\/script\.google(usercontent)?\.com\//;
const b64e = s => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64d = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)));

/* Convite: { u: script, b: orçamento (vazio = principal), w: pessoa, p: pessoas, nb: orçamento novo } */
const BOOK_RE = /^[a-f0-9]{32}$/;
const appURL = () => location.origin + location.pathname;
const linkDe = inv => appURL() + '#c=' + b64e(JSON.stringify(inv));
function inviteLink(who) {
  return linkDe({ u: CFG.scriptUrl, w: who, p: CFG.people, ...(CFG.book ? { b: CFG.book } : {}) });
}
const bookLink = book => linkDe({ u: CFG.scriptUrl, b: book, nb: 1 });

/* chamada direta ao script (ações do dono) */
async function scriptCall(body) {
  const res = await fetch(CFG.scriptUrl, {
    method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ pass: CFG.pass, since: 9e15, ...body })
  });
  if (!res.ok) throw new Error('o servidor respondeu ' + res.status);
  const j = await res.json();
  if (!j.ok) throw new Error(j.error === 'senha invalida' ? 'Senha errada.' : j.error || 'erro no servidor');
  return j;
}
const SCRIPT_VELHO = 'O script do Google ainda é a versão antiga. Atualize o Code.gs para criar orçamentos separados.';

function qrInto(sel, url) {
  const qr = qrcode(0, 'M'); qr.addData(url); qr.make();
  $(sel).innerHTML = qr.createSvgTag({ cellSize: 4, margin: 4, scalable: true });
}
const QR_BOX = '<div id="qr" style="background:#fff;border-radius:14px;padding:10px;max-width:290px;margin:0 auto 12px"></div>';
async function enviarLink(url) {
  try {
    if (navigator.share) await navigator.share({ title: 'Caderneta', url });
    else { await navigator.clipboard.writeText(url); toast('Link copiado.'); }
  } catch (e) { /* cancelado */ }
}

function openShare(modo = 'mesmo') {
  if (!CFG.scriptUrl) return toast('Defina o endereço do script antes de compartilhar.');
  const dono = !CFG.book;
  let who = CFG.people.find(p => p !== CFG.who) || CFG.who;
  const abas = dono ? `<div class="seg" id="sh-modo">
      <button data-m="mesmo" aria-pressed="${modo === 'mesmo'}">Mesmo orçamento</button>
      <button data-m="novo" aria-pressed="${modo === 'novo'}">Orçamento separado</button></div>` : '';
  const mesmo = `<p class="note" style="margin:0 2px 10px;font-size:12.5px">Para quem divide este orçamento com você. Aponte a câmera do outro celular para o código:
        o app abre já ligado aos mesmos dados e lá só falta digitar a senha uma vez.</p>
      <div class="seg" id="qr-who">${CFG.people.map(p => `<button data-w="${esc(p)}">Para ${esc(p)}</button>`).join('')}</div>
      ${QR_BOX}
      <button class="btn ghost" id="qr-copy">${navigator.share ? 'Enviar o link' : 'Copiar o link'}</button>
      <p class="note">A senha não vai no código nem no link. Passe a senha pessoalmente, não por mensagem.</p>`;
  const novo = `<p class="note" style="margin:0 2px 10px;font-size:12.5px">Para amigos e família usarem a Caderneta com um orçamento só deles.
        Cada convite cria um orçamento vazio, com arquivo próprio no seu Google Drive. A pessoa escolhe a própria senha no primeiro acesso;
        a sua senha não abre o orçamento dela, nem a dela abre o seu.</p>
      <div class="field"><label>Para quem (só para você lembrar)</label><input id="nb-label" placeholder="ex.: Ana e Pedro"></div>
      <button class="btn" id="nb-gerar">Gerar convite</button>
      <div id="nb-out" style="margin-top:12px"></div>
      <button class="btn ghost" id="nb-lista" style="margin-top:8px">Ver orçamentos já criados</button>`;
  openSheet({
    title: 'Compartilhar', left: 'Fechar',
    html: `${abas}${modo === 'novo' && dono ? novo : mesmo}<div style="height:6px"></div>`,
    after: () => {
      $('#sh-modo')?.querySelectorAll('[data-m]').forEach(b => b.onclick = () => openShare(b.dataset.m));
      if (modo === 'novo' && dono) {
        $('#nb-lista').onclick = openBooks;
        $('#nb-gerar').onclick = async () => {
          const btn = $('#nb-gerar'); btn.disabled = true; btn.textContent = 'Gerando…';
          try {
            const j = await scriptCall({ action: 'newbook', label: $('#nb-label').value.trim() });
            if (!j.book) throw new Error(SCRIPT_VELHO);
            mostrarConvite(j.book, $('#nb-label').value.trim());
          } catch (e) { toast(String(e.message || e).slice(0, 120)); btn.disabled = false; btn.textContent = 'Gerar convite'; }
        };
        return;
      }
      const paint = () => {
        qrInto('#qr', inviteLink(who));
        $('#qr-who').querySelectorAll('[data-w]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.w === who)));
      };
      paint();
      $('#qr-who').querySelectorAll('[data-w]').forEach(b => b.onclick = () => { who = b.dataset.w; paint(); });
      $('#qr-copy').onclick = () => enviarLink(inviteLink(who));
    }
  });
}
function mostrarConvite(book, label) {
  openSheet({
    title: label ? `Convite · ${label}` : 'Convite', left: 'Voltar', onLeft: () => openShare('novo'),
    html: `<p class="note" style="margin:0 2px 10px;font-size:12.5px">A pessoa aponta a câmera para o código, escolhe o nome e cria a senha dela.
        O mesmo código serve para quem for dividir esse orçamento com ela, usando a mesma senha.</p>
      ${QR_BOX}
      <button class="btn ghost" id="qr-copy">${navigator.share ? 'Enviar o link' : 'Copiar o link'}</button>
      <p class="note">O convite vale até você remover o orçamento em Ajustes › Compartilhar › Ver orçamentos já criados.</p>
      <div style="height:6px"></div>`,
    after: () => { qrInto('#qr', bookLink(book)); $('#qr-copy').onclick = () => enviarLink(bookLink(book)); }
  });
}
async function openBooks() {
  openSheet({ title: 'Orçamentos separados', left: 'Voltar', onLeft: () => openShare('novo'), html: '<p class="note">Carregando…</p>' });
  let list;
  try {
    const j = await scriptCall({ action: 'books' });
    if (!Array.isArray(j.books)) throw new Error(SCRIPT_VELHO);
    list = j.books;
  } catch (e) { $('#sh-body').innerHTML = `<p class="note">${esc(String(e.message || e))}</p>`; return; }
  const quando = iso => iso ? fmtD(iso.slice(0, 10)) : '';
  $('#sh-body').innerHTML = list.length ? `<div class="rows">${list.map(b => `
      <div class="set-row"><div><div class="k">${esc(b.label || 'sem nome')}</div>
        <div class="d">criado ${quando(b.created)} · ${b.claimed ? `em uso${b.last ? ', último acesso ' + quando(b.last) : ''}` : 'aguardando o primeiro acesso'}</div></div>
        <span style="display:flex;gap:6px"><button class="chip sm" data-qr="${b.book}" data-l="${esc(b.label || '')}">QR</button>
        <button class="chip sm" data-del="${b.book}" data-l="${esc(b.label || 'sem nome')}">Remover</button></span></div>`).join('')}</div>
      <p class="note">Remover apaga o convite e manda o arquivo do orçamento para a lixeira do seu Drive (fica lá por 30 dias).</p>`
    : '<div class="empty"><div class="e2">Nenhum orçamento separado criado ainda.</div></div>';
  $('#sh-body').querySelectorAll('[data-qr]').forEach(b => b.onclick = () => mostrarConvite(b.dataset.qr, b.dataset.l));
  $('#sh-body').querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
    if (!confirm(`Remover o orçamento "${b.dataset.l}"? Quem usa perde o acesso, e o arquivo vai para a lixeira do seu Drive.`)) return;
    try { await scriptCall({ action: 'delbook', book: b.dataset.del }); toast('Orçamento removido.'); openBooks(); }
    catch (e) { toast(String(e.message || e).slice(0, 120)); }
  });
}

/* chegou por um convite: liga o script e pede a senha (ou cria um orçamento novo) */
function readInvite() {
  const m = location.hash.match(/^#c=([\w-]+)/);
  if (!m) return false;
  history.replaceState(null, '', location.pathname + location.search);
  let inv;
  try { inv = JSON.parse(b64d(m[1])); } catch (e) { inv = null; }
  const book = inv?.b || '';
  if (!inv || !SCRIPT_RE.test(inv.u || '') || (book && !BOOK_RE.test(book))) { toast('Convite inválido.'); return false; }

  const recs = Object.values(DB.recs);
  const soExemplo = recs.every(r => String(r.id).startsWith('seed-') && r.updatedAt === 1);
  const outro = CFG.scriptUrl !== inv.u || (CFG.book || '') !== book;
  if (!outro && CFG.pass) { toast('Este aparelho já está ligado a esse orçamento.'); return false; }
  if (outro && recs.length && !soExemplo) {
    if (!confirm('Este aparelho já tem um orçamento. Abrir o convite troca de orçamento e tira os dados daqui deste aparelho (eles continuam guardados no servidor do orçamento atual). Continuar?')) return false;
    DB.recs = {}; saveDB();
  } else if (!inv.nb && recs.length && soExemplo) {
    /* entrar num orçamento que já existe: as contas e categorias vêm de lá */
    DB.recs = {}; saveDB();
  }
  if (inv.nb) seed();   /* orçamento novo começa com contas e categorias de exemplo */
  if (outro) { CFG.scriptUrl = inv.u; CFG.book = book; CFG.pass = ''; CFG.lastSeq = 0; CFG.pushedAt = 0; }

  if (inv.nb) { saveCfg(); askNewBook(); return true; }
  if (Array.isArray(inv.p) && inv.p.length) CFG.people = inv.p.map(String);
  if (inv.w && CFG.people.includes(inv.w)) { CFG.who = inv.w; CFG.deviceName = 'Celular ' + inv.w; }
  saveCfg();
  askPass(`Olá${inv.w ? ', ' + inv.w : ''}! Digite a senha da Caderneta para trazer os dados.`);
  return true;
}
function askPass(msg) {
  openSheet({
    title: 'Senha', right: 'Entrar',
    html: `<p class="note" style="margin:0 2px 10px;font-size:12.5px">${esc(msg)}</p>
      <div class="field"><input id="ask" type="password" autocomplete="current-password"></div><div style="height:6px"></div>`,
    onRight: () => {
      const v = $('#ask').value.trim(); if (!v) return;
      CFG.pass = v; saveCfg(); closeSheet(); sync({ interactive: true });
    },
    after: () => setTimeout(() => $('#ask').focus(), 120)
  });
}
/* convite de orçamento separado: a pessoa escolhe o nome e cria a senha */
function askNewBook() {
  openSheet({
    title: 'Seu orçamento', right: 'Começar', onRight: ok,
    html: `<p class="note" style="margin:0 2px 12px;font-size:12.5px">Você recebeu um convite para um orçamento só seu na Caderneta.
        Escolha seu nome e crie uma senha. Para dividir com alguém, mande o mesmo convite e use a mesma senha no outro celular.</p>
      <div class="field"><label>Seu nome</label><input id="nb-nome" autocomplete="given-name" autocapitalize="words"></div>
      <div class="field"><label>Senha (mínimo 6 caracteres)</label><input id="nb-p1" type="password" autocomplete="new-password"></div>
      <div class="field"><label>Repita a senha</label><input id="nb-p2" type="password" autocomplete="new-password"></div>
      <p class="note">Se este orçamento já tem senha (criada em outro celular), use a mesma. Os dados ficam num arquivo separado,
        no Google Drive de quem enviou o convite.</p>
      <button class="btn" id="nb-ok">Começar</button><div style="height:6px"></div>`,
    after: () => { $('#nb-ok').onclick = ok; setTimeout(() => $('#nb-nome').focus(), 120); }
  });
  function ok() {
    const nome = $('#nb-nome').value.trim(), p1 = $('#nb-p1').value, p2 = $('#nb-p2').value;
    if (!nome) return toast('Diga seu nome.');
    if (p1.length < 6) return toast('A senha precisa ter pelo menos 6 caracteres.');
    if (p1 !== p2) return toast('As senhas não conferem.');
    CFG.people = [nome]; CFG.who = nome; CFG.deviceName = 'Celular ' + nome; CFG.pass = p1;
    saveCfg(); closeSheet(); render(); sync({ interactive: true });
  }
}

/* ========================= boot ========================= */
loadLocal();
applyTheme();
seed();

document.querySelectorAll('nav.tabs button[data-tab]').forEach(b => b.onclick = () => go(b.dataset.tab));
$('#fab').onclick = () => openEntry(null);
$('#gear').onclick = () => go('ajustes');
$('#mprev').onclick = () => { state.ym = shiftYM(state.ym, -1); state.selDay = 0; render(); };
$('#mnext').onclick = () => { state.ym = shiftYM(state.ym, 1); state.selDay = 0; render(); };
addEventListener('scroll', () => $('header.top').classList.toggle('stuck', scrollY > 6), { passive: true });
addEventListener('keydown', e => { if (e.key === 'Escape') closeSheet(); });

const invited = readInvite();
render();

if ('serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => { }));
if (CFG.scriptUrl) {
  if (!invited) setTimeout(() => sync(), 1200);
  addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
}
