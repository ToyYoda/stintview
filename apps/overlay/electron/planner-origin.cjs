const LOOPBACK = ['localhost', '127.0.0.1', '[::1]'];

/**
 * Address of the planner as typed or saved, reduced to its origin; null if it is none. Always https,
 * because the device key goes along with every request; plain http only for a planner on this PC (tests).
 */
function plannerOrigin(value) {
  const s = typeof value === 'string' ? value.trim() : '';
  if (!s) return null;
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(s) ? s : `https://${s}`);
    if (url.username || url.password || !url.hostname) return null;
    return url.protocol === 'https:' || (url.protocol === 'http:' && LOOPBACK.includes(url.hostname)) ? url.origin : null;
  } catch {
    return null;
  }
}

module.exports = { plannerOrigin };
