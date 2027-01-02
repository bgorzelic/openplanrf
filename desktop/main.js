// The desktop app: a window around the same two single-file apps people can download. It adds no features and sends nothing by itself.
import { app, BrowserWindow, Menu, protocol, session, shell } from 'electron';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pageFor, isOurs, isWeb, HOME } from './rules.js';

// A fixed address of its own, so saved projects stay put when the app is updated or moved.
protocol.registerSchemesAsPrivileged([{ scheme: 'openplanrf', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

// Draws 3D without a graphics card (a virtual machine, a remote desktop). Chromium calls it unsafe for pages from the web; here every page is our own.
app.commandLine.appendSwitch('enable-unsafe-swiftshader');

const WINDOW = { width: 1440, height: 900, minWidth: 360, minHeight: 480, backgroundColor: '#1C1E26', title: 'OpenplanRF', webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false } };
const open = (page) => {
  const win = new BrowserWindow(WINDOW);
  win.loadURL(HOME + page);
  return win;
};
const show = (page) => {
  const there = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().startsWith(HOME + page));
  if (there) { if (there.isMinimized()) there.restore(); there.focus(); } else open(page);
};

// A change made just before closing first has to reach the part of Chromium that stores it, and then the disk. So the app waits before it goes, has everything
// written, and waits again. Every way of closing it ends here. If it was opened again meanwhile, it stays.
let written = false;
app.on('will-quit', (e) => {
  if (written) return;
  e.preventDefault();
  setTimeout(() => session.defaultSession.flushStorageData(), 250);
  setTimeout(() => { if (BrowserWindow.getAllWindows().length) return; written = true; app.quit(); }, 600);
});

// A page that asks for its saved projects before Chromium has registered the page gets an empty store, and nothing it saves is kept (Chromium 156,
// DOMStorageContextWrapper::IsRequestValid, "we'll just fail to bind"). On a busy computer that was about one start in ten. So a page gets its first 15 bytes,
// "<!doctype html>", and the rest with its scripts once it is registered. The ten seconds are for a request that isn't for a page to show.
const waiting = new Map(), plain = (url) => url.split('#')[0];
const registered = (url) => new Promise((go) => { const all = waiting.get(plain(url)) ?? new Set(); waiting.set(plain(url), all.add(go)); setTimeout(go, 10000); });

// Pages may open our own pages and the sheets they make themselves. A web link opens in the person's browser. Nothing else opens.
app.on('web-contents-created', (_, contents) => {
  contents.on('did-frame-navigate', (_e, url) => { waiting.get(plain(url))?.forEach((go) => go()); waiting.delete(plain(url)); });
  contents.on('will-navigate', (e) => { if (!isOurs(e.url)) { e.preventDefault(); if (isWeb(e.url)) shell.openExternal(e.url); } });
  contents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(`blob:${HOME}`) || isOurs(url)) return { action: 'allow', overrideBrowserWindowOptions: WINDOW };
    if (isWeb(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
});

const menu = () => Menu.buildFromTemplate([
  ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
  { label: 'File', submenu: [
    { label: 'Planner', accelerator: 'CmdOrCtrl+1', click: () => show('planner.html') },
    { label: 'Importer for PDF, DXF and IFC drawings', accelerator: 'CmdOrCtrl+2', click: () => show('importer.html') },
    { type: 'separator' },
    { role: process.platform === 'darwin' ? 'close' : 'quit' },
  ] },
  { label: 'Edit', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
  { label: 'View', submenu: [{ role: 'reload' }, { role: 'togglefullscreen' }, { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'toggleDevTools' }] },
  { role: 'windowMenu' },
  { role: 'help', submenu: [
    { label: 'User guide', click: () => shell.openExternal('https://github.com/bgorzelic/openplanrf/tree/main/docs/guide') },
    { label: 'Check for a newer version', click: () => shell.openExternal('https://github.com/bgorzelic/openplanrf/releases/latest') },
    { label: 'Report a problem', click: () => shell.openExternal('https://github.com/bgorzelic/openplanrf/issues/new/choose') },
    { label: 'Licenses', click: () => open('LICENSES.txt') },
    { type: 'separator' },
    { label: `Version ${app.getVersion()}`, enabled: false },
  ] },
]);

// One copy at a time: two would write over each other's saved projects.
// The second copy has nothing to save, so it goes at once. Made to wait, it never goes on a Mac.
if (!app.requestSingleInstanceLock()) { written = true; app.quit(); }
else {
  app.on('second-instance', () => show('planner.html'));
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
  app.whenReady().then(() => {
    // Chromium fetches spelling dictionaries from Google as soon as it starts. Off, and with nowhere to fetch from, before anything else runs.
    session.defaultSession.setSpellCheckerDictionaryDownloadURL('openplanrf://none/');
    session.defaultSession.setSpellCheckerLanguages([]);
    session.defaultSession.setSpellCheckerEnabled(false);
    protocol.handle('openplanrf', async ({ url }) => {
      const page = pageFor(url);
      if (!page) return new Response('Not found', { status: 404 });
      const body = await readFile(join(import.meta.dirname, 'pages', page.file));
      return new Response(new ReadableStream({ async start(c) { c.enqueue(body.subarray(0, 15)); await registered(url); c.enqueue(body.subarray(15)); c.close(); } }), { headers: page.headers });
    });
    // The pages ask for no camera, microphone or location. Copying a table to the clipboard is the one thing they need.
    const allowed = new Set(['clipboard-sanitized-write', 'fullscreen']);
    session.defaultSession.setPermissionRequestHandler((_, what, done) => done(allowed.has(what)));
    session.defaultSession.setPermissionCheckHandler((_, what) => allowed.has(what));
    Menu.setApplicationMenu(menu());
    open('planner.html');
    app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) open('planner.html'); });
  });
}
