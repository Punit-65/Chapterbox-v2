// 🔔 Web Push without a library: the message is encrypted for the browser (RFC 8291, "aes128gcm" of RFC 8188) and
// signed with the site's own key pair (VAPID, RFC 8292), using only WebCrypto, so it runs the same in a Supabase Edge
// Function (Deno) and in the unit tests (Node). No push service account or API key is needed: the key pair is made
// by the function itself the first time and kept in the database.

const te = new TextEncoder();

export function b64u(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function unb64u(s: string): Uint8Array {
  const t = s.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(t + '='.repeat((4 - (t.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}
function cat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
async function hmac(key: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey('raw', key as BufferSource, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, data as BufferSource));
}
/** HKDF (RFC 5869) with SHA-256, for outputs of at most 32 bytes (one block is all web push needs). */
async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, len: number): Promise<Uint8Array> {
  const prk = await hmac(salt, ikm);
  return (await hmac(prk, cat(info, new Uint8Array([1])))).slice(0, len);
}

/** A new VAPID key pair: the private key as a JWK (kept in the database) and the public key as browsers want it. */
export async function newVapidKeys(): Promise<{ jwk: JsonWebKey; pub: string }> {
  const kp = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  const jwk = await crypto.subtle.exportKey('jwk', kp.privateKey);
  const pub = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
  return { jwk: { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y, d: jwk.d }, pub: b64u(pub) };
}
/** The public key (65 bytes, uncompressed point, base64url) that goes with a private JWK. */
export const publicOf = (jwk: JsonWebKey) => b64u(cat(new Uint8Array([4]), unb64u(jwk.x!), unb64u(jwk.y!)));

/** The Authorization header for one push service: a JWT for its origin, valid for 12 hours, signed with our key. */
export async function vapidAuth(endpoint: string, jwk: JsonWebKey, subject: string, nowMs = Date.now()): Promise<string> {
  const head = b64u(te.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const body = b64u(te.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(nowMs / 1000) + 12 * 3600, sub: subject })));
  const key = await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y, d: jwk.d, ext: true }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, te.encode(`${head}.${body}`))); // r‖s, as JWS wants
  return `vapid t=${head}.${body}.${b64u(sig)}, k=${publicOf(jwk)}`;
}

export type Sub = { endpoint: string; p256dh: string; auth: string };
/** Encrypts a message for one browser (its p256dh key and auth secret). `fixed` is only for tests (RFC 8291's example). */
export async function encrypt(sub: Pick<Sub, 'p256dh' | 'auth'>, message: Uint8Array, fixed?: { salt: Uint8Array; jwk: JsonWebKey }): Promise<Uint8Array> {
  const ua = unb64u(sub.p256dh), secret = unb64u(sub.auth);
  if (ua.length !== 65 || ua[0] !== 4) throw new Error('bad p256dh key');
  if (secret.length !== 16) throw new Error('bad auth secret');
  const uaKey = await crypto.subtle.importKey('raw', ua as BufferSource, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  let asPriv: CryptoKey, asPub: Uint8Array;
  if (fixed) {
    asPriv = await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x: fixed.jwk.x, y: fixed.jwk.y, d: fixed.jwk.d, ext: true }, { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
    asPub = unb64u(publicOf(fixed.jwk));
  } else {
    const kp = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair;
    asPriv = kp.privateKey;
    asPub = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
  }
  const salt = fixed?.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, asPriv, 256));
  const ikm = await hkdf(secret, shared, cat(te.encode('WebPush: info\0'), ua, asPub), 32);
  const cek = await hkdf(salt, ikm, te.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, te.encode('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek as BufferSource, 'AES-GCM', false, ['encrypt']);
  const padded = cat(message, new Uint8Array([2])); // one record: the message, then the "last record" delimiter
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce as BufferSource }, key, padded as BufferSource));
  const head = new Uint8Array(21);
  head.set(salt, 0);
  new DataView(head.buffer).setUint32(16, 4096); // record size
  head[20] = asPub.length;
  return cat(head, asPub, sealed);
}

export type Sent = { ok: boolean; status: number; gone: boolean; error?: string };
/** Sends one message. gone: the browser unsubscribed (or the subscription expired), so forget it. */
export async function send(sub: Sub, payload: unknown, jwk: JsonWebKey, subject: string, opts: { ttl?: number; topic?: string; f?: typeof fetch } = {}): Promise<Sent> {
  try {
    const body = await encrypt(sub, te.encode(JSON.stringify(payload)));
    const headers: Record<string, string> = {
      authorization: await vapidAuth(sub.endpoint, jwk, subject),
      'content-encoding': 'aes128gcm',
      'content-type': 'application/octet-stream',
      ttl: String(opts.ttl ?? 4 * 3600),
      urgency: 'normal',
    };
    if (opts.topic) headers.topic = opts.topic;
    const r = await (opts.f ?? fetch)(sub.endpoint, { method: 'POST', headers, body: body as BodyInit });
    const text = r.ok ? '' : (await r.text().catch(() => '')).slice(0, 200);
    return { ok: r.ok, status: r.status, gone: r.status === 404 || r.status === 410, ...(text ? { error: text } : {}) };
  } catch (e) {
    return { ok: false, status: 0, gone: false, error: String((e as Error)?.message || e).slice(0, 200) };
  }
}
