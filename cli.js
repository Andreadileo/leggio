// SPDX-License-Identifier: AGPL-3.0-only
// Le due facce di Leggio:
//  - app:      doppio clic su Leggio.exe → Leggio parte in background e la console si apre in una finestra tipo app
//  - terminale: il comando `leggio` (dopo «Installa») → posta, token e stato senza aprire niente
const fs = require('fs');
const os = require('os');
const path = require('path');
const readline = require('readline');
const { spawn, execFile } = require('child_process');
const rt = require('./lib-runtime');
const VERSION = require('./package.json').version;

// ---------- piccole utilità di stampa ----------
const tty = process.stdout.isTTY && !process.env.NO_COLOR;
const c = (code) => (s) => tty ? `\x1b[${code}m${s}\x1b[0m` : String(s);
const bold = c('1'), dim = c('2'), blue = c('34'), yellow = c('33'), red = c('31'), green = c('32');
const out = (...a) => console.log(...a);
const fail = (msg) => { console.error(red('✗ ') + msg); process.exitCode = 1; };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const fmtDate = (iso) => {
  if (!iso) return '';
  const d = new Date(iso), n = new Date();
  const t = d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === n.toDateString() ? `oggi ${t}` : `${d.toLocaleDateString('it-IT', { day: '2-digit', month: 'short' })} ${t}`;
};
const clip = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const pad = (s, n) => { s = clip(s, n); return s + ' '.repeat(Math.max(0, n - s.length)); };
const consoleUrl = (run) => `http://localhost:${run.port}` + (run.setupCode ? '/#setup=' + run.setupCode.replace(/-/g, '') : '');

// ---------- avvio in background ----------
function exeArgs(extra) {
  // In .exe (pkg) process.execPath è Leggio.exe stesso; da sorgente serve anche il percorso di main.js.
  return process.pkg ? extra : [path.join(__dirname, 'main.js'), ...extra];
}
// Dentro l'.exe, pkg aggiunge PKG_EXECPATH=<exe> ai figli che lanciano l'exe stesso: il figlio si comporterebbe
// da Node "nudo" e prenderebbe «--serve» per un file da eseguire. Una stringa vuota glielo impedisce
// (pkg non la sovrascrive) e il figlio parte come Leggio.
function childEnv() { return { ...process.env, OPEN_BROWSER: '0', PKG_EXECPATH: '' }; }
async function ensureRunning({ quiet } = {}) {
  const dir = rt.dataDir();
  let run = await rt.findRunning(dir);
  if (run) return run;
  if (!quiet) out(dim('Avvio Leggio in background…'));
  fs.mkdirSync(dir, { recursive: true });
  const log = rt.logFile(dir);
  try { if (fs.statSync(log).size > 1024 * 1024) fs.renameSync(log, log + '.old'); } catch (_) {}
  const fd = fs.openSync(log, 'a');
  fs.writeSync(fd, `\n===== ${new Date().toISOString()} avvio in background =====\n`);
  const child = spawn(process.execPath, exeArgs(['--serve', '--background']), {
    detached: true, windowsHide: true, stdio: ['ignore', fd, fd], env: childEnv(),
  });
  child.unref();
  fs.closeSync(fd);
  for (let i = 0; i < 60; i++) {
    await sleep(250);
    run = await rt.findRunning(dir);
    if (run) return run;
    if (child.exitCode != null) break;
  }
  throw new Error(`Leggio non è partito. Guarda il registro: ${log}`);
}

// ---------- finestra tipo app ----------
function browserCandidates() {
  if (process.platform === 'win32') {
    const pf = process.env.ProgramFiles || 'C:\\Program Files', pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', la = process.env.LOCALAPPDATA || '';
    return [
      path.join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'), path.join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'), path.join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      la && path.join(la, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(pf, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
    ].filter(Boolean);
  }
  if (process.platform === 'darwin') return ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge', '/Applications/Chromium.app/Contents/MacOS/Chromium'];
  return ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge', '/snap/bin/chromium'];
}
function openAppWindow(url) {
  if (process.env.LEGGIO_NO_WINDOW === '1') return 'none'; // test e ambienti senza schermo
  const browser = browserCandidates().find(p => { try { return fs.statSync(p).isFile(); } catch (_) { return false; } });
  if (browser) {
    const p = spawn(browser, [`--app=${url}`, '--window-size=1280,860', '--no-first-run', '--no-default-browser-check'], { detached: true, stdio: 'ignore', windowsHide: false });
    p.on('error', () => openDefault(url));
    p.unref();
    return 'app';
  }
  openDefault(url);
  return 'browser';
}
function openDefault(url) {
  if (process.platform === 'win32') execFile('cmd', ['/c', 'start', '', url], { windowsHide: true }, () => {});
  else execFile(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], () => {});
}

