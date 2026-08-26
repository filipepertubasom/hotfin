/* Caderneta — controle financeiro do casal.
   Dados moram no celular (localStorage). O Google Drive é só a caixa de correio
   entre os aparelhos: cada aparelho escreve o SEU arquivo e lê os dos outros. */

'use strict';

/* ========================= util ========================= */
const $ = (s, r = document) => r.querySelector(s);
const uid = () => (crypto.randomUUID ? crypto.randomUUID()
  : 'x' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10));
const now = () => Date.now();
const esc = s => String(s ?? '').replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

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

const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const ymOf = iso => iso.slice(0, 7);
const dayOf = iso => +iso.slice(8, 10);
const parseISO = iso => new Date(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
const daysInMonth = ym => new Date(+ym.slice(0, 4), +ym.slice(5, 7), 0).getDate();
const shiftYM = (ym, n) => {
  const d = new Date(+ym.slice(0, 4), +ym.slice(5, 7) - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};
const ymLabel = ym => `${MES[+ym.slice(5, 7) - 1]} ${ym.slice(0, 4)}`;
const ymShort = ym => `${MES[+ym.slice(5, 7) - 1].slice(0, 3)}/${ym.slice(2, 4)}`;
const dateLabel = iso => {
  const d = parseISO(iso);
  if (iso === todayISO()) return 'hoje';
  const y = new Date(); y.setDate(y.getDate() - 1);
  const yi = `${y.getFullYear()}-${String(y.getMonth() + 1).padStart(2, '0')}-${String(y.getDate()).padStart(2, '0')}`;
  if (iso === yi) return 'ontem';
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
const LS_DB = 'caderneta.db.v1';
const LS_CFG = 'caderneta.cfg.v1';

/* Cada registro: {id, t:'tx'|'acct'|'cat'|'bud', updatedAt, deleted, ...campos} */
let DB = { recs: {} };
let CFG = {
  deviceId: '', deviceName: '', who: 'Filipe', people: ['Filipe', 'Mariana'],
  clientId: '', folderId: '', folderName: 'Caderneta', lastSync: 0, autoSync: true
};

function loadLocal() {
  try { DB = JSON.parse(localStorage.getItem(LS_DB)) || { recs: {} }; } catch (e) { DB = { recs: {} }; }
  if (!DB.recs) DB.recs = {};
  try { Object.assign(CFG, JSON.parse(localStorage.getItem(LS_CFG)) || {}); } catch (e) { }
  if (!CFG.deviceId) { CFG.deviceId = uid().slice(0, 8); saveCfg(); }
  if (!CFG.deviceName) { CFG.deviceName = 'Celular'; saveCfg(); }
}
const saveDB = () => localStorage.setItem(LS_DB, JSON.stringify(DB));
const saveCfg = () => localStorage.setItem(LS_CFG, JSON.stringify(CFG));

function put(rec) {
  rec.updatedAt = now();
  if (!rec.id) rec.id = uid();
  DB.recs[rec.id] = rec;
  saveDB();
  scheduleSync();
  return rec;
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
const cats = k => all('cat').filter(c => !k || c.kind === k).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
const acctName = id => byId(id)?.name || '—';
const catName = id => byId(id)?.name || 'Sem categoria';

/* ---------- sementes ---------- */
function seed() {
  if (Object.keys(DB.recs).length) return;
  const mk = (t, o) => { const r = { id: uid(), t, updatedAt: now(), deleted: false, ...o }; DB.recs[r.id] = r; return r; };
  ['Dinheiro', 'Conta corrente'].forEach((n, i) =>
    mk('acct', { name: n, kind: 'conta', ord: i, openCents: 0 }));
  mk('acct', { name: 'Cartão de crédito', kind: 'cartao', ord: 2, closeDay: 28, dueDay: 5, limitCents: 0 });
  ['Mercado', 'Restaurante', 'Transporte', 'Combustível', 'Moradia', 'Contas de casa',
    'Saúde', 'Educação', 'Lazer', 'Assinaturas', 'Vestuário', 'Pets', 'Presentes', 'Outros']
    .forEach(n => mk('cat', { name: n, kind: 'out', budgetCents: 0 }));
  ['Salário', 'Extra', 'Reembolso', 'Rendimento'].forEach(n => mk('cat', { name: n, kind: 'in' }));
  saveDB();
}

/* ========================= merge ========================= */
/* União por id, vence o updatedAt maior. Sem conflito de escrita porque
   cada aparelho só escreve o próprio arquivo. */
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

/* ========================= Google Drive ========================= */
const SCOPE = 'https://www.googleapis.com/auth/drive';
let tokenClient = null, accessToken = null, tokenExp = 0;
let syncing = false, syncTimer = null;

const driveReady = () => !!(CFG.clientId && window.google?.accounts?.oauth2);

function initToken() {
  if (!driveReady() || tokenClient) return;
  tokenClient = google.accounts.oauth2.initTokenClient({
    client_id: CFG.clientId,
    scope: SCOPE,
    callback: () => { }
  });
}

function getToken({ interactive }) {
  return new Promise((resolve, reject) => {
    if (accessToken && now() < tokenExp - 60000) return resolve(accessToken);
    initToken();
    if (!tokenClient) return reject(new Error('Configure o ID do cliente do Google em Ajustes.'));
    tokenClient.callback = resp => {
      if (resp.error) return reject(new Error(resp.error_description || resp.error));
      accessToken = resp.access_token;
      tokenExp = now() + (resp.expires_in || 3600) * 1000;
      resolve(accessToken);
    };
    try {
      tokenClient.requestAccessToken({ prompt: interactive ? 'consent' : '' });
    } catch (e) { reject(e); }
  });
}

async function api(url, opts = {}) {
  const t = await getToken({ interactive: false });
  const r = await fetch(url, {
    ...opts,
    headers: { Authorization: 'Bearer ' + t, ...(opts.headers || {}) }
  });
  if (r.status === 401) { accessToken = null; throw new Error('Sessão do Google expirou. Toque em Conectar.'); }
  if (!r.ok) throw new Error('Drive ' + r.status + ': ' + (await r.text()).slice(0, 140));
  return r;
}

async function findFolder() {
  if (CFG.folderId) return CFG.folderId;
  const q = encodeURIComponent(
    `name='${CFG.folderName.replace(/'/g, "\\'")}' and mimeType='application/vnd.google-apps.folder' and trashed=false`);
  const r = await api(`https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)&pageSize=10`);
  const j = await r.json();
  if (j.files?.length) { CFG.folderId = j.files[0].id; saveCfg(); return CFG.folderId; }
  const c = await api('https://www.googleapis.com/drive/v3/files?fields=id', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: CFG.folderName, mimeType: 'application/vnd.google-apps.folder' })
  });
  CFG.folderId = (await c.json()).id; saveCfg();
  return CFG.folderId;
}

async function listFiles(folderId) {
  const q = encodeURIComponent(`'${folderId}' in parents and trashed=false and mimeType='application/json'`);
  const r = await api(`https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name,modifiedTime)&pageSize=100`);
  return (await r.json()).files || [];
}

function multipart(meta, body) {
  const b = '-----caderneta' + Math.random().toString(36).slice(2);
  const payload =
    `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n` +
    `--${b}\r\nContent-Type: application/json\r\n\r\n${body}\r\n--${b}--`;
  return { boundary: b, payload };
}

async function pushMine(folderId, files) {
  const name = `caderneta-${CFG.deviceId}.json`;
  const body = JSON.stringify({
    device: CFG.deviceId, deviceName: CFG.deviceName, at: now(),
    recs: Object.values(DB.recs)
  });
  const existing = files.find(f => f.name === name);
  if (existing) {
    await api(`https://www.googleapis.com/upload/drive/v3/files/${existing.id}?uploadType=media`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body
    });
  } else {
    const { boundary, payload } = multipart({ name, parents: [folderId], mimeType: 'application/json' }, body);
    await api('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart', {
      method: 'POST',
      headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
      body: payload
    });
  }
}

