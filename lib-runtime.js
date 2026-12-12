// SPDX-License-Identifier: AGPL-3.0-only
// Leggio acceso: il file running.json nella cartella dati dice a launcher e comando `leggio`
// su quale porta risponde l'istanza di QUESTA cartella dati, e con quale processo.
const fs = require('fs');
const http = require('http');
const path = require('path');
const store = require('./lib-store');

const dataDir = () => store.resolveDataDir(__dirname);
const runFile = (dir = dataDir()) => path.join(dir, 'running.json');
const logFile = (dir = dataDir()) => path.join(dir, 'leggio.log');

function readRun(dir) { try { return JSON.parse(fs.readFileSync(runFile(dir), 'utf8')); } catch (_) { return null; } }
function writeRun(dir, info) { store.ensureDir(dir); store.writeAtomic(runFile(dir), JSON.stringify(info, null, 2)); }
function clearRun(dir, pid) {
  const r = readRun(dir);
  if (r && (pid == null || r.pid === pid)) { try { fs.unlinkSync(runFile(dir)); } catch (_) {} }
}
function alive(pid) {
  if (!pid) return false;
  try { process.kill(pid, 0); return true; } catch (err) { return err.code === 'EPERM'; }
}

// Richiesta alla console locale. Niente Origin: per la console è una richiesta diretta, come quella del browser sulla sua pagina.
function request(port, method, urlPath, { body, session, timeout = 15000 } = {}) {
  return new Promise((resolve, reject) => {
    const data = body !== undefined ? Buffer.from(JSON.stringify(body)) : null;
    const headers = { Host: `localhost:${port}`, Accept: 'application/json' };
    if (data) { headers['Content-Type'] = 'application/json'; headers['Content-Length'] = data.length; }
    if (session) headers['X-Leggio-Session'] = session;
    const req = http.request({ host: '127.0.0.1', port, method, path: urlPath, headers, timeout }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null; try { json = JSON.parse(text); } catch (_) {}
        resolve({ status: res.statusCode, json, text });
      });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

// L'istanza di questa cartella dati è accesa e risponde? Restituisce { ...running.json, health } oppure null.
async function findRunning(dir = dataDir()) {
  const r = readRun(dir);
  if (!r || !r.port || !alive(r.pid)) return null;
  try {
    const h = await request(r.apiPort || r.port, 'GET', '/health', { timeout: 2000 });
    if (h.status === 200 && h.json && h.json.service === 'leggio-api') return { ...r, health: h.json };
  } catch (_) {}
  return null;
}

module.exports = { dataDir, runFile, logFile, readRun, writeRun, clearRun, alive, request, findRunning };
