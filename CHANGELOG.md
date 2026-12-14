# Changelog

Leggio was created by Andrea Di Leo in Rome in **July 2026**. It started under the name *Relvane*, and became open source as *Leggio* in November 2026.

*Leggio è stato creato da Andrea Di Leo a Roma nel **luglio 2026**. È nato con il nome Relvane ed è diventato open source come Leggio nel novembre 2026.*

## 1.1.1 — 2026-12-14

- `GET /v1/messages` now includes `security_level` (`none`/`medium`/`high`) for messages that have been opened at least once, `null` for the others. Leggio remembers only the level (in `levels.json`, at most 5,000 entries, reset when Leggio is updated), never text, senders or subjects. Apps no longer need to open every message just to know whether it is suspicious

## 1.1.0 — 2026-12-12

- **Leggio.exe**: a single Windows file, nothing to install (built with `npm run build:exe`)
- **App mode**: double-clicking Leggio.exe starts Leggio in the background and opens the console in an app-style window (Edge or Chrome, no address bar). Closing the window doesn't stop Leggio; the console has a *Stop Leggio* button
- **`leggio` command**: *Security → Leggio on this PC → Install* adds Leggio to the Start menu and the `leggio` command to the terminal (no admin rights). `leggio` asks whether to continue in the terminal or open the app; in the terminal you can list, search and read mail, manage tokens, check status and stop Leggio. `leggio avvia` keeps Leggio in the foreground with no window, for servers and power users
- **Start with Windows** (*Security → Leggio on this PC*, or `leggio avvio-automatico si`): Leggio starts in the background when you log in
- **"While you were away" recap**: when Leggio starts again it tells you what arrived while it was off (count per mailbox, senders, subjects, suspicious ones flagged), as a Windows notification and/or a Telegram message. No AI involved: the mail text never leaves Leggio. Mail already in the recap doesn't also arrive as single Telegram alerts
- API page: PowerShell examples and `curl.exe` on Windows; up-to-date Gmail instructions
- One Leggio per data folder: a second instance on the same folder no longer starts
- If Leggio can't start, the window stays open and shows the error
- **Encrypted backup**: export mailboxes, tokens, processed log and Telegram bot to a password-protected file and import it on another computer, keeping the same IDs and tokens
- **Update notice**: the console checks GitHub once a day for a newer release; can be turned off (`LEGGIO_UPDATE_CHECK=0` or from the console)
- The Windows launcher now uses the same data folder as the .exe (`%APPDATA%\Leggio`)

## 1.0.0 — 2026-11-05 · Leggio

First public, open-source release (AGPL-3.0), renamed from Relvane.

- Console always behind a password; first run confirmed with a one-time code shown in the terminal; emergency code if someone locks the console with wrong attempts
- Optional lock on restart (the data key is protected by the console password)
- Session sent in a header instead of a cookie, and only accepted from the console's own page
- Requires Node.js 20.19 or newer
- English and Italian README, website, security policy, contributing guide, 74 end-to-end tests

## Relvane 5 — 2026-10-16

- Telegram bot: new-mail alerts (sender and subject only), read-only commands, daily digest
- Master password, console restricted to the same machine, token expiry, per-token "processed" log
- Prompt-injection detector v2 (hidden HTML text, invisible characters, look-alike links)
- HTML-only mail converted to text, broken encodings repaired, atomic writes

## Relvane 1 — July 2026

- First version: IMAP mailboxes exposed read-only through a local REST API with revocable tokens, prompt-injection flags and an access log
- Built for a real client: an agent that reads a hotel's mailboxes without being able to change them
