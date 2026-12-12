// SPDX-License-Identifier: AGPL-3.0-only
// Notifiche di Windows (le "toast" in basso a destra), senza dipendenze: PowerShell e le API di Windows.
// Leggio si registra come mittente "Leggio" (chiave in HKCU, niente diritti di amministratore):
// se la registrazione non riesce, la notifica parte a nome di PowerShell, che funziona sempre.
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const AUMID = 'Leggio.Leggio';
const PS_AUMID = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe';
const supported = () => process.platform === 'win32';
const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function runPs(script, env) {
  return new Promise((resolve, reject) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      { env: { ...process.env, ...env }, windowsHide: true, timeout: 20000 }, (err, stdout, stderr) => err ? reject(new Error((stderr || err.message).trim())) : resolve(stdout.trim()));
  });
}

let registered = null;
async function register(dataDir) {
  if (registered !== null) return registered;
  try {
    const icon = path.join(dataDir, 'leggio-icon.png');
    try { fs.writeFileSync(icon, fs.readFileSync(path.join(__dirname, 'public', 'favicon.png'))); } catch (_) {} // readFileSync: funziona anche dentro l'.exe
    await runPs(`$k = 'HKCU:\\Software\\Classes\\AppUserModelId\\' + $env:LEGGIO_AUMID
New-Item -Path $k -Force | Out-Null
New-ItemProperty -Path $k -Name DisplayName -Value 'Leggio' -PropertyType String -Force | Out-Null
if (Test-Path $env:LEGGIO_ICON) { New-ItemProperty -Path $k -Name IconUri -Value $env:LEGGIO_ICON -PropertyType String -Force | Out-Null }`,
      { LEGGIO_AUMID: AUMID, LEGGIO_ICON: icon });
    registered = true;
  } catch (_) { registered = false; }
  return registered;
}

// title: una riga; lines: fino a 2 righe sotto; url: si apre cliccando la notifica.
async function notify({ title, lines = [], url, dataDir }) {
  if (!supported()) return { ok: false, reason: 'not_windows' };
  const ok = await register(dataDir);
  const body = lines.slice(0, 2).map(l => `<text>${xml(l)}</text>`).join('');
  const toast = `<toast${url ? ` activationType="protocol" launch="${xml(url)}"` : ''}><visual><binding template="ToastGeneric"><text>${xml(title)}</text>${body}</binding></visual></toast>`;
  const show = (aumid) => runPs(`[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null
[Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] | Out-Null
$x = New-Object Windows.Data.Xml.Dom.XmlDocument
$x.LoadXml($env:LEGGIO_TOAST)
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($env:LEGGIO_AUMID).Show([Windows.UI.Notifications.ToastNotification]::new($x))`,
    { LEGGIO_TOAST: toast, LEGGIO_AUMID: aumid });
  try { await show(ok ? AUMID : PS_AUMID); return { ok: true, as: ok ? 'Leggio' : 'PowerShell' }; }
  catch (err) {
    if (ok) { try { await show(PS_AUMID); return { ok: true, as: 'PowerShell' }; } catch (_) {} }
    return { ok: false, reason: err.message };
  }
}

module.exports = { notify, supported };