async function sync({ interactive = false } = {}) {
  if (syncing) return;
  if (!CFG.clientId) { if (interactive) toast('Falta o ID do cliente do Google.'); return; }
  syncing = true; paintSyncState();
  try {
    if (interactive) { accessToken = null; await getToken({ interactive: true }); }
    else await getToken({ interactive: false });

    const folderId = await findFolder();
    const files = await listFiles(folderId);
    let pulled = 0;
    for (const f of files) {
      if (f.name === `caderneta-${CFG.deviceId}.json`) continue;
      if (!f.name.startsWith('caderneta-')) continue;
      const r = await api(`https://www.googleapis.com/drive/v3/files/${f.id}?alt=media`);
      const j = await r.json();
      if (Array.isArray(j.recs)) pulled += mergeRecs(j.recs);
    }
    await pushMine(folderId, files);
    CFG.lastSync = now(); saveCfg();
    if (pulled) { render(); toast(`Sincronizado — ${pulled} atualizaç${pulled > 1 ? 'ões' : 'ão'} recebida${pulled > 1 ? 's' : ''}.`); }
    else if (interactive) toast('Sincronizado.');
  } catch (e) {
    console.error(e);
    if (interactive || String(e.message).includes('expirou')) toast(e.message);
  } finally {
    syncing = false; paintSyncState();
  }
}

function scheduleSync() {
  if (!CFG.autoSync || !CFG.clientId) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => sync(), 15000);
}
function paintSyncState() { if (state.tab === 'ajustes') renderAjustes(); }

/* ========================= cálculos ========================= */
function txOfMonth(ym) {
  return txs().filter(t => ymOf(t.date) === ym)
    .sort((a, b) => b.date.localeCompare(a.date) || b.updatedAt - a.updatedAt);
}
function totals(list) {
  let i = 0, o = 0;
  for (const t of list) { if (t.kind === 'in') i += t.cents; else if (t.kind === 'out') o += t.cents; }
  return { in: i, out: o, net: i - o };
}
/* saldo de uma conta: aporte inicial + entradas - saídas (transferências entram/saem) */
function acctBalance(id) {
  const a = byId(id); if (!a) return 0;
  let b = a.openCents || 0;
  for (const t of txs()) {
    if (t.kind === 'in' && t.acct === id) b += t.cents;
    if (t.kind === 'out' && t.acct === id) b -= t.cents;
    if (t.kind === 'xfer') { if (t.acct === id) b -= t.cents; if (t.to === id) b += t.cents; }
  }
  return b;
}
/* competência da fatura: gastos até o dia de fechamento caem na fatura do mês */
function faturaYM(a, iso) {
  const close = a.closeDay || 28;
  return dayOf(iso) <= close ? ymOf(iso) : shiftYM(ymOf(iso), 1);
}
function faturaTotal(a, ym) {
  let s = 0;
  for (const t of txs()) {
    if (t.acct !== a.id) continue;
    if (faturaYM(a, t.date) !== ym) continue;
    if (t.kind === 'out') s += t.cents; else if (t.kind === 'in') s -= t.cents;
  }
  return s;
}

