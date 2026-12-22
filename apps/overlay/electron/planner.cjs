// The app's link to the planner (SPEC A33): its address, this PC's pairing and the teams its user
// is in. The planner alone decides who belongs to which team; the app only picks which of them it
// shows and sends to. No Electron here, so it can be tested on its own.
const { plannerOrigin } = require('./planner-origin.cjs');

const POLL_MS = 2000;
/** A pairing the planner hasn't seen approved expires after two minutes there. */
const PAIR_MS = 120_000;
/** Every minute: the start its user is entered for. The team list less often. */
const SYNC_MS = 60_000;
const TEAMS_EVERY = 10;

/**
 * The team to be in: that of the start running now (the planner takes live data for no other),
 * else the current one while its user is still a member, else the first. null = in no team.
 */
function pickTeam({ start, teams, current }) {
  if (start?.teamId) return { teamId: start.teamId, teamName: start.teamName };
  return teams.find((t) => t.teamId === current?.teamId) ?? teams[0] ?? null;
}

/**
 * `auth(origin)`: device credentials for one planner (cloud-auth.cjs).
 * `getTeam`/`setTeam`: the team in the settings, `{ teamId, teamName, origin }` or null.
 * `saveOrigin`: keeps the address. `linkFailed()`: the live connection was refused; `reconnect()` tries again.
 */
function plannerLink({
  auth, origin: savedOrigin, saveOrigin, getTeam, setTeam, linkFailed = () => false, reconnect = () => {}, changed = () => {},
  sleep = (ms) => new Promise((r) => { setTimeout(r, ms).unref?.(); }), now = Date.now,
}) {
  let origin = plannerOrigin(savedOrigin);
  let device = origin ? auth(origin) : null;
  let teams = null; // last list from the planner, null = not loaded yet
  let start = null; // team of the running start
  let waiting = false; // for the approval in the browser
  let error = null; // code for the window, see i18n 'plan.error.*'
  let rounds = 0;
  /** Counts address changes, connects and disconnects: a slower answer from before is dropped. */
  let generation = 0;
  let syncing = null;

  const paired = () => Boolean(device?.readRendererState().paired);
  const token = () => {
    if (!device || getTeam()?.origin !== origin) throw Error('origin-changed');
    return device.token();
  };

  function fail(e) {
    if (e?.status === 401) {
      // Removed in the planner ("Geräte"): the key here is worthless.
      device.forget();
      teams = start = null;
      setTeam(null);
      return 'revoked';
    }
    return e?.message === 'storage-unavailable' ? 'storage' : 'unreachable';
  }

  function apply() {
    const current = getTeam();
    const next = pickTeam({ start, teams, current });
    if (!next) {
      if (current) setTeam(null);
    } else if (current?.teamId !== next.teamId || current.teamName !== next.teamName || current.origin !== origin) {
      setTeam({ ...next, origin });
    } else if (linkFailed()) reconnect();
  }

  /** Asks the planner; `full` also loads the team list. */
  function sync(full = false) {
    if (!paired()) return Promise.resolve();
    // One at a time; a full one asked for meanwhile follows.
    if (syncing) return full ? syncing.then(() => sync(true)) : syncing;
    syncing = (async () => {
      const mine = generation;
      try {
        const live = await device.live();
        if (mine !== generation) return;
        const next = live?.teamId ? live : null;
        const list = full || !teams || next?.teamId !== start?.teamId || rounds % TEAMS_EVERY === 0 || linkFailed() ? await device.teams() : teams;
        if (mine !== generation) return;
        rounds++;
        start = next;
        teams = list;
        error = null;
        apply();
      } catch (e) {
        if (mine !== generation) return;
        error = fail(e);
      }
    })().finally(() => {
      syncing = null;
      changed();
    });
    return syncing;
  }

  /** A new address: the pairing with the old planner stays there for when it comes back. */
  function setOrigin(value) {
    const next = plannerOrigin(value);
    if (!next) {
      error = 'address';
      return changed();
    }
    error = null;
    if (next !== origin) {
      generation++;
      origin = next;
      device = auth(origin);
      teams = start = null;
      waiting = false;
      saveOrigin(origin);
      setTeam(null);
    }
    changed();
    return sync(true);
  }

  /** Opens the planner (at a new address, if given) in the browser and waits until its user has approved this PC there. */
  async function connect(address) {
    if (address !== undefined) await setOrigin(address);
    if (error === 'address') return;
    if (!device || waiting) return;
    if (paired()) return sync(true);
    const mine = ++generation;
    waiting = true;
    error = null;
    changed();
    try {
      const { deviceCode } = await device.beginPair();
      const until = now() + PAIR_MS;
      let done = false;
      while (!done && mine === generation && now() < until) {
        await sleep(POLL_MS);
        if (mine !== generation) return;
        // A lost connection while waiting is no reason to start over.
        done = await device.finishPair(deviceCode).catch((e) => { if (e?.message === 'storage-unavailable') throw e; return false; });
      }
      if (mine !== generation) return;
      waiting = false;
      if (done) return await sync(true);
      error = 'expired';
    } catch (e) {
      if (mine !== generation) return;
      waiting = false;
      error = fail(e);
    }
    changed();
  }

  /** Stops waiting for the approval. */
  function cancel() {
    if (!waiting) return;
    generation++;
    waiting = false;
    error = null;
    changed();
  }

  /** Removes this PC in the planner and forgets its key. */
  async function disconnect() {
    if (!device) return;
    generation++;
    waiting = false;
    error = null;
    // Leaving always works here, also when the planner can't be told.
    await device.unlink().catch(() => {
      device.forget();
      error = 'left';
    });
    teams = start = null;
    setTeam(null);
    changed();
  }

  /** Chosen in the window; only a team from the planner's list, and not while a start runs elsewhere. */
  function select(teamId) {
    const team = teams?.find((t) => t.teamId === teamId);
    if (!team || (start && start.teamId !== teamId)) return;
    if (getTeam()?.teamId !== teamId) setTeam({ teamId, teamName: team.teamName, origin });
    changed();
  }

  // A team from another address (changed by hand in app.json) or without a pairing isn't ours.
  if (getTeam() && (getTeam().origin !== origin || !paired())) setTeam(null);

  return {
    setOrigin, connect, cancel, disconnect, select, sync, token,
    origin: () => origin,
    state: () => ({ origin, paired: paired(), waiting, teams, startTeamId: start?.teamId ?? null, error }),
    run: () => {
      void sync(true);
      setInterval(() => void sync(), SYNC_MS).unref?.();
    },
  };
}

module.exports = { plannerLink, pickTeam };
