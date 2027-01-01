// StintView desktop app: tray icon, setup window, and the background pieces –
// recorder (always), desktop overlay / VR panels (per setting) and optionally the team relay.
const { app, BrowserWindow, Menu, Tray, dialog, globalShortcut, ipcMain, nativeImage, shell, utilityProcess } = require('electron');
const { createWriteStream, mkdirSync, readFileSync, readdirSync } = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const {
  cleanLanguage, cleanMessages, cleanOpacity, cleanOutput, cleanPanels, cleanPitStop, cleanProfile, cleanProfileMode, cleanVrRecenter, clearConfig, PROFILE_IDS, configPath, dataDir, loadConfig, loadSettings, logDir, normalizeUrl, panelConfig, panelsFor, register, saveSettings, serverLink, serverSecurity, serverTarget,
} = require('./config.cjs');
const {
  editHotkey, editing, onOverlayChange, overlayRunning, editHotkeyInfo, setEditMode, setOverlayLanguage, setOverlayOpacity, setOverlayPanelConfig, setOverlayPanels, setOverlayProfile, startOverlay, stopOverlay, toggleEdit,
} = require('./overlay-window.cjs');
const { PRELOAD, loadRoute } = require('./renderer.cjs');
const { cameraCommand, cameraHotkeyInfo, cameraInfo, onRecorderMessage, setHazardCar, startCamera, stopCamera } = require('./camera.cjs');
const { alignToHead, recenterVr, resetPanelAnchor, setVrLanguage, setVrOpacity, setVrPanelConfig, startVr, stopVr, vrHotkeyInfo, vrStatus } = require('./vr.cjs');
const { displayKey, hotkeyGroups } = require('./hotkeys.cjs');
const { cancelLearnRecenter, learnRecenter, watchRecenter } = require('./rawinput.cjs');
const { messageHotkeyInfo, radioState, sendMessage, setDriving, setMessages, startMessages, stopMessages } = require('./messages.cjs');
const { registerVideoIpc } = require('./video.cjs');
const { checkNow, installNow, setupUpdates, updateInfo, updateLabel } = require('./updates.cjs');
const { setLanguage, t } = require('./i18n.cjs');
const { brand } = require('./brand.cjs');
const feed = require('./feed.cjs');

const BUNDLES = path.join(__dirname, '..', 'dist-bundles');
const ICON = path.join(__dirname, 'icons', brand.icons, 'tray.png');
const RESTART_MS = 5000;
// "Only while iRacing runs": keep the displays this long after the sim stops ticking
// (session change, loading, recorder restart), so they don't flicker and VR isn't restarted.
const SIM_GONE_MS = 15000;

// A separate profile (tests, second profile) also needs its own Chromium data and instance lock.
if (process.env.STINTVIEW_HOME) app.setPath('userData', path.join(dataDir, 'electron'));
// The alternative app started from the sources: its own name, Chromium data and instance lock
// (installed, its package.json already carries the name).
else if (app.getName() !== brand.name) {
  app.setName(brand.name);
  app.setPath('userData', dataDir);
}

if (!app.requestSingleInstanceLock()) {
  // Already running: the first instance opens its window (see 'second-instance').
  app.quit();
  return; // CommonJS module scope
}
app.setAppUserModelId(brand.appId);
// All rendering is simple 2D; keep the GPU for the sim (also what the VR panels were tested with).
app.disableHardwareAcceleration();

let settings = loadSettings();
setLanguage(settings.language);
let tray = null;
let setupWin = null;
let pitWall = null;

function syncPitWall() {
  if (!pitWall || pitWall.isDestroyed()) return;
  pitWall.webContents.send('language', settings.language);
  pitWall.webContents.send('panel-config', panelConfig(cur()));
}

function openPitWall() {
  if (pitWall) {
    if (pitWall.isMinimized()) pitWall.restore();
    pitWall.show();
    return;
  }
  const { screen } = require('electron');
  const { restore } = require('./pitwall-bounds.cjs');
  const win = pitWall = new BrowserWindow({
    ...restore(settings.pitWallBounds, screen.getAllDisplays(), screen.getPrimaryDisplay()),
    minWidth: 480, minHeight: 480,
    icon: ICON, backgroundColor: '#090c11', autoHideMenuBar: true,
    webPreferences: { preload: PRELOAD, contextIsolation: true, sandbox: true },
  });
  win.setMenu(null);
  win.webContents.on('did-finish-load', syncPitWall);
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || input.isAutoRepeat) return;
    if (input.key === 'F11' || (input.key === 'Escape' && win.isFullScreen())) {
      event.preventDefault();
      win.setFullScreen(!win.isFullScreen());
    }
  });
  win.on('close', () => {
    const bounds = win.getNormalBounds();
    settings.pitWallBounds = { ...bounds, display: screen.getDisplayMatching(bounds).id, fullscreen: win.isFullScreen() };
    saveSettings(settings);
  });
  win.on('closed', () => { pitWall = null; });
  loadRoute(win, '/pitwall');
}

ipcMain.handle('app:pitwall', openPitWall);
let quitting = false;

/** What the tray and the setup window show. */
const status = {
  iracing: false,
  server: 'offline', // 'offline' | 'connected' | 'standby' | 'error'
  serverText: '',
  inCar: false,
  relay: 'off', // 'off' | 'running' | 'error'
};

