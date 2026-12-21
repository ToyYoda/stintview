// Team credentials (shared with the recorder) and app settings, both under %APPDATA%\StintView.
const { mkdirSync, readFileSync, writeFileSync } = require('node:fs');
const { homedir } = require('node:os');
const path = require('node:path');
const { systemLanguage, t } = require('./i18n.cjs');
const { brand } = require('./brand.cjs');

// STINTVIEW_HOME redirects everything (tests, a second profile on one PC).
// Each app (StintView / Backseat Racer) has its own folder, so both can run side by side.
const dataDir = process.env.STINTVIEW_HOME ?? path.join(process.env.APPDATA ?? path.join(homedir(), 'AppData', 'Roaming'), brand.dataDirName);
const configPath = () => process.env.STINTVIEW_CONFIG ?? path.join(dataDir, 'config.json');
// Override only in an explicitly isolated test profile.
const settingsPath = path.join(dataDir, 'app.json');
/** Address of the planner service: `cloudOrigin` in app.json (own server), https only. Read once at start. */
function plannerOrigin(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.origin : undefined;
  } catch { return undefined; }
}
const cloudOrigin = (process.env.STINTVIEW_HOME && process.env.STINTVIEW_CLOUD_ORIGIN)
  || plannerOrigin(readJson(settingsPath)?.cloudOrigin) || 'http://localhost:8797';
const logDir = path.join(dataDir, 'logs');

/** Columns of the Position panel that can be switched off. */
const STANDINGS_COLUMNS = ['pos', 'class', 'num', 'flag', 'make', 'name', 'team', 'irating', 'sr', 'best', 'gap', 'tyre', 'compound', 'delta'];
/** Columns of the Relative and class standings panels (since 0.22.1: selectable and movable as well). */
const RELATIVE_COLUMNS = ['class', 'pos', 'num', 'make', 'flag', 'team', 'name', 'irating', 'sr', 'gap'];
const CLASSES_COLUMNS = ['pos', 'class', 'gap', 'num', 'make', 'team', 'flag', 'name', 'irating', 'sr', 'fastest', 'last', 'tyre', 'compound'];
/** Columns per panel with column options. */
const PANEL_COLUMNS = { standings: STANDINGS_COLUMNS, relative: RELATIVE_COLUMNS, classes: CLASSES_COLUMNS };
const allColumns = (list) => ({ columns: Object.fromEntries(list.map((c) => [c, true])), order: list });

/** Per panel: shown or not, size in percent of the normal size, panel-specific options. */
const PANEL_DEFAULTS = {
  header: { shown: true, size: 100 },
  inputs: { shown: true, size: 100 },
  fuel: { shown: true, size: 100 },
  tyres: { shown: true, size: 100 },
  weather: { shown: true, size: 100 },
  standings: {
    shown: true, size: 100,
    options: { ...allColumns(STANDINGS_COLUMNS), lapping: true, duel: true },
  },
  // Added later: off by default, so it does not suddenly appear on existing overlays.
  duel: { shown: false, size: 100, options: { traffic: true } },
  // Since 0.22: Relative (cars around us on track, all classes) and standings by class.
  relative: { shown: false, size: 100, options: allColumns(RELATIVE_COLUMNS) },
  classes: { shown: false, size: 100, options: allColumns(CLASSES_COLUMNS) },
  pitstop: { shown: true, size: 100 },
  // Team messages: received ones (everyone) and buttons to send (hidden while you drive).
  messages: { shown: false, size: 100 },
  radio: { shown: false, size: 100 },
  // Video of another window, e.g. Discord's pop-out stream (wish 14.11.2026): which window
  // ({ id: desktopCapturer source id, name: its title }) and how much to cut off each side (percent).
  video: { shown: false, size: 100, options: { window: null, crop: { top: 0, bottom: 0, left: 0, right: 0 } } },
};
/** Crop of the video panel: at most this many percent per side. */
const VIDEO_CROP_MAX = 40;

