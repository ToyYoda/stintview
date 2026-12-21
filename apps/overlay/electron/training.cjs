// One sequential queue per selected team. Never pass device credentials to the recorder.
exports.publisher = (team, token, active, request = fetch, file) => {
  const fs = require('node:fs');
  const hash = value => require('node:crypto').createHash('sha256').update(value).digest('hex');
  let sent = {};
  if (file) {
    try { sent = JSON.parse(fs.readFileSync(file,'utf8')) ?? {}; } catch { /* First upload. */ }
  }
  let queue = Promise.resolve();
  return rows => {
    queue = queue.then(async () => {
      for (const row of rows) {
        if (!active()) return;

        const body = JSON.stringify(row);

        try {
          const credential = token();
          const key = hash(JSON.stringify([team.origin,team.teamId,credential,row.track,row.car]));
          if (sent[key] === hash(body)) continue;
          const url = team.origin + '/api/v1/teams/' + encodeURIComponent(team.teamId) + '/training';
          const response = await request(url, { method:'POST', body, redirect:'error',
            signal:AbortSignal.timeout(10000), headers:{Authorization:'Bearer '+credential,'Content-Type':'application/json'} });
          if (response.ok) {
            sent[key] = hash(body);
            if (file) fs.writeFileSync(file, JSON.stringify(sent));
          }
        } catch { /* Retry with the next lap, archive import or restart. */ }
      }
    });
    return queue;
  };
};