// Doppio clic su Leggio.exe.
async function launchApp() {
  out(bold('Leggio') + ' ' + dim(VERSION));
  try {
    const run = await ensureRunning();
    openAppWindow(consoleUrl(run));
    out(green('✓ ') + `Console aperta. Leggio resta acceso in background: lo spegni dalla console (pulsante «Spegni Leggio») o con «leggio stop».`);
    await sleep(1500); // il tempo di leggere, poi la finestra nera si chiude da sola
  } catch (err) {
    console.error(red('✗ ') + err.message);
    if (process.stdin.isTTY) { out('\nPremi Invio per chiudere.'); process.stdin.resume(); await new Promise(r => process.stdin.once('data', r)); }
    process.exitCode = 1;
  }
}

// ---------- accesso dalla riga di comando ----------
// Input da pipe (script, test): un solo lettore per tutte le domande, così nessuna riga va persa.
let pipeReader = null;
function pipeLines() {
  if (pipeReader) return pipeReader;
  const rl = readline.createInterface({ input: process.stdin });
  const queue = [], waiting = []; let closed = false;
  rl.on('line', (l) => waiting.length ? waiting.shift()(l) : queue.push(l));
  rl.on('close', () => { closed = true; while (waiting.length) waiting.shift()(null); });
  pipeReader = { next: () => queue.length ? Promise.resolve(queue.shift()) : closed ? Promise.resolve(null) : new Promise(r => waiting.push(r)), close: () => rl.close() };
  return pipeReader;
}
// Terminale vero: UN solo lettore della tastiera per menu, password e comandi.
// (Su Windows, chiudere un readline e poi rileggere da stdin fa uscire il programma: era il bug della password.)
let ttyRL = null;
function term() {
  if (ttyRL) return ttyRL;
  ttyRL = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true, historySize: 50 });
  ttyRL._writeToOutput = function (str) { if (!this.muted) this.output.write(str); }; // muted = password, nessuna eco
  ttyRL.on('SIGINT', () => { process.stdout.write('\x1b[0m\n'); process.exit(130); });
  return ttyRL;
}
function closeTerm() { if (ttyRL) { ttyRL.close(); ttyRL = null; } }
function askHidden(prompt) {
  if (!process.stdin.isTTY) return pipeLines().next().then((l) => l || '');
  const rl = term();
  return new Promise((resolve) => {
    rl.question(prompt, (a) => {
      rl.muted = false; rl.output.write('\n');
      if (rl.history && rl.history[0] === a) rl.history.shift(); // la password non resta nella cronologia (freccia su)
      resolve(a);
    });
    rl.muted = true; // dopo che il prompt è stato scritto: da qui in poi niente eco
  });
}
function ask(prompt) {
  if (!process.stdin.isTTY) { process.stdout.write(prompt + '\n'); return pipeLines().next().then(l => l || ''); }
  return new Promise((resolve) => term().question(prompt, resolve));
}