/* ========================= navegação ========================= */
const state = { tab: 'mes', ym: todayISO().slice(0, 7), selDay: 0, who: 'todos', q: '' };

const TITLES = { mes: 'Mês', extrato: 'Extrato', contas: 'Contas', ajustes: 'Ajustes' };

function go(tab) {
  state.tab = tab;
  document.querySelectorAll('nav.tabs button[data-tab]').forEach(b =>
    b.setAttribute('aria-current', b.dataset.tab === tab ? 'page' : 'false'));
  document.querySelectorAll('.view').forEach(v => v.classList.remove('on'));
  $('#v-' + tab).classList.add('on');
  $('#vtitle').textContent = TITLES[tab];
  $('#monthbar').classList.toggle('hide', tab === 'ajustes');
  window.scrollTo({ top: 0 });
  render();
}

function render() {
  if (state.tab === 'mes') renderMes();
  else if (state.tab === 'extrato') renderExtrato();
  else if (state.tab === 'contas') renderContas();
  else renderAjustes();
  $('#mlabel').textContent = ymLabel(state.ym).replace(/^./, c => c.toUpperCase());
}

/* ========================= view: mês ========================= */
function renderMes() {
  const list = txOfMonth(state.ym);
  const t = totals(list);
  const dim = daysInMonth(state.ym);

  const perDay = Array.from({ length: dim + 1 }, () => ({ i: 0, o: 0 }));
  for (const x of list) {
    const d = dayOf(x.date);
    if (x.kind === 'in') perDay[d].i += x.cents;
    else if (x.kind === 'out') perDay[d].o += x.cents;
  }
  const peak = Math.max(1, ...perDay.map(d => Math.max(d.i, d.o)));
  const H = 20;
  const td = todayISO();
  const isCur = ymOf(td) === state.ym;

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

  /* categorias por gasto */
  const byCat = {};
  for (const x of list) if (x.kind === 'out') byCat[x.cat] = (byCat[x.cat] || 0) + x.cents;
  const catRows = Object.entries(byCat).sort((a, b) => b[1] - a[1]);

  const catHTML = catRows.length ? catRows.map(([cid, v]) => {
    const c = byId(cid);
    const bud = c?.budgetCents || 0;
    const pct = bud ? Math.min(100, Math.round(v / bud * 100)) : Math.round(v / Math.max(1, t.out) * 100);
    const over = bud && v > bud;
    return `<div class="catline">
      <div class="h"><span class="nm">${esc(catName(cid))}</span><span class="vv">${money(v)}</span></div>
      <div class="track"><i style="width:${pct}%" class="${over ? 'over' : ''}"></i></div>
      <div class="sub">${bud
        ? (over ? `${money(v - bud)} acima do limite de ${money(bud)}` : `${pct}% do limite de ${money(bud)}`)
        : `${pct}% dos gastos do mês`}</div>
    </div>`;
  }).join('') : `<div class="empty"><div class="e1">Mês em branco</div><div class="e2">Toque no + para lançar o primeiro gasto.</div></div>`;

  const recent = list.slice(0, 5);

  $('#v-mes').innerHTML = `
    <div class="card hero">
      <div class="lbl">Resultado de ${ymLabel(state.ym)}</div>
      <div class="big num ${t.net < 0 ? 'neg' : 'pos'}">${money(t.net)}</div>
      <div class="split">
        <div class="in-b"><div class="k">Entrou</div><div class="v">${money(t.in)}</div></div>
        <div class="out-b"><div class="k">Saiu</div><div class="v">${money(t.out)}</div></div>
        <div><div class="k">Por dia</div><div class="v">${moneyShort(Math.round(t.out / (isCur ? dayOf(td) : dim)))}</div></div>
      </div>
      <div class="fita-wrap">
        <div class="fita" id="fita">${fita}</div>
        <div class="note" id="fita-note">${state.selDay
      ? `Dia ${state.selDay}: ${money(perDay[state.selDay].o)} em gastos · <button class="link" id="clear-day" style="color:var(--slate);font-weight:600">ver tudo</button>`
      : 'Cada coluna é um dia. Toque para filtrar o extrato.'}</div>
      </div>
    </div>

    <div class="sect">
      <div class="sect-h"><h2>Para onde foi</h2><span class="link">${catRows.length} categoria${catRows.length === 1 ? '' : 's'}</span></div>
      <div class="rows">${catHTML}</div>
    </div>

    ${recent.length ? `<div class="sect">
      <div class="sect-h"><h2>Últimos lançamentos</h2><button class="link" id="see-all">ver extrato</button></div>
      <div class="rows">${recent.map(rowTx).join('')}</div>
    </div>` : ''}
  `;

  const fitaEl = $('#fita');
  fitaEl?.querySelectorAll('.day').forEach(b => b.onclick = () => {
    const d = +b.dataset.day;
    state.selDay = state.selDay === d ? 0 : d;
    renderMes();
  });
  if (isCur && !state.selDay && fitaEl) {
    const el = fitaEl.querySelector('.today');
    if (el) fitaEl.scrollLeft = Math.max(0, el.offsetLeft - fitaEl.clientWidth / 2);
  }
  $('#clear-day')?.addEventListener('click', () => { state.selDay = 0; renderMes(); });
  $('#see-all')?.addEventListener('click', () => go('extrato'));
  $('#v-mes').querySelectorAll('.row[data-id]').forEach(r =>
    r.onclick = () => openEntry(byId(r.dataset.id)));
}

