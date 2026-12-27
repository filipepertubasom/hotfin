/* Caderneta — PIN ao abrir e recuperação por código no e-mail.
   É uma tranca de tela, por aparelho: impede que quem pega o celular abra o app.
   O PIN fica aqui só como resumo (hash). O e-mail também fica só neste celular:
   o script recebe o endereço apenas na hora de mandar o código, e não guarda.
   Carregado ANTES do app.js; usa CFG, saveCfg, openSheet, toast etc. na hora da chamada. */

const PIN_SAI = 60000;          /* fora do app por mais de 1 min: pede o PIN de novo */
const COD_VALE = 15 * 60000;    /* o código do e-mail vale 15 min */
const MAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const SVG_CAD = '<svg viewBox="0 0 24 24"><rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/></svg>';
const SVG_APAGA = '<svg viewBox="0 0 24 24"><path d="M9 6h11v12H9l-5-6z"/><path d="M12.5 10l4 4M16.5 10l-4 4"/></svg>';

const hexDe = u8 => [...u8].map(b => b.toString(16).padStart(2, '0')).join('');
async function resumo(txt) {
  return hexDe(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(txt))));
}
const pinLigado = () => !!(CFG.pin && CFG.pin.h);
async function pinConfere(p) { return pinLigado() && (await resumo(CFG.pin.s + '|' + p)) === CFG.pin.h; }
async function gravarPin(p) {
  const s = hexDe(crypto.getRandomValues(new Uint8Array(16)));
  CFG.pin = { s, h: await resumo(s + '|' + p) }; CFG.pinErros = null; saveCfg();
}
const pinFraco = p => /^(\d)\1{3}$/.test(p) || '0123456789'.includes(p) || '9876543210'.includes(p);
function mascararEmail(e) {
  const [u, d] = String(e || '').split('@');
  return d ? u.slice(0, Math.min(2, Math.max(1, u.length - 1))) + '•••@' + d : '';
}

/* ---------- tentativas erradas: a cada 5, espera (30 s, 1 min, 2 min... até 16 min) ---------- */
const esperaPin = () => { const e = CFG.pinErros; return e && e.ate > now() ? Math.ceil((e.ate - now()) / 1000) : 0; };
function errouPin() {
  const e = CFG.pinErros || { n: 0, ate: 0 };
  e.n++;
  if (e.n % 5 === 0) e.ate = now() + 30000 * Math.min(2 ** (e.n / 5 - 1), 32);
  CFG.pinErros = e; saveCfg();
  const s = esperaPin();
  return s ? `Muitas tentativas. Tente de novo em ${s >= 60 ? Math.ceil(s / 60) + ' min' : s + ' s'}.`
    : `Errado. Mais ${5 - (e.n % 5)} tentativa${5 - (e.n % 5) > 1 ? 's' : ''} antes de esperar.`;
}
const msgEspera = () => { const s = esperaPin(); return `Aguarde ${s >= 60 ? Math.ceil(s / 60) + ' min' : s + ' s'} para tentar de novo.`; };

/* ---------- código por e-mail ---------- */
function novoCodigo() { return String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, '0'); }
async function enviarCodigo(para, motivo) {
  if (!CFG.scriptUrl || !CFG.pass) throw new Error('Sem a sincronização ligada não há como mandar o e-mail.');
  const code = novoCodigo();
  const res = await fetch(CFG.scriptUrl, {
    method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ action: 'mail', why: motivo, to: para, code, pass: CFG.pass, ...(CFG.book ? { book: CFG.book } : {}) })
  });
  if (!res.ok) throw new Error('o servidor respondeu ' + res.status);
  const j = await res.json();
  if (!j.ok) throw new Error({
    'acao desconhecida': 'O script do Google ainda não envia e-mail: quem publicou o script precisa atualizar o Code.gs.',
    'senha invalida': CFG.book ? 'Não deu para enviar: o script ainda não envia e-mail, ou a senha do orçamento mudou.' : 'Senha de sincronização errada.',
    'email invalido': 'Esse e-mail não parece certo.',
    'muitos emails': 'Muitos códigos pedidos na última hora. Espere um pouco e tente de novo.'
  }[j.error] || String(j.error || 'erro no servidor').slice(0, 140));
  CFG.pinCod = { h: await resumo('cod|' + code), ate: now() + COD_VALE, para, motivo, n: 0 };
  saveCfg();
}
const codigoValido = motivo => !!(CFG.pinCod && CFG.pinCod.motivo === motivo && CFG.pinCod.ate > now() && CFG.pinCod.n < 5);
async function codigoConfere(c, motivo) {
  if (!codigoValido(motivo)) return 'vencido';
  const k = CFG.pinCod;
  if ((await resumo('cod|' + c)) === k.h) { CFG.pinCod = null; saveCfg(); return { para: k.para }; }
  k.n++; saveCfg();
  return k.n >= 5 ? 'vencido' : 'errado';
}