// ---------- aspetto, alla Claude Code ----------
const cols = () => Math.max(40, Math.min((process.stdout.columns || 80) - 1, 220));
const rgb = (r, g, b) => (s) => tty ? `\x1b[38;2;${r};${g};${b}m${s}\x1b[0m` : String(s);
const brand = rgb(47, 107, 255), gold = rgb(232, 189, 98);
// Il logo di Leggio (il leggio con la busta) in pixel: due righe di pixel per riga di testo, con ▀.
const LOGO = [
  '........BBBB',
  '....BBBBBBBB',
  'BBBBBBBBBBWB',
  'BWBBBBBBBWBB',
  'BBWWBBBWWBBB',
  'BBBBWWWBBBBB',
  'BBBBBBBBBB..',
  'BBBBBB......',
  '.....SS.....',
  '.....SS.....',
  '...SSSSSS...',
  '............',
];
const PAL = { B: [47, 107, 255], W: [255, 255, 255], S: [200, 208, 224] };
function logoLines() {
  const lines = [];
  for (let y = 0; y < LOGO.length; y += 2) {
    let l = '';
    for (let x = 0; x < LOGO[y].length; x++) {
      const top = PAL[LOGO[y][x]], bot = PAL[(LOGO[y + 1] || '')[x]];
      if (!top && !bot) l += ' ';
      else if (top && bot) l += `\x1b[38;2;${top.join(';')}m\x1b[48;2;${bot.join(';')}m▀\x1b[0m`;
      else if (top) l += `\x1b[38;2;${top.join(';')}m▀\x1b[0m`;
      else l += `\x1b[38;2;${bot.join(';')}m▄\x1b[0m`;
    }
    lines.push(l);
  }
  return lines;
}
function header(info) {
  const right = [
    `${bold('Leggio')} ${dim('v' + VERSION)}`,
    dim('Email in sola lettura per agenti AI'),
    dim(info.dataDir || rt.dataDir()),
    '',
    info.extra || '',
    '',
  ];
  out('');
  if (!tty) { right.filter(Boolean).forEach(l => out(l)); out(''); return; }
  logoLines().forEach((l, i) => out(` ${l}   ${right[i] || ''}`));
  out('');
}
// Riga con i suggerimenti dentro, sopra il prompt (readline cancella tutto ciò che sta sotto il cursore).
const rule = (hint) => {
  const h = hint ? `─ ${hint} ` : '';
  return dim(h + '─'.repeat(Math.max(4, cols() - h.length)));
};
function boxPrompt(rl, prompt, hint) {
  if (tty) rl.output.write(rule(hint) + '\n');
  rl.setPrompt(prompt); rl.prompt();
}
const clearBelow = () => { if (tty) process.stdout.write('\r\x1b[J'); };
// Piccola attesa animata mentre Leggio parla con le caselle.
async function spin(label, promise) {
  if (!tty) return promise;
  const f = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏']; let i = 0;
  const t = setInterval(() => process.stdout.write(`\r${brand(f[i++ % f.length])} ${dim(label)}\x1b[K`), 80);
  try { return await promise; } finally { clearInterval(t); process.stdout.write('\r\x1b[K'); }
}

async function login(run) {
  const st = await rt.request(run.port, 'GET', '/admin/status');
  if (st.json && st.json.setupRequired) {
    out(yellow('Primo avvio: ') + 'scegli la password della console nella finestra che si apre, poi riprova.');
    openAppWindow(consoleUrl(run));
    return null;
  }
  if (st.json && st.json.locked) out(dim('Leggio è bloccato dopo il riavvio: la password della console lo sblocca.'));
  let code;
  for (let attempt = 0; attempt < 3; attempt++) {
    const password = await askHidden('Password della console: ');
    if (!password) return null;
    const r = await rt.request(run.port, 'POST', '/admin/login', { body: { password, code } });
    if (r.status === 200 && r.json && r.json.session) return r.json.session;
    if (r.status === 429 && r.json && r.json.needCode) {
      const fresh = rt.readRun();
      out(yellow('Troppi tentativi sbagliati.') + (fresh && fresh.emergencyCode ? ` Codice di emergenza: ${bold(fresh.emergencyCode)}` : ' Il codice di emergenza è nella finestra di Leggio.'));
      code = (await ask('Codice di emergenza: ')).trim();
      continue;
    }
    fail((r.json && r.json.error) || `Errore ${r.status}`);
  }
  return null;
}

// ---------- comandi ----------
async function api(sess, run, method, p, body) {
  const r = await rt.request(run.port, method, p, { body, session: sess.id, timeout: 60000 });
  if (r.status === 401) throw new Error('Sessione scaduta: esci e rientra.');
  if (r.status >= 400) throw new Error((r.json && (r.json.detail || r.json.error)) || `Errore ${r.status}`);
  return r.json;
}