function rowTx(x) {
  const sign = x.kind === 'in' ? 'i' : x.kind === 'out' ? 'o' : '';
  const label = x.kind === 'xfer' ? `${acctName(x.acct)} → ${acctName(x.to)}` : catName(x.cat);
  const sub = [x.note, x.kind === 'xfer' ? '' : acctName(x.acct), x.who].filter(Boolean).join(' · ');
  const pre = x.kind === 'in' ? '+' : x.kind === 'out' ? '−' : '';
  return `<button class="row" data-id="${x.id}">
    <span class="ic ${sign}">${x.kind === 'in' ? '↓' : x.kind === 'out' ? '↑' : '⇄'}</span>
    <span class="mid"><span class="t1">${esc(label)}</span><span class="t2">${esc(sub)}</span></span>
    <span class="amt ${sign}">${pre}${bare(x.cents)}</span>
  </button>`;
}

/* ========================= view: extrato ========================= */
function renderExtrato() {
  let list = txOfMonth(state.ym);
  if (state.selDay) list = list.filter(x => dayOf(x.date) === state.selDay);
  if (state.who !== 'todos') list = list.filter(x => x.who === state.who);
  if (state.q) {
    const q = state.q.toLowerCase();
    list = list.filter(x => (x.note || '').toLowerCase().includes(q)
      || catName(x.cat).toLowerCase().includes(q)
      || acctName(x.acct).toLowerCase().includes(q));
  }

  const groups = {};
  for (const x of list) (groups[x.date] ||= []).push(x);

  const people = ['todos', ...CFG.people];
  const chips = people.map(p =>
    `<button class="chip" data-who="${esc(p)}" aria-pressed="${state.who === p}">${p === 'todos' ? 'Todos' : esc(p)}</button>`).join('')
    + (state.selDay ? `<button class="chip" data-clearday aria-pressed="true">Dia ${state.selDay} ✕</button>` : '');

  const body = Object.keys(groups).length ? Object.entries(groups).map(([d, arr]) => {
    const tt = totals(arr);
    return `<div class="daysep"><span>${dateLabel(d)}</span><span class="s">${tt.net >= 0 ? '+' : '−'}${money(Math.abs(tt.net))}</span></div>
      <div class="rows">${arr.map(rowTx).join('')}</div>`;
  }).join('') : `<div class="empty"><div class="e1">Nada por aqui</div><div class="e2">Nenhum lançamento com esses filtros.</div></div>`;

  const t = totals(list);
  $('#v-extrato').innerHTML = `
    <div class="field" style="margin-top:6px">
      <input id="q" type="search" placeholder="Buscar por categoria, conta ou observação" value="${esc(state.q)}">
    </div>
    <div class="chips">${chips}</div>
    <div class="card" style="display:flex;justify-content:space-between;align-items:center">
      <span style="font-size:13px;color:var(--muted)">${list.length} lançamento${list.length === 1 ? '' : 's'}</span>
      <span class="num" style="font-size:15px;font-weight:500">${money(t.net)}</span>
    </div>
    ${body}`;

  const q = $('#q');
  q.oninput = () => { state.q = q.value; const p = q.selectionStart; renderExtrato(); const n = $('#q'); n.focus(); n.setSelectionRange(p, p); };
  $('#v-extrato').querySelectorAll('[data-who]').forEach(b =>
    b.onclick = () => { state.who = b.dataset.who; renderExtrato(); });
  $('#v-extrato').querySelector('[data-clearday]')?.addEventListener('click',
    () => { state.selDay = 0; renderExtrato(); });
  $('#v-extrato').querySelectorAll('.row[data-id]').forEach(r =>
    r.onclick = () => openEntry(byId(r.dataset.id)));
}

/* ========================= view: contas ========================= */
function renderContas() {
  const list = accts();
  const rows = list.map(a => {
    if (a.kind === 'cartao') {
      const f = faturaTotal(a, state.ym);
      const pct = a.limitCents ? Math.min(100, Math.round(f / a.limitCents * 100)) : 0;
      return `<button class="row" data-acct="${a.id}">
        <span class="ic">▭</span>
        <span class="mid"><span class="t1">${esc(a.name)}</span>
          <span class="t2">fatura ${ymShort(state.ym)} · fecha dia ${a.closeDay || 28}, vence dia ${a.dueDay || 5}${a.limitCents ? ` · ${pct}% do limite` : ''}</span></span>
        <span class="amt o">${bare(f)}</span></button>`;
    }
    const b = acctBalance(a.id);
    return `<button class="row" data-acct="${a.id}">
      <span class="ic">${a.name.toLowerCase().includes('dinheiro') ? '◈' : '▤'}</span>
      <span class="mid"><span class="t1">${esc(a.name)}</span><span class="t2">saldo atual</span></span>
      <span class="amt ${b < 0 ? 'o' : ''}">${bare(b)}</span></button>`;
  }).join('');

  const patrimonio = list.filter(a => a.kind !== 'cartao').reduce((s, a) => s + acctBalance(a.id), 0);
  const faturas = list.filter(a => a.kind === 'cartao').reduce((s, a) => s + faturaTotal(a, state.ym), 0);

  $('#v-contas').innerHTML = `
    <div class="card hero">
      <div class="lbl">Saldo somado das contas</div>
      <div class="big num ${patrimonio < 0 ? 'neg' : ''}">${money(patrimonio)}</div>
      <div class="split">
        <div class="out-b"><div class="k">Faturas ${ymShort(state.ym)}</div><div class="v">${money(faturas)}</div></div>
        <div><div class="k">Sobra</div><div class="v">${money(patrimonio - faturas)}</div></div>
      </div>
    </div>
    <div class="sect">
      <div class="sect-h"><h2>Suas contas</h2></div>
      <div class="rows">${rows || '<div class="empty"><div class="e2">Nenhuma conta cadastrada.</div></div>'}</div>
    </div>
    <div class="sect"><button class="btn ghost" id="add-acct">Adicionar conta ou cartão</button></div>`;

  $('#v-contas').querySelectorAll('[data-acct]').forEach(b =>
    b.onclick = () => openAcct(byId(b.dataset.acct)));
  $('#add-acct').onclick = () => openAcct(null);
}