/* ---------- teclado de 4 números (na tela de bloqueio e nas telas de Ajustes) ---------- */
let _tec = null;
function teclado(el, { titulo, sub = '', rodape = '', fim }) {
  el.innerHTML = `<div class="tv">
    <div class="tv-ic">${SVG_CAD}</div>
    <div class="tv-t">${esc(titulo)}</div>
    <div class="tv-s" id="tv-s">${sub}</div>
    <div class="tv-dots" id="tv-dots"><i></i><i></i><i></i><i></i></div>
    <div class="tv-pad">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => `<button data-n="${n}">${n}</button>`).join('')}
      <span></span><button data-n="0">0</button><button data-n="x" class="tv-x" aria-label="Apagar">${SVG_APAGA}</button></div>
    <div class="tv-rod">${rodape}</div></div>`;
  const t = { el, root: el.firstElementChild, dig: '', fim, ocupado: false };
  _tec = t;
  el.querySelectorAll('.tv-pad button').forEach(b => b.onclick = () => tecla(b.dataset.n, t));
}
function tvSub(msg, erro) { const s = _tec?.el.querySelector('#tv-s'); if (s) { s.innerHTML = msg; s.classList.toggle('err', !!erro); } }
function pintaDots(t) { t.el.querySelectorAll('#tv-dots i').forEach((i, k) => i.classList.toggle('on', k < t.dig.length)); }
async function tecla(n, t = _tec) {
  if (!t || t.ocupado || !t.root.isConnected) return;
  if (n === 'x') t.dig = t.dig.slice(0, -1); else if (t.dig.length < 4) t.dig += n;
  pintaDots(t);
  if (t.dig.length < 4) return;
  t.ocupado = true;
  const ok = await t.fim(t.dig);
  if (!t.root.isConnected) return;      /* a resposta já trocou de tela */
  t.ocupado = false; t.dig = ''; pintaDots(t);
  if (ok === false) { const d = t.el.querySelector('#tv-dots'); d.classList.remove('treme'); void d.offsetWidth; d.classList.add('treme'); }
}
addEventListener('keydown', e => {
  const t = _tec;
  if (!t || !t.root.isConnected || e.target.matches?.('input, textarea')) return;
  const naTrava = t.el.id === 'trava';
  if (naTrava ? !_travado : !document.getElementById('sheet')?.classList.contains('on')) return;
  if (/^[0-9]$/.test(e.key)) { tecla(e.key); e.preventDefault(); }
  else if (e.key === 'Backspace') { tecla('x'); e.preventDefault(); }
});

/* criar o PIN: digita duas vezes */
function fluxoPinNovo(el, salvo, sub = '') {
  teclado(el, {
    titulo: 'Crie um PIN de 4 números', sub: sub || 'Evite 1234, 0000 e datas de aniversário.',
    fim: async p1 => {
      if (pinFraco(p1)) { tvSub('Esse é fácil de adivinhar. Escolha outro.', true); return false; }
      teclado(el, {
        titulo: 'Repita o PIN',
        fim: async p2 => {
          if (p2 !== p1) { fluxoPinNovo(el, salvo, '<span class="err">Os dois não conferem. Comece de novo.</span>'); return false; }
          await gravarPin(p1); _tec = null; salvo();
          return true;
        }
      });
      return true;
    }
  });
}