async function cmdMailboxes(sess, run) {
  const list = await api(sess, run, 'GET', '/admin/accounts');
  if (!list.length) return out(dim('Nessuna casella. Collegale dalla console: «apri».'));
  list.forEach((a, i) => out(`${blue(String(i + 1).padStart(2))}  ${pad(a.name || a.email, 24)} ${dim(a.email || a.user || '')}`));
}
async function cmdLatest(sess, run, n) {
  const limit = Math.min(Math.max(Number(n) || 10, 1), 100);
  const r = await spin('Leggo le caselle…', api(sess, run, 'GET', `/admin/inbox?limit=${limit}`));
  (r.errors || []).forEach(e => out(red('! ') + `${e.mailbox}: ${e.error}`));
  sess.last = (r.data || []).slice(0, limit);
  if (!sess.last.length) {
    const accs = await api(sess, run, 'GET', '/admin/accounts');
    return out(accs.length ? dim('Nessuna mail in arrivo.') : `${dim('Nessuna casella collegata.')} Scrivi ${brand('apri')} per collegarne una dalla console.`);
  }
  const w = Math.max(30, Math.min(70, (process.stdout.columns || 100) - 48));
  sess.last.forEach((m, i) => out(`${blue(String(i + 1).padStart(3))}  ${dim(pad(fmtDate(m.date), 13))} ${pad(m.from_name || m.from_address, 22)} ${clip(m.subject || '(senza oggetto)', w)}  ${dim(m.mailbox_name || '')}`));
  out(dim('\nApri una mail con «leggi N».'));
}
async function cmdSearch(sess, run, words) {
  const q = words.join(' ').trim().toLowerCase();
  if (!q) return out('Uso: cerca parola');
  const r = await spin('Cerco…', api(sess, run, 'GET', '/admin/inbox?limit=100'));
  sess.last = (r.data || []).filter(m => `${m.from_name} ${m.from_address} ${m.subject}`.toLowerCase().includes(q));
  if (!sess.last.length) return out(dim(`Nessuna mail con «${q}» nel mittente o nell'oggetto (ultime 100 per casella).`));
  sess.last.forEach((m, i) => out(`${blue(String(i + 1).padStart(3))}  ${dim(pad(fmtDate(m.date), 13))} ${pad(m.from_name || m.from_address, 22)} ${clip(m.subject, 60)}`));
}
async function cmdRead(sess, run, n) {
  const m = sess.last && sess.last[Number(n) - 1];
  if (!m) return out('Prima elenca le mail con «ultime» o «cerca», poi «leggi N».');
  const msg = await spin('Apro la mail…', api(sess, run, 'GET', `/admin/message/${encodeURIComponent(m.mailbox_id)}/${m.uid}`));
  const lvl = msg.security && msg.security.level;
  out('');
  out(`${bold(msg.subject || '(senza oggetto)')}`);
  out(dim(`Da: ${msg.from}   ·   ${fmtDate(msg.date)}   ·   ${m.mailbox_name || ''}`));
  if (lvl === 'high' || lvl === 'medium') {
    out((lvl === 'high' ? red : yellow)(`\n⚠ Mail sospetta (${lvl}): sembra contenere istruzioni rivolte a un'AI o link ingannevoli.`));
    (msg.security.flags || []).slice(0, 5).forEach(f => out(dim('  · ' + (f.label || f.type || f))));
  }
  out('\n' + (msg.text || dim('(nessun testo)')).trim());
  if (msg.attachments && msg.attachments.length) out(dim('\nAllegati: ' + msg.attachments.map(a => a.filename || 'senza nome').join(', ')));
  out('');
}
async function cmdTokens(sess, run, args) {
  const sub = (args[0] || '').toLowerCase();
  if (sub === 'nuovo') {
    const label = args.slice(1).filter(x => !/^\d+$/.test(x)).join(' ') || (await sess.ask('Nome del token (es. assistente-posta): ')).trim();
    const days = Number(args.find(x => /^\d+$/.test(x))) || 0;
    const t = await api(sess, run, 'POST', '/admin/tokens', { label, days });
    out(green('✓ ') + `Token «${t.label}» creato${t.expiresAt ? `, scade il ${new Date(t.expiresAt).toLocaleDateString('it-IT')}` : ''}. Vede tutte le caselle (per sceglierle usa la console).`);
    out('\n  ' + bold(t.token) + '\n');
    out(yellow('Copialo ora: non verrà più mostrato.'));
    return;
  }
  const list = (await api(sess, run, 'GET', '/admin/tokens')).filter(t => !t.revoked);
  if (sub === 'revoca') {
    const t = list[Number(args[1]) - 1];
    if (!t) return out('Uso: token revoca N (il numero dall\'elenco «token»).');
    const ok = (await sess.ask(`Revocare «${t.label}»? L'agente che lo usa smetterà subito di leggere. [s/N] `)).trim().toLowerCase();
    if (ok !== 's' && ok !== 'si' && ok !== 'sì') return out(dim('Annullato.'));
    await api(sess, run, 'DELETE', `/admin/tokens/${t.id}`);
    return out(green('✓ ') + 'Token revocato.');
  }
  if (!list.length) return out(dim('Nessun token attivo. Creane uno con «token nuovo nome».'));
  list.forEach((t, i) => out(`${blue(String(i + 1).padStart(2))}  ${pad(t.label, 26)} ${dim(t.prefix + '…')}  ${dim(t.lastUsed ? 'usato ' + fmtDate(t.lastUsed) : 'mai usato')}${t.expiresAt ? dim(' · scade ' + new Date(t.expiresAt).toLocaleDateString('it-IT')) : ''}`));
}

