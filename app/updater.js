// Checks GitHub Releases for a newer version at start-up and offers it.
const { app, dialog } = require('electron');

let updater = null;
let busy = false;

function load() {
  if (updater) return updater;
  try { updater = require('electron-updater').autoUpdater; } catch (_) { return null; }
  updater.autoDownload = false;
  updater.autoInstallOnAppQuit = true;
  updater.allowPrerelease = true; // 0.x versions are published as pre-releases
  return updater;
}

// manual: true when started from the menu, so "no update" is reported too.
async function check(win, manual) {
  if (!app.isPackaged) {
    if (manual) dialog.showMessageBox(win, { type: 'info', message: 'Updates gibt es nur im installierten Programm.' });
    return;
  }
  const u = load();
  if (!u || busy) return;
  busy = true;
  try {
    const res = await u.checkForUpdates();
    const latest = res && res.updateInfo && res.updateInfo.version;
    if (!latest || latest === app.getVersion() || !res.isUpdateAvailable) {
      if (manual) await dialog.showMessageBox(win, { type: 'info', title: 'pub-editor', message: `Sie haben die neueste Version (${app.getVersion()}).` });
      return;
    }
    const r = await dialog.showMessageBox(win, {
      type: 'info', title: 'Update verfügbar',
      message: `Version ${latest} ist verfügbar (installiert: ${app.getVersion()}).`,
      detail: 'Jetzt herunterladen? Ihre Arbeit bleibt erhalten, das Programm startet danach neu.',
      buttons: ['Jetzt aktualisieren', 'Später'], defaultId: 0, cancelId: 1,
    });
    if (r.response !== 0) return;
    u.on('download-progress', (p) => { if (win && !win.isDestroyed()) win.setProgressBar(p.percent / 100); });
    await u.downloadUpdate();
    if (win && !win.isDestroyed()) win.setProgressBar(-1);
    const r2 = await dialog.showMessageBox(win, {
      type: 'info', title: 'Update bereit',
      message: `Version ${latest} wurde heruntergeladen.`,
      detail: 'Jetzt neu starten und installieren? Sonst wird das Update beim nächsten Schließen installiert.',
      buttons: ['Neu starten', 'Später'], defaultId: 0, cancelId: 1,
    });
    if (r2.response === 0) u.quitAndInstall(false, true);
  } catch (e) {
    if (manual) dialog.showMessageBox(win, { type: 'warning', message: 'Die Suche nach Updates ist fehlgeschlagen.', detail: String(e && e.message || e) });
  } finally {
    busy = false;
  }
}

module.exports = { check };
