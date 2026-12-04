/**
 * Caderneta — servidor de sincronização (Google Apps Script) · v3
 *
 * Guarda os dados em arquivos JSON no Drive da conta que publicou este script
 * e faz o merge dos registros que chegam dos celulares.
 *
 * Orçamentos:
 *  - o principal (sem "book") usa a senha PASS abaixo, como sempre;
 *  - orçamentos separados (amigos, família) são criados pelo dono com a senha
 *    PASS. Cada um tem arquivo próprio e a senha que a pessoa cria no primeiro
 *    acesso (guardada só como hash). A senha PASS não abre esses orçamentos.
 *
 * Regra de merge: por id, vence o maior updatedAt.
 * Transporte: cada gravação recebe um _seq crescente. O celular guarda o
 * último _seq que viu e pede só o que veio depois.
 */

const PASS = 'TROQUE-ESTA-SENHA';
const FILE_NAME = 'caderneta-dados-v2.json';
const BOOK_PREFIX = 'caderneta-orcamento-';
const BOOK_RE = /^[a-f0-9]{32}$/;

const _files = {};

function fileName_(book) { return book ? BOOK_PREFIX + book + '.json' : FILE_NAME; }

function getFile_(book, create) {
  const name = fileName_(book);
  if (_files[name]) return _files[name];
  const it = DriveApp.getFilesByName(name);
  while (it.hasNext()) {
    const f = it.next();
    if (!f.isTrashed()) { _files[name] = f; return f; }
  }
  if (!create) return null;
  _files[name] = DriveApp.createFile(name, JSON.stringify({ seq: 0, recs: {} }), MimeType.PLAIN_TEXT);
  return _files[name];
}

function readStore_(book) {
  let s = null;
  try { s = JSON.parse(getFile_(book, true).getBlob().getDataAsString()); } catch (e) { s = null; }
  if (!s || typeof s !== 'object') s = {};
  if (!s.recs) s.recs = {};
  if (!s.seq) s.seq = 0;
  return s;
}

function writeStore_(book, s) {
  getFile_(book, true).setContent(JSON.stringify(s));
}

/* ---------- cadastro dos orçamentos separados (propriedades do script) ---------- */
function props_() { return PropertiesService.getScriptProperties(); }
function getBook_(book) {
  const v = props_().getProperty('book:' + book);
  return v ? JSON.parse(v) : null;
}
function setBook_(book, meta) { props_().setProperty('book:' + book, JSON.stringify(meta)); }
function hash_(book, pass) {
  const d = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, book + '|' + pass, Utilities.Charset.UTF_8);
  return Utilities.base64Encode(d);
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o))
    .setMimeType(ContentService.MimeType.JSON);
}

/** Aberto no navegador: confirma que o script está no ar, sem expor nada. */
function doGet() {
  return json_({ ok: true, service: 'caderneta', v: 3, hint: 'use POST' });
}

/** Ações do dono (exigem PASS): criar, listar e remover orçamentos separados. */
function admin_(req) {
  if (req.pass !== PASS) return json_({ ok: false, error: 'senha invalida' });
  if (req.action === 'newbook') {
    const book = Utilities.getUuid().replace(/-/g, '').toLowerCase();
    setBook_(book, { label: String(req.label || '').slice(0, 40), created: new Date().toISOString(), hash: '' });
    return json_({ ok: true, book: book });
  }
  if (req.action === 'books') {
    const all = props_().getProperties();
    const list = [];
    for (const k in all) {
      if (k.indexOf('book:') !== 0) continue;
      const m = JSON.parse(all[k]);
      list.push({ book: k.slice(5), label: m.label, created: m.created, claimed: !!m.hash, last: m.last || '' });
    }
    list.sort(function (a, b) { return a.created < b.created ? 1 : -1; });
    return json_({ ok: true, books: list });
  }
  if (req.action === 'delbook') {
    const book = String(req.book || '');
    if (!BOOK_RE.test(book)) return json_({ ok: false, error: 'orcamento invalido' });
    props_().deleteProperty('book:' + book);
    const f = getFile_(book, false);
    if (f) f.setTrashed(true);   /* fica na lixeira do Drive por 30 dias */
    return json_({ ok: true });
  }
  return json_({ ok: false, error: 'acao desconhecida' });
}

function doPost(e) {
  try {
    const req = JSON.parse(e.postData.contents);
    if (req.action) return admin_(req);

    const book = req.book ? String(req.book) : '';
    if (book && !BOOK_RE.test(book)) return json_({ ok: false, error: 'orcamento invalido' });
    if (!book && req.pass !== PASS) return json_({ ok: false, error: 'senha invalida' });

    const lock = LockService.getScriptLock();
    if (!lock.tryLock(25000)) return json_({ ok: false, error: 'ocupado, tente de novo' });

    try {
      if (book) {
        const meta = getBook_(book);
        if (!meta) return json_({ ok: false, error: 'orcamento nao encontrado' });
        if (!meta.hash) {
          /* primeiro acesso: a senha que a pessoa criou passa a ser a do orçamento */
          if (!req.pass || String(req.pass).length < 6) return json_({ ok: false, error: 'senha curta' });
          meta.hash = hash_(book, String(req.pass));
          meta.claimed = new Date().toISOString();
        } else if (meta.hash !== hash_(book, String(req.pass || ''))) {
          return json_({ ok: false, error: 'senha invalida' });
        }
        meta.last = new Date().toISOString();
        setBook_(book, meta);
      }

      const store = readStore_(book);
      const mine = {};
      let changed = 0;

      (req.recs || []).forEach(function (r) {
        if (!r || !r.id) return;
        const cur = store.recs[r.id];
        if (!cur || (r.updatedAt || 0) > (cur.updatedAt || 0)) {
          r._seq = ++store.seq;
          store.recs[r.id] = r;
          mine[r.id] = true;
          changed++;
        }
      });

      const since = req.since || 0;
      const delta = [];
      for (const k in store.recs) {
        const r = store.recs[k];
        // o que este aparelho acabou de mandar ele já tem
        if (mine[r.id]) continue;
        if ((r._seq || 0) > since) delta.push(r);
      }

      if (changed) writeStore_(book, store);

      return json_({
        ok: true,
        seq: store.seq,
        recs: delta,
        stored: Object.keys(store.recs).length,
        applied: changed
      });
    } finally {
      lock.releaseLock();
    }
  } catch (err) {
    return json_({ ok: false, error: String((err && err.message) || err) });
  }
}

/** Rode uma vez pelo editor para autorizar o acesso ao Drive. */
function autorizar() {
  const s = readStore_('');
  Logger.log('ok — arquivo com %s registros, seq %s', Object.keys(s.recs).length, s.seq);
}