/* ========================= tela de bloqueio ========================= */
let _travado = false, _cortina = false, _saiuEm = 0, _tecAntes = null;
function camadaTrava() {
  let el = document.getElementById('trava');
  if (!el) { el = document.createElement('div'); el.id = 'trava'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); document.body.appendChild(el); }
  return el;
}
function trancar(cortina = false) {
  if (!pinLigado() || _travado) return;
  _travado = true; _cortina = cortina; _tecAntes = _tec;
  document.activeElement?.blur?.();
  camadaTrava().classList.add('on');
  document.documentElement.classList.add('travado');
  telaPin();
}
function destrancar() {
  _travado = false; _cortina = false;
  _tec = _tecAntes && _tecAntes.root.isConnected ? _tecAntes : null; _tecAntes = null;
  const el = document.getElementById('trava');
  if (el) { el.classList.remove('on'); el.innerHTML = ''; }
  document.documentElement.classList.remove('travado');
}
function telaPin(msg = '') {
  const el = camadaTrava();
  teclado(el, {
    titulo: 'Digite seu PIN', sub: msg || (esperaPin() ? msgEspera() : esc(CFG.who || '')),
    rodape: '<button class="link" id="tv-esq">Esqueci o PIN</button><div class="tv-ver">' + versaoTexto() + '</div>',
    fim: async p => {
      if (esperaPin()) { tvSub(msgEspera(), true); return false; }
      if (await pinConfere(p)) { CFG.pinErros = null; saveCfg(); destrancar(); return true; }
      tvSub(errouPin(), true); return false;
    }
  });
  el.querySelector('#tv-esq').onclick = telaEsqueci;
}
function tvForm(html) {
  _tec = null;
  const el = camadaTrava();
  el.innerHTML = `<div class="tv tv-form"><div class="tv-ic">${SVG_CAD}</div>${html}<p class="tv-msg" id="tv-msg"></p><div class="tv-ver">${versaoTexto()}</div></div>`;
  return el;
}
const tvMsg = (m, erro = true) => { const p = document.getElementById('tv-msg'); if (p) { p.textContent = m; p.classList.toggle('err', erro); } };

