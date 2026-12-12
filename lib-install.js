// SPDX-License-Identifier: AGPL-3.0-only
// Installazione di Leggio.exe sul PC Windows dell'utente, senza diritti di amministratore:
//  - copia l'exe in %LOCALAPPDATA%\Programs\Leggio
//  - crea bin\leggio.cmd, che lancia la modalità terminale (come `claude` per Claude Code)
//  - aggiunge la cartella bin al PATH dell'utente e mette Leggio nel menu Start.
// leggio.cmd sta in una cartella SUA: accanto a Leggio.exe, Windows preferirebbe l'.exe (PATHEXT: .EXE prima di .CMD)
// e «leggio» aprirebbe la finestra invece della modalità terminale.
// I dati restano dove sono (cartella dati); qui ci sono solo il programma e le scorciatoie.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const supported = () => process.platform === 'win32' && !!process.pkg;
const installDir = () => path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'Programs', 'Leggio');
const startMenuLnk = () => path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Leggio.lnk');
const installedExe = () => path.join(installDir(), 'Leggio.exe');
const binDir = () => path.join(installDir(), 'bin');
const shim = () => path.join(binDir(), 'leggio.cmd');
const startupLnk = () => path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'Leggio.lnk');
const samePath = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

// PowerShell riceve i valori da variabili d'ambiente: niente percorsi incollati dentro il comando.
function ps(script, env) {
  return execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
    { env: { ...process.env, ...env }, encoding: 'utf8', windowsHide: true, timeout: 30000 }).trim();
}
function userPathHas(dir) {
  try {
    const p = ps("[Environment]::GetEnvironmentVariable('Path','User')");
    return p.split(';').some(x => x && samePath(x.replace(/[\\/]+$/, ''), dir));
  } catch (_) { return false; }
}

function state() {
  if (!supported()) return { supported: false };
  const installed = fs.existsSync(installedExe()) && fs.existsSync(shim());
  return { supported: true, installed, dir: installDir(), runningInstalled: samePath(process.execPath, installedExe()), autostart: fs.existsSync(startupLnk()) };
}

function install() {
  if (!supported()) throw new Error("L'installazione è disponibile solo per Leggio.exe su Windows.");
  const dir = installDir();
  fs.mkdirSync(dir, { recursive: true });
  const exe = installedExe();
  if (!samePath(process.execPath, exe)) {
    try { fs.copyFileSync(process.execPath, exe); }
    catch (err) {
      if (err.code === 'EBUSY' || err.code === 'EPERM') throw new Error("C'è già un Leggio installato acceso: spegnilo (comando «leggio stop») e riprova.");
      throw err;
    }
  }
  fs.mkdirSync(binDir(), { recursive: true });
  fs.writeFileSync(shim(), '@echo off\r\n"%~dp0..\\Leggio.exe" --cli %*\r\n');
  try { fs.unlinkSync(path.join(dir, 'leggio.cmd')); } catch (_) {} // versione precedente, nel posto sbagliato
  ps(`$d = $env:LEGGIO_DIR; $b = $env:LEGGIO_BIN
$p = [Environment]::GetEnvironmentVariable('Path','User')
$parts = @(); if ($p) { $parts = $p -split ';' | Where-Object { $_ -ne '' -and $_.TrimEnd('\\') -ine $d } }
if (-not ($parts | Where-Object { $_.TrimEnd('\\') -ieq $b })) { $parts = $parts + $b }
[Environment]::SetEnvironmentVariable('Path', ($parts -join ';'), 'User')
$s = (New-Object -ComObject WScript.Shell).CreateShortcut($env:LEGGIO_LNK)
$s.TargetPath = $env:LEGGIO_EXE; $s.WorkingDirectory = $d; $s.IconLocation = $env:LEGGIO_EXE + ',0'
$s.Description = 'Leggio - email in sola lettura per agenti AI'; $s.Save()`,
    { LEGGIO_DIR: dir, LEGGIO_BIN: binDir(), LEGGIO_EXE: exe, LEGGIO_LNK: startMenuLnk() });
  return { ok: true, ...state(), message: 'Fatto. Trovi Leggio nel menu Start. Per il comando chiudi del tutto il terminale (tutte le finestre), riaprilo e scrivi «leggio».' };
}

// Avvio all'accensione: un collegamento nella cartella Esecuzione automatica dell'utente, che avvia
// la copia installata in silenzio (--autostart: Leggio in background, nessuna finestra da aprire).
function setAutostart(on) {
  if (!supported()) throw new Error("Disponibile solo per Leggio.exe su Windows.");
  if (!on) { try { fs.unlinkSync(startupLnk()); } catch (_) {} return state(); }
  if (!fs.existsSync(installedExe())) throw new Error('Prima installa Leggio su questo PC (pulsante «Installa»).');
  ps(`$s = (New-Object -ComObject WScript.Shell).CreateShortcut($env:LEGGIO_LNK)
$s.TargetPath = $env:LEGGIO_EXE; $s.Arguments = '--autostart'; $s.WorkingDirectory = $env:LEGGIO_DIR
$s.IconLocation = $env:LEGGIO_EXE + ',0'; $s.WindowStyle = 7; $s.Description = 'Avvia Leggio in background'; $s.Save()`,
    { LEGGIO_LNK: startupLnk(), LEGGIO_EXE: installedExe(), LEGGIO_DIR: installDir() });
  return state();
}

function uninstall() {
  if (!supported()) throw new Error('Disponibile solo per Leggio.exe su Windows.');
  const dir = installDir();
  ps(`$d = $env:LEGGIO_DIR; $b = $env:LEGGIO_BIN
$p = [Environment]::GetEnvironmentVariable('Path','User')
if ($p) { [Environment]::SetEnvironmentVariable('Path', (($p -split ';' | Where-Object { $_ -ne '' -and $_.TrimEnd('\\') -ine $d -and $_.TrimEnd('\\') -ine $b }) -join ';'), 'User') }`, { LEGGIO_DIR: dir, LEGGIO_BIN: binDir() });
  for (const f of [startMenuLnk(), startupLnk(), shim(), path.join(dir, 'leggio.cmd')]) { try { fs.unlinkSync(f); } catch (_) {} }
  let exeLeft = false;
  try { if (!samePath(process.execPath, installedExe())) fs.unlinkSync(installedExe()); else exeLeft = true; } catch (_) { exeLeft = fs.existsSync(installedExe()); }
  return { ok: true, dir, exeLeft };
}

module.exports = { supported, state, install, uninstall, setAutostart, installDir, userPathHas };
