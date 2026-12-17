// The renderer cannot select an origin, path, token or team.
async function endurance(team, token, command, fetch) {
  const base = team.origin + '/api/v1/teams/' + encodeURIComponent(team.teamId) + '/';
  async function request(path, body) {
    const response = await fetch(base + path, {
      method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(10000),
      headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (response.status === 403 && body) return { error: 'forbidden' };
    if (!response.ok && !(body && [409,422].includes(response.status))) throw Error('planner');
    return response.json();
  }
  if (command) return request('commands', command);
  const [roster, races] = await Promise.all([request('roster'), request('races')]);
  const active = [];
  for (const {key, race} of races) {
    const snapshot = await request('snapshot?' + new URLSearchParams(key));
    if (snapshot.live || snapshot.canActivate && !snapshot.race &&
      snapshot.serverMs >= race.startMs - 3600000 && snapshot.serverMs < race.startMs + race.durationSec*1000)
      active.push({ snapshot, fairShare: race.rules?.fairShare === true });
  }
  return { roster, active };
}
module.exports = { endurance };