function telaEsqueci() {
  const temEmail = !!(CFG.email && CFG.scriptUrl && CFG.pass);
  const el = tvForm(`<div class="tv-t">Esqueci o PIN</div>
    ${temEmail
      ? `<p class="tv-p">Vamos mandar um código de 6 números para <b>${esc(mascararEmail(CFG.email))}</b>. Com ele você cria um PIN novo.</p>
         <button class="btn" id="tv-env">Enviar código</button>
         ${codigoValido('pin') ? '<button class="btn ghost" id="tv-tenho">Já recebi o código</button>' : ''}`
      : `<p class="tv-p">Este celular não tem e-mail cadastrado. Use a senha do orçamento (a de sincronização).</p>`}
    <button class="link tv-l" id="tv-senha">${temEmail ? 'Sem acesso ao e-mail? Use a senha do orçamento' : 'Usar a senha do orçamento'}</button>
    <button class="link tv-l" id="tv-volta">Voltar</button>`);
  el.querySelector('#tv-volta').onclick = () => telaPin();
  el.querySelector('#tv-senha').onclick = telaSenhaOrc;
  el.querySelector('#tv-tenho')?.addEventListener('click', telaCodigo);
  const env = el.querySelector('#tv-env');
  if (env) env.onclick = async () => {
    env.disabled = true; env.textContent = 'Enviando…';
    try { await enviarCodigo(CFG.email, 'pin'); telaCodigo(); }
    catch (e) { env.disabled = false; env.textContent = 'Enviar código'; tvMsg(String(e.message || e)); }
  };
}
function telaCodigo() {
  const el = tvForm(`<div class="tv-t">Digite o código</div>
    <p class="tv-p">Enviado para <b>${esc(mascararEmail(CFG.pinCod?.para || CFG.email))}</b>. Vale 15 minutos. Se não chegar, olhe no spam.</p>
    <input id="tv-cod" class="tv-in" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="000000">
    <button class="btn" id="tv-ok">Confirmar</button>
    <button class="link tv-l" id="tv-volta">Voltar</button>`);
  const inp = el.querySelector('#tv-cod');
  el.querySelector('#tv-volta').onclick = telaEsqueci;
  const ok = async () => {
    const c = inp.value.replace(/\D/g, '');
    if (c.length !== 6) return tvMsg('São 6 números.');
    const r = await codigoConfere(c, 'pin');   /* o código tem limite próprio: 5 tentativas */
    if (r === 'vencido') return tvMsg('Código vencido ou tentado demais. Volte e peça outro.');
    if (r === 'errado') { inp.value = ''; return tvMsg('Código errado.'); }
    CFG.pinErros = null; saveCfg();
    fluxoPinNovo(camadaTrava(), () => { destrancar(); toast('PIN novo salvo.'); });
  };
  el.querySelector('#tv-ok').onclick = ok;
  inp.onkeydown = e => { if (e.key === 'Enter') ok(); };
  setTimeout(() => inp.focus(), 80);
}
function telaSenhaOrc() {
  const el = tvForm(`<div class="tv-t">Senha do orçamento</div>
    <p class="tv-p">A mesma senha usada para sincronizar este orçamento.</p>
    <input id="tv-sen" class="tv-in" type="password" autocomplete="current-password">
    <button class="btn" id="tv-ok">Confirmar</button>
    <button class="link tv-l" id="tv-volta">Voltar</button>`);
  const inp = el.querySelector('#tv-sen');
  el.querySelector('#tv-volta').onclick = telaEsqueci;
  const ok = () => {
    if (esperaPin()) return tvMsg(msgEspera());
    /* senha de orçamento antigo pode ter espaço nas pontas: compara as duas sem */
    if (!CFG.pass || inp.value.trim() !== CFG.pass.trim()) { inp.value = ''; return tvMsg(errouPin()); }
    CFG.pinErros = null; saveCfg();
    fluxoPinNovo(camadaTrava(), () => { destrancar(); toast('PIN novo salvo.'); });
  };
  el.querySelector('#tv-ok').onclick = ok;
  inp.onkeydown = e => { if (e.key === 'Enter') ok(); };
  setTimeout(() => inp.focus(), 80);
}

/* ao sair do app a tela já fica coberta (a miniatura do app não mostra valores);
   voltando em menos de 1 minuto, descobre sem pedir o PIN */
document.addEventListener('visibilitychange', () => {
  if (!pinLigado()) return;
  if (document.hidden) { if (!_travado) { _saiuEm = now(); trancar(true); } }
  else if (_travado && _cortina && now() - _saiuEm < PIN_SAI) destrancar();
  else if (_travado && _cortina) _cortina = false;
});