/* ========================= view: ajustes ========================= */
function renderAjustes() {
  const ok = !!CFG.clientId;
  const last = CFG.lastSync
    ? new Date(CFG.lastSync).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
    : 'nunca';
  const nRec = Object.keys(DB.recs).length;

  $('#v-ajustes').innerHTML = `
    <div class="sect" style="margin-top:8px">
      <div class="sect-h"><h2>Sincronizar com o Drive</h2></div>
      <div class="rows">
        <div class="set-row">
          <div><div class="k"><span class="dot ${syncing ? '' : ok ? 'ok' : 'err'}"></span>${syncing ? 'Sincronizando' : ok ? 'Configurado' : 'Não configurado'}</div>
            <div class="d">Última troca: ${last}</div></div>
          ${syncing ? '<span class="spin"></span>' : ''}
        </div>
        <button class="set-row" id="s-client">
          <div><div class="k">ID do cliente Google</div><div class="d">OAuth do seu projeto</div></div>
          <span class="v">${CFG.clientId ? CFG.clientId.slice(0, 12) + '…' : 'definir'}</span>
        </button>
        <button class="set-row" id="s-folder">
          <div><div class="k">Pasta no Drive</div><div class="d">${CFG.folderId ? 'ID salvo' : 'será criada na 1ª sincronização'}</div></div>
          <span class="v">${esc(CFG.folderName)}</span>
        </button>
        <button class="set-row" id="s-device">
          <div><div class="k">Nome deste aparelho</div><div class="d">aparece no nome do arquivo</div></div>
          <span class="v">${esc(CFG.deviceName)}</span>
        </button>
        <button class="set-row" id="s-auto">
          <div><div class="k">Sincronizar sozinho</div><div class="d">15s depois de cada alteração</div></div>
          <span class="v">${CFG.autoSync ? 'ligado' : 'desligado'}</span>
        </button>
      </div>
      <div style="margin-top:10px">
        <button class="btn" id="s-sync">${syncing ? 'Sincronizando…' : 'Sincronizar agora'}</button>
        <button class="btn ghost" id="s-connect">Reconectar conta Google</button>
      </div>
      <p class="note">Os dados ficam no aparelho. O Drive guarda uma cópia por aparelho, e cada um lê a do outro. Compartilhe a pasta <b>${esc(CFG.folderName)}</b> com a Mariana como editora para os dois verem tudo.</p>
    </div>

    <div class="sect">
      <div class="sect-h"><h2>Quem lança</h2></div>
      <div class="rows">
        <button class="set-row" id="s-people">
          <div><div class="k">Pessoas</div><div class="d">usadas na hora de lançar</div></div>
          <span class="v">${CFG.people.map(esc).join(', ')}</span>
        </button>
        <button class="set-row" id="s-who">
          <div><div class="k">Padrão neste aparelho</div><div class="d">já vem marcado</div></div>
          <span class="v">${esc(CFG.who)}</span>
        </button>
      </div>
    </div>

    <div class="sect">
      <div class="sect-h"><h2>Categorias e limites</h2></div>
      <div class="rows">
        <button class="set-row" id="s-cats-out">
          <div><div class="k">Categorias de gasto</div><div class="d">e o limite mensal de cada uma</div></div>
          <span class="v">${cats('out').length}</span>
        </button>
        <button class="set-row" id="s-cats-in">
          <div><div class="k">Categorias de entrada</div><div class="d">salário, extras, reembolsos</div></div>
          <span class="v">${cats('in').length}</span>
        </button>
      </div>
    </div>

    <div class="sect">
      <div class="sect-h"><h2>Backup</h2></div>
      <div class="rows">
        <div class="set-row"><div><div class="k">Registros guardados</div>
          <div class="d">lançamentos, contas, categorias</div></div><span class="v">${nRec}</span></div>
      </div>
      <div style="margin-top:10px">
        <button class="btn ghost" id="s-export">Baixar cópia em JSON</button>
        <button class="btn ghost" id="s-import">Restaurar de um arquivo</button>
        <button class="btn danger" id="s-wipe">Apagar tudo deste aparelho</button>
      </div>
      <p class="note">Apagar aqui não apaga do Drive: na próxima sincronização os dados voltam. Para zerar de verdade, apague também os arquivos da pasta no Drive.</p>
    </div>`;

  $('#s-client').onclick = () => askText('ID do cliente Google', CFG.clientId,
    'termina em .apps.googleusercontent.com', v => { CFG.clientId = v.trim(); tokenClient = null; accessToken = null; saveCfg(); renderAjustes(); });
  $('#s-folder').onclick = () => openFolder();
  $('#s-device').onclick = () => askText('Nome deste aparelho', CFG.deviceName,
    'ex.: Celular do Filipe', v => { CFG.deviceName = v.trim() || 'Celular'; saveCfg(); renderAjustes(); });
  $('#s-auto').onclick = () => { CFG.autoSync = !CFG.autoSync; saveCfg(); renderAjustes(); };
  $('#s-sync').onclick = () => sync({ interactive: false });
  $('#s-connect').onclick = () => sync({ interactive: true });
  $('#s-people').onclick = () => askText('Pessoas', CFG.people.join(', '), 'separe por vírgula', v => {
    const p = v.split(',').map(s => s.trim()).filter(Boolean);
    if (p.length) { CFG.people = p; if (!p.includes(CFG.who)) CFG.who = p[0]; saveCfg(); renderAjustes(); }
  });
  $('#s-who').onclick = () => {
    const i = CFG.people.indexOf(CFG.who);
    CFG.who = CFG.people[(i + 1) % CFG.people.length]; saveCfg(); renderAjustes();
  };
  $('#s-cats-out').onclick = () => openCats('out');
  $('#s-cats-in').onclick = () => openCats('in');
  $('#s-export').onclick = doExport;
  $('#s-import').onclick = doImport;
  $('#s-wipe').onclick = () => {
    if (confirm('Apagar todos os dados deste aparelho? Se a sincronização estiver ligada, eles voltam do Drive.')) {
      localStorage.removeItem(LS_DB); DB = { recs: {} }; seed(); render(); toast('Dados apagados.');
    }
  };
}

