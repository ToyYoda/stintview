// StintView desktop app: tray icon, setup window, and the background pieces –
// recorder (always), desktop overlay / VR panels (per setting) and the connection to the planner.
const { app, BrowserWindow, Menu, Tray, dialog, globalShortcut, ipcMain, nativeImage, safeStorage, shell, utilityProcess } = require('electron');
const { createWriteStream, mkdirSync, readdirSync } = require('node:fs');
const path = require('node:path');
const {
  cleanLanguage, cleanMessages, cleanOpacity, cleanOutput, cleanPanels, cleanPitStop, cleanProfile, cleanProfileMode, cleanVrRecenter, PROFILE_IDS, configPath, dataDir, hadOwnServerTeam, loadSettings, logDir, panelConfig, panelsFor, saveSettings,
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
const { cloudAuth } = require('./cloud-auth.cjs');
const { plannerLink } = require('./planner.cjs');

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
  inCar: false,
};

// ---------------------------------------------------------------------------
// Background process (recorder)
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

const recorderEnv = () => ({ STINTVIEW_CONFIG: configPath() });
let recorder = null;

// ---------------------------------------------------------------------------
// .ibt archive imports: "Boxengassen-Zeiten einlesen" (pit lane losses) and
// "Rundenzeiten einlesen" (lap times for the stint planner)
// ---------------------------------------------------------------------------

let pitImport = { running: false, finished: false, done: 0, total: 0, passes: 0, tracks: 0, folder: null, error: null };
let lapImport = { running: false, finished: false, done: 0, total: 0, laps: 0, tracks: 0, folder: null, error: null };
/** Lap times kept on this PC (stint planner), from the recorder. */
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
  // The live recorder reads the laps again and reports the new averages.
  done: () => recorder?.post({ t: 'laps-sync' }),
}, choose);

// ---------------------------------------------------------------------------
// Planner (planner.cjs): the one place that knows teams and members. The app is in one of its
// user's teams at a time and follows the start its user is entered for.
// ---------------------------------------------------------------------------

/** Team of this app: new live connection; everything else (recorder, displays) keeps running. */
function setTeam(team) {
  settings = { ...settings, cloudTeam: team };
  saveSettings(settings);
  connectTeam();
  // The pit wall holds the old team's race.
  if (pitWall && !pitWall.isDestroyed()) pitWall.webContents.reload();
  refresh();
}

let started = false;
let linked = 'off'; // 'off' | 'connecting' | 'connected' | 'error'
let sending = false;
let training = null;
/** Latest averages of this PC's laps, from the recorder. */
let trainingRows = [];

function connectTeam() {
  if (!started) return;
  const team = settings.cloudTeam;
  linked = 'off';
  sending = false;
  training = team && require('./training.cjs').publisher(team, planner.token,
    () => settings.cloudTeam === team && settings.shareLaps, fetch, path.join(dataDir, 'training-sent.json'));
  feed.switchFeed(team && {
    ...team,
    token: planner.token,
    status(conn, on) {
      linked = conn;
      sending = on;
      refresh();
    },
  });
  shareLaps();
}

/** Averages per track and car to the planner – only with the switch in the Team tab on. */
function shareLaps() {
  if (settings.shareLaps) void training?.(trainingRows);
}

/** For the window and tray: 'standby' = in the car, but another driver of the team is sending. */
function linkStatus() {
  if (linked === 'connected') return status.inCar && !sending ? 'standby' : 'connected';
  return linked === 'error' ? 'error' : 'offline';
}

const planner = plannerLink({
  auth: (origin) => cloudAuth({
    safeStorage, file: path.join(dataDir, 'cloud-device.bin'), origin, open: (url) => shell.openExternal(url),
  }),
  origin: settings.cloudOrigin,
  saveOrigin(cloudOrigin) {
    settings = { ...settings, cloudOrigin };
    saveSettings(settings);
  },
  getTeam: () => settings.cloudTeam,
  setTeam,
  linkFailed: feed.refused,
  reconnect: feed.reconnect,
  changed: () => refresh(),
});

