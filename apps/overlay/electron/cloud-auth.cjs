const fs = require('node:fs');
const origin = 'http://localhost:8797';

function cloudAuth({ safeStorage, file, open, request = fetch }) {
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
  return { beginPair, finishPair, unlink, readRendererState };
}

module.exports = { cloudAuth };