/** Colours a team message can have (same list as the protocol's MESSAGE_COLORS). */
const MESSAGE_COLORS = ['red', 'amber', 'green', 'blue', 'purple', 'white'];
const MESSAGE_MAX_LENGTH = 60;
const MAX_MESSAGES = 12;
/** Messages a new installation starts with, in the UI language. */
const DEFAULT_MESSAGES = {
  de: [['Box diese Runde', 'red'], ['Sprit sparen', 'amber'], ['Push!', 'green'], ['Gelb voraus', 'amber'], ['Schnelleres Auto hinter dir', 'blue'], ['Gut so, weiter', 'green']],
  en: [['Box this lap', 'red'], ['Save fuel', 'amber'], ['Push!', 'green'], ['Yellow ahead', 'amber'], ['Faster car behind you', 'blue'], ['Good job, keep going', 'green']],
};

const PROFILE_IDS = ['driving', 'watching'];

/** Output, panels and opacity of one profile. Opacity: background in percent, text stays fully visible. */
function defaultProfile() {
  return { output: 'monitor', panels: PANEL_DEFAULTS, opacity: 78 };
}

const DEFAULT_SETTINGS = {
  language: null, // 'de' | 'en'; null = from Windows
  overlay: true, // show the panels at all
  onlyWithIracing: false, // start the displays only while the iRacing simulator runs
  autostart: true, // start with Windows
  server: false, // run the team relay on this PC
  serverPort: 8787,
  // Two panel set-ups (since 0.23): one while this PC drives, one while watching. Each has its own
  // output, panels (shown, size, columns), and background opacity; positions live with the
  // overlay (monitor) and in vr.json (VR), per profile as well.
  profiles: { driving: defaultProfile(), watching: defaultProfile() },
  // 'auto' = driving while this PC's driver is in the car, else watching; or one held.
  profileMode: 'auto',
  // Pit stop: rates null = measured at our own stops; regulation 'auto' = from the series.
  pitStop: { fillRate: null, tyreTime: null, regulation: 'auto' },
  // iRacing telemetry folder chosen for the pit lane import; null = Documents\\iRacing\\telemetry.
  telemetryDir: null,
  // Team messages to send (StintView window, "Radio" panel, hotkeys); null = defaults in the UI language.
  messages: null,
  // VR: the key/button that recenters in iRacing; pressing it also puts the panels at the head.
  vrRecenter: null,
};
const PANEL_IDS = Object.keys(PANEL_DEFAULTS);

function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function writeJson(file, value) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(value, null, 2));
}

/** { serverUrl, token, teamId, teamName, memberName, inviteCode } or null. */
const loadConfig = () => readJson(configPath());
const saveConfig = (c) => writeJson(configPath(), c);
const clearConfig = () => writeJson(configPath(), null);

function loadSettings() {
  const saved = readJson(settingsPath) ?? {};
  // Up to 0.7: separate switches and panel ticks for monitor and VR. Now one output at a time.
  const legacy = saved.output === undefined;
  const output = legacy ? (saved.vr && saved.overlay === false ? 'vr' : 'monitor') : cleanOutput(saved.output);
  const { vr: _legacyVr, output: _o, panels: _p, opacity: _op, ...rest } = saved;
  // Up to 0.22: one set-up for everything – it becomes both profiles.
  const single = {
    output,
    panels: cleanPanels(saved.panels, output),
    opacity: cleanOpacity(typeof saved.opacity === 'object' && saved.opacity ? saved.opacity[output] : saved.opacity),
  };
  return {
    ...DEFAULT_SETTINGS, ...rest,
    overlay: legacy ? (saved.overlay ?? true) || Boolean(saved.vr) : saved.overlay !== false,
    onlyWithIracing: saved.onlyWithIracing === true,
    language: cleanLanguage(saved.language),
    profiles: Object.fromEntries(PROFILE_IDS.map((id) => [id, cleanProfile(saved.profiles?.[id], single)])),
    profileMode: cleanProfileMode(saved.profileMode),
    pitStop: cleanPitStop(saved.pitStop),
    // Stays null until edited, so the defaults follow the UI language.
    messages: Array.isArray(saved.messages) ? cleanMessages(saved.messages) : null,
    vrRecenter: cleanVrRecenter(saved.vrRecenter),
  };
}

/** One profile: output, panels, opacity; missing parts from `fallback`. */
function cleanProfile(p, fallback = defaultProfile()) {
  const output = cleanOutput(p?.output ?? fallback.output);
  return {
    output,
    panels: p?.panels ? cleanPanels(p.panels, output) : cleanPanels(fallback.panels, output),
    opacity: cleanOpacity(p?.opacity ?? fallback.opacity),
  };
}

const cleanProfileMode = (m) => (m === 'driving' || m === 'watching' ? m : 'auto');

