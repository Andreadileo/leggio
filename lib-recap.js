// SPDX-License-Identifier: AGPL-3.0-only
// "Mentre eri via": quando Leggio riparte (es. all'accensione del PC) confronta ogni casella con
// l'ultima mail vista e manda un recap delle nuove: notifica di Windows e/o messaggio Telegram.
// Nessuna AI: solo conteggi, mittenti, oggetti e segnalazioni del rilevatore di injection (in locale).
const path = require('path');
const store = require('./lib-store');

const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const clip = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const KEEP_MS = 5 * 60 * 1000; // ogni 5 minuti, mentre Leggio è acceso, il punto di partenza si aggiorna

class Recap {
  constructor(o) {
    this.file = path.join(o.dataDir, 'recap.json');
    this.dataDir = o.dataDir;
    Object.assign(this, { accounts: o.accounts, inbox: o.inbox, message: o.message, telegram: o.telegram, notify: o.notify, settings: o.settings, isLocked: o.isLocked, consoleUrl: o.consoleUrl, audit: o.audit || (() => {}) });
    this.timers = []; this.last = null;
  }
  state() { return store.readJson(this.file, { seen: {}, lastRunAt: null }); }
  save(s) { store.writeJson(this.file, s); }
  prefs() { const r = this.settings().recap || {}; return { windows: r.windows !== false, telegram: r.telegram !== false }; }

  // Confronta le caselle con il punto di partenza. update=false: guarda senza spostarlo.
  async diff() {
    const accs = this.accounts();
    const st = this.state();
    if (!accs.length) return { fresh: [], errors: [], first: false, since: st.lastRunAt, st };
    const r = await this.inbox(accs, 50);
    const byBox = {};
    for (const m of r.data) (byBox[m.mailbox_id] = byBox[m.mailbox_id] || []).push(m);
    const failed = new Set((r.errors || []).map(e => e.mailbox_id));
    const fresh = []; let first = false;
    for (const a of accs) {
      if (failed.has(a.id)) continue;
      const list = byBox[a.id];
      if (!list) { if (!st.seen[a.id]) st.seen[a.id] = { uidvalidity: null, maxUid: 0 }; continue; }
      const uv = list[0].uidvalidity, max = Math.max(0, ...list.map(m => m.uid));
      let prev = st.seen[a.id];
      // Primo avvio del recap: se il bot Telegram aveva già un punto di partenza per questa casella, si parte da lì,
      // così le mail arrivate mentre Leggio era spento finiscono nel recap e non in tanti avvisi singoli.
      if (!prev && this.telegram && this.telegram.config) {
        const tgs = (this.telegram.config().seen || {})[a.id];
        if (tgs && tgs.maxUid && (!tgs.uidvalidity || tgs.uidvalidity === uv)) prev = st.seen[a.id] = { uidvalidity: uv, maxUid: tgs.maxUid };
      }
      if (!prev || (prev.uidvalidity && prev.uidvalidity !== uv)) { st.seen[a.id] = { uidvalidity: uv, maxUid: max }; first = first || !prev; continue; }
      prev.uidvalidity = uv;
      list.filter(m => m.uid > prev.maxUid).forEach(m => fresh.push(m));
      prev.maxUid = Math.max(prev.maxUid, max);
    }
    fresh.sort((x, y) => new Date(y.date || 0) - new Date(x.date || 0));
    return { fresh, errors: r.errors || [], first, since: st.lastRunAt, st };
  }

  // Segnala le sospette controllando il testo IN LOCALE (non esce da Leggio). Al massimo 15 mail.
  async flag(fresh, max = 15) {
    const accs = this.accounts();
    for (const m of fresh.slice(0, max)) {
      try { const full = await this.message(accs.find(a => a.id === m.mailbox_id), m.uid); m.level = full.security.level; } catch (_) {}
    }
  }

