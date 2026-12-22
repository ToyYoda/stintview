// Data for the display pages (monitor overlay panels, VR panels) – since 0.25 from one place:
// one connection to the planner here in the main process and this PC's own recorder data; each page
// subscribes with the message types its panel shows and gets only those.
const path = require('node:path');
const { ipcMain, webContents } = require('electron');
const { setTeamCar } = require('./camera.cjs');

const BUNDLES = path.join(__dirname, '..', 'dist-bundles');

/** webContents id -> Set of telemetry types (null = everything). */
const subscribers = new Map();
/** The team's latest state, for pages that open later (null = no team). */
let teamFeed = null;
let cloud = null;
/** Everything the link needs to connect again. */
let current = null;
let linkState = 'off'; // 'off' | 'connecting' | 'connected' | 'error'

/**
 * Another planner team (null = none): new connection, and the pages forget the old team's data.
 * The recorder keeps running; what it has said so far goes along to the new team.
 */
function switchFeed(options) {
  cloud?.stop();
  cloud = teamFeed = null;
  current = options;
  linkState = 'off';
  setOtherSession(false);
  if (!options) return broadcast('feed', { t: 'feed-conn', conn: 'no-config', error: null, teamName: '', reset: true });
  const { teamId, teamName, token, origin, status } = options;
  const cache = teamFeed = new (bundle().TeamFeed)({
    onMessage(m) {
      teamCar(m);
      broadcast('feed', m);
    },
    onState: m => broadcast('feed', m),
  });
  broadcast('feed', { t: 'feed-conn', conn: 'connecting', error: null, teamName, reset: true });
  const bridge = require(path.join(BUNDLES, 'cloud-bridge.cjs'));
  cloud = require('./cloud-link.cjs').cloudLink({
    ...bridge,
    dial: id => bridge.dial(origin, id, token()),
    local: onLocalTelemetry,
    receive: m => cache.onMessage(m),
    state(conn, reason, sending) {
      linkState = conn === 'standby' ? 'connected' : conn;
      // Remembered for our session, also in the garage: the displays don't flip on every pit exit.
      if (conn === 'standby') setOtherSession(reason === 'other-session');
      else if (sending || linkState !== 'connected') setOtherSession(false);
      cache.setState({ conn: linkState, teamName });
      status(linkState, Boolean(sending));
    },
  });
  void cloud.connectCloud(teamId);
  // The claim first: without it the link drops telemetry.
  const said = [...localLatest.values()].sort((a, b) => (b.t === 'driving') - (a.t === 'driving'));
  for (const m of said) cloud.publishLocal(m);
}

// Own recorder: latest message per type (not inputs), for pages that open later.
const localLatest = new Map();
/** The team streams another iRacing session: the displays show this PC's own data instead. */
let otherSession = false;

function bundle() {
  return require(path.join(BUNDLES, 'team-feed.cjs'));
}

/** Sends `msg` on `channel` to every page that wants it (as far as it wants it). */
function broadcast(channel, msg) {
  const { forDisplay } = bundle();
  for (const [id, types] of subscribers) {
    const wc = webContents.fromId(id);
    if (!wc || wc.isDestroyed()) {
      subscribers.delete(id);
      continue;
    }
    const part = typeof msg === 'object' ? forDisplay(msg, types) : msg;
    if (part) wc.send(channel, part);
  }
}

/** Lets the camera hotkeys know which car to jump back to (the team's car). */
function teamCar(m) {
  const sessions = m.t === 'session' ? [m] : m.t === 'snapshot' ? m.telemetry.filter((x) => x.t === 'session') : [];
  for (const s of sessions) setTeamCar({ carIdx: s.carIdx, carNumber: s.carNumber, sessionId: s.sessionId });
}

/** A page subscribes; answers with everything so far (team and own), filtered for it. */
ipcMain.handle('feed:subscribe', (e, types) => {
  const wc = e.sender;
  const wanted = Array.isArray(types) ? new Set(types.map(String)) : null;
  if (!subscribers.has(wc.id)) wc.once('destroyed', () => subscribers.delete(wc.id));
  subscribers.set(wc.id, wanted);
  const { forDisplay } = bundle();
  const team = teamFeed?.snapshot() ?? null;
  return {
    team: team ? { state: team.state, snapshot: forDisplay(team.snapshot, wanted) } : null,
    local: [...localLatest.values()].map((m) => forDisplay(m, wanted)).filter(Boolean),
    prefer: otherSession,
  };
});

function setOtherSession(on) {
  if (on === otherSession) return;
  otherSession = on;
  broadcast('local-prefer', on);
}

/** A message of this PC's own recorder (what it would send the team). */
function onLocalTelemetry(msg) {
  if (msg.t === 'session') {
    // Another session: the old laps, standings etc. don't belong to it.
    const prev = localLatest.get('session');
    if (prev && (prev.sessionId !== msg.sessionId || prev.sessionType !== msg.sessionType)) {
      const driving = localLatest.get('driving');
      localLatest.clear();
      if (driving) localLatest.set('driving', driving);
    }
    if (prev && prev.sessionId !== msg.sessionId) setOtherSession(false);
  }
  if (msg.t !== 'inputs' && msg.t !== 'send-message') localLatest.set(msg.t, msg);
  broadcast('local', msg);
}

module.exports = {
  switchFeed,
  /** Tries the current team again after the planner refused it. */
  reconnect: () => switchFeed(current),
  refused: () => linkState === 'error',
  publishLocal: msg => cloud ? cloud.publishLocal(msg) : onLocalTelemetry(msg),
  sendCloud: msg => cloud?.send(msg) ?? false,
  setOtherSession,
  clearLocal: () => localLatest.clear(),
  localDriving: () => Boolean(localLatest.get('driving')?.driving),
  otherSession: () => otherSession,
};
