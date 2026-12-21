// Main owns this connection independently of display subscriptions.
function cloudLink({ dial, local, receive, state, FrameBatcher, pack, unpack, now = () => performance.now(), schedule = setInterval }) {
  let tier = 'full', skip = false;
  let socket, retry, timer, source, sender, claim, samples = [], delay;
  const latest = new Map();
  function reset() {
    sender = undefined;
    samples = [];
  }
  function stop() {
    clearTimeout(retry);
    clearInterval(timer);
    const old = socket;
    socket = source = claim = undefined;
    old?.close();
    latest.clear();
    reset();
  }
  function send(message) {
    if (!source || socket?.readyState > 1) return false;
    if (socket.bufferedAmount > 1024 * 1024) {
      socket.close();
      return false;
    }
    socket.send(pack(message));
    return true;
  }
  function publishLocal(message) {
    local(message);
    if (message.t === 'driving') {
      if (!message.driving || !claim?.driving || claim.session !== message.session) {
        if (source) state('connected', undefined, false);
        reset();
        latest.clear();
      }
      claim = message;
      if (!message.driving || message.session) send(message);
      return;
    }
    if (!claim?.driving || message.t === 'send-message') return;
    if (message.t === 'session' && claim.session !== message.sessionId) {
      latest.clear();
      reset();
      if (source) state('connected', undefined, false);
      claim = { ...claim, session: message.sessionId };
      if (claim.session) send(claim);
    }
    if (message.t !== 'inputs') latest.set(message.t, message);
    if (sender) samples.push({ ms: now(), data: message });
  }
  function incoming(message) {
    switch (message.t) {
      case 'tier':
        tier = message.tier;
        skip = false;
        break;
      case 'ready':
        tier = 'full';
        source = message.sourceId;
        delay = 1000;
        state('connected', undefined, false);
        if (claim?.driving && claim.session) send(claim);
        break;
      case 'standby':
        if (!claim?.driving) return;
        reset();
        state('standby', message.reason, false);
        break;
      case 'lease':
        if (!claim?.driving || source !== message.sourceId || claim.session !== message.sessionId) return;
        const { sourceId, sessionId, epoch, seq } = message;
        sender = new FrameBatcher({ sourceId, sessionId, epoch, seq });
        samples = [...latest.values()].map(data => ({ ms: now(), data }));
        state('connected', undefined, true);
        break;
      default: receive(message);
    }
  }
  async function connectCloud(teamId) {
    stop();
    delay = 1000;
    function open() {
      state('connecting');
      let ws;
      try { socket = ws = dial(teamId); }
      catch { state('error'); return; }
      ws.on('message', data => {
        if (socket !== ws) return;
        try { incoming(unpack(data)); }
        catch { ws.close(4002); }
      });
      ws.on('error', () => {}); // close follows
      ws.on('unexpected-response', (_, response) => {
        response.resume();
        denied = [401,403].includes(response.statusCode);
        ws.terminate();
      });
      let denied = false;
      ws.on('close', code => {
        if (socket !== ws) return;
        socket = source = undefined;
        reset();
        if (denied || code === 4003 || code === 4002) return state('error');
        state('connecting');
        retry = setTimeout(open, delay);
        delay = Math.min(30000, delay * 2);
      });
    }
    open();
    timer = schedule(() => {
      if (!sender) return;
      // Keep every second 3-sample input batch. Never throttle other telemetry.
      const selected = tier === 'full' ? samples : samples.filter(({ data }) => {
        if (data.t !== 'inputs') return true;
        if (tier === 'control') return false;
        skip = !skip;
        return !skip;
      });
      for (const frame of sender.batch(selected, now())) send(frame);
      samples = [];
    }, 100);
    return stop;
  }
  return { connectCloud, publishLocal, stop, send };
}

module.exports = { cloudLink };