/* ========================= sheet genérico ========================= */
let sheetStack = null;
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
  after?.();
}
function closeSheet() {
  $('#scrim').classList.remove('on');
  $('#sheet').classList.remove('on');
  document.body.style.overflow = '';
  sheetStack = null;
}
$('#scrim').onclick = closeSheet;

function askText(title, value, hint, onSave) {
  openSheet({
    title, right: 'Salvar',
    html: `<div class="field"><input id="ask" value="${esc(value)}" autocomplete="off"><p class="note">${esc(hint)}</p></div>`,
    onRight: () => { onSave($('#ask').value); closeSheet(); },
    after: () => setTimeout(() => $('#ask').focus(), 120)
  });
}

/* ========================= lançar / editar ========================= */
let draft = null;

function openEntry(existing) {
  const d = todayISO();
  draft = existing
    ? { ...existing }
    : {
      id: null, t: 'tx', kind: 'out', cents: 0, date: d,
      cat: cats('out')[0]?.id || '', acct: accts()[0]?.id || '',
      to: '', who: CFG.who, note: '', deleted: false
    };
  if (state.selDay && !existing) {
    draft.date = `${state.ym}-${String(state.selDay).padStart(2, '0')}`;
  } else if (!existing && ymOf(d) !== state.ym) {
    draft.date = `${state.ym}-01`;
  }
  existing ? stepDetails(true) : stepAmount();
}

function stepAmount() {
  const kinds = [['out', 'Despesa', 'o'], ['in', 'Receita', 'i'], ['xfer', 'Transferência', '']];
  openSheet({
    title: draft.id ? 'Alterar valor' : 'Novo lançamento',
    right: 'Próximo',
    onRight: goDetails,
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
        if (draft.kind === 'in' && !cats('in').some(c => c.id === draft.cat)) draft.cat = cats('in')[0]?.id || '';
        if (draft.kind === 'out' && !cats('out').some(c => c.id === draft.cat)) draft.cat = cats('out')[0]?.id || '';
        stepAmount();
      });
      $('#pad').querySelectorAll('[data-n]').forEach(b => b.onclick = () => {
        const n = b.dataset.n;
        if (n === 'del') draft.cents = Math.floor(draft.cents / 10);
        else draft.cents = Math.min(99999999999, draft.cents * (n === '00' ? 100 : 10) + (+n || 0));
        $('#amt').textContent = fmtCents(draft.cents);
        $('#next').disabled = !draft.cents;
        if (navigator.vibrate) navigator.vibrate(8);
      });
      $('#next').onclick = goDetails;
    }
  });
  function goDetails() { if (draft.cents) stepDetails(false); }
}

