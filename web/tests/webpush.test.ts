// 🔔 The reminders' Web Push sender (supabase/functions/reminders/webpush.ts): the encryption gives exactly RFC 8291's
// worked example, a browser's side (written here with node:crypto, step by step from RFC 8188/8291) can open what it
// sends, and the VAPID signature checks out with the public key.
import { createDecipheriv, createECDH, createPublicKey, hkdfSync, randomBytes, verify } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { b64u, encrypt, newVapidKeys, publicOf, send, unb64u, vapidAuth } from '../../supabase/functions/reminders/webpush';

const te = new TextEncoder();

/** What a browser does with a push message: undo the encryption (one record, aes128gcm). */
function open(body: Uint8Array, uaPrivate: Buffer, uaPublic: Buffer, authSecret: Buffer): string {
  const b = Buffer.from(body);
  const salt = b.subarray(0, 16), rs = b.readUInt32BE(16), idlen = b[20], asPublic = b.subarray(21, 21 + idlen), sealed = b.subarray(21 + idlen);
  expect(rs).toBe(4096);
  const ecdh = createECDH('prime256v1');
  ecdh.setPrivateKey(uaPrivate);
  const shared = ecdh.computeSecret(asPublic);
  const ikm = Buffer.from(hkdfSync('sha256', shared, authSecret, Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic]), 32));
  const cek = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  const d = createDecipheriv('aes-128-gcm', cek, nonce);
  d.setAuthTag(sealed.subarray(sealed.length - 16));
  const padded = Buffer.concat([d.update(sealed.subarray(0, sealed.length - 16)), d.final()]);
  let end = padded.length - 1;
  while (end >= 0 && padded[end] === 0) end--;
  expect(padded[end]).toBe(2); // the last record's delimiter
  return padded.subarray(0, end).toString('utf8');
}

describe('web push encryption', () => {
  it("gives RFC 8291's example byte for byte", async () => {
    const asPub = unb64u('BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8');
    const jwk = { kty: 'EC', crv: 'P-256', d: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw', x: b64u(asPub.slice(1, 33)), y: b64u(asPub.slice(33)) };
    const sub = { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' };
    const out = await encrypt(sub, te.encode('When I grow up, I want to be a watermelon'), { salt: unb64u('DGv6ra1nlYgDCS1FRnbzlw'), jwk });
    expect(b64u(out)).toBe(
      'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
    );
    // and the browser's side opens it
    expect(open(out, Buffer.from(unb64u('q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94')), Buffer.from(unb64u(sub.p256dh)), Buffer.from(unb64u(sub.auth)))).toBe(
      'When I grow up, I want to be a watermelon',
    );
  });

  it('a new message each time (its own salt and key), that only that browser can open', async () => {
    const ua = createECDH('prime256v1');
    ua.generateKeys();
    const secret = randomBytes(16);
    const sub = { p256dh: b64u(new Uint8Array(ua.getPublicKey())), auth: b64u(new Uint8Array(secret)) };
    const text = JSON.stringify({ title: '🔥 Keep your 5-day streak', body: 'Riya studied 2h 10m today.' });
    const a = await encrypt(sub, te.encode(text)), b = await encrypt(sub, te.encode(text));
    expect(b64u(a)).not.toBe(b64u(b));
    expect(open(a, ua.getPrivateKey(), ua.getPublicKey(), secret)).toBe(text);
    expect(open(b, ua.getPrivateKey(), ua.getPublicKey(), secret)).toBe(text);
    const other = createECDH('prime256v1');
    other.generateKeys();
    expect(() => open(a, other.getPrivateKey(), ua.getPublicKey(), secret)).toThrow();
  });

  it('refuses keys that are not a browser’s', async () => {
    await expect(encrypt({ p256dh: 'AAAA', auth: 'BTBZMqHH6r4Tts7J_aSIgg' }, te.encode('x'))).rejects.toThrow('p256dh');
    const ua = createECDH('prime256v1');
    ua.generateKeys();
    await expect(encrypt({ p256dh: b64u(new Uint8Array(ua.getPublicKey())), auth: 'AAAA' }, te.encode('x'))).rejects.toThrow('auth');
  });
});

describe('VAPID', () => {
  it('signs a 12-hour JWT for the push service, which the public key verifies', async () => {
    const keys = await newVapidKeys();
    expect(publicOf(keys.jwk)).toBe(keys.pub);
    expect(unb64u(keys.pub)).toHaveLength(65);
    const h = await vapidAuth('https://fcm.googleapis.com/fcm/send/abc:def', keys.jwk, 'https://chapterbox-v2.pages.dev', 1_765_000_000_000);
    const m = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(h)!;
    expect(m).toBeTruthy();
    expect(JSON.parse(Buffer.from(unb64u(m[1])).toString())).toEqual({ typ: 'JWT', alg: 'ES256' });
    expect(JSON.parse(Buffer.from(unb64u(m[2])).toString())).toEqual({ aud: 'https://fcm.googleapis.com', exp: 1_765_000_000 + 43200, sub: 'https://chapterbox-v2.pages.dev' });
    expect(m[4]).toBe(keys.pub);
    const pub = createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: keys.jwk.x!, y: keys.jwk.y! }, format: 'jwk' });
    expect(verify('sha256', Buffer.from(`${m[1]}.${m[2]}`), { key: pub, dsaEncoding: 'ieee-p1363' }, Buffer.from(unb64u(m[3])))).toBe(true);
  });
});

