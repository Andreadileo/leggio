#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
// Punto d'ingresso di Leggio.exe e del comando `leggio`.
//   Leggio.exe                    doppio clic: Leggio in background + console in una finestra tipo app
//   leggio …   (= Leggio.exe --cli …)  modalità terminale: vedi `leggio aiuto`
//   Leggio.exe --serve [--background]  il server vero e proprio (lo usano i due modi sopra)
// `node server.js` / `npm start` continuano a funzionare come sempre: server in primo piano.
const args = process.argv.slice(2);

if (args[0] === '--serve') {
  require('./server').start({ background: args.includes('--background') });
} else if (args[0] === '--autostart') {
  // All'accensione di Windows: Leggio in background, senza aprire niente.
  require('./cli').ensureRunning({ quiet: true }).catch(() => { process.exitCode = 1; });
} else if (args[0] === '--cli') {
  require('./cli').main(args.slice(1)).catch((err) => { console.error('✗ ' + err.message); process.exitCode = 1; });
} else if (args.length) {
  // Leggio.exe con argomenti scritti a mano (es. «Leggio.exe stato»): stessa cosa del comando `leggio`.
  require('./cli').main(args).catch((err) => { console.error('✗ ' + err.message); process.exitCode = 1; });
} else {
  require('./cli').launchApp();
}
