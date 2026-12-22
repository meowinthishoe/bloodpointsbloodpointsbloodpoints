'use strict';
// The window onto the official stats site. It reads the match-history response
// the site itself requests; it never sees or stores your password.
const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow, session } = require('electron');

const HOME = (!app.isPackaged && process.env.BPT_SITE_URL) || 'https://stats.deadbydaylight.com/';
const HOST = new URL(HOME).host;
const HISTORY = /\/player-stats\/match-history\/games\/dbd\/providers\/bhvr/;
const PARTITION = 'persist:dbd-stats';

const userscript = fs.readFileSync(path.join(__dirname, 'vendor', 'dbd-detailed-match-history.user.js'), 'utf8');
// Runs before the page's own scripts. The userscript needs <html> to exist.
const injected = `if (location.host === ${JSON.stringify(HOST)}) {
  const run = () => {\n${userscript}\n};
  if (document.documentElement) run();
  else new MutationObserver((_, o) => {
    if (document.documentElement) { o.disconnect(); run(); }
  }).observe(document, { childList: true });
}`;

const webPreferences = { partition: PARTITION, sandbox: true, contextIsolation: true, nodeIntegration: false };

async function createWindow(url, { show, onHistory }) {
  session.fromPartition(PARTITION).setPermissionRequestHandler((_wc, _permission, done) => done(false));
  const win = new BrowserWindow({
    width: 1280, height: 860, show, autoHideMenuBar: true, backgroundColor: '#191919',
    title: 'Dead by Daylight stats', webPreferences,
  });
  const wc = win.webContents;
  if (!show) wc.setAudioMuted(true);

  // Sign-in providers may open a popup.
  wc.setWindowOpenHandler(({ url: target }) => (/^https:/.test(target)
    ? { action: 'allow', overrideBrowserWindowOptions: { width: 700, height: 800, autoHideMenuBar: true, webPreferences } }
    : { action: 'deny' }));

  const pending = new Set();
  wc.debugger.attach('1.3');
  wc.debugger.on('message', async (_e, method, p) => {
    if (method === 'Network.responseReceived' && p.type !== 'Preflight' && p.response.status === 200 && HISTORY.test(p.response.url)) {
      pending.add(p.requestId);
    } else if (method === 'Network.loadingFinished' && pending.delete(p.requestId)) {
      try {
        const res = await wc.debugger.sendCommand('Network.getResponseBody', { requestId: p.requestId });
        const body = res.base64Encoded ? Buffer.from(res.body, 'base64').toString('utf8') : res.body;
        const page = new URL(wc.getURL());
        onHistory(JSON.parse(body), page.host === HOST ? page.href : null);
      } catch (e) {
        onHistory(null, null, e);
      }
    }
  });
  // Not awaited one by one: a brand new page answers these once it starts loading.
  const ready = ['Network.enable', 'Page.enable'].map((c) => wc.debugger.sendCommand(c));
  ready.push(wc.debugger.sendCommand('Page.addScriptToEvaluateOnNewDocument', { source: injected }));
  await Promise.race([Promise.all(ready), new Promise((r) => { setTimeout(r, 2000); })]);
  if (!win.isDestroyed()) wc.loadURL(url).catch(() => {}); // Load errors show in the window, or as a timeout.
  return win;
}

module.exports = { HOME, HOST, createWindow };