// ---------------------------------------------------------------------------
// Background processes (recorder, relay)
// ---------------------------------------------------------------------------

/** A utility process that is restarted when it exits unexpectedly; output goes to a log file. */
function supervise(name, file, args, env, onMessage) {
  const state = { proc: null, timer: null, stopped: false };
  mkdirSync(logDir, { recursive: true });
  const logFile = createWriteStream(path.join(logDir, `${name}.log`), { flags: 'a' });

  const start = () => {
    if (state.stopped || quitting) return;
    const proc = utilityProcess.fork(path.join(BUNDLES, file), args, {
      serviceName: `${brand.name} ${name}`,
      stdio: 'pipe',
      env: { ...process.env, ...env },
    });
    state.proc = proc;
    const stamp = () => new Date().toISOString();
    proc.stdout?.on('data', (d) => logFile.write(`${stamp()} ${d}`));
    proc.stderr?.on('data', (d) => logFile.write(`${stamp()} [err] ${d}`));
    proc.on('message', m => { if (!state.stopped) onMessage(m); });
    proc.on('exit', (code) => {
      state.proc = null;
      logFile.write(`${stamp()} exited with code ${code}\n`);
      if (!state.stopped) onMessage({ t: 'exit', code });
      if (!state.stopped && !quitting) state.timer = setTimeout(start, RESTART_MS);
    });
  };
  start();
  return {
    /** Sends a message to the running process; false if it isn't running. */
    post(msg) {
      if (!state.proc) return false;
      state.proc.postMessage(msg);
      return true;
    },
    stop() {
      state.stopped = true;
      clearTimeout(state.timer);
      state.proc?.kill();
      logFile.end();
    },
  };
}

const { cloudOrigin } = require('./config.cjs');
const recorderEnv = () => ({ STINTVIEW_CONFIG: configPath(), STINTVIEW_CLOUD_ONLY: settings.cloudTeam ? '1' : '0' });
let recorder = null;
let cloudSending = false;
let relay = null;

// ---------------------------------------------------------------------------
// .ibt archive imports: "Boxengassen-Zeiten einlesen" (pit lane losses) and
// "Rundenzeiten einlesen" (lap times for the stint planner)
// ---------------------------------------------------------------------------

let pitImport = { running: false, finished: false, done: 0, total: 0, passes: 0, tracks: 0, folder: null, error: null };
let lapImport = { running: false, finished: false, done: 0, total: 0, laps: 0, tracks: 0, folder: null, error: null };
/** Lap times on this PC (stint planner) and how many aren't on the team server yet; from the recorder. */
let lapCounts = null;

const hasIbt = (dir) => {
  try {
    return readdirSync(dir).some((n) => n.toLowerCase().endsWith('.ibt'));
  } catch {
    return false;
  }
};

/** The iRacing telemetry folder (remembered); `choose` or no .ibt files there asks. null = cancelled. */
async function telemetryFolder(choose) {
  let dir = settings.telemetryDir ?? path.join(app.getPath('documents'), 'iRacing', 'telemetry');
  if (!choose && hasIbt(dir)) return dir;
  const r = await dialog.showOpenDialog(setupWin ?? undefined, {
    title: t('import.chooseFolder'), defaultPath: dir, properties: ['openDirectory'],
  });
  if (r.canceled || !r.filePaths[0]) return null;
  dir = r.filePaths[0];
  if (!hasIbt(dir)) return { missing: dir };
  settings = { ...settings, telemetryDir: dir };
  saveSettings(settings);
  return dir;
}

/**
 * Runs `recorder.cjs <command> <dir>` as a separate process, progress as `event` messages.
 * `get`/`set` hold the state shown in the window, `done` runs after success.
 */
async function startImport({ command, event, service, get, set, done }, choose) {
  if (get().running) return;
  const dir = await telemetryFolder(choose);
  if (dir === null) return;
  if (typeof dir === 'object') {
    set({ ...get(), finished: true, folder: dir.missing, error: t('import.noIbt') });
    return refresh();
  }
  set({ ...get(), running: true, finished: false, done: 0, total: 0, tracks: 0, folder: dir, error: null });
  const proc = utilityProcess.fork(path.join(BUNDLES, 'recorder.cjs'), [command, dir], {
    serviceName: `${brand.name} ${service}`, stdio: 'pipe', env: { ...process.env, ...recorderEnv() },
  });
  proc.stdout?.on('data', (d) => console.log(`[${event}] ${String(d).trim()}`));
  proc.stderr?.on('data', (d) => console.error(`[${event}] ${String(d).trim()}`));
  proc.on('message', (m) => {
    if (m.t !== event) return;
    const { t: _t, ...progress } = m;
    set({ ...get(), ...progress, running: !m.finished });
    if (m.finished && !m.error) done();
    refresh();
  });
  proc.on('exit', (code) => {
    if (!get().running) return;
    set({ ...get(), running: false, finished: true, error: t('import.aborted', { code }) });
    refresh();
  });
  refresh();
}

const startPitImport = (choose) => startImport({
  command: 'import-pitlane', event: 'pit-import', service: 'Boxengassen-Import',
  get: () => pitImport, set: (v) => { pitImport = { ...v, passes: v.passes ?? 0 }; },
  // The live recorder keeps the learned values in memory: tell it to read the file again.
  done: () => recorder?.post({ t: 'pit-model-reload' }),
}, choose);

