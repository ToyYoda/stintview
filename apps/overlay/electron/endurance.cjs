// The renderer cannot select an origin, path, token or team.
async function endurance(team, token, command, fetch) {
  const base = team.origin + '/api/v1/teams/' + encodeURIComponent(team.teamId) + '/';
  async function request(path, body) {
    const response = await fetch(base + path, {
      method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(10000),
      headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    if ([401,403].includes(response.status)) return body ? { error: 'forbidden' } : null;
    if (!response.ok && !(body && [409,422].includes(response.status))) throw Error('planner');
    return response.json();
  }
  return command ? request('commands', command) : request('active');
}
module.exports = { endurance };