  textFor(fresh, since, errors) {
    const boxes = {};
    for (const m of fresh) (boxes[m.mailbox_name] = boxes[m.mailbox_name] || []).push(m);
    const sus = fresh.filter(m => m.level === 'high' || m.level === 'medium').length;
    const when = since ? new Date(since) : null;
    const sinceTxt = when ? (when.toDateString() === new Date().toDateString() ? `dalle ${when.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}` : `dal ${when.toLocaleDateString('it-IT', { day: 'numeric', month: 'long' })} alle ${when.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}`) : '';
    // Telegram
    let tg = `🌅 <b>Mentre eri via: ${fresh.length} ${fresh.length === 1 ? 'mail' : 'mail'}</b>${sinceTxt ? ` <i>(${sinceTxt})</i>` : ''}\n`;
    const list = [];
    for (const [name, ms] of Object.entries(boxes)) {
      tg += `\n<b>${esc(name)}</b> — ${ms.length}\n`;
      for (const m of ms.slice(0, 8)) {
        list.push(m);
        const mark = m.level === 'high' ? '🚨 ' : m.level === 'medium' ? '⚠️ ' : '';
        tg += `<b>${list.length}.</b> ${mark}${esc(clip(m.from_name || m.from_address || '?', 40))} — ${esc(clip(m.subject || '(senza oggetto)', 80))}\n`;
      }
      if (ms.length > 8) tg += `    …e altre ${ms.length - 8}\n`;
    }
    if (sus) tg += `\n🚨 ${sus === 1 ? '1 mail sembra sospetta' : `${sus} mail sembrano sospette`}: non darle a un agente senza guardarle.`;
    if (errors.length) tg += `\n\n⚠️ Non raggiungibili: ${errors.map(e => esc(e.mailbox)).join(', ')}`;
    tg += '\n\nPer leggerne una: <code>/leggi N</code>';
    // Windows: titolo + 2 righe
    const top = fresh[0];
    const win = {
      title: `${fresh.length} ${fresh.length === 1 ? 'mail' : 'mail'} mentre eri via`,
      lines: [
        Object.entries(boxes).map(([n, ms]) => `${n} ${ms.length}`).join(' · ') + (sus ? ` · ⚠ ${sus} sospett${sus === 1 ? 'a' : 'e'}` : ''),
        top ? `${clip(top.from_name || top.from_address, 30)} — ${clip(top.subject || '(senza oggetto)', 60)}${fresh.length > 1 ? ` e altre ${fresh.length - 1}` : ''}` : '',
      ].filter(Boolean),
    };
    return { tg, win, list };
  }

  async deliver(fresh, since, errors, { test } = {}) {
    const p = this.prefs();
    const { tg, win, list } = this.textFor(fresh, since, errors);
    const out = { windows: null, telegram: null };
    const limit = (pr, ms) => Promise.race([pr, new Promise(r => setTimeout(() => r({ ok: false, reason: 'nessuna risposta da Windows' }), ms))]);
    if (p.windows || test) out.windows = await limit(this.notify({ ...win, title: (test ? '[Prova] ' : '') + win.title, url: this.consoleUrl(), dataDir: this.dataDir }).catch(e => ({ ok: false, reason: e.message })), 25000);
    const tgc = this.telegram && this.telegram.config();
    if ((p.telegram || test) && this.telegram && this.telegram.running && tgc.chatId) {
      try { await this.telegram.send((test ? '🧪 <i>Prova del recap</i>\n' : '') + tg); this.telegram.lastList = list; out.telegram = { ok: true }; }
      catch (e) { out.telegram = { ok: false, reason: e.message }; }
    } else out.telegram = { ok: false, reason: 'Bot Telegram non collegato o spento' };
    return out;
  }

  // All'avvio: aspetta la rete (e lo sblocco, se Leggio è bloccato), poi manda il recap.
  async startup() {
    const delay = Number(process.env.LEGGIO_RECAP_DELAY_MS ?? 15000);
    await new Promise(r => setTimeout(r, delay));
    let warned = false;
    while (this.isLocked()) {
      if (!warned && this.prefs().windows) {
        warned = true;
        this.notify({ title: 'Leggio è bloccato', lines: ['Entra nella console con la tua password: poi ti dico cosa è arrivato.'], url: this.consoleUrl(), dataDir: this.dataDir }).catch(() => {});
      }
      await new Promise(r => setTimeout(r, 5000));
    }
    const d = await this.diff();
    d.st.lastRunAt = new Date().toISOString();
    this.save(d.st);
    if (this.telegram && this.telegram.absorb) this.telegram.absorb(d.fresh); // niente avvisi doppi: il recap li copre
    this.last = { at: new Date().toISOString(), count: d.fresh.length };
    if (!d.fresh.length || d.first && !d.since) return this.last;
    await this.flag(d.fresh);
    this.last.delivered = await this.deliver(d.fresh, d.since, d.errors);
    this.audit({ event: 'recap', count: d.fresh.length });
    return this.last;
  }

  // Mentre Leggio è acceso il punto di partenza segue la posta, così il prossimo recap parte da qui.
  keepUp() {
    this.timers.push(setInterval(async () => {
      if (this.isLocked()) return;
      try { const d = await this.diff(); d.st.lastRunAt = new Date().toISOString(); this.save(d.st); } catch (_) {}
    }, Number(process.env.LEGGIO_RECAP_KEEP_MS) || KEEP_MS));
  }

  start() {
    this.ready = this.startup().catch(e => { this.last = { error: e.message }; }).finally(() => this.keepUp());
    return this.ready;
  }
  async test() {
    const d = await this.diff(); // solo per avere mail vere da mostrare: il punto di partenza NON si salva
    const sample = (d.fresh.length ? d.fresh : (await this.inbox(this.accounts(), 3)).data).slice(0, 5);
    await this.flag(sample, 3); // per la prova bastano poche mail: deve rispondere in pochi secondi
    return this.deliver(sample, d.since, d.errors, { test: true });
  }
}

module.exports = { Recap };