const fmtCents = c => (c / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function stepDetails(isEdit) {
  const isX = draft.kind === 'xfer';
  const catList = cats(draft.kind === 'in' ? 'in' : 'out');
  openSheet({
    title: isEdit ? 'Editar lançamento' : 'Detalhes',
    left: isEdit ? 'Fechar' : 'Voltar',
    onLeft: isEdit ? closeSheet : stepAmount,
    right: 'Salvar',
    onRight: saveDraft,
    html: `
      <button id="amt-edit" style="display:block;width:100%;text-align:center;padding:4px 0 16px">
        <span class="cur num" style="font-size:14px;color:var(--muted)">R$</span>
        <div class="num ${draft.kind === 'in' ? 'i' : draft.kind === 'out' ? 'o' : ''}"
          style="font-size:36px;font-weight:600;letter-spacing:-.03em;${draft.kind === 'in' ? 'color:var(--in)' : draft.kind === 'out' ? 'color:var(--out)' : ''}">${fmtCents(draft.cents)}</div>
        <span style="font-size:12px;color:var(--muted)">toque para mudar o valor</span>
      </button>

      ${isX ? '' : `<div class="field"><label>Categoria</label>
        <div class="chips" id="catchips">${catList.map(c =>
      `<button class="chip sm" data-cat="${c.id}" aria-pressed="${draft.cat === c.id}">${esc(c.name)}</button>`).join('')}
        <button class="chip sm" id="newcat">+ nova</button></div></div>`}

      <div class="field"><label>${isX ? 'Sai de' : 'Conta'}</label>
        <div class="chips" id="acctchips">${accts().map(a =>
      `<button class="chip sm" data-acct="${a.id}" aria-pressed="${draft.acct === a.id}">${esc(a.name)}</button>`).join('')}</div></div>

      ${isX ? `<div class="field"><label>Entra em</label>
        <div class="chips" id="tochips">${accts().filter(a => a.id !== draft.acct).map(a =>
      `<button class="chip sm" data-to="${a.id}" aria-pressed="${draft.to === a.id}">${esc(a.name)}</button>`).join('')}</div></div>` : ''}

      <div class="field"><label>Quem</label>
        <div class="chips" id="whochips">${CFG.people.map(p =>
      `<button class="chip sm" data-who="${esc(p)}" aria-pressed="${draft.who === p}">${esc(p)}</button>`).join('')}</div></div>

      <div class="grid2">
        <div class="field"><label>Data</label><input type="date" id="f-date" value="${draft.date}"></div>
        <div class="field"><label>Observação</label><input id="f-note" value="${esc(draft.note || '')}" placeholder="opcional"></div>
      </div>

      <button class="btn" id="save">Salvar lançamento</button>
      ${draft.id ? '<button class="btn danger" id="del">Excluir lançamento</button>' : ''}
      <div style="height:8px"></div>`,
    after: () => {
      $('#amt-edit').onclick = stepAmount;
      $('#catchips')?.querySelectorAll('[data-cat]').forEach(b => b.onclick = () => {
        draft.cat = b.dataset.cat; stepDetails(isEdit);
      });
      $('#newcat')?.addEventListener('click', () => askText('Nova categoria', '', 'ex.: Farmácia', v => {
        const n = v.trim(); if (!n) return;
        const r = put({ t: 'cat', name: n, kind: draft.kind === 'in' ? 'in' : 'out', budgetCents: 0, deleted: false });
        draft.cat = r.id; stepDetails(isEdit);
      }));
      $('#acctchips').querySelectorAll('[data-acct]').forEach(b => b.onclick = () => {
        draft.acct = b.dataset.acct; if (draft.to === draft.acct) draft.to = ''; stepDetails(isEdit);
      });
      $('#tochips')?.querySelectorAll('[data-to]').forEach(b => b.onclick = () => {
        draft.to = b.dataset.to; stepDetails(isEdit);
      });
      $('#whochips').querySelectorAll('[data-who]').forEach(b => b.onclick = () => {
        draft.who = b.dataset.who; stepDetails(isEdit);
      });
      $('#save').onclick = saveDraft;
      $('#del')?.addEventListener('click', () => {
        if (confirm('Excluir este lançamento?')) { softDelete(draft.id); closeSheet(); render(); toast('Lançamento excluído.'); }
      });
    }
  });

  function saveDraft() {
    draft.date = $('#f-date').value || todayISO();
    draft.note = $('#f-note').value.trim();
    if (draft.kind === 'xfer' && !draft.to) return toast('Escolha a conta de destino.');
    if (draft.kind !== 'xfer' && !draft.cat) return toast('Escolha uma categoria.');
    if (!draft.cents) return toast('Informe o valor.');
    put(draft);
    closeSheet(); render();
    toast(draft.id ? 'Lançamento salvo.' : 'Lançado.');
  }
}

/* ========================= contas ========================= */
function openAcct(a) {
  const isNew = !a;
  const d = a ? { ...a } : { t: 'acct', name: '', kind: 'conta', openCents: 0, closeDay: 28, dueDay: 5, limitCents: 0, ord: accts().length, deleted: false };
  openSheet({
    title: isNew ? 'Nova conta' : 'Editar conta',
    right: 'Salvar', onRight: save,
    html: `
      <div class="seg" id="aseg">
        <button data-k="conta" aria-pressed="${d.kind === 'conta'}">Conta</button>
        <button data-k="cartao" aria-pressed="${d.kind === 'cartao'}">Cartão de crédito</button>
      </div>
      <div class="field"><label>Nome</label><input id="a-name" value="${esc(d.name)}" placeholder="ex.: Nubank"></div>
      <div id="a-extra"></div>
      <button class="btn" id="a-save">Salvar</button>
      ${isNew ? '' : '<button class="btn danger" id="a-del">Remover conta</button>'}
      <div style="height:8px"></div>`,
    after: () => {
      paintExtra();
      $('#aseg').querySelectorAll('button').forEach(b => b.onclick = () => {
        d.kind = b.dataset.k;
        $('#aseg').querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x.dataset.k === d.kind));
        paintExtra();
      });
      $('#a-save').onclick = save;
      $('#a-del')?.addEventListener('click', () => {
        if (confirm('Remover esta conta? Os lançamentos antigos continuam no extrato.')) {
          softDelete(d.id); closeSheet(); render(); toast('Conta removida.');
        }
      });
    }
  });

  function paintExtra() {
    $('#a-extra').innerHTML = d.kind === 'cartao'
      ? `<div class="grid2">
          <div class="field"><label>Fecha dia</label><input id="a-close" type="number" min="1" max="31" value="${d.closeDay || 28}"></div>
          <div class="field"><label>Vence dia</label><input id="a-due" type="number" min="1" max="31" value="${d.dueDay || 5}"></div>
        </div>
        <div class="field"><label>Limite (R$)</label><input id="a-limit" type="text" inputmode="decimal" value="${d.limitCents ? (d.limitCents / 100).toFixed(2).replace('.', ',') : ''}" placeholder="opcional"></div>`
      : `<div class="field"><label>Saldo inicial (R$)</label>
          <input id="a-open" type="text" inputmode="decimal" value="${d.openCents ? (d.openCents / 100).toFixed(2).replace('.', ',') : ''}" placeholder="0,00">
          <p class="note">O saldo mostrado é este valor mais entradas e menos saídas.</p></div>`;
  }
  function toCents(s) { const n = parseFloat(String(s || '').replace(/\./g, '').replace(',', '.')); return isNaN(n) ? 0 : Math.round(n * 100); }
  function save() {
    d.name = $('#a-name').value.trim();
    if (!d.name) return toast('Dê um nome para a conta.');
    if (d.kind === 'cartao') {
      d.closeDay = Math.min(31, Math.max(1, +$('#a-close').value || 28));
      d.dueDay = Math.min(31, Math.max(1, +$('#a-due').value || 5));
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
          <div class="d">${kind === 'out' ? (c.budgetCents ? 'limite de ' + money(c.budgetCents) + ' por mês' : 'sem limite') : 'entrada'}</div></div>
        <span class="v">editar</span>
      </button>`).join('')}</div>
      ${kind === 'out' ? '<p class="note">O limite mensal aparece como barra na tela do mês. Deixe em branco para não acompanhar.</p>' : ''}
      <div style="height:12px"></div>`,
    after: () => {
      $('#sh-body').querySelectorAll('[data-cat]').forEach(b => b.onclick = () => editCat(byId(b.dataset.cat), kind));
    }
  });
}

