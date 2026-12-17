import WebSocket from 'ws';
export { FrameBatcher } from '../../../packages/relay-core/src/index.ts';
export { pack, unpack } from '@stintview/protocol';

export function dial(origin: string, teamId: string, token: string) {
  const url = new URL('/api/v1/teams/' + encodeURIComponent(teamId) + '/stream', origin);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  return new WebSocket(url, 'stintview.v1', {
    headers: { Authorization: 'Bearer ' + token }, handshakeTimeout: 10000,
  });
}