const startLapImport = (choose) => startImport({
  command: 'import-laps', event: 'lap-import', service: 'Rundenzeiten-Import',
  get: () => lapImport, set: (v) => { lapImport = { ...v, laps: v.laps ?? 0 }; },
  // The import uploads by itself; the live recorder updates the counts and retries what's left.
  done: () => recorder?.post({ t: 'laps-sync' }),
}, choose);

// ---------------------------------------------------------------------------
// Stint planner: a page on the team server, opened in the browser with a one-time code
// ---------------------------------------------------------------------------

/** Opens the planner page in the browser; resolves { error } (null = opened). */
async function openPlanner() {
  const config = loadConfig();
  if (!config) return { error: t('planner.noTeam') };
  let target;
  let res;
  try {
    target = await serverTarget();
    res = await serverLink().request(target, '/api/planner/login', {
      method: 'POST', headers: { authorization: `Bearer ${config.token}` }, timeoutMs: 8000,
    });
  } catch {
    return { error: t('planner.unreachable', { url: config.serverUrl }) };
  }
  if (res.status === 404) return { error: t('planner.oldServer') };
  if (!res.ok) return { error: t('planner.error', { status: res.status }) };
  const { code } = await res.json();
  // The browser doesn't know the team server's own certificate: then the page comes through the app.
  const url = new URL('/planner/', target.tls ? await plannerProxy() : target.base);
  // Brand as a query (the page reads it like the app's pages), the code only in the hash: not sent anywhere.
  if (brand.id !== 'stintview') url.search = `brand=${brand.id}`;
  url.hash = new URLSearchParams({ code, lang: settings.language }).toString();
  await shell.openExternal(url.toString());
  return { error: null };
}

let plannerProxyUrl = null;

/**
 * Stint planner page and its API on localhost, passed on to the team server with its remembered
 * certificate (since 0.26). Started once; any free port (the page logs in with a new code each time).
 */
