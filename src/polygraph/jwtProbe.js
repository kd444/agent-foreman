// Hour-1 spike (Polygraph): resolver for the Custom UI strip panel.
// - jwtProbe: signs a GitHub-App-shaped RS256 JWT with node:crypto inside the Forge runtime, using a
//   THROWAWAY key from the encrypted env var POLY_TEST_KEY_B64 (base64 PEM). No real GitHub App exists
//   for this key; the probe only proves Forge can do the signing step of the installation-token flow.
// - oaths: static sample oath lines for the strip (one pen per line, one broken).
import { createPrivateKey, createPublicKey, sign, verify, createHash } from 'node:crypto';

const b64url = (buf) => Buffer.from(buf).toString('base64url');

export const signAppJwt = (pem, appId, nowSec = Math.floor(Date.now() / 1000)) => {
  const header = { alg: 'RS256', typ: 'JWT' };
  // GitHub's documented shape: iat 60 s in the past (clock drift), exp at most 10 min ahead, iss = app id.
  const payload = { iat: nowSec - 60, exp: nowSec + 540, iss: appId };
  const input = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}`;
  const key = createPrivateKey(pem);
  const sig = sign('sha256', Buffer.from(input), key);
  return { jwt: `${input}.${b64url(sig)}`, key };
};

export const jwtProbe = () => {
  const started = Date.now();
  const raw = process.env.POLY_TEST_KEY_B64;
  if (!raw) return { ok: false, error: 'POLY_TEST_KEY_B64 not set' };
  try {
    const pem = Buffer.from(raw, 'base64').toString('utf8');
    const { jwt, key } = signAppJwt(pem, 'throwaway-not-a-real-app');
    const [h, p, s] = jwt.split('.');
    const pub = createPublicKey(key);
    const verified = verify('sha256', Buffer.from(`${h}.${p}`), pub, Buffer.from(s, 'base64url'));
    const pubFingerprint = createHash('sha256').update(pub.export({ type: 'spki', format: 'der' })).digest('hex');
    const out = { ok: verified, alg: 'RS256', verified, jwt, pubFingerprint, node: process.version, arch: process.arch, ms: Date.now() - started };
    console.log('POLYGRAPH_JWT_PROBE', JSON.stringify(out));
    return out;
  } catch (e) {
    console.log('POLYGRAPH_JWT_PROBE_ERROR', e && e.stack);
    return { ok: false, error: String(e && e.message) };
  }
};


