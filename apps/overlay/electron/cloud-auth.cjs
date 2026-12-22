const fs = require('node:fs');
const local = 'http://localhost:8797';

function cloudAuth({ safeStorage, file, open, request = fetch, origin = local }) {
  if (origin !== local) {
    const url = new URL(origin);
    if (url.protocol !== 'https:' || url.origin !== origin) throw Error('invalid-cloud-origin');
    file += '.' + require('node:crypto').createHash('sha256').update(origin).digest('hex');
  }
  function token() {
    secure();
    return safeStorage.decryptString(fs.readFileSync(file));
  }
  async function teams() {
    const response = await post('teams', {}, { Authorization: 'Bearer ' + token() });
    if (!response.ok) throw Error('teams-failed');
    return response.json();
  }
  /** The team of the start this PC's driver is entered for, from an hour before it until its end ({} if none). */
  async function live() {
    const response = await post('live', {}, { Authorization: 'Bearer ' + token() });
    if (!response.ok) throw Error('live-failed');
    return response.json();
  }
  let pending;
  function secure() {
    if (!safeStorage.isEncryptionAvailable() || safeStorage.getSelectedStorageBackend?.() === 'basic_text')
      throw Error('storage-unavailable');
  }
  const post = (op, body, headers) => request(origin + '/api/v1/devices/' + op, {
    method: 'POST', redirect: 'error', body: JSON.stringify(body), headers, signal: AbortSignal.timeout(10000),
  });
  const revoke = token => post('unlink', {}, { Authorization: 'Bearer ' + token });
  const readRendererState = () => ({ paired: fs.existsSync(file) });
  async function beginPair() {
    secure();
    if (readRendererState().paired) throw Error('already-paired');
    const result = await post('begin', {});
    if (!result.ok) throw Error('pair-failed');
    const { code, proof } = await result.json();
    const url = origin + '/#pair=' + encodeURIComponent(code);
    pending = { code, proof };
    await open(url);
    return { url, deviceCode: code };
  }
  async function finishPair(code) {
    secure();
    const pair = pending;
    if (!pair || code !== pair.code) return false;
    const result = await post('finish', pair);
    if (!result.ok) return false;
    const { token } = await result.json();
    try {
      secure();
      if (pair !== pending) throw Error('cancelled');
      fs.writeFileSync(file, safeStorage.encryptString(token), { mode: 0o600, flag: 'wx' });
      pending = undefined;
      return true;
    } catch (error) {
      await revoke(token);
      throw error;
    }
  }
  let unlinking;
  function unlink() {
    return unlinking ??= unlinkCurrent().finally(() => { unlinking = undefined; });
  }
  async function unlinkCurrent() {
    pending = undefined;
    if (!readRendererState().paired) return;
    secure();
    const result = await revoke(safeStorage.decryptString(fs.readFileSync(file)));
    if (!result.ok) throw Error('unlink-failed');
    fs.unlinkSync(file);
  }
  return { teams, live, token, beginPair, finishPair, unlink, readRendererState };
}

module.exports = { cloudAuth };
