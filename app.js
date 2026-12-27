/* Caderneta v2 — planejamento e controle financeiro do casal.
   Dados no próprio aparelho. O Apps Script é só o correio entre os celulares.

   Modelo: todo lançamento nasce previsto ou realizado.
   - saldo das contas conta SÓ o realizado
   - a projeção soma o previsto mês a mês
   - gasto no cartão não mexe na conta; quem mexe é o pagamento da fatura */

   
'use strict';

/* a cada publicação: mudar aqui e o nome do cache no sw.js */
const VERSAO = { n: '20', data: '27/12/2026' };
const versaoTexto = () => `Versão ${VERSAO.n} · ${VERSAO.data}`;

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

  /* como cada registro está gravado aqui: é a base para saber o que mudou */
  SHADOW = {};
  for (const r of Object.values(DB.recs)) SHADOW[r.id] = JSON.stringify(r);
  const dj = localStorage.getItem(LS_DIRTY);
  if (dj) { try { DIRTY = JSON.parse(dj) || {}; } catch (e) { DIRTY = {}; } }
  else {
    /* vindo da versão que decidia pelo horário: o que passou do último envio entra na fila */
    DIRTY = {};
    for (const r of Object.values(DB.recs)) if ((r.updatedAt || 0) > (CFG.pushedAt || 0)) DIRTY[r.id] = { at: r.updatedAt || 0, base: null };
    saveDirty();
  }
  try { CONF = JSON.parse(localStorage.getItem(LS_CONF)) || []; } catch (e) { CONF = []; }
}
const saveDB = () => localStorage.setItem(LS_DB, JSON.stringify(DB));
const saveCfg = () => localStorage.setItem(LS_CFG, JSON.stringify(CFG));

/* ---------- fila de envio ---------- */
/* Cada alteração feita aqui entra na fila e só sai quando o servidor confirma.
   A fila guarda também a versão de antes da alteração (base), para juntar por
   campo com o que outro celular mudou no mesmo registro. */
const LS_DIRTY = 'caderneta.fila.v1';
const LS_CONF = 'caderneta.conflitos.v1';
let DIRTY = {};   /* id -> { at: updatedAt enviado, base: registro antes da 1ª alteração não enviada } */
let SHADOW = {};  /* id -> JSON do registro como está gravado neste aparelho */
let CONF = [];    /* alterações daqui que perderam para a de outro celular */
const saveDirty = () => localStorage.setItem(LS_DIRTY, JSON.stringify(DIRTY));
const saveConf = () => localStorage.setItem(LS_CONF, JSON.stringify(CONF));
function marcar(r) {
  if (!DIRTY[r.id]) { const s = SHADOW[r.id]; DIRTY[r.id] = { at: r.updatedAt, base: s ? JSON.parse(s) : null }; }
  else DIRTY[r.id].at = r.updatedAt;
  SHADOW[r.id] = JSON.stringify(r);
}
/* o carimbo de uma alteração é sempre maior que o da versão em que ela se baseou,
   mesmo que o relógio deste celular esteja atrasado em relação ao outro */
const carimbo = r => Math.max(now(), (r.updatedAt || 0) + 1);
/* quem lançou e quando. Lançamento de antes da v17 não tem essa informação: fica
   a alteração mais antiga conhecida, marcada como tal (criadoAprox) */
function marcarCriacao(r) {
  if (r.t !== 'tx' || r.criadoEm) return;
  const s = SHADOW[r.id], v = s ? JSON.parse(s) : r;
  if ((v.updatedAt || 0) > 1) { r.criadoEm = v.updatedAt; r.criadoPor = v.by || ''; r.criadoAprox = true; }
  else { r.criadoEm = now(); r.criadoPor = CFG.who; }
}
function gravar(r) {
  marcarCriacao(r);
  r.updatedAt = carimbo(r); r.by = CFG.who;
  if (!r.id) r.id = uid();
  DB.recs[r.id] = r; marcar(r);
}
function put(rec) {
  gravar(rec);
  saveDB(); saveDirty(); scheduleSync();
  return rec;
}
function putMany(list) {
  list.forEach(gravar);
  saveDB(); saveDirty(); scheduleSync();
  return list;
}
function softDelete(id) {
  const r = DB.recs[id];
  if (!r) return;
  r.deleted = true; gravar(r);
  saveDB(); saveDirty(); scheduleSync();
}
/* reenviar tudo (servidor novo ou "baixar tudo de novo"): a base é o que está aqui */
function reenviarTudo() {
  for (const r of Object.values(DB.recs)) if (!DIRTY[r.id]) DIRTY[r.id] = { at: r.updatedAt || 0, base: JSON.parse(SHADOW[r.id] || 'null') };
  saveDirty();
}
function limparLocal() {
  DB = { recs: {} }; DIRTY = {}; SHADOW = {}; CONF = [];
  saveDB(); saveDirty(); saveConf();
}
const dataHora = ts => new Date(ts).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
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
/* contas oferecidas ao lançar: sem as marcadas para não aparecer, a não ser a que o
   lançamento já usa; se sobrar nenhuma, mostra todas */
function contasLancar(...usa) {
  const l = accts().filter(a => !a.oculta || usa.includes(a.id));
  return l.length ? l : accts();
}

function seed() {
  if (Object.keys(DB.recs).length) return;
  /* id fixo por nome: cada aparelho novo cria os mesmos registros, e a
     sincronização junta em vez de duplicar contas e categorias padrão */
  const slug = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const mk = (t, o) => { const r = { id: `seed-${t}-${o.kind}-${slug(o.name)}`, t, updatedAt: 1, deleted: false, ...o }; DB.recs[r.id] = r; marcar(r); return r; };
  ['Conta corrente', 'Dinheiro'].forEach((n, i) => mk('acct', { name: n, kind: 'conta', ord: i, openCents: 0 }));
  mk('acct', { name: 'Cartão de crédito', kind: 'cartao', ord: 2, closeDay: 28, dueDay: 5, limitCents: 0 });
  ['Moradia', 'Mercado', 'Restaurante', 'Transporte', 'Combustível', 'Contas de casa',
    'Saúde', 'Educação', 'Lazer', 'Assinaturas', 'Vestuário', 'Pets', 'Financiamento',
    'Presentes', 'Outros'].forEach(n => mk('cat', { name: n, kind: 'out', budgetCents: 0 }));
  ['Salário', 'Extra', 'Reembolso', 'Rendimento'].forEach(n => mk('cat', { name: n, kind: 'in' }));
  saveDB(); saveDirty();
}

/* ========================= merge ========================= */
/* Chegou do servidor uma versão de um registro que este aparelho ainda não viu:
   - se aqui não há alteração pendente nele, ela entra;
   - se há, junta por campo (comparando os dois com a versão de onde partiram):
     o que só você mudou fica, o que só o outro mudou entra; se os dois mudaram o
     mesmo campo, vale o mais recente e a outra versão fica em Pendências, para
     você poder trocar. Exclusão de um lado com alteração do outro também avisa. */
const CRIACAO = ['criadoEm', 'criadoPor', 'criadoAprox'];
const META = new Set(['id', 't', 'updatedAt', 'by', '_seq', ...CRIACAO]);
const mesmo = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const camposDe = (...os) => [...new Set(os.flatMap(o => Object.keys(o || {})))].filter(k => !META.has(k));
const copia = o => JSON.parse(JSON.stringify(o));
function aceitar(r) {
  DB.recs[r.id] = r; SHADOW[r.id] = JSON.stringify(r); delete DIRTY[r.id];
}
function juntar(base, mine, theirs) {
  const quem = theirs.by || '';
  const deleNovo = (theirs.updatedAt || 0) > (mine.updatedAt || 0);
  if (!base) {
    /* sem a versão de origem (registro criado antes desta versão do app):
       vale o mais recente; ids fixos (exemplos, projetos migrados, descartes) sem aviso */
    if (!deleNovo) return { manter: true };
    if ((mine.updatedAt || 0) <= 1 || mine.t === 'pend' || mine.t === 'conf' || String(mine.id).startsWith('proj-')) return { rec: theirs };
    const dif = camposDe(mine, theirs).filter(k => !mesmo(mine[k], theirs[k]));
    return { rec: theirs, conflito: dif.length ? { tipo: 'campos', campos: dif, quem, venceu: 'outro', perdeu: copia(mine) } : null };
  }
  const todos = camposDe(base, mine, theirs);
  const meus = todos.filter(k => !mesmo(mine[k], base[k]));
  const deles = todos.filter(k => !mesmo(theirs[k], base[k]));
  if (!meus.length) return { rec: theirs };
  /* o outro excluiu e você tinha alterado: fica excluído, sua versão guardada */
  if (theirs.deleted && !base.deleted && !mine.deleted)
    return { rec: theirs, conflito: { tipo: 'excluiu', campos: meus, quem, perdeu: copia(mine) } };
  /* você excluiu e o outro alterou: continua excluído, a versão dele guardada */
  if (mine.deleted && !base.deleted && !theirs.deleted) {
    const rec = copia(theirs); rec.deleted = true;
    return { rec, juntou: true, conflito: deles.length ? { tipo: 'alterou-excluido', campos: deles, quem, perdeu: copia(theirs) } : null };
  }
  const rec = copia(theirs), choque = [];
  for (const k of meus) {
    if (mesmo(mine[k], theirs[k])) continue;
    if (deles.includes(k)) { choque.push(k); if (deleNovo) continue; }
    if (k in mine) rec[k] = mine[k]; else delete rec[k];
  }
  const juntou = camposDe(rec, theirs).some(k => !mesmo(rec[k], theirs[k]));
  const conflito = choque.length
    ? { tipo: 'campos', campos: choque, quem, venceu: deleNovo ? 'outro' : 'eu', perdeu: copia(deleNovo ? mine : theirs) } : null;
  return { rec, juntou, conflito };
}
function mergeRecs(incoming) {
  let n = 0, juntados = 0, conflitos = 0;
  for (const r of incoming) {
    if (!r || !r.id) continue;
    const cur = DB.recs[r.id], d = DIRTY[r.id];
    if (!cur) { aceitar(r); n++; continue; }
    if (!d) { if ((r.updatedAt || 0) > (cur.updatedAt || 0)) { aceitar(r); n++; } continue; }
    /* há alteração daqui ainda não enviada: só interessa o que é posterior à base */
    if (d.base && (r.updatedAt || 0) <= (d.base.updatedAt || 0)) continue;
    const res = juntar(d.base, cur, r);
    if (res.manter) continue;
    if (cur.criadoEm && !res.rec.criadoEm) for (const k of CRIACAO) if (k in cur) res.rec[k] = cur[k];
    n++;
    if (res.conflito) {
      conflitos++;
      CONF = CONF.filter(c => c.rid !== r.id);
      CONF.push({ id: uid(), rid: r.id, at: now(), ...res.conflito });
      if (CONF.length > 50) CONF = CONF.slice(-50);
    }
    if (res.juntou) {
      /* a versão juntada vira alteração deste aparelho, com a do servidor como base */
      const rec = res.rec;
      rec.updatedAt = Math.max(now(), (r.updatedAt || 0) + 1, (cur.updatedAt || 0) + 1); rec.by = CFG.who;
      DB.recs[r.id] = rec; SHADOW[r.id] = JSON.stringify(rec);
      DIRTY[r.id] = { at: rec.updatedAt, base: r };
      juntados++;
    } else aceitar(res.rec);
  }
  if (n) { saveDB(); saveDirty(); saveConf(); }
  return { n, juntados, conflitos };
}

/* ========================= criptografia ========================= */
/* Orçamento separado (pai, mãe, amigos): cada registro sai deste celular
   embaralhado com uma chave tirada da senha do orçamento, e o servidor guarda só
   { id, updatedAt, v, enc }. Quem abre o arquivo no Drive não lê valores, nomes
   nem categorias. Sem a senha não há como recuperar. O orçamento principal (sem
   CFG.book) continua como sempre: o arquivo já está no Drive do próprio dono.
   O script não muda: ele junta por id e updatedAt e guarda o objeto como chega. */
const CRIPTO_V = 1, CRIPTO_ITER = 250000;
const criptoLigada = () => !!CFG.book;
let _chave = null, _chaveDe = '';
async function chaveCripto() {
  if (!window.crypto?.subtle) throw new Error('Este navegador não consegue proteger os dados. Atualize o navegador do celular.');
  if (!CFG.pass) throw new Error('Falta a senha deste orçamento.');
  const de = CFG.book + '|' + CFG.pass;
  if (_chave && _chaveDe === de) return _chave;
  const te = new TextEncoder();
  const base = await crypto.subtle.importKey('raw', te.encode(CFG.pass), 'PBKDF2', false, ['deriveKey']);
  _chave = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: te.encode('caderneta-cripto|' + CFG.book), iterations: CRIPTO_ITER },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  _chaveDe = de;
  return _chave;
}
const bytesB64 = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
const b64Bytes = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
/* id e updatedAt ficam à vista (o script precisa deles) e entram na conta da
   autenticação: trocar um pelo outro no servidor faz o registro não abrir */
const aadDe = (id, at) => new TextEncoder().encode(id + '|' + (at || 0));
async function cifrar(r) {
  const k = await chaveCripto();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const { _seq, ...limpo } = r;
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aadDe(r.id, r.updatedAt) },
    k, new TextEncoder().encode(JSON.stringify(limpo))));
  const tudo = new Uint8Array(iv.length + ct.length); tudo.set(iv); tudo.set(ct, iv.length);
  return { id: r.id, updatedAt: r.updatedAt || 0, v: CRIPTO_V, enc: bytesB64(tudo) };
}
async function decifrar(e) {
  if (e.v !== CRIPTO_V) throw new Error('formato ' + e.v + ' desconhecido');
  const k = await chaveCripto();
  const tudo = b64Bytes(e.enc);
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: tudo.subarray(0, 12), additionalData: aadDe(e.id, e.updatedAt) }, k, tudo.subarray(12));
  const r = JSON.parse(new TextDecoder().decode(pt));
  if (r.id !== e.id || (r.updatedAt || 0) !== (e.updatedAt || 0)) throw new Error('registro trocado');
  if (e._seq) r._seq = e._seq;
  return r;
}
/* uma versão antiga do app, em outro celular, pode ter guardado o registro ainda
   embaralhado: abre aqui antes de juntar */
async function abrirGuardados() {
  let k = 0;
  for (const r of Object.values(DB.recs)) {
    if (!r.enc) continue;
    try { aceitar(await decifrar(r)); k++; } catch (e) { console.error('não abriu', r.id, e); }
  }
  if (k) { saveDB(); saveDirty(); }
}
/* chegou aberto do servidor (de antes da criptografia, ou de um celular com o app
   antigo): manda de novo, embaralhado. Só o carimbo sobe, para o servidor trocar
   a versão aberta; quem alterou continua o mesmo. */
function reembaralhar(ids) {
  let k = 0;
  for (const id of ids) {
    const r = DB.recs[id];
    if (!r || r.enc || DIRTY[id]) continue;   /* na fila já vai embaralhado */
    r.updatedAt = (r.updatedAt || 0) + 1;
    marcar(r); k++;
  }
  if (k) { saveDB(); saveDirty(); }
  return k;
}

/* ========================= sincronização ========================= */
let syncing = false, syncTimer = null;

async function chamarScript(recs) {
  const cripto = criptoLigada();
  if (cripto) await chaveCripto();
  /* envelope que este aparelho não conseguiu abrir nunca volta ao servidor */
  const envio = cripto ? await Promise.all(recs.filter(r => !r.enc).map(cifrar)) : recs;
  const res = await fetch(CFG.scriptUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ pass: CFG.pass, since: CFG.lastSeq || 0, recs: envio, ...(CFG.book ? { book: CFG.book } : {}) })
  });
  if (!res.ok) throw new Error('o servidor respondeu ' + res.status);
  const j = await res.json();
  if (!j.ok) throw new Error({ 'senha invalida': CFG.book ? 'Senha errada para este orçamento. Confira maiúsculas, acentos e o corretor do teclado.' : 'Senha de sincronização errada.', 'senha curta': 'A senha precisa ter pelo menos 6 caracteres.',
    'orcamento nao encontrado': 'Este orçamento não existe mais no servidor.' }[j.error] || j.error || 'erro no servidor');
  j.recs = Array.isArray(j.recs) ? j.recs : [];
  j.falhas = 0; j.claros = [];
  if (cripto) {
    const abertos = [];
    for (const e of j.recs) {
      if (!e || !e.id) continue;
      if (!e.enc) { j.claros.push(e.id); abertos.push(e); continue; }
      try { abertos.push(await decifrar(e)); }
      catch (err) { console.error('não abriu', e.id, err); j.falhas++; }
    }
    j.recs = abertos;
  }
  return j;
}