/** The planner is a website: teams, races, stint plans. */
function openPlanner() {
  const origin = planner.origin();
  if (origin) return shell.openExternal(origin);
}

let runningVrPanels = '';

function startRecorder() {
  recorder?.stop();
  feed.clearLocal();
  // Also without a team: the displays then show this PC's own sessions.
  let needsPitSettings = true;
  // Tests without iRacing: STINTVIEW_REPLAY=<file.ibt>, STINTVIEW_REPLAY_OPTS="--speed 10 --start 60".
  const args = process.env.STINTVIEW_REPLAY
    ? ['replay', process.env.STINTVIEW_REPLAY, ...(process.env.STINTVIEW_REPLAY_OPTS ?? '').split(' ').filter(Boolean)]
    : ['run'];
  // Demo data instead of iRacing (see CLAUDE.md): STINTVIEW_DEMO="demo-standings --best" or "fake-hazard".
  const [demo, ...demoArgs] = (!app.isPackaged && process.env.STINTVIEW_DEMO?.split(' ').filter(Boolean)) || [];
  recorder = supervise('recorder', demo ? `${demo}.cjs` : 'recorder.cjs', demo ? demoArgs : args, recorderEnv(), (m) => {
    if (m.t === 'training') {
      trainingRows = m.rows;
      return shareLaps();
    }
    if (m.t === 'telemetry') return feed.publishLocal(m.msg); // many per second: no refresh
    // (Re)started process: hand it the manual pit stop values with its first message.
    if (m.t === 'exit') needsPitSettings = true;
    else if (needsPitSettings && recorder?.post({ t: 'pit-settings', pit: settings.pitStop })) needsPitSettings = false;
    if (m.t === 'iracing') {
      status.iracing = m.connected;
      if (!m.connected) feed.setOtherSession(false);
      setSimRunning(m.connected);
    }
    if (m.t === 'car') {
      status.inCar = m.inCar;
      setDriving(m.inCar); // Radio panel and message hotkeys are off while you drive
      setAutoProfile(m.inCar);
    }
    if (m.t === 'exit') {
      feed.setOtherSession(false);
      // Displays fall back to the team's data (they show our own while we drive).
      if (feed.localDriving()) feed.publishLocal({ t: 'driving', driving: false, driverName: '', session: '' });
      Object.assign(status, { iracing: false, inCar: false });
      setDriving(false);
      setAutoProfile(false);
      setSimRunning(false);
    }
    if (m.t === 'camera-state' || m.t === 'camera-result') return onRecorderMessage(m);
    if (m.t === 'laps') lapCounts = { total: m.total };
    refresh();
  });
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
  const server = linkStatus();
  if (!settings.cloudTeam) return !status.iracing ? t('status.noTeamNoIracing') : status.inCar ? t('status.noTeamDriving') : t('status.noTeam');
  if (server === 'error') return t('status.refused');
  if (server === 'offline') return t('status.offline');
  const team = settings.cloudTeam.teamName;
  if (feed.otherSession()) return t('status.otherSession', { team });
  if (!status.iracing) return t('status.noIracing', { team });
  if (status.inCar) return server === 'standby' ? t('status.standby', { team }) : t('status.driving', { team });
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
    { label: t('menu.pitwall'), click: openPitWall },
    { label: t('menu.planner'), enabled: Boolean(planner.origin()), click: openPlanner },
    { label: t('menu.hotkeys'), click: () => openSetup('/setup/keys') },
    { label: t('menu.autostart'), type: 'checkbox', checked: settings.autostart, enabled: app.isPackaged, click: (i) => updateSettings({ autostart: i.checked }) },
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

function appState() {
  return {
    version: app.getVersion(),
    // Started from the sources (npx electron .): the version is the placeholder from package.json.
    testInstance: !app.isPackaged,
    configured: Boolean(settings.cloudTeam),
    cloudTeam: settings.cloudTeam,
    planner: planner.state(),
    /** Was in a team on the app's own server (up to 0.27) and isn't connected to the planner yet. */
    hadOwnServerTeam: !settings.cloudTeam && hadOwnServerTeam(),
    settings,
    status: { ...status, server: linkStatus(), otherSession: feed.otherSession(), profile: activeProfile(), autoProfile, profileHotkey: displayKey(profileHotkey), line: statusLine(), waitingForIracing: waitingForSim(), vr: vrStatus(), overlay: overlayRunning(), editing: editing(), editHotkey: editHotkey() },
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

ipcMain.handle('app:state', () => appState());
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
  if (cmd && cmd.key?.teamId !== team.teamId) throw Error('team');
  const response = await require('./endurance.cjs').endurance(team, planner.token(), cmd, fetch);
  if (settings.cloudTeam !== team) throw Error('team');
  return response;
});
/** Only the StintView window itself may change the planner connection. */
function fromSetup(event) {
  const frame = event.senderFrame;
  if (!frame || event.sender !== setupWin?.webContents || frame !== event.sender.mainFrame) return false;
  const target = new URL(frame.url);
  const expected = process.env.VITE_DEV_URL ? new URL(process.env.VITE_DEV_URL)
    : require('node:url').pathToFileURL(path.join(__dirname, '..', 'dist', 'index.html'));
  return target.origin === expected.origin && target.pathname === expected.pathname && /^#\/setup(?:\/|$)/.test(target.hash);
}
for (const [name, run] of Object.entries({
  // Waits for the approval in the browser: don't hold the window's call that long.
  connect: (address) => { void planner.connect(String(address ?? '')); },
  cancel: () => planner.cancel(),
  disconnect: () => planner.disconnect(),
  sync: () => planner.sync(true),
  select: (teamId) => planner.select(teamId),
  open: () => openPlanner(),
})) {
  ipcMain.handle(`planner:${name}`, async (event, arg) => {
    if (!fromSetup(event)) throw Error('forbidden');
    await run(arg);
  });
}

ipcMain.handle('app:settings', (_e, patch) => {
  const allowed = ['language', 'overlay', 'onlyWithIracing', 'autostart', 'shareLaps', 'profiles', 'profileMode', 'pitStop', 'messages', 'vrRecenter'];
  const clean = Object.fromEntries(Object.entries(patch ?? {}).filter(([k]) => allowed.includes(k)));
  // { profiles: { driving: { output?, panels?, opacity? } } } – only what changed, per profile.
  if (clean.profiles) clean.profiles = patchProfiles(clean.profiles);
  if ('profileMode' in clean) clean.profileMode = cleanProfileMode(clean.profileMode);
  if ('language' in clean) clean.language = cleanLanguage(clean.language);
  if ('shareLaps' in clean) clean.shareLaps = Boolean(clean.shareLaps);
  if ('overlay' in clean) clean.overlay = Boolean(clean.overlay);
  if ('onlyWithIracing' in clean) clean.onlyWithIracing = Boolean(clean.onlyWithIracing);
  if (clean.pitStop) clean.pitStop = cleanPitStop({ ...settings.pitStop, ...clean.pitStop });
  // null ("restore defaults") stays null, so the defaults follow the UI language again.
  if ('vrRecenter' in clean) clean.vrRecenter = cleanVrRecenter(clean.vrRecenter);
  if ('messages' in clean) clean.messages = Array.isArray(clean.messages) ? cleanMessages(clean.messages) : null;
  updateSettings(clean);
  if (clean.shareLaps) shareLaps();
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
  started = true;
  startRecorder();
  connectTeam();
  planner.run();
  startCamera((msg) => recorder?.post(msg) ?? false);
  startMessages(feed.sendCloud);
  applySettings();
  setupUpdates(onUpdateChange);
  // First run (or started manually): show the window. Autostart passes --hidden.
  if (!settings.cloudTeam || !process.argv.includes('--hidden')) openSetup();
});

// A tray app keeps running without windows.
app.on('window-all-closed', () => {});

app.on('before-quit', () => {
  quitting = true;
  recorder?.stop();
  feed.switchFeed(null);
  stopCamera();
  stopMessages();
  stopVr();
  stopOverlay();
  watchRecenter(null);
  if (profileHotkey) globalShortcut.unregister(profileHotkey);
});