function plannerProxy() {
  if (plannerProxyUrl) return plannerProxyUrl;
  plannerProxyUrl = new Promise((resolve, reject) => {
    const server = http.createServer(async (req, res) => {
      const route = req.url ?? '/';
      if (!/^\/(planner(\/|$)|api\/planner(\/|$))/.test(route)) return res.writeHead(404).end();
      try {
        serverLink().forward(await serverTarget(), route, req, res);
      } catch {
        res.writeHead(502, { 'content-type': 'application/json' }).end(JSON.stringify({ error: 'team server not reachable' }));
      }
    });
    server.once('error', (e) => { plannerProxyUrl = null; reject(e); });
    server.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${server.address().port}`));
  });
  return plannerProxyUrl;
}

/** Stint planner in the tray menu (and its tab in the StintView window): hidden until it works. */
const PLANNER_SHOWN = false;

async function openPlannerFromMenu() {
  const { error } = await openPlanner();
  if (error) dialog.showMessageBox({ type: 'warning', message: t('planner.title'), detail: error });
}

let runningVrPanels = '';

// ---------------------------------------------------------------------------
// Data for the display pages: team relay and this PC's own recorder (feed.cjs)
// ---------------------------------------------------------------------------

feed.init({ loadConfig, serverTarget });

/** Team joined or left: the display pages connect again with the new access (or none). */
function reloadDisplays() {
  feed.restartTeamFeed();
  for (const win of BrowserWindow.getAllWindows()) {
    if (win !== setupWin && !win.isDestroyed()) win.webContents.reload();
  }
}

function startRecorder() {
  recorder?.stop();
  feed.clearLocal();
  feed.switchFeed(settings.cloudTeam && {
    ...settings.cloudTeam,
    token: () => {
      if (settings.cloudTeam.origin !== cloudOrigin) throw Error('origin-changed');
      return cloud.token();
    },
    status(conn, sending = false) {
      cloudSending = sending;
      status.server = ['connected','standby'].includes(conn)
        ? status.inCar && !sending ? 'standby' : 'connected'
        : 'offline';
      status.serverText = '';
      refresh();
    },
  });
  // Also without a team: the displays then show this PC's own sessions.
  let needsPitSettings = true;
  // Tests without iRacing: STINTVIEW_REPLAY=<file.ibt>, STINTVIEW_REPLAY_OPTS="--speed 10 --start 60".
  const args = process.env.STINTVIEW_REPLAY
    ? ['replay', process.env.STINTVIEW_REPLAY, ...(process.env.STINTVIEW_REPLAY_OPTS ?? '').split(' ').filter(Boolean)]
    : ['run'];
  const team = settings.cloudTeam;
  const training = team && team.origin === cloudOrigin && team.teamId === process.env.STINTVIEW_TRAINING_TEAM
    ? require('./training.cjs').publisher(team, () => cloud.token(), () => settings.cloudTeam === team, fetch, path.join(dataDir, 'training-sent.json'))
    : null;
  recorder = supervise('recorder', 'recorder.cjs', args, recorderEnv(), (m) => {
    if (m.t === 'training') return training?.(m.rows);
    if (m.t === 'telemetry') return feed.publishLocal(m.msg); // many per second: no refresh
    if (m.t === 'other-session') feed.setOtherSession(m.on);
    // (Re)started process: hand it the manual pit stop values with its first message.
    if (m.t === 'exit') needsPitSettings = true;
    else if (needsPitSettings && recorder?.post({ t: 'pit-settings', pit: settings.pitStop })) needsPitSettings = false;
    if (m.t === 'iracing') {
      status.iracing = m.connected;
      setSimRunning(m.connected);
    }
    if (m.t === 'car') {
      status.inCar = m.inCar;
      if (settings.cloudTeam && status.server !== 'offline')
        status.server = m.inCar && !cloudSending ? 'standby' : 'connected';
      setDriving(m.inCar); // Radio panel and message hotkeys are off while you drive
      setAutoProfile(m.inCar);
    }
    if (m.t === 'server') {
      status.serverText = m.text;
      status.server = m.text.startsWith('standby') ? 'standby'
        : m.connected ? 'connected'
          : m.text.startsWith('server error') ? 'error' : 'offline';
    }
    if (m.t === 'exit') {
      feed.setOtherSession(false);
      // Displays fall back to the team's data (they show our own while we drive).
      if (feed.localDriving()) feed.publishLocal({ t: 'driving', driving: false, driverName: '', session: '' });
      Object.assign(status, { iracing: false, inCar: false });
      if (!settings.cloudTeam) status.server = 'offline';
      setDriving(false);
      setAutoProfile(false);
      setSimRunning(false);
    }
    if (m.t === 'camera-state' || m.t === 'camera-result') return onRecorderMessage(m);
    // Team messages via the recorder's connection: on time even when a display page's own
    // connection lags behind the telemetry (driver's PC under load, race 09.10.2026).
    if (m.t === 'team-message') return feed.onTeamMessage(m.msg);
    if (m.t === 'laps') lapCounts = { total: m.total, unsent: m.unsent };
    refresh();
  });
}

function startRelay() {
  if (relay) return;
  const env = {
    PORT: String(settings.serverPort), STINTVIEW_DATA: path.join(dataDir, 'server', 'teams.json'),
    // The stint planner page is part of the built UI.
    STINTVIEW_PLANNER_DIR: path.join(__dirname, '..', 'dist'),
  };
  relay = supervise('server', 'server.cjs', [], env, (m) => {
    status.relay = m.t === 'exit' ? 'error' : status.relay;
    refresh();
  });
  status.relay = 'running';
}

function stopRelay() {
  relay?.stop();
  relay = null;
  status.relay = 'off';
}

async function waitForRelay() {
  const url = `http://localhost:${settings.serverPort}/health`;
  for (let i = 0; i < 40; i++) {
    try {
      if ((await fetch(url)).ok) return;
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(t('relay.noStart'));
}

// ---------------------------------------------------------------------------
// Profiles: one panel set-up while this PC drives, one while watching (since 0.23)
// ---------------------------------------------------------------------------

/** Out of the car this long before switching to watching: a reset or tow in the pits doesn't flip. */
const LEAVE_CAR_MS = 5000;
/** Hotkey to switch between the profiles (holds the other one); first free wins. */
const PROFILE_HOTKEYS = ['Control+Shift+P', 'Control+Alt+P', 'Control+Shift+F10'];
let autoProfile = 'watching';
let leaveTimer = null;
/** While moving panels from the StintView window: the profile being edited there. */
let editProfile = null;
let profileHotkey = null;

/** The profile shown now: the one being moved, else the held one, else by whether we drive. */
function activeProfile() {
  if (editProfile) return editProfile;
  return settings.profileMode === 'auto' ? autoProfile : settings.profileMode;
}
const cur = () => settings.profiles[activeProfile()];

/** From the recorder: this PC's driver got in or out of the car. */
function setAutoProfile(inCar) {
  clearTimeout(leaveTimer);
  leaveTimer = null;
  if (inCar) {
    if (autoProfile !== 'driving') { autoProfile = 'driving'; applySettings(); }
  } else if (autoProfile !== 'watching') {
    leaveTimer = setTimeout(() => { leaveTimer = null; autoProfile = 'watching'; applySettings(); }, LEAVE_CAR_MS);
  }
}

/** Hotkey / tray: show the other profile and hold it (automatic again in the window or tray). */
function switchProfile() {
  updateSettings({ profileMode: activeProfile() === 'driving' ? 'watching' : 'driving' });
}

function registerProfileHotkey() {
  profileHotkey = PROFILE_HOTKEYS.find((h) => globalShortcut.register(h, switchProfile)) ?? null;
  if (!profileHotkey) console.warn('[profile] no hotkey available, all taken:', PROFILE_HOTKEYS.join(', '));
}

/** Changes to one profile ({ output?, panels?, opacity? }), cleaned; panels merge per panel. */
function patchProfiles(patch) {
  const profiles = { ...settings.profiles };
  for (const id of PROFILE_IDS) {
    const p = patch?.[id];
    if (!p || typeof p !== 'object') continue;
    const old = profiles[id];
    profiles[id] = cleanProfile({
      output: p.output ?? old.output,
      panels: p.panels ? { ...old.panels, ...p.panels } : old.panels,
      opacity: p.opacity ?? old.opacity,
    }, old);
  }
  return profiles;
}

// ---------------------------------------------------------------------------
// Settings -> running pieces
// ---------------------------------------------------------------------------

function applySettings() {
  if (settings.server) startRelay(); else stopRelay();
  setLanguage(settings.language);
  syncPitWall();
  setOverlayLanguage(settings.language);
  setVrLanguage(settings.language);
  const profile = cur();
  setOverlayProfile(activeProfile());
  setOverlayPanels(panelsFor(profile));
  setOverlayPanelConfig(panelConfig(profile));
  setOverlayOpacity(profile.opacity / 100);
  setVrPanelConfig(panelConfig(profile));
  setVrOpacity(profile.opacity / 100);
  recorder?.post({ t: 'pit-settings', pit: settings.pitStop });
  setMessages(cleanMessages(settings.messages, settings.language));
  applyOutputs();
  if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: settings.autostart, args: ['--hidden'] });
  refresh();
}

// iRacing simulator running (the recorder sees live ticks); goes false only after SIM_GONE_MS.
let simRunning = false;
let simGoneTimer = null;

function setSimRunning(running) {
  if (running) {
    clearTimeout(simGoneTimer);
    simGoneTimer = null;
    if (!simRunning) {
      simRunning = true;
      applyOutputs();
    }
  } else if (simRunning && !simGoneTimer) {
    simGoneTimer = setTimeout(() => {
      simGoneTimer = null;
      simRunning = false;
      resetPanelAnchor(); // iRacing's own recenter is gone as well
      applyOutputs();
      refresh();
    }, SIM_GONE_MS);
  }
}

/** Displays wanted, but held back until iRacing runs ("only while iRacing runs"). */
const waitingForSim = () => settings.overlay && settings.onlyWithIracing && !simRunning;

/** The iRacing recenter key/button moves the VR panels along – read only while the VR panels run. */
function applyRecenter() {
  const on = settings.overlay && cur().output === 'vr' && settings.vrRecenter && (!settings.onlyWithIracing || simRunning);
  watchRecenter(on ? settings.vrRecenter : null, alignToHead);
}

/** Starts/stops the monitor overlay or the VR panels according to the settings and iRacing. */
function applyOutputs() {
  // Also without a team: the displays then show this PC's own sessions.
  const on = settings.overlay && (!settings.onlyWithIracing || simRunning);
  // One output at a time: the monitor overlay or the VR panels (each profile has its own).
  const output = cur().output;
  if (on && output === 'monitor') startOverlay(); else stopOverlay();
  // VR panels are separate windows with a layout per profile: restart the VR host when the
  // selection or the profile changes.
  const vrPanels = panelsFor(cur());
  const vrKey = `${activeProfile()}:${vrPanels.join()}`;
  if (on && output === 'vr') {
    if (vrStatus() !== 'off' && vrKey !== runningVrPanels) stopVr();
    runningVrPanels = vrKey;
    startVr(refresh, vrPanels, activeProfile()).catch((e) => console.error('[vr]', e));
  } else {
    stopVr();
  }
  applyRecenter();
}

function updateSettings(patch) {
  settings = { ...settings, ...patch };
  saveSettings(settings);
  applySettings();
}

// ---------------------------------------------------------------------------
// Tray and setup window
// ---------------------------------------------------------------------------

function statusLine() {
  const config = settings.cloudTeam ?? loadConfig();
  if (!config) return !status.iracing ? t('status.noTeamNoIracing') : status.inCar ? t('status.noTeamDriving') : t('status.noTeam');
  // The recorder's text for another certificate than the remembered one (connection.ts, CERT_CHANGED).
  if (status.server === 'error' && status.serverText.includes('certificate has changed')) return t('status.certChanged');
  if (status.server === 'error') return t('status.server', { text: status.serverText.replace(/^server error: /, '') });
  if (status.server === 'offline') return t('status.offline');
  const team = config.teamName;
  if (feed.otherSession()) return t('status.otherSession', { team });
  if (!status.iracing) return t('status.noIracing', { team });
  if (status.inCar) return status.server === 'standby' ? t('status.standby', { team }) : t('status.driving', { team });
  return t('status.ready', { team });
}

function refresh() {
  if (tray) {
    // Started from the sources: say so, so it can't be mixed up with the installed app.
    tray.setToolTip(`${brand.name}${app.isPackaged ? '' : ` (${t('app.testInstance')})`} – ${statusLine()}`);
    tray.setContextMenu(buildMenu());
  }
  if (setupWin && !setupWin.isDestroyed()) setupWin.webContents.send('app-state', appState());
}

function buildMenu() {
  const vr = vrStatus();
  return Menu.buildFromTemplate([
    { label: statusLine(), enabled: false },
    updateMenuItem(),
    { type: 'separator' },
    { label: t('menu.show'), type: 'checkbox', checked: settings.overlay, click: (i) => updateSettings({ overlay: i.checked }) },
    {
      label: `${t('menu.onlyWithIracing')}${waitingForSim() ? t('menu.waitingForIracing') : ''}`,
      type: 'checkbox', checked: settings.onlyWithIracing, enabled: settings.overlay, click: (i) => updateSettings({ onlyWithIracing: i.checked }),
    },
    {
      label: t('menu.profile', { name: t(`profile.${activeProfile()}`) }),
      submenu: [
        { label: t('menu.profileAuto', { name: t(`profile.${autoProfile}`) }), type: 'radio', checked: settings.profileMode === 'auto', click: () => updateSettings({ profileMode: 'auto' }) },
        ...PROFILE_IDS.map((id) => ({
          label: t('menu.profileHold', { name: t(`profile.${id}`) }), type: 'radio', checked: settings.profileMode === id, click: () => updateSettings({ profileMode: id }),
        })),
        { type: 'separator' },
        { label: `${t('menu.profileSwitch')}${profileHotkey ? ` (${displayKey(profileHotkey)})` : ''}`, click: switchProfile },
      ],
    },
    // Output of the profile shown now.
    { label: t('menu.monitor'), type: 'radio', checked: cur().output === 'monitor', click: () => updateSettings({ profiles: patchProfiles({ [activeProfile()]: { output: 'monitor' } }) }) },
    {
      label: `${t('menu.vr')}${cur().output === 'vr' && vr === 'waiting' ? t('menu.vrWaiting') : ''}`,
      type: 'radio', checked: cur().output === 'vr', click: () => updateSettings({ profiles: patchProfiles({ [activeProfile()]: { output: 'vr' } }) }),
    },
    {
      label: `${t('menu.move')}${editHotkey() ? ` (${editHotkey()})` : ''}`,
      type: 'checkbox', checked: editing(), enabled: overlayRunning(), click: toggleEdit,
    },
    { label: t('menu.recenter'), enabled: vr === 'connected', click: recenterVr },
    { type: 'separator' },
    { label: t('menu.settings'), click: () => openSetup() },
    // Stint planner hidden until it works (11.10.2026), like its tab in the StintView window.
    { label: t('menu.pitwall'), click: openPitWall },
    ...(PLANNER_SHOWN ? [{ label: t('menu.planner'), enabled: Boolean(loadConfig()), click: openPlannerFromMenu }] : []),
    { label: t('menu.hotkeys'), click: () => openSetup('/setup/keys') },
    { label: t('menu.autostart'), type: 'checkbox', checked: settings.autostart, enabled: app.isPackaged, click: (i) => updateSettings({ autostart: i.checked }) },
    { label: t('menu.server', { port: settings.serverPort }), type: 'checkbox', checked: settings.server, click: (i) => updateSettings({ server: i.checked }) },
    { label: t('menu.logs'), click: () => shell.openPath(logDir) },
    { type: 'separator' },
    { label: t('menu.quit'), click: () => app.quit() },
  ]);
}

function updateMenuItem() {
  const u = updateInfo();
  if (u.phase === 'ready') return { label: updateLabel(), click: installNow };
  return { label: updateLabel(), enabled: u.phase !== 'unavailable' && u.phase !== 'checking' && u.phase !== 'downloading', click: checkNow };
}

/** `route` '/setup/keys' opens the window scrolled to the hotkey overview. */
function openSetup(route = '/setup') {
  // Event handlers pass their event object: only a route string counts.
  if (typeof route !== 'string') route = '/setup';
  if (setupWin && !setupWin.isDestroyed()) {
    if (route !== '/setup') loadRoute(setupWin, route);
    setupWin.show();
    setupWin.focus();
    return;
  }
  setupWin = new BrowserWindow({
    width: 560,
    height: 720,
    minWidth: 460,
    minHeight: 560,
    title: brand.name,
    icon: ICON,
    backgroundColor: '#0a0a0a',
    autoHideMenuBar: true,
    webPreferences: { preload: PRELOAD, contextIsolation: true, sandbox: true },
  });
  setupWin.on('closed', () => { setupWin = null; });
  loadRoute(setupWin, route);
}

function hostFingerprint() {
  try {
    return serverLink().fingerprint(readFileSync(path.join(dataDir, 'server', 'tls-cert.pem'), 'utf8'));
  } catch {
    return null; // not started yet
  }
}

function appState() {
  const config = loadConfig();
  return {
    version: app.getVersion(),
    // Started from the sources (npx electron .): the version is the placeholder from package.json.
    testInstance: !app.isPackaged,
    configured: Boolean(config || settings.cloudTeam),
    cloudTeam: settings.cloudTeam ?? null,
    team: config ? { teamName: config.teamName, memberName: config.memberName, serverUrl: config.serverUrl, inviteCode: config.inviteCode, ...serverSecurity(config) } : null,
    // Team server on this PC: its certificate, so members can compare what their app remembered.
    hostFingerprint: settings.server ? hostFingerprint() : null,
    settings,
    status: { ...status, otherSession: feed.otherSession(), profile: activeProfile(), autoProfile, profileHotkey: displayKey(profileHotkey), line: statusLine(), waitingForIracing: waitingForSim(), vr: vrStatus(), overlay: overlayRunning(), editing: editing(), editHotkey: editHotkey() },
    autostartAvailable: app.isPackaged,
    cameraHotkeys: cameraInfo().hotkeys,
    pitImport,
    lapImport,
    lapCounts,
    radio: radioState(),
    hotkeys: (() => {
      const cam = cameraHotkeyInfo();
      return hotkeyGroups(editHotkeyInfo(), cam.keys, cam.candidates, vrHotkeyInfo(), { overlay: overlayRunning() },
        { items: messageHotkeyInfo(), driving: radioState().driving }, { key: profileHotkey, candidates: PROFILE_HOTKEYS });
    })(),
    update: { ...updateInfo(), label: updateLabel() },
  };
}

// ---------------------------------------------------------------------------
// IPC
// ---------------------------------------------------------------------------

ipcMain.handle('get-config', () => {
  const c = settings.cloudTeam ? null : loadConfig();
  return c ? { serverUrl: c.serverUrl, token: c.token, teamName: c.teamName, memberName: c.memberName } : null;
});

ipcMain.handle('app:state', () => appState());
const cloud = require('./cloud-auth.cjs').cloudAuth({
  safeStorage: require('electron').safeStorage, file: path.join(dataDir, 'cloud-device.bin'),
  origin: cloudOrigin, open: url => shell.openExternal(url),
});
ipcMain.handle('cloud:endurance', async (event, cmd) => {
  const frame = event.senderFrame;
  if (!frame || event.sender !== pitWall?.webContents || frame !== event.sender.mainFrame) throw Error('forbidden');
  const target = new URL(frame.url);
  const expected = process.env.VITE_DEV_URL ? new URL(process.env.VITE_DEV_URL)
    : require('node:url').pathToFileURL(path.join(__dirname, '..', 'dist', 'index.html'));
  if (target.origin !== expected.origin || target.pathname !== expected.pathname || target.hash !== '#/pitwall')
    throw Error('forbidden');
  const team = settings.cloudTeam;
  if (!team) return null;
  if (team.origin !== cloudOrigin || cmd && cmd.key?.teamId !== team.teamId) throw Error('team');
  const response = await require('./endurance.cjs').endurance(team, cloud.token(), cmd, fetch);
  if (settings.cloudTeam !== team) throw Error('team');
  return response;
});
function selectTeam(team) {
  const next = { ...settings, cloudTeam: team };
  saveSettings(next);
  settings = next;
  Object.assign(status, { iracing: false, inCar: false, server: 'offline', serverText: '' });
  setDriving(false);
  startRecorder();
  reloadDisplays();
  refresh();
}
let changingTeam = false;
// A driver in several teams takes part in a start for one of them. Live data goes to that start's team,
// so the app follows it: the server refuses any other team while the start runs.
async function followStart() {
  const team = settings.cloudTeam;
  if (!team || team.origin !== cloudOrigin || changingTeam) return;
  try {
    const start = await cloud.live();
    if (start?.teamId && start.teamId !== team.teamId && settings.cloudTeam === team && !changingTeam)
      selectTeam({ teamId: start.teamId, teamName: start.teamName, origin: cloudOrigin });
  } catch { /* Offline or not paired: keep the chosen team. */ }
}
setTimeout(followStart, 5000).unref?.();
setInterval(followStart, 60000).unref?.();
for (const method of ['beginPair', 'finishPair', 'unlink', 'readRendererState', 'teams', 'select']) {
  ipcMain.handle('cloud:' + method, async (event, code) => {
    const frame = event.senderFrame;
    if (!frame || event.sender !== setupWin?.webContents || frame !== event.sender.mainFrame)
      throw Error('forbidden');
    const target = new URL(frame.url);
    const expected = process.env.VITE_DEV_URL ? new URL(process.env.VITE_DEV_URL)
      : require('node:url').pathToFileURL(path.join(__dirname, '..', 'dist', 'index.html'));
    if (target.origin !== expected.origin || target.pathname !== expected.pathname ||
        !/^#\/setup(?:\/|$)/.test(target.hash)) throw Error('forbidden');
    if (changingTeam) throw Error('busy');
    changingTeam = method === 'select' || method === 'unlink';
    try {
      if (method === 'select') {
        if (code === null) return selectTeam(null);
        const team = (await cloud.teams()).find(t => t.teamId === code);
        if (!team) throw Error('forbidden');
        return selectTeam({ teamId: code, teamName: team.teamName, origin: cloudOrigin });
      }
      if (method === 'unlink' && settings.cloudTeam) throw Error('select-local-first');
      return await cloud[method](code);
    }
    catch { throw Error('cloud-auth-failed'); }
    finally { if (method === 'select' || method === 'unlink') changingTeam = false; }
  });
}

ipcMain.handle('app:join', async (_e, { serverUrl, inviteCode, memberName }) => {
  await register(serverUrl, 'join', { inviteCode: String(inviteCode ?? '').trim(), memberName: String(memberName ?? '').trim() });
  startRecorder();
  applySettings();
  reloadDisplays();
  return appState();
});

ipcMain.handle('app:create', async (_e, { serverUrl, teamName, memberName, hostHere }) => {
  if (hostHere) {
    updateSettings({ server: true });
    await waitForRelay();
  }
  const url = hostHere ? `http://localhost:${settings.serverPort}` : normalizeUrl(serverUrl);
  await register(url, 'create', { teamName: String(teamName ?? '').trim(), memberName: String(memberName ?? '').trim() });
  startRecorder();
  applySettings();
  reloadDisplays();
  return appState();
});

ipcMain.handle('app:settings', (_e, patch) => {
  const allowed = ['language', 'overlay', 'onlyWithIracing', 'autostart', 'server', 'profiles', 'profileMode', 'pitStop', 'messages', 'vrRecenter'];
  const clean = Object.fromEntries(Object.entries(patch ?? {}).filter(([k]) => allowed.includes(k)));
  // { profiles: { driving: { output?, panels?, opacity? } } } – only what changed, per profile.
  if (clean.profiles) clean.profiles = patchProfiles(clean.profiles);
  if ('profileMode' in clean) clean.profileMode = cleanProfileMode(clean.profileMode);
  if ('language' in clean) clean.language = cleanLanguage(clean.language);
  if ('overlay' in clean) clean.overlay = Boolean(clean.overlay);
  if ('onlyWithIracing' in clean) clean.onlyWithIracing = Boolean(clean.onlyWithIracing);
  if (clean.pitStop) clean.pitStop = cleanPitStop({ ...settings.pitStop, ...clean.pitStop });
  // null ("restore defaults") stays null, so the defaults follow the UI language again.
  if ('vrRecenter' in clean) clean.vrRecenter = cleanVrRecenter(clean.vrRecenter);
  if ('messages' in clean) clean.messages = Array.isArray(clean.messages) ? cleanMessages(clean.messages) : null;
  updateSettings(clean);
  return appState();
});

/** Panel size from the corner handle on the monitor overlay: same setting as the slider. */
ipcMain.handle('app:panel-size', (_e, id, size) => {
  const panels = cur().panels;
  if (!panels[id] || !Number.isFinite(size)) return;
  const clamped = Math.min(200, Math.max(50, Math.round(size / 5) * 5));
  updateSettings({ profiles: patchProfiles({ [activeProfile()]: { panels: { [id]: { ...panels[id], size: clamped } } } }) });
  refresh();
});

/** VR recenter coupled to iRacing: the next key/button pressed anywhere (null = cancelled/timeout). */
ipcMain.handle('app:recenter-learn', async () => {
  const b = cleanVrRecenter(await learnRecenter());
  if (b) updateSettings({ vrRecenter: b }); else applyRecenter();
  refresh();
  return appState();
});
ipcMain.handle('app:recenter-cancel', () => cancelLearnRecenter());

/**
 * Edit mode of the desktop overlay (drag widgets); on = undefined toggles. `profile`: from the
 * StintView window – show that profile while moving (it is the one being edited there).
 */
ipcMain.handle('app:edit', (_e, on, profile) => {
  if (on && PROFILE_IDS.includes(profile) && profile !== activeProfile()) {
    editProfile = profile;
    applySettings(); // may start the monitor overlay
  }
  if (on === undefined) toggleEdit(); else setEditMode(on);
  return appState();
});

// Spectator camera: jumps from the panels (same as the hotkeys); the team car comes from feed.cjs.
ipcMain.on('app:hazard', (_e, carIdx) => setHazardCar(Number.isInteger(carIdx) ? carIdx : null));
ipcMain.handle('app:camera', (_e, action, target) =>
  cameraCommand(action === 'back' ? 'back' : 'incident', Number.isInteger(target) ? target : undefined));
ipcMain.handle('app:camera-info', () => cameraInfo());

// Team messages: a message id from the list, or { text, color } (StintView window, Radio panel).
ipcMain.handle('app:send-message', (_e, what) => sendMessage(
  typeof what === 'string' ? what : { text: String(what?.text ?? ''), color: String(what?.color ?? 'white') }));
ipcMain.handle('app:radio', () => radioState());
// Video panel: windows to choose from, and the chosen one's capture source now.
registerVideoIpc();

ipcMain.handle('app:leave', async () => {
  const { response } = await dialog.showMessageBox(setupWin ?? undefined, {
    type: 'question',
    buttons: [t('leave.cancel'), t('leave.confirm')],
    defaultId: 0,
    cancelId: 0,
    message: t('leave.question'),
    detail: t('leave.detail'),
  });
  if (response !== 1) return appState();
  clearConfig();
  startRecorder(); // without a team now
  Object.assign(status, { iracing: false, inCar: false, server: 'offline', serverText: '' });
  applySettings();
  reloadDisplays();
  return appState();
});

// Updates: button in tray and window instead of "restart twice".
ipcMain.handle('app:update-check', () => { checkNow(); return appState(); });
ipcMain.handle('app:update-install', () => installNow());
ipcMain.handle('app:pit-import', async (_e, choose) => {
  await startPitImport(Boolean(choose));
  return appState();
});
ipcMain.handle('app:lap-import', async (_e, choose) => {
  await startLapImport(Boolean(choose));
  return appState();
});
ipcMain.handle('app:planner-open', () => openPlanner());

let announced = '';
function onUpdateChange(u) {
  // Tell the user once per version, even if the window is closed.
  if (u.phase === 'ready' && announced !== u.version && tray) {
    announced = u.version;
    tray.displayBalloon({
      title: t('update.balloonTitle', { version: u.version }),
      content: t('update.balloonText', { version: u.version }),
      iconType: 'info',
    });
  }
  refresh();
}

// ---------------------------------------------------------------------------

app.on('second-instance', () => openSetup());

app.whenReady().then(() => {
  onOverlayChange(() => {
    // Moving done (button, hotkey or window): back to the profile that applies.
    if (!editing() && editProfile) {
      editProfile = null;
      applySettings();
    }
    refresh();
  });
  registerProfileHotkey();
  tray = new Tray(nativeImage.createFromPath(ICON));
  tray.on('click', () => openSetup());
  startRecorder();
  startCamera((msg) => recorder?.post(msg) ?? false);
  startMessages(msg => settings.cloudTeam ? feed.sendCloud(msg) : recorder?.post(msg) ?? false);
  applySettings();
  setupUpdates(onUpdateChange);
  // First run (or started manually): show the window. Autostart passes --hidden.
  if ((!settings.cloudTeam && !loadConfig()) || !process.argv.includes('--hidden')) openSetup();
});

// A tray app keeps running without windows.
app.on('window-all-closed', () => {});

app.on('before-quit', () => {
  quitting = true;
  recorder?.stop();
  feed.switchFeed(null);
  stopCamera();
  stopMessages();
  stopRelay();
  stopVr();
  stopOverlay();
  watchRecenter(null);
  if (profileHotkey) globalShortcut.unregister(profileHotkey);
});