function editCat(c, kind) {
  openSheet({
    title: 'Categoria', left: 'Voltar', onLeft: () => openCats(kind),
    right: 'Salvar', onRight: save,
    html: `
      <div class="field"><label>Nome</label><input id="c-name" value="${esc(c.name)}"></div>
      ${kind === 'out' ? `<div class="field"><label>Limite mensal (R$)</label>
        <input id="c-bud" type="text" inputmode="decimal" value="${c.budgetCents ? (c.budgetCents / 100).toFixed(2).replace('.', ',') : ''}" placeholder="sem limite"></div>` : ''}
      <button class="btn" id="c-save">Salvar</button>
      <button class="btn danger" id="c-del">Remover categoria</button>
      <div style="height:8px"></div>`,
    after: () => {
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
    }
    put(c); openCats(kind); render(); toast('Categoria salva.');
  }
}

/* ========================= pasta do Drive ========================= */
function openFolder() {
  openSheet({
    title: 'Pasta no Drive', right: 'Salvar',
    onRight: () => {
      CFG.folderName = ($('#fd-name').value.trim() || 'Caderneta');
      const id = $('#fd-id').value.trim();
      if (id !== CFG.folderId) CFG.folderId = id;
      saveCfg(); closeSheet(); renderAjustes();
    },
    html: `
      <div class="field"><label>Nome da pasta</label><input id="fd-name" value="${esc(CFG.folderName)}"></div>
      <div class="field"><label>ID da pasta</label><input id="fd-id" value="${esc(CFG.folderId)}" placeholder="deixe vazio para procurar pelo nome">
        <p class="note">O ID está na URL da pasta no Drive, depois de <b>/folders/</b>. Preencha aqui quando a pasta foi compartilhada por outra pessoa — assim os dois aparelhos usam exatamente a mesma pasta.</p></div>
      <div style="height:8px"></div>`
  });
}

/* ========================= backup ========================= */
function doExport() {
  const blob = new Blob([JSON.stringify({ app: 'caderneta', v: 1, at: now(), recs: Object.values(DB.recs) }, null, 1)],
    { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `caderneta-${todayISO()}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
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
      const n = mergeRecs(recs);
      render(); toast(`${n} registro${n === 1 ? '' : 's'} restaurado${n === 1 ? '' : 's'}.`);
    } catch (e) { toast('Arquivo não reconhecido.'); }
  };
  i.click();
}

/* ========================= boot ========================= */
loadLocal();
seed();

document.querySelectorAll('nav.tabs button[data-tab]').forEach(b =>
  b.onclick = () => go(b.dataset.tab));
$('#fab').onclick = () => openEntry(null);
$('#mprev').onclick = () => { state.ym = shiftYM(state.ym, -1); state.selDay = 0; render(); };
$('#mnext').onclick = () => { state.ym = shiftYM(state.ym, 1); state.selDay = 0; render(); };
addEventListener('scroll', () => $('header.top').classList.toggle('stuck', scrollY > 6), { passive: true });
addEventListener('keydown', e => { if (e.key === 'Escape') closeSheet(); });

render();

if ('serviceWorker' in navigator) {
  addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => { }));
}
if (CFG.clientId) {
  setTimeout(() => sync(), 1500);
  addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
}