function printStatus(run) {
  if (!run) return out(`${red('●')} Leggio è spento.  ${dim('Accendilo con «leggio apri» o «leggio avvia».')}`);
  out(`${green('●')} Leggio ${run.version} acceso ${run.background ? 'in background' : 'in un terminale'} — processo ${run.pid}`);
  out(`  Console   http://localhost:${run.port}`);
  out(`  API       http://localhost:${run.apiPort || run.port}`);
  out(`  Dati      ${run.dataDir || rt.dataDir()}`);
  if (run.health && run.health.locked) out(yellow('  Bloccato dopo il riavvio: entra nella console per sbloccarlo.'));
  if (run.setupCode) out(yellow(`  Primo avvio: codice ${run.setupCode}`) + dim(' (o apri la console con «leggio apri»)'));
  if (run.emergencyCode) out(yellow(`  Codice di emergenza: ${run.emergencyCode}`));
}

const HELP_SHELL = `${bold('Comandi')}
  ultime [N]        le ultime mail di tutte le caselle (10 se non dici quante)
  leggi N           apre la mail numero N dell'ultimo elenco
  cerca parola      cerca nel mittente e nell'oggetto
  caselle           le caselle collegate
  token             i token attivi · token nuovo nome [giorni] · token revoca N
  stato             dov'è acceso Leggio
  apri              apre la console in una finestra
  stop              spegne Leggio
  aiuto · esci`;

async function shell(opts = {}) {
  const run = await ensureRunning();
  if (!opts.skipHeader) header({ dataDir: run.dataDir, extra: `${dim('Console')} ${brand('http://localhost:' + run.port)}` });
  const id = await login(run);
  if (!id) return;
  const sess = { id, last: null };
  out('');
  await cmdLatest(sess, run, 10).catch(e => fail(e.message));
  const handle = async (line) => {
    const [cmd, ...args] = line.trim().split(/\s+/);
    switch ((cmd || '').toLowerCase()) {
      case '': return;
      case 'ultime': case 'posta': return cmdLatest(sess, run, args[0]);
      case 'leggi': return cmdRead(sess, run, args[0]);
      case 'cerca': return cmdSearch(sess, run, args);
      case 'caselle': return cmdMailboxes(sess, run);
      case 'token': case 'tokens': return cmdTokens(sess, run, args);
      case 'stato': return printStatus(await rt.findRunning());
      case 'apri': case 'console': openAppWindow(`http://localhost:${run.port}`); return out(dim('Console aperta.'));
      case 'stop': await stopRunning(); return 'quit';
      case 'aiuto': case 'help': case '?': return out(HELP_SHELL);
      case 'esci': case 'exit': case 'quit': case 'q':
        await rt.request(run.port, 'POST', '/admin/logout', { session: sess.id }).catch(() => {});
        return 'quit';
      default: return out(`Non conosco «${cmd}». Scrivi «aiuto».`);
    }
  };
  if (!process.stdin.isTTY) {
    sess.ask = ask;
    for (let line; (line = await pipeLines().next()) !== null;) {
      out(blue('leggio> ') + line);
      let res; try { res = await handle(line); } catch (err) { fail(err.message); }
      if (res === 'quit') break;
    }
    pipeLines().close();
    return;
  }
  const rl = term();
  const HINT = 'aiuto · ultime · leggi N · cerca parola · token · esci';
  const PROMPT = `${brand('❯')} `;
  // Una riga alla volta: se un comando sta facendo una domanda, la riga è la risposta, non un nuovo comando.
  let pending = null, busy = false;
  sess.ask = (q) => new Promise((resolve) => { pending = resolve; clearBelow(); rl.setPrompt(q); rl.prompt(); });
  await new Promise((done) => {
    rl.on('line', async (line) => {
      if (pending) { const r = pending; pending = null; return r(line); }
      if (busy) return;
      busy = true; clearBelow();
      let res;
      try { res = await handle(line); } catch (err) { fail(err.message); }
      busy = false;
      if (res === 'quit') return rl.close();
      out(''); boxPrompt(rl, PROMPT, HINT);
    });
    rl.on('close', () => { ttyRL = null; done(); });
    boxPrompt(rl, PROMPT, HINT);
  });
}

