/**
 * Caderneta â€” servidor de sincronizaÃ§Ã£o (Google Apps Script)
 *
 * Guarda um Ãºnico arquivo JSON no Drive da conta que publicou este script
 * e faz o merge dos registros que chegam dos celulares.
 *
 * Regra de merge: por id, vence o maior updatedAt.
 * Transporte: cada gravaÃ§Ã£o recebe um _seq crescente. O celular guarda o
 * Ãºltimo _seq que viu e pede sÃ³ o que veio depois. Isso nÃ£o depende do
 * relÃ³gio dos aparelhos estarem sincronizados.
 */

const PASS = 'TROQUE-ESTA-SENHA';
const FILE_NAME = 'caderneta-dados-v2.json';

let _file = null;

function getFile_() {
  if (_file) return _file;
  const it = DriveApp.getFilesByName(FILE_NAME);
  while (it.hasNext()) {
    const f = it.next();
    if (!f.isTrashed()) { _file = f; return _file; }
  }
  _file = DriveApp.createFile(FILE_NAME, JSON.stringify({ seq: 0, recs: {} }), MimeType.PLAIN_TEXT);
  return _file;
}

function readStore_() {
  let s = null;
  try { s = JSON.parse(getFile_().getBlob().getDataAsString()); } catch (e) { s = null; }
  if (!s || typeof s !== 'object') s = {};
  if (!s.recs) s.recs = {};
  if (!s.seq) s.seq = 0;
  return s;
}

function writeStore_(s) {
  getFile_().setContent(JSON.stringify(s));
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o))
    .setMimeType(ContentService.MimeType.JSON);
}

/** Aberto no navegador: confirma que o script estÃ¡ no ar, sem expor nada. */
function doGet() {
  return json_({ ok: true, service: 'caderneta', hint: 'use POST' });
}

function doPost(e) {
  try {
    const req = JSON.parse(e.postData.contents);
    if (req.pass !== PASS) return json_({ ok: false, error: 'senha invalida' });

    const lock = LockService.getScriptLock();
    if (!lock.tryLock(25000)) return json_({ ok: false, error: 'ocupado, tente de novo' });

    try {
      const store = readStore_();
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
        // o que este aparelho acabou de mandar ele jÃ¡ tem
        if (mine[r.id]) continue;
        if ((r._seq || 0) > since) delta.push(r);
      }

      if (changed) writeStore_(store);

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
  const s = readStore_();
  Logger.log('ok â€” arquivo com %s registros, seq %s', Object.keys(s.recs).length, s.seq);
}