describe('send', () => {
  const browser = () => {
    const ua = createECDH('prime256v1');
    ua.generateKeys();
    const secret = randomBytes(16);
    return { ua, secret, sub: { endpoint: 'https://fcm.googleapis.com/fcm/send/xyz', p256dh: b64u(new Uint8Array(ua.getPublicKey())), auth: b64u(new Uint8Array(secret)) } };
  };
  it('posts the encrypted message with the headers push services want', async () => {
    const { ua, secret, sub } = browser();
    const keys = await newVapidKeys();
    const calls: { url: string; init: RequestInit }[] = [];
    const f = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(null, { status: 201 });
    }) as unknown as typeof fetch;
    const r = await send(sub, { title: 'Time to study 📚', body: 'x' }, keys.jwk, 'https://chapterbox-v2.pages.dev', { topic: 'daily', ttl: 10800, f });
    expect(r).toEqual({ ok: true, status: 201, gone: false });
    const h = calls[0].init.headers as Record<string, string>;
    expect(calls[0].url).toBe(sub.endpoint);
    expect(h['content-encoding']).toBe('aes128gcm');
    expect(h.ttl).toBe('10800');
    expect(h.topic).toBe('daily');
    expect(h.authorization).toMatch(/^vapid t=.+, k=/);
    expect(JSON.parse(open(calls[0].init.body as Uint8Array, ua.getPrivateKey(), ua.getPublicKey(), secret))).toEqual({ title: 'Time to study 📚', body: 'x' });
  });
  it('says when the browser is gone (unsubscribed or expired), and never throws', async () => {
    const { sub } = browser();
    const keys = await newVapidKeys();
    const answer = (status: number) => (async () => new Response('nope', { status })) as unknown as typeof fetch;
    expect(await send(sub, {}, keys.jwk, 'https://x.dev', { f: answer(410) })).toMatchObject({ ok: false, gone: true, status: 410 });
    expect(await send(sub, {}, keys.jwk, 'https://x.dev', { f: answer(404) })).toMatchObject({ ok: false, gone: true });
    expect(await send(sub, {}, keys.jwk, 'https://x.dev', { f: answer(429) })).toMatchObject({ ok: false, gone: false, error: 'nope' });
    const down = (async () => { throw new Error('offline'); }) as unknown as typeof fetch;
    expect(await send(sub, {}, keys.jwk, 'https://x.dev', { f: down })).toMatchObject({ ok: false, status: 0, gone: false, error: 'offline' });
  });
});