async function stopRunning() {
  const run = await rt.findRunning();
  if (!run) { out(dim('Leggio è già spento.')); return; }
  try { process.kill(run.pid); } catch (err) { return fail(`Non riesco a spegnerlo: ${err.message}`); }
  for (let i = 0; i < 20 && rt.alive(run.pid); i++) await sleep(150);
  rt.clearRun(undefined, run.pid);
  out(green('✓ ') + 'Leggio spento.');
}

const HELP = `${bold('Leggio')} ${VERSION} — email in sola lettura per agenti AI

${bold('Uso')}
  leggio                 chiede se continuare nel terminale o aprire l'app
  leggio terminale       entra in Leggio dal terminale (posta, token, stato)
  leggio apri            apre la console in una finestra tipo app
  leggio avvia           tiene Leggio acceso in questo terminale, senza aprire niente (Ctrl+C per spegnere)
  leggio stato           dice se Leggio è acceso, su quale porta e dove sono i dati
  leggio stop            spegne Leggio
  leggio log             le ultime righe del registro di Leggio in background
  leggio installa        aggiunge Leggio al menu Start e il comando «leggio» al terminale (Windows)
  leggio avvio-automatico si|no   Leggio parte da solo all'accensione di Windows
  leggio disinstalla     toglie menu Start, comando e avvio automatico (i dati restano)
  leggio versione · leggio aiuto

I dati sono in ${rt.dataDir()} (cambiala con LEGGIO_DATA_DIR).`;

async function main(argv) {
  try { return await main2(argv); } finally { closeTerm(); }
}
async function main2(argv) {
  const [cmd, ...args] = argv;
  switch ((cmd || '').toLowerCase()) {
    case '': {
      // Da un terminale vero chiediamo come continuare; da uno script si va dritti alla modalità terminale.
      if (!process.stdin.isTTY) return shell();
      header({ extra: dim('Come vuoi continuare?') });
      out(`  ${brand('1')}  Qui nel terminale ${dim('(Invio)')}`);
      out(`  ${brand('2')}  Apri l'app\n`);
      const a = (await ask(`${brand('❯')} `)).trim().toLowerCase();
      if (a === '2' || a === 'app' || a === 'a') {
        closeTerm();
        const run = await ensureRunning();
        openAppWindow(consoleUrl(run)); return out(green('✓ ') + 'App aperta.');
      }
      return shell({ skipHeader: true });
    }
    case 'terminale': case 'tui': case 'shell': return shell();
    case 'apri': case 'app': case 'open': case 'console': {
      const run = await ensureRunning();
      openAppWindow(consoleUrl(run)); return out(green('✓ ') + `Console aperta: http://localhost:${run.port}`);
    }
    case 'avvia': case 'serve': case 'start':
      return require('./server').start({ background: false });
    case 'stato': case 'status': return printStatus(await rt.findRunning());
    case 'stop': return stopRunning();
    case 'log': {
      try { const t = fs.readFileSync(rt.logFile(), 'utf8').split('\n'); return out(t.slice(-(Number(args[0]) || 40)).join('\n')); }
      catch (_) { return out(dim('Nessun registro: Leggio non è mai partito in background.')); }
    }
    case 'avvio-automatico': case 'autostart': {
      const on = /^(si|sì|on|1|yes)$/i.test(args[0] || '');
      if (!args[0]) return out('Uso: leggio avvio-automatico si | no');
      const st = require('./lib-install').setAutostart(on);
      return out(green('✓ ') + (st.autostart ? 'Leggio partirà da solo all\'accensione di Windows.' : 'Avvio automatico spento.'));
    }
    case 'installa': case 'install': {
      const inst = require('./lib-install');
      const r = inst.install(); return out(green('✓ ') + r.message + dim(`\n  ${r.dir}`));
    }
    case 'disinstalla': case 'uninstall': {
      const inst = require('./lib-install');
      const r = inst.uninstall();
      return out(green('✓ ') + 'Tolti menu Start e comando «leggio». I tuoi dati restano dove sono.' + (r.exeLeft ? dim(`\n  Per togliere anche il programma cancella la cartella ${r.dir} dopo aver chiuso Leggio.`) : ''));
    }
    case 'versione': case 'version': case '--version': case '-v': return out(VERSION);
    case 'aiuto': case 'help': case '--help': case '-h': return out(HELP);
    default: out(`Non conosco «${cmd}».\n`); out(HELP); process.exitCode = 1;
  }
}

module.exports = { main, launchApp, ensureRunning, openAppWindow };