/* ========================= Ajustes ========================= */
function sheetTeclado(title) {
  openSheet({ title, html: '<div id="pk" class="pk"></div>' });
  return document.getElementById('pk');
}
function conferirPinAtual(titulo, depois) {
  const el = sheetTeclado('PIN');
  teclado(el, {
    titulo, sub: esperaPin() ? msgEspera() : '',
    fim: async p => {
      if (esperaPin()) { tvSub(msgEspera(), true); return false; }
      if (await pinConfere(p)) { CFG.pinErros = null; saveCfg(); _tec = null; depois(); return true; }
      tvSub(errouPin(), true); return false;
    }
  });
}
function ligarPin() {
  if (!CFG.scriptUrl || !CFG.pass) return toast('Ligue a sincronização antes: o código para recuperar o PIN vai pelo script.');
  if (!CFG.email || !CFG.emailOk) return cadastrarEmail(() => pedirPinNovo(), 'Para ligar o PIN, cadastre antes um e-mail: é por ele que você recupera o PIN se esquecer.');
  pedirPinNovo();
}
function pedirPinNovo() {
  const el = sheetTeclado('PIN ao abrir');
  fluxoPinNovo(el, () => {
    closeSheet(); renderAjustes();
    toast('PIN ligado. Ele é pedido ao abrir e ao voltar depois de 1 minuto.');
  });
}
function abrirPinAjustes() {
  if (!pinLigado()) return ligarPin();
  openSheet({
    title: 'PIN ao abrir',
    html: `<p class="note" style="margin:0 2px 12px;font-size:12.5px">O app pede o PIN ao abrir e quando você volta depois de 1 minuto fora.
        Esqueceu? Na tela do PIN, toque em <b>Esqueci o PIN</b>: chega um código em ${esc(mascararEmail(CFG.email)) || 'seu e-mail'}.</p>
      <button class="btn" id="pa-trocar">Trocar o PIN</button>
      <button class="btn ghost" id="pa-desl">Desligar o PIN</button><div style="height:6px"></div>`,
    after: () => {
      $('#pa-trocar').onclick = () => conferirPinAtual('Digite o PIN atual', () => pedirPinNovo());
      $('#pa-desl').onclick = () => conferirPinAtual('Digite o PIN para desligar', () => {
        CFG.pin = null; CFG.pinErros = null; saveCfg(); closeSheet(); renderAjustes(); toast('PIN desligado.');
      });
    }
  });
}
function trocarEmail() {
  if (pinLigado()) return conferirPinAtual('Digite o PIN para trocar o e-mail', () => cadastrarEmail());
  cadastrarEmail();
}
function cadastrarEmail(depois, aviso = '') {
  if (!CFG.scriptUrl || !CFG.pass) return toast('Ligue a sincronização antes: o código de confirmação vai pelo script.');
  openSheet({
    title: 'E-mail para recuperar', right: 'Enviar código', onRight: enviar,
    html: `<p class="note" style="margin:0 2px 10px;font-size:12.5px">${esc(aviso || 'Seu e-mail pessoal. Se você esquecer o PIN, o app manda para ele um código para criar outro.')}</p>
      <div class="field"><label>E-mail pessoal</label><input id="em-a" type="email" inputmode="email" autocomplete="email" autocapitalize="off" spellcheck="false" value="${esc(CFG.email || '')}"></div>
      <p class="note">Vamos mandar um código de 6 números para confirmar que o e-mail está certo.
        O e-mail fica só neste celular e sai da conta Google de quem publicou o script.</p>
      <button class="btn" id="em-ok">Enviar código</button><div style="height:6px"></div>`,
    after: () => { $('#em-ok').onclick = enviar; setTimeout(() => $('#em-a')?.focus(), 120); }
  });
  async function enviar() {
    const para = $('#em-a').value.trim().toLowerCase();
    if (!MAIL_RE.test(para)) return toast('Esse e-mail não parece certo.');
    const b = $('#em-ok'); b.disabled = true; b.textContent = 'Enviando…';
    try { await enviarCodigo(para, 'email'); }
    catch (e) { b.disabled = false; b.textContent = 'Enviar código'; return toast(String(e.message || e).slice(0, 140)); }
    pedirCodigoEmail(depois);
  }
}
function pedirCodigoEmail(depois) {
  openSheet({
    title: 'Confirmar e-mail', right: 'Confirmar', onRight: conf,
    html: `<p class="note" style="margin:0 2px 10px;font-size:12.5px">Mandamos um código para <b>${esc(CFG.pinCod?.para || '')}</b>. Vale 15 minutos. Se não chegar, olhe no spam.</p>
      <div class="field"><label>Código</label><input id="em-c" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="000000"></div>
      <button class="btn" id="em-ok">Confirmar</button><div style="height:6px"></div>`,
    after: () => { $('#em-ok').onclick = conf; setTimeout(() => $('#em-c')?.focus(), 120); }
  });
  async function conf() {
    const c = $('#em-c').value.replace(/\D/g, '');
    if (c.length !== 6) return toast('São 6 números.');
    const r = await codigoConfere(c, 'email');
    if (r === 'vencido') return toast('Código vencido ou tentado demais. Volte e peça outro.');
    if (r === 'errado') { $('#em-c').value = ''; return toast('Código errado.'); }
    CFG.email = r.para; CFG.emailOk = true; saveCfg();
    closeSheet(); renderAjustes(); toast('E-mail confirmado.');
    if (depois) setTimeout(depois, 250);
  }
}
