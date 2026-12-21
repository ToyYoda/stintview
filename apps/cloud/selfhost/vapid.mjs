// Prints a new Web Push key pair for the .env file. Keep it: new keys invalidate every subscription.
const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const { kty, crv, x, y, d } = await crypto.subtle.exportKey('jwk', pair.privateKey);
console.log('VAPID_PUBLIC=' + Buffer.from(await crypto.subtle.exportKey('raw', pair.publicKey)).toString('base64url'));
console.log("VAPID_PRIVATE='" + JSON.stringify({ kty, crv, x, y, d }) + "'");