async function sync({ interactive = false } = {}) {
  if (syncing) return;
  if (!CFG.scriptUrl) { if (interactive) toast('Falta o endereço do script em Ajustes.'); return; }
  syncing = true; paintSyncState();
  try {
    /* O servidor guarda só a última versão de cada registro. Por isso o app
       primeiro busca o que o outro celular mandou e junta com o daqui, e só
       depois envia a fila; senão a versão daqui apagaria o que o outro mudou
       em outros campos do mesmo lançamento. Cada registro sai da fila só
       quando o servidor confirma. */
    let n = 0, conflitos = 0, falhas = 0, protegidos = 0;
    const cripto = criptoLigada();
    if (cripto) {
      await abrirGuardados();
      /* 1ª vez com criptografia neste orçamento: baixa tudo de novo para achar
         o que ainda está aberto no servidor e mandar embaralhado */
      if (!CFG.criptoMig) CFG.lastSeq = 0;
    }
    for (let volta = 0; volta < 4; volta++) {
      for (const id of Object.keys(DIRTY)) if (!DB.recs[id]) delete DIRTY[id];
      const pend = volta === 0 ? [] : Object.keys(DIRTY).map(id => copia(DB.recs[id]));
      const j = await chamarScript(pend);
      const recv = j.recs;
      const m = mergeRecs(recv);
      n += m.n; conflitos += m.conflitos; falhas += j.falhas;
      const vieram = new Set(recv.map(r => r.id));
      for (const r of pend) {
        const d = DIRTY[r.id];
        if (!d || vieram.has(r.id)) continue;     /* o servidor tinha outra mais nova: já foi juntada */
        if (d.at === r.updatedAt) delete DIRTY[r.id];
        else d.base = r;                          /* alterado de novo durante o envio: segue na fila */
      }
      if (j.claros.length) protegidos += reembaralhar(j.claros);
      saveDirty();
      CFG.lastSeq = j.seq || CFG.lastSeq;
      if (cripto) CFG.criptoMig = true;         /* o que falta enviar está na fila */
      saveCfg();
      if (!Object.keys(DIRTY).length) break;
      if (volta > 0 && !m.juntados && !protegidos) break;   /* o resto foi alterado agora; vai no próximo */
    }
    if (n) { migrarFaturas(); migrarProjetos(); }   /* pode ter chegado agora de outro celular */
    CFG.lastSync = now();
    saveCfg();

    if (n) render();
    if (falhas) toast(`${falhas} registro${falhas > 1 ? 's' : ''} do servidor não abri${falhas > 1 ? 'ram' : 'u'} com esta senha. Os demais estão em dia.`);
    else if (conflitos) toast(`Sincronizado — ${conflitos} alteraç${conflitos > 1 ? 'ões' : 'ão'} ao mesmo tempo. Veja em Pendências.`);
    else if (n) toast(`Sincronizado — ${n} atualizaç${n > 1 ? 'ões' : 'ão'} recebida${n > 1 ? 's' : ''}.`);
    else if (protegidos) toast(`Orçamento protegido — ${protegidos} registro${protegidos > 1 ? 's' : ''} embaralhado${protegidos > 1 ? 's' : ''} no servidor.`);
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
/* valor digitado -> centavos. Aceita 1.234,56, 1234,56 e também 10.50: em alguns
   teclados só há ponto. Ponto só separa milhar quando forma grupos de 3 (1.234). */
function toCentsBR(txt) {
  let s = String(txt || '').replace(/[^\d.,-]/g, '');
  const v = s.lastIndexOf(','), p = s.lastIndexOf('.');
  if (v >= 0 && p >= 0) s = v > p ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  else if (v >= 0) s = s.replace(',', '.');
  else if (/^-?[1-9]\d{0,2}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  const n = parseFloat(s);
  return isNaN(n) ? 0 : Math.round(n * 100);
}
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

/* ---------- projetos ---------- */
/* Um projeto (obra, viagem, festa) tem um orçamento para cada mês. Esse orçamento
   entra no orçamento do mês como a reserva: o que ainda não foi gasto fica separado
   da sobra. Cada despesa amarrada ao projeto consome o mês em que cai (no cartão,
   o mês em que a fatura vence; parcelado, cada parcela no seu mês). */
const projs = () => all('proj').sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
const projAtivos = () => projs().filter(p => p.status !== 'encerrado');
const projName = id => byId(id)?.name || '';
function projUsado(pid, ym, excl = []) {
  let s = 0;
  for (const t of txs()) if (t.proj === pid && t.kind === 'out' && !excl.includes(t.id) && bm(t) === ym) s += t.cents;
  return s;
}
function projMes(p, ym, excl) {
  const orc = p.byYM?.[ym] || 0, usado = projUsado(p.id, ym, excl);
  return { orc, usado, resta: Math.max(0, orc - usado), estouro: Math.max(0, usado - orc) };
}
const projRestante = ym => projAtivos().reduce((s, p) => s + projMes(p, ym).resta, 0);
/* o projeto inteiro: o que foi gasto antes da Caderneta mais os lançamentos feitos nela */
function projTotais(p) {
  let pago = p.antesCents || 0, prev = 0;
  for (const t of txs()) {
    if (t.proj !== p.id || t.kind !== 'out' || t.projAntes) continue;
    if (isDone(t)) pago += t.cents; else prev += t.cents;
  }
  return { pago, prev, gasto: pago + prev, orc: p.orcCents || 0 };
}
function projMeses(p) {
  const s = new Set(Object.keys(p.byYM || {}));
  for (const t of txs()) if (t.proj === p.id && t.kind === 'out') s.add(bm(t));
  return [...s].sort();
}
/* o que falta de orçamento, por projeto e mês, se esta lista de lançamentos for
   salva; excl são os ids que a lista substitui (edição) */
function projFalta(lista, excl = []) {
  const add = {};
  for (const t of lista) {
    if (!t.proj || t.kind !== 'out' || t.deleted) continue;
    const k = t.proj + '|' + bm(t);
    add[k] = (add[k] || 0) + t.cents;
  }
  const out = [];
  for (const [k, v] of Object.entries(add)) {
    const [pid, ym] = k.split('|');
    const p = byId(pid); if (!p || p.deleted) continue;
    const orc = p.byYM?.[ym] || 0, usado = projUsado(pid, ym, excl);
    if (usado + v > orc) out.push({ pid, name: p.name, ym, orc, usado, add: v, precisa: usado + v });
  }
  return out.sort((a, b) => a.ym.localeCompare(b.ym));
}
/* A Obra veio da planilha como categoria com plano. Vira um projeto com o orçamento
   de cada mês igual ao que já está lançado nele, para nenhum total mudar. Os
   lançamentos importados já estão no "gasto antes" da guia obra. */
function migrarProjetos() {
  const novos = [];
  for (const c of all('cat')) {
    if (!c.proj) continue;
    const id = 'proj-' + c.id;
    if (DB.recs[id]) continue;
    const ligados = txs().filter(t => t.cat === c.id && t.kind === 'out' && !t.proj);
    const byYM = {};
    for (const t of ligados) { const m = bm(t); byYM[m] = (byYM[m] || 0) + t.cents; }
    for (const t of ligados) { t.proj = id; if (String(t.id).startsWith('imp-')) t.projAntes = true; }
    novos.push({
      id, t: 'proj', name: c.name, status: 'ativo', orcCents: c.proj.orcCents || 0,
      antesCents: c.proj.baseCents || 0, note: c.proj.note || '', cat: c.id, planOk: false, byYM, deleted: false,
      itens: (c.proj.items || []).map(i => ({ id: i.id || uid(), name: i.name, orcCents: i.orcCents || 0, antesCents: i.pagoCents || 0 }))
    }, ...ligados);
  }
  if (novos.length) putMany(novos);
  return novos.length;
}

/* A planilha fixou cada compra e cada pagamento importados na fatura do mês em que
   vencem (na importação todo cartão pagava depois de virar, então fatYM e faturaYM
   eram o próprio mês do vencimento). Mudar depois o dia que vira para depois do dia
   do pagamento empurrava essas faturas um mês. Aqui elas passam a guardar o mês do
   vencimento (venceFix), que não depende dos dias; fatYM e faturaYM são refeitos com
   os dias de hoje, para quem ainda está na versão anterior do app ver o mesmo.
   Pagamento lançado no app guarda o vencimento pelos dias de agora. */
function migrarFaturas() {
  const mudou = [];
  for (const t of txs()) {
    if (t.venceFix) continue;
    if ((t.kind === 'out' || t.kind === 'in') && t.fatYM && isCard(t.acct) && String(t.id).startsWith('imp-')) {
      t.venceFix = t.fatYM; t.fatYM = compFor(byId(t.acct), t.venceFix); mudou.push(t);
    } else if (t.kind === 'pay' && t.faturaYM && isCard(t.to)) {
      const a = byId(t.to);
      t.venceFix = String(t.id).startsWith('imp-') ? t.faturaYM : venceYM(a, t.faturaYM);
      t.faturaYM = compFor(a, t.venceFix); mudou.push(t);
    }
  }
  if (mudou.length) putMany(mudou);
  return mudou.length;
}
/* dias do cartão mudaram: o que tem vencimento fixo fica no mesmo vencimento */
function realinharFaturas(a) {
  const mudou = [];
  for (const t of txs()) {
    if (!t.venceFix) continue;
    const f = compFor(a, t.venceFix);
    if (t.acct === a.id && t.fatYM && (t.kind === 'out' || t.kind === 'in')) { if (t.fatYM !== f) { t.fatYM = f; mudou.push(t); } }
    else if (t.kind === 'pay' && t.to === a.id && t.faturaYM !== f) { t.faturaYM = f; mudou.push(t); }
  }
  if (mudou.length) putMany(mudou);
  return mudou.length;
}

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
    s += totals(txOfMonth(m)).netAll - reservaRestante(m) - projRestante(m);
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

/* quanto um lançamento soma ou tira de uma conta */
function efeitoConta(t, id) {
  let v = 0;
  if (t.acct === id) v += t.kind === 'in' ? t.cents : -t.cents;   /* despesa, transferência ou pagamento de fatura */
  if (t.kind === 'xfer' && t.to === id) v += t.cents;
  return v;
}
/* saldo de uma conta: só o que já aconteceu */
function acctBalance(id) {
  const a = byId(id); if (!a) return 0;
  let b = a.openCents || 0;
  for (const t of txs()) if (isDone(t)) b += efeitoConta(t, id);
  return b;
}
const saldoContas = () => banks().reduce((s, a) => s + acctBalance(a.id), 0);

/* ---------- cartão ---------- */
/* competência: compra até o dia de fechamento cai na fatura do próprio mês */
function faturaYM(a, iso) {
  return dayOf(iso) <= (a.closeDay || 28) ? ymOf(iso) : shiftYM(ymOf(iso), 1);
}
/* competência de um lançamento no cartão. A importação da planilha fixa a fatura pelo
   mês em que ela vence (venceFix): mudar os dias do cartão não tira a compra do lugar.
   Sem fatYM ao lado, venceFix não vale: uma versão anterior do app mudou a data e
   apagou só o fatYM, então a compra volta a seguir a data. */
const txFat = (a, t) => t.venceFix && t.fatYM ? compFor(a, t.venceFix) : t.fatYM || faturaYM(a, t.date);
/* competência que um pagamento de fatura quita */
const payFat = (a, t) => t.venceFix && a ? compFor(a, t.venceFix) : t.faturaYM;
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
const pctBar = (v, tot) => tot ? Math.min(100, Math.round(v / tot * 100)) : 0;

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
  for (const t of txs()) if (t.kind === 'pay' && t.to === a.id && payFat(a, t) === ym && isDone(t)) s += t.cents;
  return s;
}
const faturaAberta = (a, ym) => faturaTotal(a, ym, false) - faturaPaga(a, ym);

/* ---------- projeção ---------- */
/* Para cada mês: entra o previsto, sai o previsto, e vencem as faturas do cartão.
   O mês corrente parte do saldo real de hoje e leva também o que ficou para trás:
   previstos sem baixa e faturas em aberto de meses anteriores, até 90 dias atrás,
   como nos avisos da guia Mês. Mais antigo que isso fica em Pendências. */
const ATRASO_DIAS = 90;
function atrasadosAntes(ym) {
  const desde = isoAdd(todayISO(), -ATRASO_DIAS);
  let s = 0;
  for (const t of txs()) {
    if (isDone(t) || isCard(t.acct) || t.date < desde || ymOf(t.date) >= ym) continue;
    if (t.kind === 'in') s += t.cents;
    else if (t.kind === 'out') s -= t.cents;
  }
  for (const a of cards()) for (let k = -4; k < 0; k++) {
    const comp = compFor(a, shiftYM(ym, k)), ab = faturaAberta(a, comp);
    if (ab > 0 && venceISO(a, comp) >= desde) s -= ab;
  }
  return s;
}
function projetar(meses = HORIZONTE) {
  const base = ymOf(todayISO());
  let saldo = saldoContas();
  const out = [];
  for (let k = 0; k < meses; k++) {
    const ym = shiftYM(base, k);
    let ent = 0, sai = 0, fat = 0;
    const res = reservaRestante(ym), pr = projRestante(ym);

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

    const ini = saldo, atr = k === 0 ? atrasadosAntes(ym) : 0;
    saldo = ini + ent - sai - fat - res - pr + atr;
    out.push({ ym, ini, ent, sai, fat, res, pr, atr, fim: saldo });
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
const SEM_FILTRO = { selDay: 0, who: 'todos', q: '', filtro: 'todos', cat: null, conta: '' };
const state = { tab: 'mes', ym: todayISO().slice(0, 7), ...SEM_FILTRO };
const TITLES = { mes: 'Mês', extrato: 'Extrato', projecao: 'Projeção', contas: 'Contas', ajustes: 'Ajustes', ajuda: 'Ajuda' };

/* abre o Extrato só com o filtro pedido, sem sobrar nada da busca anterior */
function abrirExtrato(filtro = {}) { lembrarTela('extrato'); Object.assign(state, SEM_FILTRO, filtro); go('extrato', true); }
function go(tab, lembrei) {
  if (!lembrei) lembrarTela(tab);
  state.tab = tab;
  document.querySelectorAll('nav.tabs button[data-tab]').forEach(b =>
    b.setAttribute('aria-current', b.dataset.tab === tab ? 'page' : 'false'));
  document.querySelectorAll('.view').forEach(v => v.classList.remove('on'));
  $('#v-' + tab).classList.add('on');
  $('#vtitle').textContent = TITLES[tab];
  $('#monthbar').classList.toggle('hide', tab === 'ajustes' || tab === 'projecao' || tab === 'ajuda');
  window.scrollTo({ top: 0 });
  render();
}

/* ---------- voltar do Android ---------- */
/* O gesto (ou botão) de voltar anda no histórico do navegador. O app deixa entradas
   de sobra nesse histórico: cada volta gasta uma, e aqui ela vira "fechar a tela
   aberta" ou "ir para a guia de antes". Na guia Mês, sem nada aberto, pergunta antes
   de sair e esvazia o histórico; aí a próxima volta sai do app pelo próprio Android.
   As entradas são repostas num toque, porque o Chrome pula as criadas sem toque. */
/* com "Site para computador" ligado, o Chrome do Android se apresenta como computador
   Linux: por isso vale também aparelho de toque que não seja da Apple nem Windows */
const ANDROID = /Android/i.test(navigator.userAgent) || navigator.userAgentData?.platform === 'Android'
  || (navigator.maxTouchPoints > 0 && !/iPhone|iPad|iPod|Macintosh|Windows/i.test(navigator.userAgent));
const VOLTAS = 15;
const TELAS = [];   /* guias por onde a pessoa passou, com o mês e o filtro que estavam */
let _saida = false, _calado = false;
function lembrarTela(vai) {
  if (vai === state.tab) return;
  if (vai === 'mes') { TELAS.length = 0; return; }   /* a guia Mês é o começo do app */
  TELAS.push({ st: { ...state }, y: window.scrollY });
  if (TELAS.length > 8) TELAS.shift();
}
function reporVoltas() {
  for (let i = history.state?.cad || 0; i < VOLTAS;) history.pushState({ cad: ++i }, '');
}
/* um passo para trás dentro do app; false quando não há para onde voltar */
function voltarNoApp() {
  if (_travado) { const b = $('#tv-volta'); if (b) b.click(); return !!b; }
  if ($('#sheet').classList.contains('on')) { $('#sh-left').onclick(); return true; }
  const t = TELAS.pop();
  if (t) { Object.assign(state, t.st); go(t.st.tab, true); window.scrollTo({ top: t.y }); return true; }
  if (state.tab !== 'mes') { go('mes'); return true; }
  return false;
}
function perguntarSaida() {
  _saida = true;
  const n = CFG.scriptUrl ? Object.keys(DIRTY).length : 0;
  openSheet({
    title: 'Sair da Caderneta?', left: 'Ficar', onLeft: ficar,
    html: `<p class="note" style="margin:0 2px 14px;font-size:13px">Para sair, <b>volte mais uma vez</b>. O que você lançou já está salvo neste celular.${n
      ? ` ${n} alteraç${n > 1 ? 'ões ainda não foram' : 'ão ainda não foi'} para o outro celular: ${n > 1 ? 'elas vão' : 'ela vai'} quando você abrir o app de novo.` : ''}</p>
      <button class="btn" id="sai-nao">Continuar no app</button><div style="height:8px"></div>`,
    after: () => { $('#sai-nao').onclick = ficar; }
  });
  function ficar() { _saida = false; closeSheet(); }
}
function ligarVoltar() {
  if (!ANDROID) return;
  addEventListener('click', reporVoltas, true);
  addEventListener('popstate', () => {
    if (_calado) { _calado = false; return; }
    if (voltarNoApp()) return;
    if (!_travado) perguntarSaida();
    const i = history.state?.cad || 0;
    if (i) { _calado = true; history.go(-i); }
  });
  /* saiu com a pergunta na tela: na volta, o app abre limpo */
  document.addEventListener('visibilitychange', () => { if (document.hidden && _saida) { _saida = false; closeSheet(); } });
  reporVoltas();
}

let PEND = 0;   /* pendências de configuração, contadas a cada render */
function render() {
  try { PEND = pendencias().length; } catch (e) { console.error(e); PEND = 0; }
  $('#gear').classList.toggle('dot-on', PEND > 0);
  ({ mes: renderMes, extrato: renderExtrato, projecao: renderProjecao,
     contas: renderContas, ajustes: renderAjustes, ajuda: renderAjuda }[state.tab])();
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
/* "lançado 27/12, 19:04 por Filipe"; nos antigos, a alteração mais antiga conhecida */
function registro(x) {
  const em = x.criadoEm || ((x.updatedAt || 0) > 1 ? x.updatedAt : 0), por = x.criadoEm ? x.criadoPor : x.by;
  if (!em) return '';
  const exato = x.criadoEm && !x.criadoAprox;
  return `${exato ? 'lançado' : 'alterado'} ${dataHora(em)}${por ? ` por ${por}` : ''}`;
}
const registroHTML = x => { const s = registro(x); return s ? `<span class="t3">${esc(s)}</span>` : ''; };

function rowTx(x, comData) {
  const done = isDone(x);
  const sign = x.kind === 'in' ? 'i' : x.kind === 'out' ? 'o' : 'x';
  const label = x.kind === 'pay'
    ? `Fatura ${acctName(x.to)} · ${ymShort(payFat(byId(x.to), x) || ymOf(x.date))}`
    : x.kind === 'xfer' ? `${acctName(x.acct)} → ${acctName(x.to)}` : catName(x.cat);
  const ajust = x.pagoCartao ? `pago no cartão · previsto ${bare(x.pagoCartao.previsto)}${x.pagoCartao.taxaCents ? ` + taxa ${bare(x.pagoCartao.taxaCents)}` : ''}`
    : x.planCents && x.planCents !== x.cents ? `previsto ${bare(x.planCents)}` : '';
  const sub = [x.note, (x.kind === 'xfer' || x.kind === 'pay') ? '' : acctName(x.acct), x.who, ajust]
    .filter(Boolean).join(' · ');
  const pills = (x.parcOf ? `<span class="pill">${x.parcN}/${x.parcOf}</span>` : x.serie ? '<span class="pill">série</span>' : '')
    + (x.useParts && x.parts?.length ? `<span class="pill">${x.parts.length} itens</span>` : '')
    + (x.res ? '<span class="pill">reserva</span>' : '')
    + (x.proj && projName(x.proj) ? `<span class="pill">${esc(projName(x.proj))}</span>` : '');
  const pre = x.kind === 'in' ? '+' : (x.kind === 'out' || x.kind === 'pay') ? '−' : '';
  return `<div class="row${done ? '' : ' plan'}">
    <button class="mark ${done ? 'done ' + sign : ''}" data-toggle="${x.id}"
      aria-label="${done ? 'Marcar como previsto' : 'Marcar como feito'}">${x.kind === 'in' ? CHECK : x.kind === 'out' || x.kind === 'pay' ? CHECK : SETA}</button>
    <button class="mid" data-open="${x.id}" style="text-align:left;background:none">
      <span class="t1" style="display:block">${comData === true ? dtTag(x) : ''}${esc(label)}${pills}</span>
      <span class="t2" style="display:block">${esc(sub)}</span>${registroHTML(x)}
    </button>
    <button class="amt ${sign}" data-open="${x.id}">${pre}${bare(x.cents)}</button>
  </div>`;
}
function wireRows(root) {
  root.querySelectorAll('[data-toggle]').forEach(b => b.onclick = e => {
    e.stopPropagation();
    const t = byId(b.dataset.toggle); if (!t) return;
    if (!isDone(t) && t.kind !== 'pay') return openBaixa(t);
    /* desfazer um pagamento no cartão: volta para a conta e para o valor previsto */
    if (t.pagoCartao) return desfazerCartao(t);
    t.status = isDone(t) ? 'plan' : 'done';
    put(t); render();
    toast(isDone(t) ? 'Marcado como feito.' : 'Voltou para previsto.');
  });
  root.querySelectorAll('[data-open]').forEach(b => b.onclick = () => openEntry(byId(b.dataset.open)));
}

/* Baixar: confirma o valor que de fato saiu ou entrou. Se for diferente do
   previsto, o orçado do mês passa a usar o valor real e o previsto fica guardado.
   Despesa prevista numa conta pode ter sido paga no cartão de crédito (boleto ou
   pix pago com o cartão): ela vira compra no cartão escolhido, com a taxa do
   pagamento, e vai para a fatura certa pelo dia que vira e pelo dia do pagamento
   do cartão, entrando no orçamento do mês em que essa fatura vence. */
const TAXA_CARTAO = 5;   /* % sugerida; o app lembra a última usada em cada cartão */
const taxaDe = id => CFG.taxaCartao?.[id] ?? TAXA_CARTAO;
const fmtPct = n => String(Math.round(n * 100) / 100).replace('.', ',');
const lerPct = s => { const n = parseFloat(String(s || '').replace(',', '.')); return isNaN(n) || n < 0 ? 0 : Math.min(n, 100); };
function openBaixa(t) {
  const prev = t.cents;
  const verbo = t.kind === 'in' ? 'recebido' : 'pago';
  const podeCartao = t.kind === 'out' && !isCard(t.acct) && cards().length > 0;
  let modo = 'conta';
  let cartao = isCard(CFG.ultCartaoPag) ? CFG.ultCartaoPag : cards()[0]?.id;
  openSheet({
    title: 'Baixar', right: 'Confirmar', onRight: salvar,
    html: `
      <p class="note" style="margin:0 2px 12px;font-size:12.5px"><b>${esc(t.note || catName(t.cat))}</b> · previsto ${money(t.planCents || prev)}${t.useParts && t.parts?.length ? ` (soma de ${t.parts.length} itens)` : ''}</p>
      ${podeCartao ? `<div class="field"><label>Como pagou?</label>
        <div class="seg" id="b-modo" style="margin-bottom:4px">
          <button data-m="conta" aria-pressed="true">Na conta</button>
          <button data-m="cartao" aria-pressed="false">No cartão de crédito</button></div></div>
      <div id="b-cartao" hidden>
        <div class="field"><label>Cartão</label>
          <div class="chips" id="b-cards">${cards().map(a => `<button class="chip sm" data-card="${a.id}" aria-pressed="${a.id === cartao}">${esc(a.name)}</button>`).join('')}</div></div>
        <div class="field"><label>Taxa do pagamento no cartão (%)</label>
          <input id="b-taxa" type="text" inputmode="decimal" value="${fmtPct(taxaDe(cartao))}">
          <p class="note">Pagar boleto ou pix com cartão costuma custar de 3% a 5% à vista, conforme o app; parcelado custa mais. Antes de pagar, confira o total no app.</p></div>
      </div>` : ''}
      <div class="field"><label id="b-vlab">Valor ${verbo}</label>
        <input id="b-val" type="text" inputmode="decimal" value="${fmtCents(prev)}"></div>
      <div class="field"><label id="b-dlab">Data</label><input type="date" id="b-date" value="${t.date}">
        <p class="hint" id="b-fat" hidden></p></div>
      <button class="btn" id="b-ok">Confirmar ${verbo}</button>
      <div style="height:8px"></div>`,
    after: () => {
      $('#b-ok').onclick = salvar;
      if (podeCartao) {
        $('#b-modo').querySelectorAll('[data-m]').forEach(b => b.onclick = () => trocarModo(b.dataset.m));
        $('#b-cards').querySelectorAll('[data-card]').forEach(b => b.onclick = () => {
          cartao = b.dataset.card;
          $('#b-cards').querySelectorAll('[data-card]').forEach(x => x.setAttribute('aria-pressed', x.dataset.card === cartao));
          $('#b-taxa').value = fmtPct(taxaDe(cartao)); comTaxa(); previa();
        });
        $('#b-taxa').oninput = () => { comTaxa(); previa(); };
        $('#b-val').oninput = previa;
        $('#b-date').oninput = previa;
      }
      setTimeout(() => { const i = $('#b-val'); i?.focus(); i?.select(); }, 120);
    }
  });
  function trocarModo(m) {
    modo = m;
    $('#b-modo').querySelectorAll('[data-m]').forEach(x => x.setAttribute('aria-pressed', x.dataset.m === m));
    const noCartao = m === 'cartao';
    $('#b-cartao').hidden = !noCartao;
    $('#b-vlab').textContent = noCartao ? 'Total no cartão (conta + taxa)' : `Valor ${verbo}`;
    $('#b-dlab').textContent = noCartao ? 'Data do pagamento no cartão' : 'Data';
    $('#b-ok').textContent = noCartao ? 'Lançar no cartão' : `Confirmar ${verbo}`;
    if (noCartao) comTaxa(); else $('#b-val').value = fmtCents(prev);
    previa();
  }
  /* o total sugerido é o previsto mais a taxa; dá para digitar o total exato do app */
  function comTaxa() { $('#b-val').value = fmtCents(Math.round(prev * (1 + lerPct($('#b-taxa').value) / 100))); }
  /* antes de confirmar: em que fatura cai, quanto ela fica e de que mês sai o gasto */
  function previa() {
    const el = $('#b-fat');
    if (modo !== 'cartao' || !cartao) { el.hidden = true; return; }
    const a = byId(cartao), date = $('#b-date').value || t.date, c = toCentsBR($('#b-val').value);
    const fat = faturaYM(a, date), venc = venceISO(a, fat), antes = faturaTotal(a, fat, false);
    const mesNovo = venceYM(a, fat), mesAntes = bm(t), taxa = c - prev;
    el.hidden = false;
    el.innerHTML = `Cai na fatura do ${esc(a.name)} que vence em <b>${fmtD(venc)}</b>: ela vai de ${money(antes)} para <b>${money(antes + c)}</b>.`
      + (taxa > 0 ? ` Taxa: ${money(taxa)}.` : '')
      + (mesNovo !== mesAntes ? ` O gasto sai de ${ymShort(mesAntes)} e entra no orçamento de ${ymShort(mesNovo)}.` : '')
      + (faturaPaga(a, fat) > 0 ? ' <span style="color:var(--out)">Essa fatura já tem pagamento lançado: o valor novo fica em aberto nela.</span>' : '')
      + (a.closeOk ? '' : ' <span style="color:var(--out)">O dia que vira deste cartão ainda não foi conferido (Contas).</span>');
  }
  function salvar() {
    const c = toCentsBR($('#b-val').value);
    if (!c) return toast('Informe o valor.');
    const date = $('#b-date').value || t.date;
    if (modo === 'cartao') {
      if (!cartao) return toast('Escolha o cartão.');
      const novo = { ...t, acct: cartao, cents: c, date }; delete novo.fatYM; delete novo.venceFix;
      if (t.proj) {
        const falta = projFalta([novo], [t.id]);
        if (falta.length) return bloqueioProj(falta, () => noCartao(c, date), () => openBaixa(t));
      }
      return noCartao(c, date);
    }
    /* despesa de projeto que ficou maior: precisa caber no orçamento do mês */
    if (t.proj && t.kind === 'out') {
      const falta = projFalta([{ ...t, cents: c, date }], [t.id]);
      if (falta.length) return bloqueioProj(falta, () => aplicar(c, date), () => openBaixa(t));
    }
    aplicar(c, date);
  }
  function noCartao(c, date) {
    /* lembra a taxa que de fato foi cobrada (o total digitado manda) */
    const a = byId(cartao), pct = c > prev ? Math.round((c / prev - 1) * 10000) / 100 : lerPct($('#b-taxa')?.value);
    /* guarda como era, para "voltar para previsto" desfazer tudo */
    t.pagoCartao = { conta: t.acct, previsto: prev, taxaCents: Math.max(0, c - prev), pct, dataAntes: t.date,
      planAntes: t.planCents ?? null, mainAntes: t.mainCents ?? null, partsAntes: !!t.useParts };
    if (!t.planCents) t.planCents = prev;
    t.acct = cartao; t.cents = c; t.mainCents = c; t.date = date; t.status = 'done';
    if (t.useParts) t.useParts = false;
    delete t.fatYM; delete t.venceFix;   /* a fatura sai do dia que vira do cartão */
    CFG.taxaCartao = { ...(CFG.taxaCartao || {}), [cartao]: pct }; CFG.ultCartaoPag = cartao; saveCfg();
    put(t); closeSheet(); render(); perguntarResto(t, prev);
    toast(`Lançado no ${a.name}: fatura que vence em ${fmtD(venceISO(a, faturaYM(a, date)))}.`);
  }
  function aplicar(c, date) {
    if (c !== prev) {
      if (!t.planCents) t.planCents = prev;
      t.cents = c;
      /* o valor digitado vira a verdade: o detalhe fica guardado, mas não manda mais */
      if (t.useParts) { t.useParts = false; }
      t.mainCents = c;
    }
    t.date = date;
    t.status = 'done';
    put(t); closeSheet(); render(); perguntarResto(t, prev);
    toast(c !== prev ? `Baixado com ${money(c)}. Orçado ajustado.` : `Marcado como ${verbo}.`);
  }
}
/* Cria um previsto igual a outro, em nova data: o que faltou pagar ou receber, ou
   uma cópia. Não entra na série nem nas parcelas do original. */
function replanejar(t, cents, { titulo, texto, botao, nao, nota = '', fim = closeSheet, voltar }) {
  const base = t.date > todayISO() ? t.date : todayISO();
  const conta = t.pagoCartao?.conta || t.acct;   /* a parte paga foi no cartão; o resto volta para a conta de antes */
  const mes = dateIn(shiftYM(ymOf(base), 1), dayOf(base));
  const atalhos = [['+7 dias', isoAdd(base, 7)], ['+15 dias', isoAdd(base, 15)], ['Em um mês', mes]];
  let valor = fmtCents(cents), data = mes;
  desenha();
  function desenha() {
    openSheet({
      title: titulo, left: voltar ? 'Voltar' : 'Fechar', onLeft: voltar || fim,
      html: `
        <p class="note" style="margin:0 2px 12px;font-size:12.5px">${texto}</p>
        <div class="card" style="padding:9px 13px;margin-bottom:12px"><div style="font-weight:500">${esc(nomeTx(t))}</div>
          <div class="note" style="margin:2px 0 0">${esc([t.kind === 'xfer' ? '' : catName(t.cat), t.kind === 'xfer' ? '' : acctName(conta), t.who].filter(Boolean).join(' · '))}</div></div>
        <div class="field"><label>Valor (R$)</label><input id="rp-val" type="text" inputmode="decimal" value="${esc(valor)}"></div>
        <div class="field"><label>Nova data</label><input type="date" id="rp-date" value="${data}">
          <div class="chips" style="margin-top:7px">${atalhos.map(([n, d]) => `<button class="chip sm" data-rp="${d}" aria-pressed="${d === data}">${n}</button>`).join('')}</div></div>
        <button class="btn" id="rp-ok">${botao}</button>
        ${nao ? `<button class="btn ghost" id="rp-nao">${nao}</button>` : ''}
        <p class="note">Entra como previsto. Quando acontecer, é só dar baixa.</p><div style="height:8px"></div>`,
      after: () => {
        $('#rp-val').oninput = () => { valor = $('#rp-val').value; };
        $('#rp-date').onchange = () => { data = $('#rp-date').value || data; desenha(); };
        $('#sh-body').querySelectorAll('[data-rp]').forEach(b => b.onclick = () => { data = b.dataset.rp; desenha(); });
        $('#rp-ok').onclick = criar;
        $('#rp-nao')?.addEventListener('click', fim);
      }
    });
  }
  function criar() {
    const c = toCentsBR(valor);
    if (c <= 0) return toast('Informe o valor.');
    const n = { ...t, id: null, acct: conta, date: data, cents: c, mainCents: c, status: 'plan', serie: '', parts: [], useParts: false, deleted: false,
      note: [t.note, nota].filter(Boolean).join(' '), restoDe: nota ? t.id : '' };
    for (const k of ['updatedAt', 'by', '_seq', 'planCents', 'parcN', 'parcOf', 'fatYM', 'venceFix', 'pagoCartao', 'projAntes', ...CRIACAO]) delete n[k];
    const grava = () => { put(n); render(); fim(); toast(`${money(c)} previsto para ${fmtD(data)}.`); };
    const falta = projFalta([n]);
    falta.length ? bloqueioProj(falta, grava, desenha) : grava();
  }
}
/* depois de salvar um previsto por um valor menor: o que falta fica para outra data? */
function perguntarResto(t, antes) {
  const falta = antes - t.cents;
  if (falta <= 0 || !['in', 'out', 'xfer'].includes(t.kind)) return false;
  const ent = t.kind === 'in';
  replanejar(t, falta, {
    titulo: ent ? 'Falta receber?' : 'Falta pagar?', nota: '(restante)',
    texto: `Estava previsto ${money(antes)} e ficou ${money(t.cents)}. Se os <b>${money(falta)}</b> que faltam ainda vão ${ent ? 'entrar' : 'sair'}, escolha a nova data.`,
    botao: ent ? 'Replanejar o que falta receber' : 'Replanejar o que falta pagar', nao: 'Não falta nada, o valor era menor'
  });
  return true;
}
const restosDe = id => txs().filter(x => x.restoDe === id && !isDone(x));
/* desfaz o pagamento no cartão: volta para a conta de antes, como previsto, com o valor e a data de antes */
function desfazerCartao(t) {
  const p = t.pagoCartao, restos = restosDe(t.id);   /* o valor cheio volta: o restante replanejado contaria em dobro */
  if (!confirm(`Desfazer o pagamento no cartão? O lançamento volta para ${acctName(p.conta)} como previsto, com ${money(p.previsto)}.${restos.length ? ' O restante que você replanejou será excluído.' : ''}`)) return;
  restos.forEach(x => softDelete(x.id));
  t.acct = p.conta; t.cents = p.previsto; t.status = 'plan';
  if (p.dataAntes) t.date = p.dataAntes;
  if (p.planAntes == null) delete t.planCents; else t.planCents = p.planAntes;
  if (p.mainAntes == null) delete t.mainCents; else t.mainCents = p.mainAntes;
  t.useParts = p.partsAntes;
  delete t.pagoCartao; delete t.fatYM; delete t.venceFix;
  put(t); render();
  toast(`Voltou para previsto em ${acctName(p.conta)}.`);
}

/* ========================= avisos do dia ========================= */
/* O que passou da data e segue como previsto (pode ter sido esquecido) e o que
   vence ou entra nos próximos 7 dias. Compras no cartão entram pela fatura. */
function avisos() {
  const td = todayISO(), ate = isoAdd(td, 7), desde = isoAdd(td, -ATRASO_DIAS);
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
/* Topo da tela inicial: quanto há nas contas no fim do mês escolhido, do anterior e
   do seguinte. Mês que já passou mostra como fechou; o atual e os próximos usam a
   mesma conta da guia Projeção. */
const fechouMes = ym => banks().reduce((s, a) => s + saldoAte(a.id, dateIn(ym, 31)), 0);
function tresMeses(ym = state.ym) {
  const cur = ymOf(todayISO()), k = ymDiff(cur, ym);
  const p = k >= -1 ? projetar(k + 2) : [];
  const fim = m => { const i = ymDiff(cur, m); return i < 0 ? fechouMes(m) : p[i].fim; };
  return [-1, 0, 1].map(d => {
    const m = shiftYM(ym, d), saldo = fim(m);
    return { ym: m, rot: m < cur ? 'fechou' : 'previsto', saldo, dif: saldo - fim(shiftYM(m, -1)), atr: m === cur ? p[0].atr : 0 };
  });
}
function tresMesesHTML() {
  const m = tresMeses(), com = m.find(x => x.atr);
  return `<div class="card m3">
    <div class="sect-h"><h2>Nas contas no fim do mês</h2><button class="link" id="m3-proj">ver 12 meses</button></div>
    <div class="m3-g">${m.map((x, i) => `<button data-m3="${x.ym}"${i === 1 ? ' class="cur"' : ''} aria-label="${ymLabel(x.ym)}, ${x.rot} ${money(x.saldo)}">
      <span class="k">${ymShort(x.ym)} · ${x.rot}</span>
      <span class="v${x.saldo < 0 ? ' neg' : ''}">${bare(x.saldo)}</span>
      <span class="d">${comSinal(x.dif) || '0,00'} no mês</span></button>`).join('')}</div>
    ${com ? `<p class="note">${ymShort(com.ym)} inclui ${comSinal(com.atr)} em atrasados de meses anteriores, ainda sem baixa.</p>` : ''}
  </div>`;
}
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

  const byCat = {}, nCat = {};
  for (const x of list) if (x.kind === 'out') { byCat[x.cat] = (byCat[x.cat] || 0) + x.cents; nCat[x.cat] = (nCat[x.cat] || 0) + 1; }
  const catRows = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
  const totOut = t.out + t.planOut;

  const catHTML = catRows.length ? catRows.map(([cid, v]) => {
    const c = byId(cid);
    const bud = c?.budgetCents || 0;
    const pct = bud ? Math.min(100, Math.round(v / bud * 100)) : Math.round(v / Math.max(1, totOut) * 100);
    const over = bud && v > bud;
    return `<button class="catline" data-catx="${esc(cid)}">
      <div class="h"><span class="nm">${esc(catName(cid))}</span><span class="vv">${money(v)} ›</span></div>
      <div class="track"><i style="width:${pct}%" class="${over ? 'over' : ''}"></i></div>
      <div class="sub">${bud ? (over ? `${money(v - bud)} acima do limite` : `${pct}% do limite de ${money(bud)}`)
      : `${pct}% dos gastos do mês`} · ${nCat[cid]} lançamento${nCat[cid] > 1 ? 's' : ''}</div></button>`;
  }).join('') : `<div class="empty"><div class="e1">Mês em branco</div><div class="e2">Toque no + para cadastrar o que já está planejado.<br><button class="link" onclick="go('ajuda')" style="margin-top:8px;font-weight:600;color:var(--accent)">Primeira vez aqui? Veja os primeiros passos</button></div></div>`;

  /* compras no cartão aparecem no bloco Cartões, não na lista de pendentes */
  const pend = list.filter(x => !isDone(x) && !(isCard(x.acct) && (x.kind === 'out' || x.kind === 'in')))
    .sort((a, b) => a.date.localeCompare(b.date));
  /* o que já foi baixado no mês, do mais recente para o mais antigo */
  const feitos = list.filter(isDone).sort((a, b) => b.date.localeCompare(a.date) || b.updatedAt - a.updatedAt);

  const res = reservaInfo(state.ym);
  const orcIn = t.in + t.planIn, orcOut = t.out + t.planOut;
  const restante = res?.restante || 0;
  const projRest = projRestante(state.ym);
  const sobra = orcIn - orcOut - restante - projRest;
  const fm = fluxoMensais(state.ym);
  /* sempre o de hoje, qualquer que seja o mês escolhido; é o valor para comparar com o banco */
  const saldoHoje = banks().reduce((s, a) => s + saldoAte(a.id, td), 0), futHoje = saldoContas() - saldoHoje;

  const resHTML = res ? `
    <div class="sect">
      <div class="sect-h"><h2>Outras despesas</h2><button class="link" id="res-edit">reserva ${bare(res.cents)}</button></div>
      <div class="rows"><button class="catline" id="res-open">
        <div class="h"><span class="nm">${res.estouro ? 'Estourou' : 'Ainda reservado'}</span>
          <span class="vv">${money(res.estouro ? -res.estouro : res.restante)}</span></div>
        <div class="track"><i style="width:${pctBar(res.gasto, res.cents)}%" class="${res.estouro ? 'over' : ''}"></i></div>
        <div class="sub">gasto ${money(res.gasto)} de ${money(res.cents)}${res.abatido ? ` · ${money(res.abatido)} abatidos na planilha` : ''}${res.usado ? ` · ${money(res.usado)} em lançamentos` : ''} · <b style="color:var(--accent)">ver extrato</b></div>
      </button></div>
      <p class="note">Toda despesa nova abate da reserva do mês em que cai (no cartão, o mês em que a fatura vence), a não ser que você marque "Não" no lançamento ou na categoria, ou que ela seja de um projeto. A projeção desconta só o que ainda resta.</p>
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
        <span class="t2" style="display:block">vira dia ${a.closeDay || 28} · ${st}${a.closeOk ? '' : ' · dias a confirmar'}</span>
        <span class="t2" style="display:block">orçado ${bare(orc)} · realizado ${bare(real)}</span></button>
      <span class="amt ${aberto > 0 ? 'o' : ''}">${bare(aberto > 0 ? aberto : orc)}</span>
      ${aberto > 0 ? `<button class="chip sm" data-pay="${a.id}" style="margin-left:6px">Pagar</button>` : ''}
    </div>`;
  }).join('');

  /* projetos: cada um mostra o orçamento do mês e quanto já foi lançado nele */
  const ps = projAtivos();
  const projHTML = `<div class="sect">
      <div class="sect-h"><h2>Projetos</h2><button class="link" id="proj-new">+ novo projeto</button></div>
      <div class="rows">${ps.length ? ps.map(p => {
        const m = projMes(p, state.ym), tt = projTotais(p);
        return `<button class="catline" data-proj="${p.id}">
          <div class="h"><span class="nm">${esc(p.name)}</span>
            <span class="vv">${m.estouro ? `<b style="color:var(--out)">passou ${bare(m.estouro)}</b>` : `${bare(m.resta)} <span style="color:var(--muted)">resta</span>`}</span></div>
          <div class="track"><i style="width:${pctBar(m.usado, m.orc)}%" class="${m.estouro ? 'over' : ''}"></i></div>
          <div class="sub">${m.orc || m.usado ? `${ymShort(state.ym)}: lançado ${money(m.usado)} de ${money(m.orc)}` : `sem orçamento em ${ymShort(state.ym)}`}${tt.orc ? ` · projeto ${money(tt.gasto)} de ${money(tt.orc)}` : ''}</div>
        </button>`;
      }).join('') : `<button class="row" id="proj-new2">
          <span class="mid"><span class="t1" style="display:block">Separe um orçamento para um objetivo</span>
          <span class="t2" style="display:block">reforma, viagem, festa: um valor por mês, e cada gasto amarrado a ele</span></span>
          <span class="amt" style="color:var(--accent)">criar</span></button>`}</div>
    </div>`;

  $('#v-mes').innerHTML = `
    ${tresMesesHTML()}
    ${avisosHTML()}
    ${PEND ? `<button class="pendbar" id="pend-open"><span><b>${PEND}</b> pendência${PEND > 1 ? 's' : ''} de configuração: o que falta ajustar para os números ficarem certos</span><span class="link">ver</span></button>` : ''}
    <div class="card hero">
      <div class="lbl">Realizado em ${ymLabel(state.ym)}</div>
      <div class="big num ${t.net < 0 ? 'neg' : 'pos'}">${money(t.net)}</div>
      <button class="hoje" id="saldo-hoje"><span>Saldo hoje nas contas${futHoje ? `<em>sem ${comSinal(futHoje)} com data futura</em>` : ''}</span>
        <span class="num ${saldoHoje < 0 ? 'neg' : ''}">${money(saldoHoje)} ›</span></button>
      <div class="split">
        <div class="in-b"><div class="k">Entrou</div><div class="v">${bare(t.in)}</div></div>
        <div class="out-b"><div class="k">Saiu</div><div class="v">${bare(t.out)}</div></div>
        <div class="ac-b"><div class="k">Sobra prevista</div><div class="v">${bare(sobra)}</div></div>
      </div>
      <div class="orc">
        <div><span>Receitas</span><span class="num">${bare(t.in)} <em>de ${bare(orcIn)}</em></span></div>
        <div><span>Despesas</span><span class="num">${bare(t.out)} <em>de ${bare(orcOut)}</em></span></div>
        ${res ? `<div><span>Reserva outras despesas</span><span class="num">${bare(restante)} <em>restante</em></span></div>` : ''}
        ${projRest ? `<div><span>Projetos, a gastar no mês</span><span class="num">${bare(projRest)} <em>separado</em></span></div>` : ''}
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
    ${projHTML}

    <div class="sect">
      <div class="sect-h"><h2>Para onde foi</h2><span class="link">${catRows.length} categoria${catRows.length === 1 ? '' : 's'}</span></div>
      <div class="rows">${catHTML}</div>
    </div>`;

  const f = $('#fita');
  f?.querySelectorAll('.day').forEach(b => b.onclick = () => {
    const d = +b.dataset.day;
    abrirExtrato({ selDay: d });
  });
  if (isCur && f) { const el = f.querySelector('.today'); if (el) f.scrollLeft = Math.max(0, el.offsetLeft - f.clientWidth / 2); }
  $('#clear-day')?.addEventListener('click', () => { state.selDay = 0; renderMes(); });
  $('#v-mes').querySelectorAll('[data-pay]').forEach(b =>
    b.onclick = e => { e.stopPropagation(); const a = byId(b.dataset.pay); openPay(a, compFor(a, state.ym)); });
  $('#v-mes').querySelectorAll('[data-cardym]').forEach(b => b.onclick = () => {
    abrirExtrato({ conta: b.dataset.cardym });
  });
  $('#res-edit')?.addEventListener('click', () => editReservaMes(state.ym));
  $('#v-mes').querySelectorAll('[data-ver]').forEach(b => b.onclick = () => abrirExtrato({ filtro: b.dataset.ver }));
  $('#v-mes').querySelectorAll('[data-catx]').forEach(b => b.onclick = () => abrirExtrato({ cat: b.dataset.catx }));
  wireAvisos($('#v-mes'));
  $('#saldo-hoje').onclick = () => go('contas');
  $('#m3-proj').onclick = () => go('projecao');
  $('#v-mes').querySelectorAll('[data-m3]').forEach(b => b.onclick = () => { state.ym = b.dataset.m3; state.selDay = 0; render(); });
  $('#res-open')?.addEventListener('click', () => openReserva(state.ym));
  $('#pend-open')?.addEventListener('click', openPendencias);
  $('#v-mes').querySelectorAll('[data-proj]').forEach(b => b.onclick = () => openProj(byId(b.dataset.proj)));
  $('#proj-new')?.addEventListener('click', () => editProj(null));
  $('#proj-new2')?.addEventListener('click', () => editProj(null));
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

/* ========================= extrato da reserva ========================= */
/* Tudo o que saiu da reserva de outras despesas no mês, com a classificação de
   cada gasto e os totais por categoria, conta ou cartão e pessoa. */
const catlineHTML = (nome, v, tot, sub) => `<div class="catline">
  <div class="h"><span class="nm">${esc(nome)}</span><span class="vv">${money(v)}</span></div>
  <div class="track"><i style="width:${pctBar(v, tot)}%"></i></div>
  <div class="sub">${sub}</div></div>`;
function diasHTML(lista) {
  const g = {};
  for (const x of lista) (g[x.date] ||= []).push(x);
  return Object.entries(g).map(([d, arr]) => `<div class="daysep"><span>${dateLabel(d)}</span>
    <span class="s">−${bare(arr.reduce((s, x) => s + x.cents, 0))}</span></div>
    <div class="rows">${arr.map(rowTx).join('')}</div>`).join('');
}
function openReserva(ym) {
  const info = reservaInfo(ym);
  const lista = txs().filter(t => t.res && t.kind === 'out' && bm(t) === ym)
    .sort((a, b) => b.date.localeCompare(a.date) || b.updatedAt - a.updatedAt);
  const soma = lista.reduce((s, t) => s + t.cents, 0);
  const pago = lista.filter(isDone).reduce((s, t) => s + t.cents, 0);
  const agrupa = f => {
    const m = {};
    for (const t of lista) { const k = f(t); (m[k] ||= { v: 0, n: 0 }); m[k].v += t.cents; m[k].n++; }
    return Object.entries(m).sort((a, b) => b[1].v - a[1].v);
  };
  const bloco = (titulo, pares) => pares.length ? `<div class="sect"><div class="sect-h"><h2>${titulo}</h2><span class="link">${pares.length}</span></div>
    <div class="rows">${pares.map(([k, x]) => catlineHTML(k, x.v, soma,
      `${pctBar(x.v, soma)}% do usado em lançamentos · ${x.n} lançamento${x.n > 1 ? 's' : ''}`)).join('')}</div></div>` : '';
  const passou = info?.estouro || 0;

  openSheet({
    title: `Reserva · ${ymShort(ym)}`, left: 'Fechar',
    html: `
      <div style="display:flex;justify-content:space-between;margin:0 0 9px">
        <button class="chip sm" id="rx-prev">‹ ${ymShort(shiftYM(ym, -1))}</button>
        <button class="chip sm" id="rx-next">${ymShort(shiftYM(ym, 1))} ›</button></div>
      ${info ? `<div class="card" style="padding:12px 13px">
        <div style="font-size:11px;color:var(--muted)">${passou ? 'Estourou' : 'Ainda reservado'} em ${ymLabel(ym)}</div>
        <div class="num" style="font-size:26px;font-weight:600;letter-spacing:-.03em;${passou ? 'color:var(--out)' : ''}">${money(passou ? -passou : info.restante)}</div>
        <div class="track"><i style="width:${pctBar(info.gasto, info.cents)}%" class="${passou ? 'over' : ''}"></i></div>
        <div class="orc">
          <div><span>Reservado no mês</span><span class="num">${bare(info.cents)}</span></div>
          ${info.abatido ? `<div><span>Abatido na planilha</span><span class="num">−${bare(info.abatido)}</span></div>` : ''}
          <div><span>Lançamentos pagos</span><span class="num">−${bare(pago)}</span></div>
          <div><span>Lançamentos previstos</span><span class="num">−${bare(soma - pago)}</span></div>
          <div class="tot"><span>${passou ? 'Passou do reservado' : 'Resta'}</span><span class="num ${passou ? 'neg' : 'pos'}">${money(passou ? -passou : info.restante)}</span></div>
        </div></div>`
      : `<div class="empty"><div class="e1">Sem reserva em ${ymLabel(ym)}</div><div class="e2">A reserva começa no mês definido em Ajustes.</div></div>`}
      ${bloco('Por categoria', agrupa(t => catName(t.cat)))}
      ${bloco('Por conta ou cartão', agrupa(t => acctName(t.acct)))}
      ${bloco('Por pessoa', agrupa(t => t.who || 'sem pessoa'))}
      <div class="sect"><div class="sect-h"><h2>Lançamentos que abateram</h2><span class="link">${lista.length} · ${money(soma)}</span></div>
        ${lista.length ? diasHTML(lista) : '<div class="rows"><div class="empty"><div class="e2">Nenhum lançamento abateu da reserva neste mês.</div></div></div>'}</div>
      <p class="note">No cartão, a data é a da compra e o gasto conta no mês em que a fatura vence.${info?.abatido ? ' "Abatido na planilha" é o que a planilha já descontava antes da Caderneta, sem o detalhe de cada gasto.' : ''} Toque num lançamento para corrigir a categoria, a pessoa ou se abate da reserva.</p>
      ${info ? '<button class="btn ghost" id="rx-edit" style="margin-top:10px">Mudar a reserva deste mês</button>' : ''}
      <div style="height:8px"></div>`,
    after: () => {
      $('#rx-prev').onclick = () => openReserva(shiftYM(ym, -1));
      $('#rx-next').onclick = () => openReserva(shiftYM(ym, 1));
      $('#rx-edit')?.addEventListener('click', () => editReservaMes(ym));
      wireRows($('#sh-body'));
    }
  });
}

/* ========================= projetos: telas ========================= */
function openProjList() {
  const ps = projs();
  openSheet({
    title: 'Projetos', left: 'Fechar', right: 'Novo', onRight: () => editProj(null),
    html: `<div class="rows">${ps.length ? ps.map(p => `<button class="set-row" data-p="${p.id}">
        <div><div class="k">${esc(p.name)}</div><div class="d">${p.status === 'encerrado' ? 'encerrado'
          : `${ymShort(state.ym)}: resta ${money(projMes(p, state.ym).resta)}`}</div></div><span class="v">abrir</span></button>`).join('')
      : '<div class="empty"><div class="e1">Nenhum projeto</div><div class="e2">Crie um para separar o orçamento de uma obra, viagem ou festa.</div></div>'}</div>
      <button class="btn" id="pjl-new" style="margin-top:10px">Novo projeto</button><div style="height:8px"></div>`,
    after: () => {
      $('#sh-body').querySelectorAll('[data-p]').forEach(b => b.onclick = () => openProj(byId(b.dataset.p)));
      $('#pjl-new').onclick = () => editProj(null);
    }
  });
}

function openProj(p0, anteriores = false) {
  const p = byId(p0.id);
  const ym = state.ym, m = projMes(p, ym), tt = projTotais(p);
  const cur = ymOf(todayISO());
  const todos = projMeses(p);
  /* o que importa é daqui para frente; os meses que já passaram ficam atrás de um toque */
  const meses = anteriores ? todos : todos.filter(mm => mm >= cur);
  const ocultos = todos.length - meses.length;
  const ligados = txs().filter(t => t.proj === p.id).sort((a, b) => b.date.localeCompare(a.date) || b.updatedAt - a.updatedAt);
  const itens = (p.itens || []).map(i => {
    const g = (i.antesCents || 0) + ligados.filter(t => t.projItem === i.id && t.kind === 'out' && !t.projAntes).reduce((s, t) => s + t.cents, 0);
    return `<div class="catline">
      <div class="h"><span class="nm">${esc(i.name)}</span><span class="vv">${money(g)} <span style="color:var(--muted)">de ${money(i.orcCents)}</span></span></div>
      <div class="track"><i style="width:${pctBar(g, i.orcCents)}%" class="${g > i.orcCents ? 'over' : ''}"></i></div></div>`;
  }).join('');

  openSheet({
    title: p.name, left: 'Fechar', right: 'Editar', onRight: () => editProj(p),
    html: `
      ${p.status === 'encerrado' ? '<p class="hint" style="text-align:center;margin:0 0 8px">Projeto encerrado: o orçamento não fica mais separado.</p>' : ''}
      <div class="card" style="padding:12px 13px">
        <div style="font-size:11px;color:var(--muted)">${ymLabel(ym)}</div>
        <div class="num" style="font-size:26px;font-weight:600;letter-spacing:-.03em;${m.estouro ? 'color:var(--out)' : ''}">${m.estouro ? money(-m.estouro) : money(m.resta)}
          <span style="font-size:12px;font-weight:500;color:var(--muted);letter-spacing:0">${m.estouro ? 'acima do orçado' : 'resta no mês'}</span></div>
        <div class="track"><i style="width:${pctBar(m.usado, m.orc)}%" class="${m.estouro ? 'over' : ''}"></i></div>
        <div class="orc">
          <div><span>Orçado no mês</span><span class="num">${bare(m.orc)}</span></div>
          <div><span>Lançado no mês</span><span class="num">${bare(m.usado)}</span></div>
          <div class="tot"><span>Projeto inteiro</span><span class="num">${bare(tt.gasto)}${tt.orc ? ` <em>de ${bare(tt.orc)}</em>` : ''}</span></div>
          ${tt.orc ? `<div><span>${tt.gasto > tt.orc ? 'Acima do total' : 'Falta do total'}</span><span class="num">${bare(Math.abs(tt.orc - tt.gasto))}</span></div>` : ''}
          ${p.antesCents ? `<div><span>Inclui gasto antes da Caderneta</span><span class="num">${bare(p.antesCents)}</span></div>` : ''}
        </div>
      </div>
      ${p.status === 'encerrado' ? '' : '<button class="btn" id="pj-lancar" style="margin-top:10px">Lançar despesa no projeto</button>'}

      <div class="sect">
        <div class="sect-h"><h2>Orçamento mês a mês</h2><button class="link" id="pj-plan">planejar</button></div>
        ${ocultos ? `<button class="link" id="pj-ant" style="margin:0 2px 7px;font-size:11.5px;color:var(--accent);font-weight:600">mostrar ${ocultos} ${ocultos > 1 ? 'meses anteriores' : 'mês anterior'}</button>` : ''}
        <div class="rows">${meses.length ? meses.map(mm => {
          const x = projMes(p, mm);
          return `<button class="catline" data-pm="${mm}">
            <div class="h"><span class="nm">${ymShort(mm)}${mm === cur ? ' · este mês' : ''}</span>
              <span class="vv">${bare(x.usado)} <span style="color:var(--muted)">de ${bare(x.orc)}</span></span></div>
            <div class="track"><i style="width:${pctBar(x.usado, x.orc)}%" class="${x.estouro ? 'over' : ''}"></i></div>
            <div class="sub">${x.estouro ? `<b style="color:var(--out)">passou ${money(x.estouro)}</b>` : `resta ${money(x.resta)}`}</div></button>`;
        }).join('') : '<div class="empty"><div class="e2">Nenhum mês planejado. Toque em planejar.</div></div>'}</div>
        <p class="note">O orçamento de cada mês já entra no orçamento do mês: o que ainda não foi lançado fica separado da sobra, como a reserva. Um lançamento só é aceito se houver orçamento no mês em que ele cai. Toque num mês para mudar o valor.</p>
      </div>

      ${itens ? `<div class="sect"><div class="sect-h"><h2>Itens do plano</h2><span class="link">${(p.itens || []).length}</span></div>
        <div class="rows">${itens}</div></div>` : ''}

      <div class="sect"><div class="sect-h"><h2>Lançamentos</h2><span class="link">${ligados.length}</span></div>
        <div class="rows">${ligados.length ? ligados.slice(0, 60).map(rowTxD).join('') : '<div class="empty"><div class="e2">Nada lançado ainda.</div></div>'}</div></div>
      ${p.note ? `<p class="note">${esc(p.note)}</p>` : ''}
      <button class="btn ghost" id="pj-status" style="margin-top:12px">${p.status === 'encerrado' ? 'Reabrir projeto' : 'Encerrar projeto'}</button>
      <div style="height:8px"></div>`,
    after: () => {
      $('#pj-lancar')?.addEventListener('click', () => openEntry(null, { proj: p.id }));
      $('#pj-plan').onclick = () => planProj(p);
      $('#pj-ant')?.addEventListener('click', () => openProj(p, true));
      $('#sh-body').querySelectorAll('[data-pm]').forEach(b => b.onclick = () => {
        const mm = b.dataset.pm, x = projMes(p, mm);
        askText(`${p.name} · ${ymLabel(mm)}`, fmtCents(x.orc),
          `Orçamento do projeto neste mês. Já lançado: ${money(x.usado)}.`, v => {
            const c = toCentsBR(v);
            if (c < x.usado) { toast(`Já há ${money(x.usado)} lançado em ${ymShort(mm)}.`); return openProj(p); }
            const q = byId(p.id); q.byYM = { ...(q.byYM || {}), [mm]: c };
            put(q); render(); openProj(q); toast('Orçamento do mês salvo.');
          });
      });
      $('#pj-status').onclick = () => {
        const q = byId(p.id); q.status = q.status === 'encerrado' ? 'ativo' : 'encerrado';
        put(q); render(); openProj(q);
        toast(q.status === 'encerrado' ? 'Projeto encerrado.' : 'Projeto reaberto.');
      };
      wireRows($('#sh-body'));
    }
  });
}

function editProj(p) {
  const isNew = !p;
  const d = p ? JSON.parse(JSON.stringify(byId(p.id))) : {
    t: 'proj', name: '', status: 'ativo', orcCents: 0, antesCents: 0, note: '', itens: [], byYM: {}, planOk: false, deleted: false
  };
  const paint = () => openSheet({
    title: isNew ? 'Novo projeto' : 'Editar projeto',
    left: isNew ? 'Cancelar' : 'Voltar', onLeft: isNew ? closeSheet : () => openProj(p),
    right: 'Salvar', onRight: save,
    html: `
      <div class="field"><label>Nome</label><input id="pj-name" value="${esc(d.name)}" placeholder="ex.: Obra, Viagem, Casamento"></div>
      <div class="field"><label>Orçamento total (R$) <span style="font-weight:400;color:var(--faint)">(opcional)</span></label>
        <input id="pj-orc" type="text" inputmode="decimal" value="${d.orcCents ? fmtCents(d.orcCents) : ''}" placeholder="quanto pretende gastar no total"></div>
      <div class="field"><label>Já gasto antes da Caderneta (R$) <span style="font-weight:400;color:var(--faint)">(opcional)</span></label>
        <input id="pj-antes" type="text" inputmode="decimal" value="${d.antesCents ? fmtCents(d.antesCents) : ''}" placeholder="0,00"></div>
      <div class="field"><label>Itens do plano <span style="font-weight:400;color:var(--faint)">(opcional)</span></label>
        <div class="parts" id="pj-itens">${(d.itens || []).map((i, k) => `<div class="part">
          <input data-in="${k}" value="${esc(i.name)}" placeholder="ex.: material">
          <input data-iv="${k}" inputmode="decimal" value="${i.orcCents ? fmtCents(i.orcCents) : ''}" placeholder="0,00">
          <button data-ix="${k}" aria-label="Remover item">✕</button></div>`).join('')}</div>
        <button class="chip sm" id="pj-additem" style="margin-top:6px">+ item</button>
        <p class="note">Divida o projeto em partes (material, mão de obra) para ver quanto foi em cada uma. Ao lançar, você escolhe o item.</p></div>
      <div class="field"><label>Observação</label><input id="pj-note" value="${esc(d.note || '')}" placeholder="opcional"></div>
      <button class="btn" id="pj-save">${isNew ? 'Criar e planejar os meses' : 'Salvar'}</button>
      ${isNew ? '' : '<button class="btn danger" id="pj-del">Excluir projeto</button>'}
      <div style="height:8px"></div>`,
    after: () => {
      $('#pj-additem').onclick = () => { read(); d.itens = [...(d.itens || []), { id: uid(), name: '', orcCents: 0, antesCents: 0 }]; paint();
        setTimeout(() => $(`[data-in="${d.itens.length - 1}"]`)?.focus(), 60); };
      $('#pj-itens').querySelectorAll('[data-ix]').forEach(b => b.onclick = () => { read(); d.itens.splice(+b.dataset.ix, 1); paint(); });
      $('#pj-save').onclick = save;
      $('#pj-del')?.addEventListener('click', () => {
        if (!confirm(`Excluir o projeto ${d.name}? Os lançamentos continuam, só deixam de estar amarrados a ele.`)) return;
        const soltos = txs().filter(t => t.proj === d.id);
        soltos.forEach(t => { delete t.proj; delete t.projItem; delete t.projAntes; });
        if (soltos.length) putMany(soltos);
        softDelete(d.id); closeSheet(); render(); toast('Projeto excluído.');
      });
      if (isNew) setTimeout(() => $('#pj-name')?.focus(), 120);
    }
  });
  function read() {
    d.name = $('#pj-name').value.trim();
    d.orcCents = toCentsBR($('#pj-orc').value);
    d.antesCents = toCentsBR($('#pj-antes').value);
    d.note = $('#pj-note').value.trim();
    (d.itens || []).forEach((i, k) => {
      const n = $(`[data-in="${k}"]`), v = $(`[data-iv="${k}"]`);
      if (n) i.name = n.value.trim();
      if (v) i.orcCents = toCentsBR(v.value);
    });
  }
  function save() {
    read();
    if (!d.name) return toast('Dê um nome para o projeto.');
    d.itens = (d.itens || []).filter(i => i.name || i.orcCents);
    const r = put(d);
    render();
    if (isNew) { toast('Projeto criado. Agora o orçamento de cada mês.'); planProj(r); }
    else { openProj(r); toast('Projeto salvo.'); }
  }
  paint();
}

/* planejar: quanto vai para o projeto em cada mês */
function planProj(p0, voltar) {
  const p = byId(p0.id);
  const cur = ymOf(todayISO());
  const rows = {}, usado = {};
  for (const m of projMeses(p)) { rows[m] = p.byYM?.[m] || 0; usado[m] = projUsado(p.id, m); }
  let passados = false;
  const back = () => (voltar ? voltar() : openProj(p));
  const paint = () => {
    const ms = Object.keys(rows).sort();
    const vis = passados ? ms : ms.filter(m => m >= cur);
    const ocultos = ms.length - vis.length;
    const soma = ms.reduce((s, m) => s + (rows[m] || 0), 0);
    /* parcelas importadas já estão no "gasto antes": não contam duas vezes */
    const antesNoPlano = txs().filter(t => t.proj === p.id && t.kind === 'out' && t.projAntes).reduce((s, t) => s + t.cents, 0);
    const plano = (p.antesCents || 0) + soma - antesNoPlano, dif = (p.orcCents || 0) - plano;
    openSheet({
      title: `Planejar · ${p.name}`, left: 'Voltar', onLeft: back, right: 'Salvar', onRight: save,
      html: `
        <p class="note" style="margin:0 2px 12px;font-size:12px">Quanto você pretende gastar no projeto em cada mês. Esse valor sai da sobra do mês, e o app só aceita lançamentos no projeto enquanto houver orçamento no mês em que eles caem.</p>
        <div class="field"><label>Preencher vários meses de uma vez</label>
          <div class="grid3">
            <input type="month" id="pl-ini" value="${cur}" aria-label="Primeiro mês">
            <input id="pl-val" type="text" inputmode="decimal" placeholder="valor/mês" aria-label="Valor por mês">
            <input id="pl-n" type="number" inputmode="numeric" min="1" max="60" value="6" aria-label="Quantos meses"></div>
          <p class="note" style="margin-top:4px">primeiro mês · valor por mês · quantos meses</p>
          <button class="chip sm" id="pl-fill" style="margin-top:6px">Preencher</button></div>
        <div class="field"><label>Mês a mês</label>
          ${ocultos ? `<button class="link" id="pl-past" style="margin:0 2px 6px">mostrar ${ocultos} ${ocultos > 1 ? 'meses anteriores' : 'mês anterior'}</button>` : ''}
          <div class="parts" id="pl-rows">${vis.map(m => `<div class="part pm2">
            <span>${ymLabel(m)}${usado[m] ? `<em>lançado ${money(usado[m])}</em>` : ''}</span>
            <input data-pv="${m}" inputmode="decimal" value="${rows[m] ? fmtCents(rows[m]) : ''}" placeholder="0,00" aria-label="Orçamento de ${ymShort(m)}">
            <button data-px="${m}" ${usado[m] ? 'disabled style="opacity:.3"' : ''} aria-label="Tirar ${ymShort(m)}">✕</button></div>`).join('')
            || '<p class="note">Nenhum mês ainda. Use "Preencher" ou "+ mês".</p>'}</div>
          <button class="chip sm" id="pl-add" style="margin-top:6px">+ mês</button>
          <p class="note">Soma de todos os meses: <b>${money(soma)}</b>.${p.orcCents ? ` ${p.antesCents ? 'Com o gasto antes da Caderneta, o' : 'O'} projeto fica em ${money(plano)} de ${money(p.orcCents)} do orçamento total${dif > 0 ? `: faltam ${money(dif)} para distribuir nos meses` : dif < 0 ? `: passa ${money(-dif)} do total` : ', certinho'}.` : ''}</p></div>
        <button class="btn" id="pl-save">Salvar orçamento</button><div style="height:8px"></div>`,
      after: () => {
        $('#pl-fill').onclick = () => {
          read();
          const ini = $('#pl-ini').value, v = toCentsBR($('#pl-val').value), n = clamp(+$('#pl-n').value || 0, 1, 60);
          if (!/^\d{4}-\d{2}$/.test(ini)) return toast('Escolha o primeiro mês.');
          if (!v) return toast('Informe o valor por mês.');
          for (let k = 0; k < n; k++) rows[shiftYM(ini, k)] = Math.max(v, usado[shiftYM(ini, k)] || 0);
          if (ini < cur) passados = true;
          paint();
        };
        $('#pl-add').onclick = () => {
          read();
          const ms = Object.keys(rows).sort();
          const next = ms.length ? shiftYM(ms[ms.length - 1], 1) : cur;
          rows[next] = 0; paint();
          setTimeout(() => $(`[data-pv="${next}"]`)?.focus(), 60);
        };
        $('#pl-past')?.addEventListener('click', () => { read(); passados = true; paint(); });
        $('#pl-rows').querySelectorAll('[data-px]').forEach(b => b.onclick = () => { read(); delete rows[b.dataset.px]; paint(); });
        $('#pl-save').onclick = save;
      }
    });
  };
  function read() {
    $('#sh-body').querySelectorAll('[data-pv]').forEach(i => { rows[i.dataset.pv] = toCentsBR(i.value); });
  }
  function save() {
    read();
    const abaixo = Object.keys(usado).sort().find(m => usado[m] > (rows[m] || 0));
    if (abaixo) return toast(`Em ${ymShort(abaixo)} já há ${money(usado[abaixo])} lançado: o orçamento não pode ficar abaixo.`);
    const q = byId(p.id);
    q.byYM = Object.fromEntries(Object.entries(rows).filter(([m, v]) => v > 0 || usado[m]).sort());
    q.planOk = true;
    put(q); render(); toast('Orçamento do projeto salvo.');
    back();
  }
  paint();
}

/* Sem orçamento no mês do projeto: mostra quanto falta e só salva depois de ajustar. */
const bloqueioHTML = falta => `<div class="alerta warn" style="margin-top:4px">
  <div class="ah">Sem orçamento no projeto</div>
  <div>${esc(falta[0].name)} não tem saldo para isto ${falta.length > 1 ? 'nestes meses' : `em ${ymLabel(falta[0].ym)}`}. Para salvar, aumente o orçamento. O valor a mais sai da sobra do mês.</div>
  ${falta.map((f, i) => `<div class="fx">
    <span><b>${ymShort(f.ym)}</b> · orçado ${bare(f.orc)}, já lançado ${bare(f.usado)}, este ${bare(f.add)}</span>
    <input data-fx="${i}" type="text" inputmode="decimal" value="${fmtCents(f.precisa)}" aria-label="Novo orçamento de ${ymShort(f.ym)}"></div>`).join('')}
  <div class="note" style="margin:6px 0 0">Já vem com o mínimo necessário. Pode colocar mais.</div>
</div>`;
function aplicarAjuste(falta) {
  const novos = falta.map((f, i) => ({ f, v: toCentsBR($(`[data-fx="${i}"]`)?.value) }));
  const curto = novos.find(x => x.v < x.f.precisa);
  if (curto) { toast(`${ymShort(curto.f.ym)} precisa de pelo menos ${money(curto.f.precisa)}.`); return false; }
  const mud = {};
  for (const { f, v } of novos) { const p = mud[f.pid] || byId(f.pid); p.byYM = { ...(p.byYM || {}), [f.ym]: v }; mud[f.pid] = p; }
  putMany(Object.values(mud));
  return true;
}
function bloqueioProj(falta, onOk, onBack) {
  openSheet({
    title: 'Orçamento do projeto', left: 'Voltar', onLeft: onBack,
    html: `${bloqueioHTML(falta)}
      <button class="btn" id="bq-ok" style="margin-top:12px">Aumentar o orçamento e salvar</button>
      <button class="btn ghost" id="bq-back">Voltar e corrigir</button><div style="height:8px"></div>`,
    after: () => {
      $('#bq-ok').onclick = () => { if (aplicarAjuste(falta)) onOk(); };
      $('#bq-back').onclick = onBack;
    }
  });
}

/* ========================= pendências ========================= */
/* O que falta configurar para os números ficarem certos. Cada item pode ser
   resolvido ou descartado; o descarte é sincronizado entre os celulares. */
const PARC_RE = /(\d{1,3})\s*(?:de|\/)\s*(\d{1,3})\b/i;
const GENERICAS = /^(compras do cart[aã]o|despesas avulsas|receitas avulsas|outros|outras|outras despesas|diversos)$/i;
const stemNote = s => String(s || '').replace(PARC_RE, '').replace(/\s+/g, ' ').trim().toLowerCase();
const hashKey = s => { let h = 5381; for (const ch of s) h = (h * 33 + ch.charCodeAt(0)) >>> 0; return h.toString(36) + s.length.toString(36); };
const descartadas = () => new Set(all('pend').map(r => r.key));
function descartar(keys) {
  putMany([].concat(keys).map(key => ({ id: 'pend-' + hashKey(key), t: 'pend', key, at: now(), deleted: false })));
}
const periodo = l => { const a = bm(l[0]), b = bm(l[l.length - 1]); return a === b ? ymShort(a) : `${ymShort(a)} a ${ymShort(b)}`; };
const nomeNota = t => (t.note || '').replace(PARC_RE, '').replace(/\s+/g, ' ').trim();

/* Compras parceladas sem "parcela X de Y". A planilha repete o mesmo texto todo
   mês, então a sugestão parte da última parcela lançada. */
function gruposParcela() {
  const g = {};
  for (const t of txs()) {
    if (t.kind !== 'out' || t.parcOf) continue;
    const m = (t.note || '').match(PARC_RE);
    const ok = m && +m[1] >= 1 && +m[1] <= +m[2];
    if (!ok && !/parcelad/i.test(catName(t.cat))) continue;
    const k = ['parc', stemNote(t.note), t.acct, t.cents, ok ? m[1] + '/' + m[2] : ''].join('|');
    (g[k] ||= []).push(t);
  }
  const out = [];
  for (const [k, l] of Object.entries(g)) {
    l.sort((a, b) => bm(a).localeCompare(bm(b)) || a.date.localeCompare(b.date));
    /* duas compras iguais no mesmo mês são duas séries */
    const series = [];
    for (const t of l) {
      const s = series.find(s => !s.some(x => bm(x) === bm(t)));
      s ? s.push(t) : series.push([t]);
    }
    series.forEach((s, i) => {
      const m = (s[0].note || '').match(PARC_RE);
      const ok = m && +m[1] >= 1 && +m[1] <= +m[2];
      const span = ymDiff(bm(s[0]), bm(s[s.length - 1]));
      let of = ok ? +m[2] : span + 1, n = of - span;
      const suspeito = n < 1;
      if (suspeito) n = +m[1];
      out.push({ key: k + '#' + i, itens: s, n, of, span, texto: ok ? `${m[1]} de ${m[2]}` : '', suspeito });
    });
  }
  return out.sort((a, b) => b.itens.length - a.itens.length);
}
/* sem categoria, ou numa categoria genérica que veio da planilha; agrupados pela observação */
function gruposClassif() {
  const g = {};
  for (const t of txs()) {
    if (t.kind !== 'out' && t.kind !== 'in') continue;
    const c = byId(t.cat);
    const sem = !t.cat || !c || c.deleted;
    if (!sem && !GENERICAS.test(c.name.trim())) continue;
    const k = ['cls', t.kind, sem ? '' : t.cat, stemNote(t.note)].join('|');
    (g[k] ||= { key: k, sem, kind: t.kind, cat: sem ? '' : t.cat, itens: [] }).itens.push(t);
  }
  return Object.values(g).map(x => { x.itens.sort((a, b) => bm(a).localeCompare(bm(b))); return x; })
    .sort((a, b) => (b.sem - a.sem) || b.itens.length - a.itens.length);
}

/* ---------- alterações ao mesmo tempo (conflitos) ---------- */
const CAMPO = {
  cents: 'valor', planCents: 'valor previsto', date: 'data', note: 'observação', cat: 'categoria', acct: 'conta',
  to: 'conta de destino', status: 'baixa', kind: 'tipo', who: 'quem', parts: 'composição', useParts: 'composição',
  proj: 'projeto', projItem: 'item do projeto', res: 'reserva', parcN: 'parcela', parcOf: 'nº de parcelas', serie: 'série',
  faturaYM: 'fatura', fatYM: 'fatura', venceFix: 'vencimento da fatura', name: 'nome', budgetCents: 'limite', byYM: 'orçamento por mês', itens: 'itens', orcCents: 'orçamento',
  antesCents: 'gasto antes', closeDay: 'dia que vira', dueDay: 'dia do pagamento', openCents: 'saldo inicial',
  closeOk: 'dias conferidos', oculta: 'não aparece ao lançar', deleted: 'exclusão', limitCents: 'limite'
};
const nomeCampo = k => CAMPO[k] || k;
const listaCampos = ks => { const n = [...new Set(ks.map(nomeCampo))]; return n.length > 1 ? n.slice(0, -1).join(', ') + ' e ' + n[n.length - 1] : n[0] || ''; };
const nomeQuem = q => !q ? 'O outro celular' : q === CFG.who ? 'Você, no outro aparelho,' : q;
function descReg(r) {
  if (!r) return 'um registro';
  if (r.t === 'tx') return `"${r.note || (r.kind === 'pay' ? 'Fatura ' + acctName(r.to) : catName(r.cat))}" de ${fmtD(r.date)} (${money(r.cents)})`;
  if (r.t === 'acct') return (r.kind === 'cartao' ? 'o cartão ' : 'a conta ') + r.name;
  if (r.t === 'cat') return 'a categoria ' + r.name;
  if (r.t === 'proj') return 'o projeto ' + r.name;
  if (r.t === 'res') return 'a reserva de outras despesas';
  return 'um registro';
}
function fmtCampo(k, v) {
  if (v === undefined || v === null || v === '') return '—';
  if (k === 'deleted') return v ? 'excluído' : 'ativo';
  if (typeof v === 'boolean') return v ? 'sim' : 'não';
  if (/Cents$/.test(k) || k === 'cents') return money(v);
  if (k === 'date') return fmtD(v);
  if (k === 'cat') return catName(v);
  if (k === 'acct' || k === 'to') return acctName(v);
  if (k === 'proj') return projName(v) || '—';
  if (k === 'status') return v === 'plan' ? 'previsto' : 'baixado';
  if (k === 'faturaYM' || k === 'fatYM' || k === 'venceFix') return ymShort(v);
  if (k === 'byYM') return Object.entries(v).filter(([, c]) => c).map(([m, c]) => `${ymShort(m)} ${bare(c)}`).join(' · ') || '—';
  if (k === 'parts' && Array.isArray(v)) return v.map(p => `${p.name || p.note || 'item'} ${bare(p.cents)}`).join(' · ');
  if (k === 'itens' && Array.isArray(v)) return v.map(i => i.name).join(', ');
  if (typeof v === 'object') return JSON.stringify(v).slice(0, 80);
  return String(v);
}
function conflitoItem(c) {
  const r = DB.recs[c.rid] || c.perdeu, Q = nomeQuem(c.quem), qs = c.quem && c.quem !== CFG.who ? c.quem : 'o outro aparelho';
  const desc = descReg(r), campos = listaCampos(c.campos.filter(k => k !== 'deleted'));
  const T = {
    campos: c.venceu === 'eu'
      ? [`${Q} também alterou ${desc}`, `Vocês dois mudaram ${campos}. Ficou a sua, que é a mais recente.`]
      : [`${Q} alterou ${desc} depois de você`, `Vocês dois mudaram ${campos}. Ficou a de ${qs}, que é a mais recente.`],
    excluiu: [`${Q} excluiu ${desc}`, `Você tinha alterado ${campos || 'esse registro'} antes. Ficou excluído; dá para restaurar com a sua versão.`],
    'alterou-excluido': [`${Q} alterou ${desc}, que você excluiu`, `Mudou ${campos}. Continua excluído; dá para restaurar com a versão de ${qs}.`]
  }[c.tipo] || ['Alteração ao mesmo tempo', ''];
  return { key: 'conf:' + c.id, titulo: T[0], texto: `${T[1]} (${dataHora(c.at)})`, acao: 'Comparar',
    run: () => openConflito(c), onDescartar: () => tirarConflito(c.id) };
}
function tirarConflito(id) { CONF = CONF.filter(c => c.id !== id); saveConf(); }
function openConflito(c) {
  const cur = DB.recs[c.rid];
  if (!cur) { tirarConflito(c.id); toast('Esse registro não existe mais.'); return openPendencias(); }
  const qs = c.quem && c.quem !== CFG.who ? c.quem : 'outro aparelho';
  const restaura = c.tipo !== 'campos';
  const outraNome = c.tipo === 'excluiu' || (c.tipo === 'campos' && c.venceu !== 'eu') ? 'A sua' : `A de ${qs}`;
  const linhas = c.campos.filter(k => k !== 'deleted').map(k => `<div class="cf-l"><div class="cf-k">${esc(nomeCampo(k))}</div>
      <div class="cf-v"><span>Ficou</span>${esc(fmtCampo(k, cur[k]))}</div>
      <div class="cf-v alt"><span>${esc(outraNome)}</span>${esc(fmtCampo(k, c.perdeu[k]))}</div></div>`).join('');
  const usar = c.tipo === 'excluiu' ? 'Restaurar com a minha versão' : c.tipo === 'alterou-excluido' ? `Restaurar com a versão de ${qs}`
    : c.venceu === 'eu' ? `Usar a de ${qs}` : 'Usar a minha';
  const manter = restaura ? 'Deixar excluído' : c.venceu === 'eu' ? 'Manter a minha' : `Manter a de ${qs}`;
  openSheet({
    title: 'Alteração ao mesmo tempo', left: 'Voltar', onLeft: openPendencias,
    html: `<p class="note" style="margin:0 2px 12px;font-size:12px">${esc(conflitoItem(c).titulo)}.${restaura ? ' Hoje está <b>excluído</b>.' : ''}</p>
      <div class="card" style="padding:4px 14px">${linhas || '<p class="note">Só a exclusão mudou.</p>'}</div>
      <button class="btn" id="cf-usar" style="width:100%;margin-top:14px">${esc(usar)}</button>
      <button class="btn ghost" id="cf-manter" style="width:100%;margin-top:8px">${esc(manter)}</button>
      <div style="height:10px"></div>`,
    after: () => {
      $('#cf-usar').onclick = () => {
        const atual = DB.recs[c.rid];
        let rec;
        if (restaura) rec = { ...copia(c.perdeu), deleted: false };
        else { rec = copia(atual); for (const k of c.campos) { if (k in c.perdeu) rec[k] = copia(c.perdeu[k]); else delete rec[k]; } }
        rec.updatedAt = atual.updatedAt;   /* para o carimbo novo ficar acima do atual */
        delete rec._seq;
        put(rec); tirarConflito(c.id); render(); openPendencias(); toast(restaura ? 'Restaurado.' : 'Pronto.');
      };
      $('#cf-manter').onclick = () => { tirarConflito(c.id); render(); openPendencias(); toast('Mantido.'); };
    }
  });
}

function pendencias() {
  const fora = descartadas(), L = [];
  const td = todayISO(), cur = ymOf(td);
  const add = x => { if ((x.keys || [x.key]).some(k => !fora.has(k))) L.push(x); };
  const usadas = new Set();
  for (const t of txs()) { if (t.acct) usadas.add(t.acct); if (t.to) usadas.add(t.to); }

  /* aviso de exclusão some se alguém já restaurou o registro */
  for (const c of [...CONF].reverse()) if (c.tipo === 'campos' || DB.recs[c.rid]?.deleted) L.push(conflitoItem(c));

  if (!CFG.scriptUrl) add({
    key: 'sync', titulo: 'Sincronização desligada', acao: 'Configurar',
    texto: 'Sem o endereço do script, o que você lança fica só neste aparelho.', run: () => { closeSheet(); go('ajustes'); }
  });

  for (const a of cards()) {
    if (a.closeOk || !usadas.has(a.id)) continue;
    add({
      key: 'card:' + a.id, titulo: `${a.name}: confirme o dia que vira`, acao: 'Conferir cartão',
      texto: `Está vira dia ${a.closeDay || 28} e paga dia ${a.dueDay || 5}, estimados na importação. Esses dias decidem em que fatura e em que mês do orçamento cai cada compra.`,
      run: () => openAcct(a, openPendencias)
    });
  }

  for (const p of projAtivos()) {
    const futuros = Object.keys(p.byYM || {}).filter(m => m >= cur && p.byYM[m] > 0);
    if (!p.planOk || !futuros.length) add({
      key: `proj-plan:${p.id}:${p.planOk ? 'f' : 'p'}`, titulo: `${p.name}: defina o orçamento mês a mês`, acao: 'Planejar meses',
      texto: p.planOk ? 'Não há orçamento para este mês nem para os próximos. Sem ele, o app não aceita despesas no projeto.'
        : 'Veio preenchido com o que já estava lançado em cada mês. Coloque quanto pretende gastar em cada mês daqui para frente.',
      run: () => planProj(p, openPendencias)
    });
    for (const m of projMeses(p)) {
      const x = projMes(p, m);
      if (x.estouro) add({
        key: `proj-over:${p.id}:${m}:${x.usado}`, titulo: `${p.name} passou do orçamento em ${ymShort(m)}`, acao: 'Ajustar orçamento',
        texto: `Lançado ${money(x.usado)} para ${money(x.orc)} orçados (mudou a data, o valor ou o cartão de algum lançamento).`,
        run: () => planProj(p, openPendencias)
      });
    }
  }

  const pc = gruposParcela().filter(g => !fora.has(g.key));
  if (pc.length) {
    const n = pc.reduce((s, g) => s + g.itens.length, 0);
    add({
      keys: pc.map(g => g.key), n: pc.length, titulo: 'Parcelas sem número', acao: 'Numerar',
      texto: `${n} lançamentos de ${pc.length} compras parceladas estão sem "parcela X de Y". A observação da planilha repete o mesmo número todo mês, então sugiro a numeração a partir da última parcela lançada.`,
      run: () => listaParc()
    });
  }

  const cls = gruposClassif().filter(g => !fora.has(g.key));
  const sem = cls.filter(g => g.sem), gen = cls.filter(g => !g.sem);
  const nIt = l => l.reduce((s, g) => s + g.itens.length, 0);
  if (sem.length) add({
    keys: sem.map(g => g.key), n: nIt(sem), titulo: 'Lançamentos sem categoria', acao: 'Classificar',
    texto: 'Sem categoria eles não aparecem direito em "Para onde foi" nem nos limites.', run: () => listaClassif(true)
  });
  if (gen.length) {
    const nomes = [...new Set(gen.map(g => catName(g.cat)))].slice(0, 3).join(', ');
    add({
      keys: gen.map(g => g.key), n: nIt(gen), titulo: 'Classificação genérica', acao: 'Revisar',
      texto: `${nIt(gen)} lançamentos em ${nomes}, como vieram da planilha. Agrupei pela observação: escolha a categoria certa uma vez para o grupo todo.`,
      run: () => listaClassif(false)
    });
  }

  for (const a of accts()) {
    if (usadas.has(a.id) || (a.kind !== 'cartao' && acctBalance(a.id))) continue;
    add({
      key: 'acct:' + a.id, titulo: `${a.name} sem uso`, acao: 'Remover',
      texto: `Nenhum lançamento usa ${a.kind === 'cartao' ? 'este cartão' : 'esta conta'}. Se não existe mais, remova para sair das escolhas ao lançar.`,
      run: () => { if (confirm(`Remover ${a.name}?`)) { softDelete(a.id); render(); openPendencias(); toast('Removido.'); } }
    });
  }

  const velhos = txs().filter(t => !isDone(t) && t.kind !== 'pay' && !(isCard(t.acct) && (t.kind === 'out' || t.kind === 'in')) && t.date < isoAdd(td, -90));
  if (velhos.length) add({
    key: 'velhos:' + hashKey(velhos.map(t => t.id).sort().join(',')), n: velhos.length, titulo: 'Previstos esquecidos', acao: 'Ver',
    texto: 'Lançamentos previstos de mais de 90 dias atrás que nunca foram baixados. Baixe o que aconteceu e exclua o que não vai acontecer.',
    run: () => openSheet({ title: 'Previstos esquecidos', left: 'Voltar', onLeft: openPendencias,
      html: `${diasHTML(velhos.sort((a, b) => b.date.localeCompare(a.date)))}<div style="height:8px"></div>`, after: () => wireRows($('#sh-body')) })
  });

  if (!reserva()) add({
    key: 'res', titulo: 'Reserva de outras despesas desligada', acao: 'Ligar',
    texto: 'Com ela, os gastos do dia a dia saem de um valor reservado por mês e a sobra fica certa.', run: () => { closeSheet(); go('ajustes'); }
  });
  return L;
}

function openPendencias() {
  const L = pendencias();
  const nFora = all('pend').length;
  openSheet({
    title: 'Pendências', left: 'Fechar',
    html: `<p class="note" style="margin:0 2px 12px;font-size:12px">O que falta configurar para os números ficarem certos. Resolva, ou descarte o que não quiser ajustar.</p>
      ${L.length ? L.map((x, i) => `<div class="pend">
        <div class="ph">${esc(x.titulo)}${x.n ? `<span class="pill">${x.n}</span>` : ''}</div>
        <div class="pt">${esc(x.texto)}</div>
        <div class="pa"><button class="chip sm" data-pa="${i}">${esc(x.acao)}</button><button class="link" data-pd="${i}">Descartar</button></div>
      </div>`).join('') : '<div class="empty"><div class="e1">Nada pendente</div><div class="e2">Tudo configurado.</div></div>'}
      ${nFora ? `<button class="link" id="pend-volta" style="display:block;margin:12px auto 4px">${nFora} descartada${nFora > 1 ? 's' : ''} · mostrar de novo</button>` : ''}
      <div style="height:10px"></div>`,
    after: () => {
      $('#sh-body').querySelectorAll('[data-pa]').forEach(b => b.onclick = () => L[+b.dataset.pa].run());
      $('#sh-body').querySelectorAll('[data-pd]').forEach(b => b.onclick = () => {
        const x = L[+b.dataset.pd]; if (x.onDescartar) x.onDescartar(); else descartar(x.keys || [x.key]); render(); openPendencias(); toast('Descartada.');
      });
      $('#pend-volta')?.addEventListener('click', () => { all('pend').forEach(r => softDelete(r.id)); render(); openPendencias(); });
    }
  });
}

function listaParc() {
  const fora = descartadas();
  const pc = gruposParcela().filter(g => !fora.has(g.key));
  if (!pc.length) return openPendencias();
  openSheet({
    title: 'Parcelas sem número', left: 'Voltar', onLeft: openPendencias,
    html: `<p class="note" style="margin:0 2px 10px;font-size:12px">Toque numa compra para conferir a numeração sugerida e aplicar.</p>
      <div class="rows">${pc.map((g, i) => `<div class="row">
        <button class="mid" data-g="${i}" style="text-align:left;background:none">
          <span class="t1" style="display:block">${esc(nomeNota(g.itens[0]) || catName(g.itens[0].cat))}<span class="pill">${g.itens.length}×</span></span>
          <span class="t2" style="display:block">${esc(acctName(g.itens[0].acct))} · ${bare(g.itens[0].cents)} · ${periodo(g.itens)} · ${g.suspeito ? 'conferir' : `${g.n}/${g.of} a ${g.n + g.span}/${g.of}`}</span></button>
        <button class="chip sm" data-gx="${i}">Descartar</button></div>`).join('')}</div><div style="height:8px"></div>`,
    after: () => {
      $('#sh-body').querySelectorAll('[data-g]').forEach(b => b.onclick = () => definirParcelas(pc[+b.dataset.g]));
      $('#sh-body').querySelectorAll('[data-gx]').forEach(b => b.onclick = () => { descartar(pc[+b.dataset.gx].key); render(); listaParc(); });
    }
  });
}

function definirParcelas(g) {
  const s = g.itens, first = bm(s[0]), last = bm(s[s.length - 1]);
  openSheet({
    title: 'Numerar parcelas', left: 'Voltar', onLeft: listaParc,
    html: `<p class="note" style="margin:0 2px 12px;font-size:12.5px"><b>${esc(nomeNota(s[0]) || catName(s[0].cat))}</b> · ${esc(acctName(s[0].acct))} · ${s.length} lançamento${s.length > 1 ? 's' : ''} de ${money(s[0].cents)} · ${periodo(s)}${g.texto ? `. A observação diz "${esc(g.texto)}" em todos os meses.` : '.'}${g.suspeito ? ' Há mais meses do que parcelas: talvez não seja parcelado.' : ''}</p>
      <div class="field"><label>Em ${ymLabel(first)} era a parcela</label>
        <div class="parc"><input id="pp-n" type="number" inputmode="numeric" min="1" value="${g.n}" aria-label="Parcela em ${ymShort(first)}">
          <span>de</span><input id="pp-of" type="number" inputmode="numeric" min="1" value="${g.of}" aria-label="Total de parcelas"></div>
        <p class="hint" id="pp-res"></p></div>
      <button class="btn" id="pp-ok">Aplicar ${s.length > 1 ? `aos ${s.length}` : ''}</button>
      <button class="btn ghost" id="pp-no">Não é parcelado</button>
      <div class="sect"><div class="sect-h"><h2>Lançamentos</h2><span class="link">${s.length}</span></div>
        <div class="rows">${s.map(rowTxD).join('')}</div></div><div style="height:8px"></div>`,
    after: () => {
      const span = ymDiff(first, last);
      const calc = () => {
        const n = Math.max(1, +$('#pp-n').value || 1), of = Math.max(1, +$('#pp-of').value || 1), ult = n + span;
        $('#pp-res').textContent = ult > of
          ? `Não fecha: em ${ymShort(last)} seria a ${ult}ª de ${of}. Aumente o total ou diminua a parcela.`
          : `${ymShort(first)} = ${n}/${of} … ${ymShort(last)} = ${ult}/${of}${ult < of ? ` · depois faltam ${of - ult}, ainda não lançadas` : ' (a última)'}`;
        return { n, of, ok: ult <= of };
      };
      $('#pp-n').oninput = calc; $('#pp-of').oninput = calc; calc();
      $('#pp-ok').onclick = () => {
        const { n, of, ok } = calc();
        if (!ok) return toast('A numeração não fecha.');
        const serie = s.find(t => t.serie)?.serie || uid();
        s.forEach(t => { t.parcN = n + ymDiff(first, bm(t)); t.parcOf = of; t.serie = t.serie || serie; });
        putMany(s); render(); toast(`${s.length} parcela${s.length > 1 ? 's' : ''} numerada${s.length > 1 ? 's' : ''}.`); listaParc();
      };
      $('#pp-no').onclick = () => { descartar(g.key); render(); listaParc(); };
    }
  });
}

function listaClassif(sem) {
  const fora = descartadas();
  const gs = gruposClassif().filter(g => !fora.has(g.key) && g.sem === sem);
  if (!gs.length) return openPendencias();
  openSheet({
    title: sem ? 'Sem categoria' : 'Classificação genérica', left: 'Voltar', onLeft: openPendencias,
    html: `<p class="note" style="margin:0 2px 10px;font-size:12px">Agrupados pela observação. Toque num grupo para escolher a categoria de todos de uma vez.</p>
      <div class="rows">${gs.map((g, i) => `<div class="row">
        <button class="mid" data-c="${i}" style="text-align:left;background:none">
          <span class="t1" style="display:block">${esc(nomeNota(g.itens[0]) || '(sem observação)')}<span class="pill">${g.itens.length}×</span></span>
          <span class="t2" style="display:block">${esc(g.sem ? 'sem categoria' : catName(g.cat))} · ${g.kind === 'in' ? 'entrada' : 'gasto'} · ${periodo(g.itens)} · ${money(g.itens.reduce((x, t) => x + t.cents, 0))}</span></button>
        <button class="chip sm" data-cx="${i}">Descartar</button></div>`).join('')}</div><div style="height:8px"></div>`,
    after: () => {
      $('#sh-body').querySelectorAll('[data-c]').forEach(b => b.onclick = () => classificar(gs[+b.dataset.c], () => listaClassif(sem)));
      $('#sh-body').querySelectorAll('[data-cx]').forEach(b => b.onclick = () => { descartar(gs[+b.dataset.cx].key); render(); listaClassif(sem); });
    }
  });
}

function classificar(g, voltar) {
  let sel = '';
  const paint = () => openSheet({
    title: 'Classificar', left: 'Voltar', onLeft: voltar,
    html: `<p class="note" style="margin:0 2px 12px;font-size:12.5px"><b>${esc(nomeNota(g.itens[0]) || '(sem observação)')}</b> · ${g.itens.length} lançamento${g.itens.length > 1 ? 's' : ''} · hoje em ${esc(g.sem ? 'sem categoria' : catName(g.cat))} · ${periodo(g.itens)}</p>
      <div class="field"><label>Categoria certa</label>
        <div class="chips wrap" id="cl-cats">${cats(g.kind).filter(c => c.id !== g.cat).map(c =>
          `<button class="chip sm" data-k="${c.id}" aria-pressed="${sel === c.id}">${esc(c.name)}</button>`).join('')}
          <button class="chip sm" id="cl-new">+ nova</button></div></div>
      <button class="btn" id="cl-ok" ${sel ? '' : 'disabled style="opacity:.5"'}>Classificar ${g.itens.length > 1 ? `os ${g.itens.length}` : ''}${sel ? ' em ' + esc(catName(sel)) : ''}</button>
      <div class="sect"><div class="sect-h"><h2>Lançamentos do grupo</h2></div>
        <div class="rows">${g.itens.slice(0, 40).map(rowTxD).join('')}</div></div><div style="height:8px"></div>`,
    after: () => {
      $('#cl-cats').querySelectorAll('[data-k]').forEach(b => b.onclick = () => { sel = b.dataset.k; paint(); });
      $('#cl-new').onclick = () => askText('Nova categoria', '', 'ex.: Farmácia', v => {
        const n = v.trim(); if (!n) return paint();
        sel = put({ t: 'cat', name: n, kind: g.kind, budgetCents: 0, deleted: false }).id; paint();
      });
      $('#cl-ok').onclick = () => {
        if (!sel) return toast('Escolha a categoria.');
        g.itens.forEach(t => { t.cat = sel; });
        putMany(g.itens); render(); toast(`${g.itens.length} lançamento${g.itens.length > 1 ? 's' : ''} em ${catName(sel)}.`); voltar();
      };
    }
  });
  paint();
}

/* ========================= view: extrato ========================= */
function renderExtrato() {
  let list = txOfMonth(state.ym);
  if (state.selDay) list = list.filter(x => dayOf(x.date) === state.selDay);
  if (state.filtro === 'plan') list = list.filter(x => !isDone(x));
  if (state.filtro === 'done') list = list.filter(isDone);
  if (state.who !== 'todos') list = list.filter(x => x.who === state.who);
  if (state.cat !== null) list = list.filter(x => x.kind === 'out' && String(x.cat) === state.cat);
  if (state.conta) list = list.filter(x => x.acct === state.conta || x.to === state.conta);
  if (state.q) {
    const q = state.q.toLowerCase();
    list = list.filter(x => (x.note || '').toLowerCase().includes(q)
      || catName(x.cat).toLowerCase().includes(q) || acctName(x.acct).toLowerCase().includes(q)
      || (x.proj && projName(x.proj).toLowerCase().includes(q)));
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
  const tira = [state.cat !== null && ['cat', catName(state.cat)], state.conta && ['conta', acctName(state.conta)], state.selDay && ['selDay', 'Dia ' + state.selDay]].filter(Boolean);
  const filtrado = tira.length || state.q || state.filtro !== 'todos' || state.who !== 'todos';
  $('#v-extrato').innerHTML = `
    <div class="field" style="margin-top:5px">
      <input id="q" type="search" placeholder="Buscar categoria, conta ou observação" value="${esc(state.q)}">
    </div>
    ${filtrado ? `<div class="filt"><span class="chips wrap">${tira.map(([k, n]) => `<button class="chip sm" data-tira="${k}" aria-pressed="true">${esc(n)} ✕</button>`).join('') || '<span class="note" style="margin:0">Extrato filtrado</span>'}</span>
      <button class="link" id="limpa-f">Limpar filtros</button></div>` : ''}
    <div class="chips">${fchips}</div>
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
  $('#v-extrato').querySelectorAll('[data-tira]').forEach(b => b.onclick = () => { state[b.dataset.tira] = SEM_FILTRO[b.dataset.tira]; renderExtrato(); });
  $('#limpa-f')?.addEventListener('click', () => { Object.assign(state, SEM_FILTRO); renderExtrato(); });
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
        <span class="l1">+${bare(x.ent)} · −${bare(x.sai)}${x.fat ? ` · fatura ${bare(x.fat)}` : ''}${x.res ? ` · reserva ${bare(x.res)}` : ''}${x.pr ? ` · projetos ${bare(x.pr)}` : ''}${x.atr ? ` · atrasados ${x.atr > 0 ? '+' : '−'}${bare(Math.abs(x.atr))}` : ''}</span>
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
      <p class="note">O número à direita parte do saldo real de hoje nas contas e aplica o que ainda está previsto. O mês atual inclui os atrasados: previstos sem baixa e faturas em aberto de meses anteriores, até 90 dias atrás. O "fluxo + mensais" é o da planilha: acumula o total orçado de cada mês menos a reserva e o orçamento de projetos que ainda restam, a partir do ponto de partida em Ajustes.</p>
    </div>`;

  $('#v-projecao').querySelectorAll('[data-ym]').forEach(b => b.onclick = () => {
    state.ym = b.dataset.ym; abrirExtrato();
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
        `vira dia ${a.closeDay || 28}`,
        `vence ${dayOf(venceISO(a, comp))}/${venceYM(a, comp).slice(5, 7)}`,
        `orçado ${bare(tot)}`,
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
    return `<button class="row" data-conta="${a.id}">
      <span class="mid"><span class="t1" style="display:block">${esc(a.name)}</span><span class="t2" style="display:block">${esc(resumoConferencia(a.id))}</span></span>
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
      ${banks().length ? '<p class="note">Toque numa conta para ver o extrato dela e conferir com o saldo do banco.</p>' : ''}
    </div>
    <div class="sect"><button class="btn ghost" id="add-acct">Adicionar conta ou cartão</button></div>`;

  $('#v-contas').querySelectorAll('[data-acct]').forEach(b =>
    b.onclick = () => openAcct(byId(b.dataset.acct)));
  $('#v-contas').querySelectorAll('[data-conta]').forEach(b =>
    b.onclick = () => openConta(b.dataset.conta));
  $('#v-contas').querySelectorAll('[data-pay]').forEach(b =>
    b.onclick = e => { e.stopPropagation(); const a = byId(b.dataset.pay); openPay(a, compFor(a, state.ym)); });
  $('#add-acct').onclick = () => openAcct(null);
}

/* ---------- lixeira ---------- */
/* Excluídos dos últimos 60 dias. Uma série excluída de uma vez aparece como um item só. */
const LIXO_DIAS = 60;
function lixeira() {
  const desde = now() - LIXO_DIAS * 864e5;
  const L = Object.values(DB.recs)
    .filter(r => r.deleted && ['tx', 'acct', 'cat', 'proj'].includes(r.t) && (r.updatedAt || 0) >= desde)
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  const G = [];
  for (const r of L) {
    const g = G[G.length - 1];
    if (g && r.t === 'tx' && r.serie && g.serie === r.serie && g.by === (r.by || '') && Math.abs(g.at - r.updatedAt) < 10000) { g.itens.push(r); continue; }
    G.push({ id: r.id, serie: r.t === 'tx' ? r.serie || null : null, by: r.by || '', at: r.updatedAt || 0, itens: [r] });
  }
  return G;
}
function lixoTitulo(g) {
  const r = g.itens[0];
  if (r.t === 'tx') {
    const nome = r.note || (r.kind === 'pay' ? 'Fatura ' + acctName(r.to) : r.kind === 'xfer' ? 'Transferência' : catName(r.cat));
    return g.itens.length > 1 ? `${nome} · ${g.itens.length} lançamentos da série` : `${nome} · ${fmtD(r.date)}`;
  }
  return { acct: r.kind === 'cartao' ? 'Cartão ' : 'Conta ', cat: 'Categoria ', proj: 'Projeto ' }[r.t] + r.name;
}
function openLixeira() {
  const G = lixeira().slice(0, 200);
  openSheet({
    title: 'Lixeira', left: 'Fechar',
    html: `<p class="note" style="margin:0 2px 12px;font-size:12px">O que foi excluído nos últimos ${LIXO_DIAS} dias, neste e no outro celular. Restaurar volta para os dois.</p>
      ${G.length ? `<div class="card" style="padding:2px 14px">${G.map((g, i) => {
        const r = g.itens[0], tot = g.itens.reduce((s, x) => s + (x.cents || 0), 0);
        return `<div class="cf-l" style="display:flex;align-items:center;gap:10px">
          <div style="flex:1;min-width:0"><div class="cf-k" style="margin:0">${esc(lixoTitulo(g))}</div>
            <div class="lx-q">${r.t === 'tx' ? money(tot) + ' · ' : ''}excluído${g.by ? ' por ' + esc(g.by) : ''} em ${dataHora(g.at)}</div></div>
          <button class="chip sm" data-lx="${i}">Restaurar</button></div>`;
      }).join('')}</div>` : '<div class="empty"><div class="e1">Lixeira vazia</div><div class="e2">Nada excluído nos últimos ' + LIXO_DIAS + ' dias.</div></div>'}
      <div style="height:10px"></div>`,
    after: () => {
      $('#sh-body').querySelectorAll('[data-lx]').forEach(b => b.onclick = () => {
        const g = G[+b.dataset.lx];
        putMany(g.itens.map(r => { const c = copia(r); c.deleted = false; delete c._seq; return c; }));
        render(); openLixeira();
        toast(g.itens.length > 1 ? `${g.itens.length} restaurados.` : 'Restaurado.');
      });
    }
  });
}

/* ========================= view: ajustes ========================= */
function renderAjustes() {
  const ok = !!(CFG.scriptUrl && CFG.pass);
  const last = CFG.lastSync
    ? new Date(CFG.lastSync).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
    : 'nunca';
  const TL = { auto: 'automático', light: 'claro', dark: 'escuro' };
  const nLixo = lixeira().length, nFila = Object.keys(DIRTY).length;

  $('#v-ajustes').innerHTML = `
    <div class="sect" style="margin-top:6px">
      <div class="sect-h"><h2>Organização</h2></div>
      <div class="rows">
        <button class="set-row" id="s-pend">
          <div><div class="k">${PEND ? '<span class="dot err"></span>' : ''}Pendências</div><div class="d">o que falta configurar e alterações feitas ao mesmo tempo</div></div>
          <span class="v">${PEND || 'nenhuma'}</span></button>
        <button class="set-row" id="s-proj">
          <div><div class="k">Projetos</div><div class="d">obra, viagem, festa: orçamento separado mês a mês</div></div>
          <span class="v">${projAtivos().length || 'criar'}</span></button>
        <button class="set-row" id="s-lixo">
          <div><div class="k">Lixeira</div><div class="d">excluídos nos últimos ${LIXO_DIAS} dias e quem excluiu</div></div>
          <span class="v">${nLixo || 'vazia'}</span></button>
        <button class="set-row" id="s-versao">
          <div><div class="k">Versão ${VERSAO.n}</div><div class="d">de ${VERSAO.data} · voltar do Android ${ANDROID ? 'ligado' : 'não se aplica neste aparelho'}</div></div>
          <span class="v">atualizar</span></button>
      </div>
    </div>

    <div class="sect">
      <div class="sect-h"><h2>Aparência</h2></div>
      <div class="rows"><button class="set-row" id="s-theme">
        <div><div class="k">Tema</div><div class="d">automático segue o celular</div></div>
        <span class="v">${TL[CFG.theme]}</span></button></div>
    </div>

    <div class="sect">
      <div class="sect-h"><h2>Segurança</h2></div>
      <div class="rows">
        <button class="set-row" id="s-pin">
          <div><div class="k">PIN ao abrir</div><div class="d">4 números pedidos ao abrir o app neste celular</div></div>
          <span class="v">${pinLigado() ? 'ligado' : 'ligar'}</span></button>
        <button class="set-row" id="s-email">
          <div><div class="k">E-mail para recuperar o PIN</div><div class="d">obrigatório para ligar o PIN; fica só neste celular</div></div>
          <span class="v">${CFG.email && CFG.emailOk ? esc(mascararEmail(CFG.email)) : 'cadastrar'}</span></button>
        ${CFG.book ? `<button class="set-row" id="s-cripto">
          <div><div class="k">Dados embaralhados no servidor</div><div class="d">com a senha deste orçamento: nem o dono do Google Drive consegue ler. Sem a senha, não há como recuperar</div></div>
          <span class="v">ligado</span></button>` : ''}
      </div>
    </div>

    <div class="sect">
      <div class="sect-h"><h2>Sincronizar</h2></div>
      <div class="rows">
        <div class="set-row">
          <div><div class="k"><span class="dot ${syncing ? '' : ok ? 'ok' : 'err'}"></span>${syncing ? 'Sincronizando' : ok ? 'Ligado' : 'Não configurado'}</div>
            <div class="d">Última troca: ${last}${nFila ? ` · ${nFila} alteraç${nFila > 1 ? 'ões' : 'ão'} a enviar` : ''}</div></div>
          ${syncing ? '<span class="spin"></span>' : ''}
        </div>
        <button class="set-row" id="s-url">
          <div><div class="k">Endereço do script</div><div class="d">a URL que o Apps Script gerou</div></div>
          <span class="v">${CFG.scriptUrl ? '…' + CFG.scriptUrl.slice(-12) : 'definir'}</span></button>
        <button class="set-row" id="s-pass">
          <div><div class="k">Senha</div><div class="d">${CFG.book ? 'a mesma em todos os celulares deste orçamento; é ela que embaralha os dados' : 'a mesma nos dois celulares'}</div></div>
          <span class="v">${CFG.pass ? '••••••••' : 'definir'}</span></button>
        <button class="set-row" id="s-share">
          <div><div class="k">Compartilhar</div><div class="d">${CFG.book
            ? 'chamar quem divide este orçamento com você (marido, esposa): a pessoa vê tudo e entra com a mesma senha'
            : 'mesmo orçamento: quem divide as contas com você e vê tudo · separado: pai, mãe, amigos, cada um com o seu e a própria senha'}</div></div>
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

  $('#s-pend').onclick = openPendencias;
  $('#s-proj').onclick = openProjList;
  $('#s-versao').onclick = procurarVersao;
  $('#s-lixo').onclick = openLixeira;
  $('#s-pin').onclick = abrirPinAjustes;
  $('#s-email').onclick = () => (CFG.email && CFG.emailOk ? trocarEmail() : cadastrarEmail());
  if (CFG.book) $('#s-cripto').onclick = () => abrirTopico('protegido');
  $('#s-theme').onclick = () => {
    CFG.theme = { auto: 'light', light: 'dark', dark: 'auto' }[CFG.theme];
    saveCfg(); applyTheme(); renderAjustes();
  };
  $('#s-url').onclick = () => askText('Endereço do script', CFG.scriptUrl, 'termina em /exec', v => {
    const u = v.trim();
    if (u && !/^https:\/\/script\.google(usercontent)?\.com\//.test(u))
      return toast('Esse endereço não parece ser do Apps Script.');
    CFG.scriptUrl = u; CFG.lastSeq = 0; reenviarTudo(); saveCfg(); renderAjustes();
  });
  /* orçamento separado: a senha é a criada no primeiro acesso a ele, nunca a do script */
  $('#s-pass').onclick = () => askText(CFG.book ? 'Senha deste orçamento' : 'Senha de sincronização', CFG.pass,
    CFG.book ? 'a criada no primeiro acesso a este orçamento, a mesma em todos os celulares dele (não é a senha do script)'
      : 'exatamente a mesma do script', async v => { await acertarSenha(v); renderAjustes(); });
  $('#s-share').onclick = () => openShare();
  $('#s-device').onclick = () => askText('Nome deste aparelho', CFG.deviceName,
    'ex.: Celular do Filipe', v => { CFG.deviceName = v.trim() || 'Celular'; saveCfg(); renderAjustes(); });
  $('#s-auto').onclick = () => { CFG.autoSync = !CFG.autoSync; saveCfg(); renderAjustes(); };
  $('#s-sync').onclick = () => sync({ interactive: true });
  $('#s-reset').onclick = () => { CFG.lastSeq = 0; reenviarTudo(); saveCfg(); sync({ interactive: true }); };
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
    const nf = Object.keys(DIRTY).length;
    if (confirm('Apagar todos os dados deste aparelho?' + (nf ? ` ${nf} alteraç${nf > 1 ? 'ões' : 'ão'} daqui ainda não ${nf > 1 ? 'foram enviadas e serão perdidas' : 'foi enviada e será perdida'}.` : ''))) {
      limparLocal(); CFG.lastSeq = 0; saveCfg(); seed(); render(); toast('Dados apagados.');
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
  mostrarEscolhidos($('#sh-body'));
  after?.();
}
/* nas listas que rolam para o lado, traz a opção escolhida para o meio */
function mostrarEscolhidos(raiz) {
  raiz.querySelectorAll('.chips').forEach(c => {
    const s = c.querySelector('[aria-pressed="true"]');
    if (s && c.scrollWidth > c.clientWidth) c.scrollLeft = s.offsetLeft - c.offsetLeft - (c.clientWidth - s.offsetWidth) / 2;
  });
}
function closeSheet() {
  $('#scrim').classList.remove('on');
  $('#sheet').classList.remove('on');
  document.body.style.overflow = '';
  if (_aoFechar) setTimeout(() => {
    if ($('#sheet').classList.contains('on')) return;   /* outra tela abriu em seguida: espera ela fechar */
    const f = _aoFechar; _aoFechar = null; f?.();
  }, 0);
}
let _aoFechar = null;   /* para onde voltar quando a tela atual fechar */
$('#scrim').onclick = () => { _saida = false; closeSheet(); };

function askText(title, value, hint, onSave) {
  openSheet({
    title, right: 'Salvar',
    html: `<div class="field"><input id="ask" value="${esc(value)}" autocomplete="off" autocapitalize="off">
      <p class="note">${esc(hint)}</p></div><div style="height:6px"></div>`,
    /* fecha antes: o onSave pode abrir outra tela, que não deve ser fechada junto */
    onRight: () => { const v = $('#ask').value; closeSheet(); onSave(v); },
    after: () => setTimeout(() => $('#ask')?.focus(), 120)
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

function openEntry(existing, preset = {}) {
  draftRepeat = 1; draftMode = 'one'; draftParc = { n: 1, of: 2 };
  draft = existing ? { ...existing } : {
    id: null, t: 'tx', kind: 'out', cents: 0, date: todayISO(), status: 'plan',
    cat: cats('out')[0]?.id || '', acct: (contasLancar().find(a => a.kind !== 'cartao') || contasLancar()[0])?.id || '',
    to: '', who: CFG.who, note: '', serie: '', deleted: false, parts: [], useParts: false, res: false, proj: ''
  };
  if (existing) draft.parts = (existing.parts || []).map(p => ({ ...p }));
  if (!existing) {
    /* toda despesa nova abate da reserva, a não ser que a categoria diga que não */
    draft.res = resPadrao(draft.cat);
    /* lançar de dentro de um projeto: já vem amarrado, com a categoria do projeto */
    const pj = preset.proj && byId(preset.proj);
    if (pj) {
      draft.proj = pj.id; draft.res = false;
      if (pj.cat && byId(pj.cat) && !byId(pj.cat).deleted) draft.cat = pj.cat;
    }
    /* lançar de dentro da conferência: conta e tipo já escolhidos, com a data de hoje */
    if (preset.acct) {
      draft.acct = preset.acct;
      if (preset.kind === 'in') { draft.kind = 'in'; draft.cat = cats('in')[0]?.id || ''; }
    } else if (state.selDay) draft.date = dateIn(state.ym, state.selDay);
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
  /* escolher uma opção redesenha a tela: guarda a altura em que a pessoa estava */
  const altura = $('#sheet').classList.contains('on') && $('#sh-body #f-date') ? $('#sh-body').scrollTop : 0;
  const escolha = n => n ? `<span class="esc">${esc(n)}</span>` : '';
  const catList = cats(draft.kind === 'in' ? 'in' : 'out');
  const done = isDone(draft);
  const cardWarn = !isX && isCard(draft.acct) && draft.kind === 'out';
  const temRes = !!reserva() && draft.kind === 'out' && !draft.proj;
  /* projetos: os ativos e, na edição, o do lançamento mesmo que encerrado */
  const pjList = draft.kind === 'out' ? projs().filter(p => p.status !== 'encerrado' || p.id === draft.proj) : [];
  const pj = draft.kind === 'out' && draft.proj ? byId(draft.proj) : null;
  let pjHint = '';
  if (pj) {
    const m = bm(draft), x = projMes(pj, m, draft.id ? [draft.id] : []);
    const sobra = x.orc - x.usado - draft.cents;
    pjHint = sobra >= 0
      ? `${esc(pj.name)} em ${ymShort(m)}: resta ${money(x.orc - x.usado)} de ${money(x.orc)}; depois deste, ${money(sobra)}.`
      : `<span style="color:var(--out)">${esc(pj.name)} em ${ymShort(m)}: só restam ${money(Math.max(0, x.orc - x.usado))}. Faltam ${money(-sobra)}: ao salvar, o app pede para aumentar o orçamento do mês.</span>`;
    if (!draft.id && draftMode !== 'one') pjHint += ' Cada parcela ou repetição consome o mês em que cai.';
  }
  const parts = draft.parts || [];
  const soma = parts.reduce((s, p) => s + (p.cents || 0), 0);
  const principal = draft.useParts ? (draft.mainCents ?? draft.cents) : draft.cents;

  openSheet({
    title: isEdit ? 'Editar' : 'Detalhes',
    left: isEdit ? 'Fechar' : 'Voltar',
    onLeft: isEdit ? closeSheet : stepAmount,
    right: isEdit ? 'Salvar' : 'Revisar', onRight: saveDraft,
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
        ${!isX && isCard(draft.acct) ? `<p class="hint">${draft.fatYM && isEdit ? 'Fatura fixada na importação: ' + faturaTexto(byId(draft.acct), draft.date, txFat(byId(draft.acct), draft)) : 'Esta compra ' + faturaTexto(byId(draft.acct), draft.date)} · orçamento de ${ymShort(bm(draft))}.</p>` : ''}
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

      ${isX ? '' : `<div class="field"><label>Categoria${escolha(draft.cat && catName(draft.cat))}</label>
        <div class="chips" id="catchips">${catList.map(c =>
      `<button class="chip sm" data-cat="${c.id}" aria-pressed="${draft.cat === c.id}">${esc(c.name)}</button>`).join('')}
        <button class="chip sm" id="newcat">+ nova</button></div></div>`}

      <div class="field"><label>${isX ? 'Sai de' : 'Conta ou cartão'}${escolha(draft.acct && acctName(draft.acct))}</label>
        <div class="chips" id="acctchips">${contasLancar(draft.acct).map(a =>
      `<button class="chip sm" data-acct="${a.id}" aria-pressed="${draft.acct === a.id}">${esc(a.name)}</button>`).join('')}</div>
        ${cardWarn ? '<p class="note">Compra no cartão não mexe no saldo da conta. Ela entra na fatura, e a conta só cai quando você pagar a fatura em Contas.</p>' : ''}</div>

      ${pjList.length ? `<div class="field"><label>Projeto${escolha(pj?.name)}</label>
        <div class="chips" id="projchips"><button class="chip sm" data-pj="" aria-pressed="${!draft.proj}">Nenhum</button>${pjList.map(p =>
          `<button class="chip sm" data-pj="${p.id}" aria-pressed="${draft.proj === p.id}">${esc(p.name)}</button>`).join('')}</div>
        ${pj && pj.itens?.length ? `<div class="chips" id="pitchips">${[{ id: '', name: 'Sem item' }, ...pj.itens].map(i =>
          `<button class="chip sm" data-pit="${i.id}" aria-pressed="${(draft.projItem || '') === i.id}">${esc(i.name)}</button>`).join('')}</div>` : ''}
        ${pj ? `<p class="hint">${pjHint}</p><p class="note">Despesa de projeto sai do orçamento do projeto, não da reserva de outras despesas.</p>` : ''}</div>` : ''}

      ${temRes ? `<div class="field"><label>Abate das outras despesas</label>
        <div class="seg" id="resseg">
          <button data-r="0" aria-pressed="${!draft.res}">Não</button>
          <button data-r="1" aria-pressed="${!!draft.res}">Sim, sai da reserva</button></div></div>` : ''}

      ${isX ? `<div class="field"><label>Entra em${escolha(draft.to && acctName(draft.to))}</label>
        <div class="chips" id="tochips">${contasLancar(draft.to).filter(a => a.id !== draft.acct).map(a =>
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

      ${isEdit && byId(draft.id)?.criadoEm && !byId(draft.id).criadoAprox ? `<p class="note" style="text-align:center;margin:4px 0 0;font-size:11.5px">${esc(registro(byId(draft.id)).replace(/^l/, 'L'))}</p>` : ''}
      ${isEdit && byId(draft.id) && (byId(draft.id).updatedAt || 0) > 1 ? `<p class="note" style="text-align:center;margin:4px 0 10px;font-size:11.5px">Última alteração${byId(draft.id).by ? ' por ' + esc(byId(draft.id).by) : ''} em ${dataHora(byId(draft.id).updatedAt)}${DIRTY[draft.id] ? ' · ainda não enviada' : ''}</p>` : ''}
      <button class="btn" id="save">${isEdit ? 'Salvar' : 'Revisar antes de salvar'}</button>
      ${isEdit && draft.kind !== 'pay' ? '<button class="btn ghost" id="dup">Duplicar para outra data</button>' : ''}
      ${draft.id ? '<button class="btn danger" id="del">Excluir</button>' : ''}
      <div style="height:8px"></div>`,
    after: () => {
      $('#sh-body').scrollTop = altura;
      $('#amt-edit').onclick = stepAmount;
      $('#stseg').querySelectorAll('[data-s]').forEach(b => b.onclick = () => {
        draft.status = b.dataset.s; readFields(); stepDetails(isEdit);
      });
      $('#catchips')?.querySelectorAll('[data-cat]').forEach(b => b.onclick = () => {
        draft.cat = b.dataset.cat;
        if (!isEdit) draft.res = draft.proj ? false : resPadrao(draft.cat);
        readFields(); stepDetails(isEdit);
      });
      $('#resseg')?.querySelectorAll('[data-r]').forEach(b => b.onclick = () => {
        draft.res = b.dataset.r === '1'; readFields(); stepDetails(isEdit);
      });
      $('#projchips')?.querySelectorAll('[data-pj]').forEach(b => b.onclick = () => {
        readFields();
        const id = b.dataset.pj, p = id && byId(id);
        draft.proj = id; draft.projItem = '';
        if (p) {
          draft.res = false;
          if (!isEdit && p.cat && byId(p.cat) && !byId(p.cat).deleted) draft.cat = p.cat;
        } else if (!isEdit) draft.res = resPadrao(draft.cat);
        stepDetails(isEdit);
      });
      $('#pitchips')?.querySelectorAll('[data-pit]').forEach(b => b.onclick = () => {
        draft.projItem = b.dataset.pit; readFields(); stepDetails(isEdit);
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
      $('#dup')?.addEventListener('click', () => {
        readFields();
        const volta = () => stepDetails(true);
        replanejar(draft, draft.cents, { titulo: 'Duplicar', texto: 'Cria um lançamento previsto igual a este, em outra data. Este continua como está.',
          botao: 'Duplicar', fim: volta, voltar: volta });
      });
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
    if (draft.kind !== 'xfer' && draft.kind !== 'pay' && !draft.cat) return toast('Escolha uma categoria.');

    /* compra no cartão: mudou a data ou o cartão, a fatura volta a ser calculada pelo dia que vira */
    if (draft.id && draft.fatYM) {
      const old = byId(draft.id);
      if (old && (old.date !== draft.date || old.acct !== draft.acct)) { delete draft.fatYM; delete draft.venceFix; }
    }
    /* pago no cartão e depois trocado para uma conta na edição: deixa de ser pagamento no cartão */
    if (draft.pagoCartao && !isCard(draft.acct)) delete draft.pagoCartao;
    /* projeto só vale para despesa, e despesa de projeto não abate da reserva */
    if (draft.kind !== 'out') { delete draft.proj; delete draft.projItem; }
    if (draft.proj) draft.res = false;

    /* lançamento novo: mostra o resumo e só salva depois de confirmar */
    if (!draft.id) return revisar(montarLote());

    const era = byId(draft.id), antes = era && !isDone(era) ? era.cents : 0;
    const soEste = () => {
      const falta = projFalta([draft], [draft.id]);
      const grava = () => { put(draft); closeSheet(); render(); perguntarResto(draft, antes); toast('Salvo.'); };
      falta.length ? bloqueioProj(falta, grava, () => stepDetails(true)) : grava();
    };
    if (draft.serie) {
      const irmaos = txs().filter(x => x.serie === draft.serie && x.date > draft.date);
      if (irmaos.length) {
        return askChoice('Série', `Este lançamento se repete. Há ${irmaos.length} depois dele.`, [
          { label: 'Alterar só este', run: soEste },
          {
            label: irmaos.length === 1 ? 'Alterar este e o próximo' : `Alterar este e os ${irmaos.length} próximos`, run: () => {
              const novos = irmaos.map(x => ({
                ...x, cents: draft.cents, cat: draft.cat, acct: draft.acct, who: draft.who, note: draft.note,
                kind: draft.kind, res: draft.res, proj: draft.proj || '', projItem: draft.projItem || '',
                parts: (draft.parts || []).map(p => ({ ...p, id: uid() })), useParts: draft.useParts, mainCents: draft.mainCents
              }));
              const grava = () => { putMany([draft, ...novos]); closeSheet(); render(); toast(`${novos.length + 1} lançamentos atualizados.`); };
              const falta = projFalta([draft, ...novos], [draft.id, ...irmaos.map(x => x.id)]);
              if (falta.length) return bloqueioProj(falta, grava, () => stepDetails(true));
              grava();
            }
          }
        ]);
      }
    }
    soEste();
  }

  /* os lançamentos que o rascunho cria: um, uma série mensal ou as parcelas */
  function montarLote() {
    const copia = extra => ({ ...draft, id: null, parts: (draft.parts || []).map(p => ({ ...p, id: uid() })), ...extra });
    if (draftMode === 'parc') {
      const { n, of, datas } = parcPlano(draft, draftParc);
      const serie = uid(), cartao = isCard(draft.acct);
      /* no cartão a compra já aconteceu: as parcelas seguintes só caem nas próximas faturas */
      return datas.map((date, k) => copia({ serie, date, parcN: n + k, parcOf: of, status: k === 0 || cartao ? draft.status : 'plan' }));
    }
    if (draftMode === 'rep' && draftRepeat > 1) {
      const serie = uid(), dia = dayOf(draft.date), base = ymOf(draft.date);
      return Array.from({ length: draftRepeat }, (_, k) => copia({ serie, date: dateIn(shiftYM(base, k), dia), status: k === 0 ? draft.status : 'plan' }));
    }
    return [copia({})];
  }

  /* Resumo do que vai ser salvo: valor, datas, onde cai, o que abate. Se o projeto
     não tiver orçamento no mês, só salva depois de aumentar o orçamento. */
  function revisar(lote) {
    const d = lote[0], n = lote.length, ult = lote[n - 1];
    const out = d.kind === 'out', isX = d.kind === 'xfer', card = !isX && isCard(d.acct);
    const total = lote.reduce((s, t) => s + t.cents, 0);
    const falta = projFalta(lote);
    const porMes = f => { const m = {}; lote.filter(f).forEach(t => { const k = bm(t); m[k] = (m[k] || 0) + t.cents; }); return Object.entries(m).sort(); };
    const L = [];
    L.push(['Tipo', { out: 'Despesa', in: 'Receita', xfer: 'Transferência' }[d.kind] + (n > 1 ? (draftMode === 'parc' ? ', parcelada' : ', todo mês') : '')]);
    L.push(['Data', `${fmtD(d.date)}${d.date === todayISO() ? ' (hoje)' : ''} · ${DIAS[parseISO(d.date).getDay()]}`]);
    L.push(['Situação', isDone(d) ? (d.kind === 'in' ? 'Recebido' : isX ? 'Feito' : 'Pago') : 'Previsto']);
    if (!isX) L.push(['Categoria', esc(catName(d.cat)) + (GENERICAS.test(catName(d.cat)) ? ' <em>genérica</em>' : '')]);
    L.push([isX ? 'Sai de' : card ? 'Cartão' : 'Conta', esc(acctName(d.acct))]);
    if (isX) L.push(['Entra em', esc(acctName(d.to))]);
    if (card) L.push(['Fatura', faturaTexto(byId(d.acct), d.date)]);
    if (!isX) L.push(['Mês do orçamento', ymLabel(bm(d)) + (n > 1 && bm(ult) !== bm(d) ? ` até ${ymShort(bm(ult))}` : '')]);
    if (n > 1) L.push([draftMode === 'parc' ? 'Parcelas' : 'Repetição', draftMode === 'parc' ? esc(parcResumo(draft, draftParc))
      : `${n} lançamentos, um por mês, até ${fmtD(ult.date)} · total ${money(total)}`]);
    if (out && !d.proj && reserva()) {
      if (!d.res) L.push(['Reserva', 'não abate da reserva']);
      else {
        const ms = porMes(t => t.res);
        const [m, v] = ms[0], info = reservaInfo(m);
        const depois = info ? info.cents - info.gasto - v : 0;
        const txt = !info ? `sem reserva em ${ymShort(m)}`
          : depois >= 0 ? `abate de ${ymShort(m)}: resta ${bare(info.restante)} → ${bare(depois)}`
            : `<em>${ymShort(m)} estoura em ${money(-depois)}</em>`;
        L.push(['Reserva', txt + (ms.length > 1 ? ` · e mais ${ms.length - 1} meses` : '')]);
      }
    }
    if (d.proj) {
      const p = byId(d.proj), item = (p.itens || []).find(i => i.id === d.projItem);
      const ms = porMes(t => t.proj);
      L.push(['Projeto', esc(p.name) + (item ? ` · ${esc(item.name)}` : '') + '<br>' + ms.slice(0, 4).map(([m, v]) => {
        const x = projMes(p, m), dep = x.orc - x.usado - v;
        return dep >= 0 ? `${ymShort(m)}: resta ${bare(x.orc - x.usado)} → ${bare(dep)}` : `<em>${ymShort(m)}: faltam ${bare(-dep)}</em>`;
      }).join('<br>') + (ms.length > 4 ? `<br>e mais ${ms.length - 4} meses` : '')]);
    }
    if (d.useParts && d.parts?.length) L.push(['Composição', d.parts.map(p => `${esc(p.note || 'item')} ${bare(p.cents)}`).join(', ')]);
    L.push(['Quem', esc(d.who || '—')]);
    if (d.note) L.push(['Observação', esc(d.note)]);

    const confirmar = () => {
      if (falta.length && !aplicarAjuste(falta)) return;
      putMany(lote); closeSheet(); render();
      toast(n === 1 ? 'Salvo.' : draftMode === 'parc' ? `${n} parcelas criadas; a última em ${fmtD(ult.date)}.` : `${n} lançamentos criados.`);
    };
    openSheet({
      title: 'Confira antes de salvar', left: 'Voltar', onLeft: () => stepDetails(false),
      right: falta.length ? '' : 'Salvar', onRight: confirmar,
      html: `
        <div class="rev-amt ${d.kind === 'in' ? 'i' : out ? 'o' : ''}">${n > 1 ? `${n} × ` : ''}${money(d.cents)}</div>
        ${n > 1 ? `<div class="rev-sub">total ${money(total)}</div>` : ''}
        <div class="kv">${L.map(([k, v]) => `<div><span>${k}</span><span>${v}</span></div>`).join('')}</div>
        ${falta.length ? bloqueioHTML(falta) : ''}
        <button class="btn" id="rv-ok" style="margin-top:12px">${falta.length ? 'Aumentar o orçamento e salvar' : 'Confirmar e salvar'}</button>
        <button class="btn ghost" id="rv-back">Voltar e corrigir</button><div style="height:8px"></div>`,
      after: () => { $('#rv-ok').onclick = confirmar; $('#rv-back').onclick = () => stepDetails(false); }
    });
  }

  function delDraft() {
    const irmaos = draft.serie ? txs().filter(x => x.serie === draft.serie && x.date > draft.date) : [];
    if (irmaos.length) {
      return askChoice('Excluir da série', `Há ${irmaos.length} lançamentos depois deste.`, [
        { label: 'Excluir só este', run: () => { softDelete(draft.id); closeSheet(); render(); toast('Excluído.'); } },
        {
          label: irmaos.length === 1 ? 'Excluir este e o próximo' : `Excluir este e os ${irmaos.length} próximos`, run: () => {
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
function openPay(card, ym, conta) {
  const aberto = faturaAberta(card, ym);
  const origem = contasLancar(conta).filter(a => a.kind !== 'cartao');
  if (!origem.length) origem.push(...banks());
  let sel = conta || origem[0]?.id || '';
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
    const c = toCentsBR($('#p-val').value);
    if (!c) return toast('Informe o valor pago.');
    if (!sel) return toast('Escolha a conta de origem.');
    put({
      t: 'tx', kind: 'pay', cents: c, date: $('#p-date').value || dv, status: 'done',
      acct: sel, to: card.id, faturaYM: ym, venceFix: venceYM(card, ym), cat: '', who: CFG.who,
      note: `Fatura ${card.name} ${ymShort(ym)}`, deleted: false
    });
    closeSheet(); render(); toast('Fatura paga.');
  }
}

/* ========================= contas ========================= */
function openAcct(a, voltar) {
  const isNew = !a;
  const d = a ? { ...a } : {
    t: 'acct', name: '', kind: 'conta', openCents: 0, closeDay: 28, dueDay: 5,
    limitCents: 0, ord: accts().length, deleted: false
  };
  const juncao = a ? juncoesDe(a.id)[0] : null;

  openSheet({
    title: isNew ? 'Nova conta' : 'Editar conta', right: 'Salvar', onRight: save,
    ...(voltar ? { left: 'Voltar', onLeft: voltar } : {}),
    html: `
      <div class="seg" id="aseg">
        <button data-k="conta" aria-pressed="${d.kind === 'conta'}">Conta</button>
        <button data-k="cartao" aria-pressed="${d.kind === 'cartao'}">Cartão de crédito</button>
      </div>
      <div class="field"><label>Nome</label><input id="a-name" value="${esc(d.name)}" placeholder="ex.: Nubank"></div>
      <div id="a-extra"></div>
      ${isNew ? '' : `<div class="field"><label>Aparece ao lançar</label>
        <div class="seg" id="a-ver"><button data-v="1" aria-pressed="${!d.oculta}">Sim</button><button data-v="0" aria-pressed="${!!d.oculta}">Não</button></div>
        <p class="note" style="margin-top:-6px">Com "Não", some das opções de lançamento, mas os lançamentos dela e o saldo continuam.</p></div>`}
      <button class="btn" id="a-save">Salvar</button>
      ${!isNew && a.kind !== 'cartao' && banks().length > 1 ? '<button class="btn ghost" id="a-junta">É a mesma que outra conta: juntar</button>' : ''}
      ${juncao ? `<button class="btn ghost" id="a-desj">Desfazer a junção com ${esc(acctName(juncao.sai))}</button>` : ''}
      ${isNew ? '' : '<button class="btn danger" id="a-del">Remover</button>'}
      <div style="height:8px"></div>`,
    after: () => {
      paint();
      $('#a-desj')?.addEventListener('click', () => {
        const nome = acctName(juncao.sai);
        if (!confirm(`Desfazer a junção? ${nome} volta a existir, com os lançamentos que eram dela.`)) return;
        desfazerJuntar(juncao); closeSheet(); render(); toast(`${nome} voltou.`);
      });
      $('#a-junta')?.addEventListener('click', () => juntarContas(a.id, () => openAcct(byId(a.id), voltar)));
      $('#aseg').querySelectorAll('button').forEach(b => b.onclick = () => {
        d.kind = b.dataset.k;
        $('#aseg').querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x.dataset.k === d.kind));
        paint();
      });
      $('#a-ver')?.querySelectorAll('button').forEach(b => b.onclick = () => {
        d.oculta = b.dataset.v === '0';
        $('#a-ver').querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b));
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
    let fixas = 0;
    if (d.kind === 'cartao') {
      d.closeDay = clamp(+$('#a-close').value || 28, 1, 31);
      d.dueDay = clamp(+$('#a-due').value || 5, 1, 31);
      d.limitCents = toCentsBR($('#a-limit').value);
      d.closeOk = true;   /* conferido por quem usa o cartão: sai das pendências */
    } else d.openCents = toCentsBR($('#a-open').value);
    put(d);
    if (d.kind === 'cartao' && d.id) fixas = realinharFaturas(d);
    render();
    toast(d.kind !== 'cartao' ? 'Conta salva.' : fixas
      ? `Cartão salvo. ${fixas} lançamento${fixas > 1 ? 's' : ''} da planilha e fatura${fixas > 1 ? 's' : ''} paga${fixas > 1 ? 's' : ''} continua${fixas > 1 ? 'm' : ''} no mesmo vencimento.`
      : 'Cartão salvo. Os dias valem para as compras pela data; as importadas continuam no mesmo vencimento.');
    voltar ? voltar() : closeSheet();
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
      c.budgetCents = toCentsBR($('#c-bud').value);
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
      card ? venceISO(a, txFat(a, t)) : t.kind === 'pay' ? venceISO(byId(t.to) || {}, payFat(byId(t.to), t) || ymOf(t.date)) : '',
      (t.parts || []).filter(p => p.cents).map(p => `${p.note || 'item'} ${fmtCents(p.cents)}`).join('; '),
      t.proj ? projName(t.proj) : '',
      t.proj && t.projItem ? ((byId(t.proj)?.itens || []).find(i => i.id === t.projItem)?.name || '') : ''];
  });

  const meses = [...new Set(lista.map(bm))].sort();
  const resumo = meses.map(ym => {
    const t = totals(txOfMonth(ym)), r = reservaInfo(ym), pr = projRestante(ym);
    const sobra = (t.in + t.planIn) - (t.out + t.planOut) - (r?.restante || 0) - pr;
    const fm = fluxoMensais(ym);
    return [ym, R(t.in + t.planIn), R(t.in), R(t.out + t.planOut), R(t.out),
      r ? R(r.cents) : '', r ? R(r.gasto) : '', r ? R(r.restante) : '', pr ? R(pr) : '', R(sobra), R(t.net), fm === null ? '' : R(fm)];
  });

  const projetos = [];
  for (const p of projs()) for (const m of projMeses(p)) {
    const x = projMes(p, m);
    projetos.push([p.name, p.status === 'encerrado' ? 'Encerrado' : 'Ativo', m, R(x.orc), R(x.usado), R(x.resta), x.estouro ? R(x.estouro) : '']);
  }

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
      if (t.kind === 'pay' && t.to === a.id && payFat(a, t)) comps.add(payFat(a, t));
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
      { h: 'Itens que compõem', t: 's', w: 40 }, { h: 'Projeto', t: 's', w: 14 }, { h: 'Item do projeto', t: 's', w: 16 }] },
    { name: 'Resumo mensal', rows: resumo, cols: [
      { h: 'Mês', t: 's', w: 9 }, { h: 'Receitas orçadas', t: 'm' }, { h: 'Receitas realizadas', t: 'm' },
      { h: 'Despesas orçadas', t: 'm' }, { h: 'Despesas realizadas', t: 'm' }, { h: 'Reserva do mês', t: 'm' },
      { h: 'Reserva usada', t: 'm' }, { h: 'Reserva restante', t: 'm' }, { h: 'Projetos a gastar', t: 'm' },
      { h: 'Sobra para guardar', t: 'm' }, { h: 'Resultado realizado', t: 'm' }, { h: 'Fluxo + mensais', t: 'm' }] },
    { name: 'Projetos', rows: projetos, cols: [
      { h: 'Projeto', t: 's', w: 18 }, { h: 'Situação', t: 's', w: 10 }, { h: 'Mês', t: 's', w: 9 },
      { h: 'Orçado no mês', t: 'm' }, { h: 'Lançado', t: 'm' }, { h: 'Resta', t: 'm' }, { h: 'Passou', t: 'm' }] },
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
  let n = 0;
  for (const src of incoming) {
    if (!src || !src.id) continue;
    if (remap[src.id]) {
      /* mesma conta/categoria: leva só o que a daqui não tem (saldo inicial, limites, obra) */
      const cur = DB.recs[remap[src.id]];
      const extra = {};
      for (const f of ['openCents', 'closeDay', 'dueDay', 'proj', 'res'])
        if (src[f] !== undefined && JSON.stringify(src[f]) !== JSON.stringify(cur[f])) extra[f] = src[f];
      if (Object.keys(extra).length) { Object.assign(cur, extra); gravar(cur); n++; }
      continue;
    }
    const r = { ...src };
    for (const f of ['acct', 'to', 'cat']) if (r[f] && remap[r[f]]) r[f] = remap[r[f]];
    const cur = DB.recs[r.id];
    if (cur && (cur.updatedAt || 0) >= (r.updatedAt || 0)) continue;
    gravar(r);
    n++;
  }
  if (n) { saveDB(); saveDirty(); scheduleSync(); }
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

function openShare(modo = 'mesmo', para = null) {
  if (!CFG.scriptUrl) return toast('Defina o endereço do script antes de compartilhar.');
  const dono = !CFG.book;
  const outros = CFG.people.filter(p => p !== CFG.who);
  let who = para || outros[0] || '';
  const passos = l => `<ol class="passos">${l.map(t => `<li>${t}</li>`).join('')}</ol>`;
  const abas = dono ? `<div class="seg" id="sh-modo">
      <button data-m="mesmo" aria-pressed="${modo === 'mesmo'}">Mesmo orçamento</button>
      <button data-m="novo" aria-pressed="${modo === 'novo'}">Orçamento separado</button></div>` : '';

  /* quem divide ESTE orçamento: entra com a mesma senha e vê tudo */
  const intro = `<div class="share-box"><b>Para quem divide as contas com você</b>, como marido ou esposa.
      A pessoa vê e altera todos os lançamentos deste orçamento e entra com ${dono ? 'a sua senha da Caderneta' : 'a senha deste orçamento, a mesma deste celular'}.</div>
    ${dono ? `<div class="share-box warn">Pai, mãe ou amigos que querem controlar o próprio dinheiro não entram aqui: use
      <button class="link" id="sh-ir-novo">Orçamento separado</button>. Assim eles não veem o seu orçamento.</div>` : ''}`;
  const pedirNome = `${intro}
      <div class="field"><label>Nome de quem vai usar o outro celular</label>
        <input id="qr-nome" autocapitalize="words" autocomplete="off" placeholder="ex.: Ana"></div>
      <button class="btn" id="qr-gerar">Mostrar o QR code</button>
      <button class="link" id="qr-eu" style="display:block;margin:12px auto 0">É para mim, em outro aparelho</button>`;
  const eu = who === CFG.who;
  const mesmo = `${intro}
      <div class="chips wrap" id="qr-who" style="margin:2px 0 10px">${[...outros, CFG.who].map(p =>
        `<button class="chip sm" data-w="${esc(p)}">${p === CFG.who ? 'Para mim (outro aparelho)' : 'Para ' + esc(p)}</button>`).join('')}
        <button class="chip sm" id="qr-mais">+ outra pessoa</button></div>
      ${passos([
        `No outro celular, aponte a câmera para o código abaixo, ou ${navigator.share ? 'envie' : 'copie'} o link.`,
        `O app abre já ligado a este orçamento${eu ? '' : `, com o nome <b>${esc(who)}</b>`}.`,
        `${eu ? 'Digite' : `${esc(who)} digita`} a senha ${dono ? 'da Caderneta' : 'deste orçamento'} uma vez só. Passe a senha pessoalmente, nunca por mensagem.`
      ])}
      ${QR_BOX}
      <button class="btn ghost" id="qr-copy">${navigator.share ? 'Enviar o link' : 'Copiar o link'}</button>
      <p class="note">A senha não vai no código nem no link.</p>`;

  /* orçamento separado: vazio, só da pessoa, com a senha dela */
  const novo = `<div class="share-box"><b>Para pai, mãe, amigos</b>: cada convite cria um orçamento novo e vazio, só da pessoa,
        com a senha que ela mesma cria. Ela não vê o seu orçamento, e a sua senha não abre o dela.
        Os dados ficam num arquivo separado no seu Google Drive, <b>embaralhados com a senha dela</b>: nem você consegue ler.
        Avise a pessoa para guardar a senha, porque sem ela não há como recuperar os dados.</div>
      ${passos([
        'Escreva para quem é e toque em Gerar convite.',
        'Mostre o QR code ou envie o link. A pessoa abre, escolhe o nome dela e cria uma senha dela.',
        'Para dividir com quem mora com ela (a esposa, por exemplo), ela mesma compartilha pelo app dela, em Ajustes › Compartilhar, e a outra pessoa entra com a mesma senha.'
      ])}
      <div class="field"><label>Para quem (só para você lembrar)</label><input id="nb-label" placeholder="ex.: Pai e mãe"></div>
      <button class="btn" id="nb-gerar">Gerar convite</button>
      <div id="nb-out" style="margin-top:12px"></div>
      <button class="btn ghost" id="nb-lista" style="margin-top:8px">Ver orçamentos já criados</button>`;

  openSheet({
    title: 'Compartilhar', left: 'Fechar',
    html: `${abas}${modo === 'novo' && dono ? novo : who ? mesmo : pedirNome}<div style="height:6px"></div>`,
    after: () => {
      $('#sh-modo')?.querySelectorAll('[data-m]').forEach(b => b.onclick = () => openShare(b.dataset.m));
      $('#sh-ir-novo')?.addEventListener('click', () => openShare('novo'));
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
      if (!who) {
        const gerar = () => {
          const nome = $('#qr-nome').value.trim().replace(/\s+/g, ' ').slice(0, 30);
          if (!nome) return toast('Escreva o nome de quem vai usar o outro celular.');
          openShare(modo, addPessoa(nome));
        };
        $('#qr-gerar').onclick = gerar;
        $('#qr-nome').onkeydown = e => { if (e.key === 'Enter') gerar(); };
        $('#qr-eu').onclick = () => openShare(modo, CFG.who);
        setTimeout(() => $('#qr-nome')?.focus(), 120);
        return;
      }
      qrInto('#qr', inviteLink(who));
      $('#qr-who').querySelectorAll('[data-w]').forEach(b => {
        b.setAttribute('aria-pressed', String(b.dataset.w === who));
        b.onclick = () => openShare(modo, b.dataset.w);
      });
      $('#qr-mais').onclick = () => askText('Quem vai usar o outro celular?', '', 'só o nome, ex.: Ana', v => {
        const nome = v.trim().replace(/\s+/g, ' ').slice(0, 30);
        openShare(modo, nome ? addPessoa(nome) : who);
      });
      $('#qr-copy').onclick = () => enviarLink(inviteLink(who));
    }
  });
}
/* põe o nome na lista de quem lança (vai junto no convite) e devolve como ficou gravado */
function addPessoa(nome) {
  const ja = CFG.people.find(p => p.toLowerCase() === nome.toLowerCase());
  if (ja) return ja;
  CFG.people = [...CFG.people, nome]; saveCfg();
  return nome;
}
function mostrarConvite(book, label) {
  openSheet({
    title: label ? `Convite · ${label}` : 'Convite', left: 'Voltar', onLeft: () => openShare('novo'),
    html: `<p class="note" style="margin:0 2px 10px;font-size:12.5px">A pessoa aponta a câmera para o código, escolhe o nome e cria a senha dela.
        Para dividir com quem mora com ela, ela compartilha pelo app dela (Ajustes › Compartilhar), ou manda este mesmo código: a outra pessoa entra com a mesma senha.</p>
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
    const nf = Object.keys(DIRTY).length;
    if (!confirm('Este aparelho já tem um orçamento. Abrir o convite troca de orçamento e tira os dados daqui deste aparelho (eles continuam guardados no servidor do orçamento atual).' + (nf ? ` Atenção: ${nf} alteraç${nf > 1 ? 'ões' : 'ão'} daqui ainda não ${nf > 1 ? 'foram enviadas e serão perdidas' : 'foi enviada e será perdida'}.` : '') + ' Continuar?')) return false;
    limparLocal();
  } else if (!inv.nb && recs.length && soExemplo) {
    /* entrar num orçamento que já existe: as contas e categorias vêm de lá */
    limparLocal();
  }
  if (inv.nb) seed();   /* orçamento novo começa com contas e categorias de exemplo */
  if (outro) { CFG.scriptUrl = inv.u; CFG.book = book; CFG.pass = ''; CFG.lastSeq = 0; CFG.criptoMig = false; }

  if (inv.nb) { saveCfg(); askNewBook(); return true; }
  if (Array.isArray(inv.p) && inv.p.length) CFG.people = inv.p.map(String);
  if (inv.w && CFG.people.includes(inv.w)) { CFG.who = inv.w; CFG.deviceName = 'Celular ' + inv.w; }
  saveCfg();
  const ola = `Olá${inv.w ? ', ' + inv.w : ''}!`;
  askPass(book
    ? `${ola} Digite a senha deste orçamento: a mesma usada nos outros celulares dele (num celular que já entra, ela aparece em Ajustes › Senha).`
    : `${ola} Digite a senha da Caderneta para trazer os dados.`);
  return true;
}
function askPass(msg) {
  openSheet({
    title: 'Senha', right: 'Entrar',
    html: `<p class="note" style="margin:0 2px 10px;font-size:12.5px">${esc(msg)}</p>
      <div class="field"><input id="ask" type="password" autocomplete="current-password"></div><div style="height:6px"></div>`,
    onRight: async () => {
      const v = $('#ask').value; if (!v.trim()) return;
      closeSheet(); await acertarSenha(v); sync({ interactive: true });
    },
    after: () => setTimeout(() => $('#ask')?.focus(), 120)
  });
}
/* O servidor confere a senha exatamente como chega. Orçamentos criados antes da
   v12 guardaram a senha sem tirar os espaços das pontas; então, ao digitar a
   senha, o app tenta sem espaços, como foi digitada e com um espaço no fim
   (o que o teclado ou o copiar e colar costumam deixar) e fica com a que entra.
   Só quando a pessoa digita a senha; a sincronização normal não muda. */
async function senhaConfere(p) {
  const res = await fetch(CFG.scriptUrl, {
    method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ pass: p, since: 9e15, recs: [], ...(CFG.book ? { book: CFG.book } : {}) })
  });
  const j = await res.json();
  if (j.ok) return true;
  if (j.error === 'senha invalida') return false;
  throw new Error(j.error || 'erro no servidor');
}
async function acertarSenha(digitada) {
  const limpa = String(digitada || '').trim();
  CFG.pass = limpa; saveCfg();
  if (!limpa || !CFG.scriptUrl) return;
  try {
    for (const p of [...new Set([limpa, digitada, limpa + ' '])]) {
      if (await senhaConfere(p)) { CFG.pass = p; saveCfg(); return; }
    }
  } catch (e) { }   /* sem internet ou servidor fora: fica a sem espaços, e a sincronização avisa */
}
/* convite de orçamento separado: a pessoa escolhe o nome e cria a senha */
function askNewBook() {
  openSheet({
    title: 'Seu orçamento', right: 'Começar', onRight: ok,
    html: `<p class="note" style="margin:0 2px 12px;font-size:12.5px">Você recebeu um convite para um orçamento só seu na Caderneta.
        Escolha seu nome e crie uma senha. Para dividir com alguém, mande o mesmo convite e use a mesma senha no outro celular.</p>
      <div class="field"><label>Seu nome</label><input id="nb-nome" autocomplete="given-name" autocapitalize="words"></div>
      <div class="field"><label>Senha (uma frase curta é o melhor, ex.: 3 palavras)</label><input id="nb-p1" type="password" autocomplete="new-password"></div>
      <div class="field"><label>Repita a senha</label><input id="nb-p2" type="password" autocomplete="new-password"></div>
      <div class="share-box warn"><b>Guarde bem esta senha.</b> Seus dados saem do celular embaralhados com ela:
        nem quem enviou o convite consegue ler, mesmo o arquivo estando no Google Drive dele.
        Se ela for esquecida em todos os celulares, não há como recuperar os dados.</div>
      <p class="note">Se este orçamento já tem senha (criada em outro celular), use a mesma.</p>
      <button class="btn" id="nb-ok">Começar</button><div style="height:6px"></div>`,
    after: () => { $('#nb-ok').onclick = ok; setTimeout(() => $('#nb-nome')?.focus(), 120); }
  });
  async function ok() {
    /* a senha nova vale sem os espaços das pontas (acertarSenha cuida de orçamento já criado com espaço) */
    const nome = $('#nb-nome').value.trim(), digitada = $('#nb-p1').value, p1 = digitada.trim(), p2 = $('#nb-p2').value.trim();
    if (!nome) return toast('Diga seu nome.');
    if (p1.length < 6) return toast('A senha precisa ter pelo menos 6 caracteres.');
    if (p1 !== p2) return toast('As senhas não conferem.');
    if (p1.length < 10 && !confirm('Senha curta é mais fácil de descobrir, e é ela que tranca seus dados. Se este orçamento já usa essa senha, tudo bem. Usar mesmo assim?')) return;
    CFG.people = [nome]; CFG.who = nome; CFG.deviceName = 'Celular ' + nome;
    const senha = acertarSenha(digitada);   /* já grava a senha; a conferência no servidor vem depois */
    closeSheet(); render(); await senha; sync({ interactive: true });
  }
}

/* ========================= versão nova ========================= */
/* Quando a versão nova termina de baixar, o app recarrega sozinho, mas só com
   nenhuma tela aberta nem campo em uso, para não perder o que está sendo digitado. */
function ligarAtualizacao() {
  const sw = navigator.serviceWorker, tinha = !!sw.controller;
  let marcada = false;
  const abrirNova = () => {
    const usando = $('#sheet').classList.contains('on') || document.activeElement?.matches?.('input, textarea') || syncing;
    if (usando) return setTimeout(abrirNova, 3000);
    location.reload();
  };
  sw.addEventListener('controllerchange', () => { if (tinha && !marcada) { marcada = true; abrirNova(); } });
  addEventListener('load', () => sw.register('sw.js').catch(() => { }));
  /* app que ficou aberto em segundo plano: procura versão ao voltar */
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sw.getRegistration().then(r => r?.update()).catch(() => { }); });
}
async function procurarVersao() {
  toast('Procurando versão nova…');
  try {
    const r = await navigator.serviceWorker.getRegistration();
    if (!r) return location.reload();
    await r.update();
    toast(r.installing || r.waiting ? 'Versão nova encontrada. O app vai recarregar sozinho.' : `Você já está na mais nova: ${versaoTexto().toLowerCase()}.`);
  } catch (e) { toast('Não deu para procurar agora. Confira a internet.'); }
}

/* ========================= boot ========================= */
loadLocal();
applyTheme();
seed();
migrarFaturas();    /* antes dos projetos: o orçamento do projeto usa o mês de cada fatura */
migrarProjetos();

/* pela barra de baixo a guia abre limpa; o filtro só vale enquanto se está no Extrato */
document.querySelectorAll('nav.tabs button[data-tab]').forEach(b => b.onclick = () => { lembrarTela(b.dataset.tab); Object.assign(state, SEM_FILTRO); go(b.dataset.tab, true); });
if (!CFG.ajudaVista) document.querySelector('nav.tabs button[data-tab="ajuda"]')?.classList.add('novo');
$('#fab').onclick = () => openEntry(null);
$('#gear').onclick = () => go('ajustes');
$('#mprev').onclick = () => { state.ym = shiftYM(state.ym, -1); state.selDay = 0; render(); };
$('#mnext').onclick = () => { state.ym = shiftYM(state.ym, 1); state.selDay = 0; render(); };
addEventListener('scroll', () => $('header.top').classList.toggle('stuck', scrollY > 6), { passive: true });
addEventListener('keydown', e => { if (e.key === 'Escape') closeSheet(); });

trancar();   /* PIN ao abrir: a tela de bloqueio fica por cima de tudo */
const invited = readInvite();
render();
ligarVoltar();

if ('serviceWorker' in navigator) ligarAtualizacao();
if (CFG.scriptUrl) {
  if (!invited) setTimeout(() => sync(), 1200);
  addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
}
