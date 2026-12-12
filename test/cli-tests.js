// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (C) 2026 Andrea Di Leo — Leggio, https://github.com/Andreadileo/leggio
/**
 * Test della modalità app (Leggio in background) e del comando `leggio` nel terminale.
 * Usa le stesse variabili TEST_* di run-tests.js (server IMAP di prova).
 */
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { ImapFlow } = require('imapflow');
const rt = require('../lib-runtime');

const IMAP = { host: process.env.TEST_IMAP_HOST, port: Number(process.env.TEST_IMAP_PORT || 1143), secure: process.env.TEST_IMAP_TLS === '1' };
const U1 = { user: process.env.TEST_USER1, pass: process.env.TEST_PASS1 };
if (!IMAP.host || !U1.user) { console.log('Variabili TEST_* mancanti: test saltati.'); process.exit(0); }

const ROOT = path.join(__dirname, '..');
const MAIN = path.join(ROOT, 'main.js');
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'leggio-cli-'));
const PORT = 4900 + Math.floor(Math.random() * 50);
const ENV = { ...process.env, LEGGIO_DATA_DIR: DIR, PORT: String(PORT), LEGGIO_NO_WINDOW: '1', LEGGIO_UPDATE_CHECK: '0', NO_COLOR: '1' };
const PASSWORD = 'password-di-prova-1';
let passed = 0, failed = 0;
async function t(name, fn) {
  try { await fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { failed++; console.log('  ✗ ' + name + '\n      ' + (e && e.stack ? e.stack.split('\n').slice(0, 3).join('\n      ') : e)); }
}
const cli = (args, input) => spawnSync(process.execPath, [MAIN, '--cli', ...args], { env: ENV, input: input || '', encoding: 'utf8', timeout: 60000 });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const run = () => rt.readRun(DIR);
const adm = (method, p, body, session) => rt.request(PORT, method, p, { body, session });

async function seed() {
  const c = new ImapFlow({ ...IMAP, auth: { user: U1.user, pass: U1.pass }, logger: false });
  await c.connect();
  const lock = await c.getMailboxLock('INBOX');
  try {
    if (c.mailbox.exists) await c.messageDelete('1:*');
    await c.append('INBOX', Buffer.from('From: Marco <marco@cliente.it>\r\nTo: me@test.it\r\nSubject: Preventivo lavori\r\nDate: Thu, 01 Oct 2026 09:00:00 +0000\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nIn allegato il preventivo per la cucina.'), []);
  } finally { lock.release(); }
  await c.logout();
}
async function seen() {
  const c = new ImapFlow({ ...IMAP, auth: { user: U1.user, pass: U1.pass }, logger: false });
  await c.connect(); const out = [];
  const lock = await c.getMailboxLock('INBOX', { readOnly: true });
  try { for await (const m of c.fetch('1:*', { flags: true })) out.push(m.flags.has('\\Seen')); } finally { lock.release(); }
  await c.logout(); return out;
}

(async () => {
  await seed();
  console.log('\nModalità app (background)');
  let session;
  await t('«leggio apri» accende Leggio in background e scrive running.json con il codice di primo avvio', async () => {
    const r = cli(['apri']);
    assert.equal(r.status, 0, r.stderr);
    const info = run();
    assert.ok(info && info.background && info.port === PORT, JSON.stringify(info));
    assert.match(info.setupCode, /^[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    assert.ok(rt.alive(info.pid));
  });
  await t('una seconda istanza sulla stessa cartella dati non parte', async () => {
    const r = spawnSync(process.execPath, [MAIN, '--serve'], { env: ENV, encoding: 'utf8', timeout: 15000 });
    assert.equal(r.status, 0); assert.match(r.stdout, /già acceso/);
  });
  await t('dopo la scelta della password il codice di primo avvio sparisce da running.json', async () => {
    const r = await adm('POST', '/admin/setup', { code: run().setupCode, password: PASSWORD });
    assert.equal(r.status, 200); session = r.json.session;
    assert.equal(run().setupCode, undefined);
  });
  await t('«leggio stato» mostra porta e cartella dati', async () => {
    const r = cli(['stato']);
    assert.match(r.stdout, new RegExp(`acceso in background`)); assert.match(r.stdout, new RegExp(`localhost:${PORT}`));
  });
  await t('su Linux/da sorgente l\'installazione non è disponibile', async () => {
    const st = await adm('GET', '/admin/status', undefined, session);
    assert.equal(st.json.install.supported, false); assert.equal(st.json.background, true);
    const r = await adm('POST', '/admin/install', {}, session); assert.equal(r.status, 400);
  });
  await t('collego una casella dalla console', async () => {
    const r = await adm('POST', '/admin/accounts', { name: 'Personale', host: IMAP.host, port: IMAP.port, secure: IMAP.secure, user: U1.user, password: U1.pass }, session);
    assert.equal(r.status, 200, r.text);
  });

  console.log('\nComando leggio');
  await t('password sbagliata: niente accesso', async () => {
    const r = cli([], 'sbagliata-davvero\n\n');
    assert.match(r.stdout + r.stderr, /Password sbagliata/); assert.doesNotMatch(r.stdout, /Preventivo lavori/);
  });
  await t('con la password: elenca le mail, le apre e non le segna come lette', async () => {
    const r = cli([], `${PASSWORD}\nleggi 1\ncaselle\nesci\n`);
    assert.match(r.stdout, /Preventivo lavori/); assert.match(r.stdout, /In allegato il preventivo per la cucina/);
    assert.match(r.stdout, /Personale/);
    assert.deepEqual(await seen(), [false]);
  });
  await t('token nuovo dal terminale: funziona sull\'API, poi si revoca', async () => {
    const r = cli([], `${PASSWORD}\ntoken nuovo agente-test\nesci\n`);
    const tok = (r.stdout.match(/lg_live_[0-9a-f]{48}/) || [])[0]; assert.ok(tok, r.stdout);
    const ok = await rt.request(PORT, 'GET', '/v1/mailboxes', {}); assert.equal(ok.status, 401);
    const http = require('http');
    const st = await new Promise((res) => http.get({ host: '127.0.0.1', port: PORT, path: '/v1/mailboxes', headers: { Host: `localhost:${PORT}`, Authorization: 'Bearer ' + tok } }, (x) => { x.resume(); res(x.statusCode); }));
    assert.equal(st, 200);
    const r2 = cli([], `${PASSWORD}\ntoken revoca 1\ns\nesci\n`); assert.match(r2.stdout, /Token revocato/);
    const st2 = await new Promise((res) => http.get({ host: '127.0.0.1', port: PORT, path: '/v1/mailboxes', headers: { Host: `localhost:${PORT}`, Authorization: 'Bearer ' + tok } }, (x) => { x.resume(); res(x.statusCode); }));
    assert.equal(st2, 401);
  });
  await t('troppi tentativi: in background il codice di emergenza finisce in running.json e in «leggio stato»', async () => {
    for (let i = 0; i < 5; i++) await adm('POST', '/admin/login', { password: 'no-no-no-no' });
    const r = await adm('POST', '/admin/login', { password: 'no-no-no-no' });
    assert.equal(r.status, 429); assert.match(r.json.error, /leggio stato/);
    const code = run().emergencyCode; assert.match(code, /^[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    assert.match(cli(['stato']).stdout, new RegExp(code));
    const ok = await adm('POST', '/admin/login', { password: PASSWORD, code });
    assert.equal(ok.status, 200); assert.equal(run().emergencyCode, undefined);
    session = ok.json.session;
  });
  await t('spegnimento dalla console: serve la sessione', async () => {
    assert.equal((await adm('POST', '/admin/shutdown', {})).status, 401);
    const pid = run().pid;
    assert.equal((await adm('POST', '/admin/shutdown', {}, session)).status, 200);
    for (let i = 0; i < 30 && rt.alive(pid); i++) await sleep(100);
    assert.equal(rt.alive(pid), false); assert.equal(run(), null);
  });
  await t('«leggio stop» spegne un Leggio acceso con «leggio apri»', async () => {
    assert.equal(cli(['apri']).status, 0);
    const pid = run().pid; assert.ok(rt.alive(pid));
    assert.match(cli(['stop']).stdout, /spento/);
    assert.equal(rt.alive(pid), false);
    assert.match(cli(['stato']).stdout, /spento/);
  });
  await t('«leggio aiuto» e comandi sconosciuti', async () => {
    assert.match(cli(['aiuto']).stdout, /leggio installa/);
    const r = cli(['boh']); assert.equal(r.status, 1); assert.match(r.stdout, /Non conosco/);
  });

  try { const info = run(); if (info) process.kill(info.pid); } catch (_) {}
  console.log(`\n${passed} superati, ${failed} falliti`);
  process.exit(failed ? 1 : 0);
})();