/**
 * Recenter key/button (rawinput-proc.cjs): { kind: 'key', vkey, e0, mods, name } or
 * { kind: 'button', device, button, name }; anything else = none.
 */
function cleanVrRecenter(b) {
  const name = typeof b?.name === 'string' ? b.name.slice(0, 100) : '';
  const int = (v, max) => Number.isInteger(v) && v > 0 && v <= max;
  if (b?.kind === 'key' && int(b.vkey, 0xfe) && Array.isArray(b.mods) && b.mods.every((m) => int(m, 0xfe))) {
    return { kind: 'key', vkey: b.vkey, e0: b.e0 === true, mods: [...b.mods].sort((x, y) => x - y), name };
  }
  if (b?.kind === 'button' && typeof b.device === 'string' && b.device && int(b.button, 0xffff)) {
    return { kind: 'button', device: b.device.slice(0, 500), button: b.button, name };
  }
  return null;
}

/**
 * Team messages: { id, text, color }, at most MAX_MESSAGES, text trimmed and cut, unknown
 * colours white. Not a list (never edited) = the defaults in `language`.
 */
function cleanMessages(list, language = 'de') {
  if (!Array.isArray(list)) return DEFAULT_MESSAGES[language === 'en' ? 'en' : 'de'].map(([text, color], i) => ({ id: `m${i + 1}`, text, color }));
  const ids = new Set();
  const out = [];
  for (const m of list) {
    const text = typeof m?.text === 'string' ? m.text.replace(/\s+/g, ' ').trim().slice(0, MESSAGE_MAX_LENGTH) : '';
    if (!text || out.length >= MAX_MESSAGES) continue;
    let id = typeof m.id === 'string' && /^[\w-]{1,20}$/.test(m.id) && !ids.has(m.id) ? m.id : '';
    for (let n = 1; !id; n++) if (!ids.has(`m${n}`)) id = `m${n}`;
    ids.add(id);
    out.push({ id, text, color: MESSAGE_COLORS.includes(m.color) ? m.color : 'white' });
  }
  return out;
}

const cleanOutput = (o) => (o === 'vr' ? 'vr' : 'monitor');
const cleanLanguage = (l) => (l === 'de' || l === 'en' ? l : systemLanguage());

/**
 * Known panel ids only, with shown/size/options (defaults for missing or invalid values).
 * `legacyOutput`: old settings had { monitor, vr } ticks – take the one for that output.
 */
function cleanPanels(p, legacyOutput = 'monitor') {
  const out = {};
  for (const id of PANEL_IDS) {
    const d = PANEL_DEFAULTS[id], v = p?.[id] ?? {};
    const shown = typeof v.shown === 'boolean' ? v.shown : typeof v[legacyOutput] === 'boolean' ? v[legacyOutput] : d.shown;
    const size = Number.isFinite(v.size) ? Math.min(250, Math.max(40, Math.round(v.size))) : d.size;
    out[id] = { shown, size };
    if (d.options) out[id].options = cleanOptions(id, v.options);
  }
  return out;
}

/**
 * Shown columns and their order: known columns in the saved order; a column the saved order
 * doesn't have yet (added in a newer version) goes right after the column it follows by default.
 */
function cleanColumns(list, o, d) {
  const columns = {};
  for (const c of list) columns[c] = typeof o?.columns?.[c] === 'boolean' ? o.columns[c] : d.columns[c];
  const order = Array.isArray(o?.order) ? [...new Set(o.order.filter((c) => list.includes(c)))] : [];
  list.forEach((c, i) => {
    if (order.includes(c)) return;
    const after = i === 0 ? -1 : order.indexOf(list[i - 1]);
    order.splice(after + 1, 0, c);
  });
  return { columns, order };
}

function cleanOptions(id, o) {
  const d = PANEL_DEFAULTS[id].options;
  if (id === 'standings') {
    const flag = (k) => (typeof o?.[k] === 'boolean' ? o[k] : d[k]);
    return { ...cleanColumns(STANDINGS_COLUMNS, o, d), lapping: flag('lapping'), duel: flag('duel') };
  }
  if (PANEL_COLUMNS[id]) return cleanColumns(PANEL_COLUMNS[id], o, d);
  if (id === 'duel') return { traffic: typeof o?.traffic === 'boolean' ? o.traffic : d.traffic };
  if (id === 'video') {
    const w = o?.window;
    const window = w && typeof w.name === 'string' && w.name ? { id: typeof w.id === 'string' ? w.id.slice(0, 100) : null, name: w.name.slice(0, 300) } : null;
    const side = (k) => (Number.isFinite(o?.crop?.[k]) ? Math.min(VIDEO_CROP_MAX, Math.max(0, Math.round(o.crop[k]))) : 0);
    return { window, crop: { top: side('top'), bottom: side('bottom'), left: side('left'), right: side('right') } };
  }
  return d;
}

/** Background opacity, whole percent 0–100. */
function cleanOpacity(o) {
  return Number.isFinite(o) ? Math.min(100, Math.max(0, Math.round(o))) : DEFAULT_SETTINGS.opacity;
}

/** Manual pit stop values: positive numbers or null; iRacing sporting regulation or auto. */
function cleanPitStop(p) {
  const num = (v, max) => (Number.isFinite(v) && v > 0 && v <= max ? Math.round(v * 100) / 100 : null);
  return {
    fillRate: num(p?.fillRate, 50),
    tyreTime: num(p?.tyreTime, 300),
    regulation: ['auto', 'standard', 'imsa', 'nec', 'dtm'].includes(p?.regulation) ? p.regulation : 'auto',
  };
}

/** Panels switched on (of a profile: anything with `panels`). */
const panelsFor = (settings) => PANEL_IDS.filter((id) => settings.panels[id]?.shown);
/** What the panel pages need: size factor and options per panel. */
const panelConfig = (settings) => Object.fromEntries(PANEL_IDS.map((id) => [id, {
  scale: settings.panels[id].size / 100, options: settings.panels[id].options ?? null,
}]));
const saveSettings = (s) => writeJson(settingsPath, s);

/** Encrypted link to the team server (since 0.26; recorder bundle, see server-link.ts). */
const serverLink = () => require(path.join(__dirname, '..', 'dist-bundles', 'server-link.cjs'));

/**
 * Where to reach the team server for the next connection. A config from before 0.26 learns the
 * server's certificate on the way (first connection after the update) and keeps it.
 */
function serverTarget() {
  const c = loadConfig();
  if (!c) return Promise.reject(new Error('no team'));
  return serverLink().resolveServer(c, (access) => {
    const now = loadConfig();
    if (now?.token === c.token) saveConfig({ ...now, ...access });
  });
}

/** 'local' | 'encrypted' | 'plain' and the remembered certificate's fingerprint (StintView window). */
function serverSecurity(config) {
  const { fingerprint, security } = serverLink();
  return { security: security(config), fingerprint: config.serverCert ? fingerprint(config.serverCert) : null };
}

/** Joins or creates a team on the relay and stores the credentials (and the server's certificate). */
async function register(serverUrl, kind, body) {
  const base = normalizeUrl(serverUrl);
  const { firstContact, request } = serverLink();
  let res;
  let contact;
  try {
    contact = await firstContact(base);
    res = await request(contact.target, kind === 'create' ? '/api/teams' : '/api/join', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      timeoutMs: 8000,
    });
  } catch {
    throw new Error(t('join.unreachable', { url: base }));
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(json.error === 'unknown invite code' ? t('join.unknownCode') : (json.error ?? t('join.error', { status: res.status })));
  }
  const config = { ...json, ...contact.access };
  saveConfig(config);
  return config;
}

/** "beispiel.dyndns.org:8787" -> "http://beispiel.dyndns.org:8787" */
function normalizeUrl(input) {
  const s = String(input ?? '').trim();
  if (!s) throw new Error(t('join.noAddress'));
  const withScheme = /^https?:\/\//i.test(s) ? s : `http://${s}`;
  try {
    return new URL(withScheme).origin;
  } catch {
    throw new Error(t('join.badAddress', { address: s }));
  }
}

module.exports = {
  cloudOrigin, plannerOrigin, dataDir, logDir, configPath, loadConfig, saveConfig, clearConfig, loadSettings, saveSettings, register, normalizeUrl, serverTarget, serverSecurity, serverLink,
  cleanLanguage, cleanPanels, cleanOpacity, cleanOutput, cleanPitStop, cleanMessages, cleanVrRecenter, cleanProfile, cleanProfileMode, PROFILE_IDS, panelsFor, panelConfig, MESSAGE_COLORS,
};
