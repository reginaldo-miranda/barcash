import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import {
  decodeBase64PublicKeyIfNeeded,
  getHardwareId,
  validateOfflineLicensePayload,
  verifyEd25519Jwt
} from '../services/KeyGuardService.js';

function signTestJwt(payload, privateKeyPem) {
  const header = Buffer.from(JSON.stringify({ alg: 'EdDSA', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify({ iss: 'keyguard', ...payload })).toString('base64url');
  const sig = crypto.sign(null, Buffer.from(`${header}.${body}`, 'utf8'), privateKeyPem).toString('base64url');
  return `${header}.${body}.${sig}`;
}

test('verifyEd25519Jwt valida assinatura EdDSA e rejeita token adulterado', () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519', {
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
  });

  const pubB64 = Buffer.from(publicKey, 'utf8').toString('base64');
  assert.equal(decodeBase64PublicKeyIfNeeded(pubB64), publicKey.trim());

  const token = signTestJwt({
    licenseKey: 'BAR-1234-5678',
    plan: 'pro',
    status: 'ACTIVE',
    products: ['barcash'],
    hardwareId: 'hw-abc',
    offlineUntil: new Date(Date.now() + 86400_000).toISOString()
  }, privateKey);

  const decoded = verifyEd25519Jwt(token, pubB64);
  assert.equal(decoded.licenseKey, 'BAR-1234-5678');

  const tampered = token.slice(0, -3) + 'AAA';
  assert.throws(() => verifyEd25519Jwt(tampered, publicKey), /Assinatura digital/);

  const expiredToken = signTestJwt({
    licenseKey: 'KG-EXP-1234',
    plan: 'pro',
    status: 'ACTIVE',
    products: ['barcash'],
    hardwareId: 'hw-abc',
    exp: Math.floor(Date.now() / 1000) - 3600,
    offlineUntil: new Date(Date.now() - 86400_000).toISOString()
  }, privateKey);

  assert.throws(() => verifyEd25519Jwt(expiredToken, publicKey), /expirado/);
  const decodedExpired = verifyEd25519Jwt(expiredToken, publicKey, { ignoreExpiration: true });
  assert.equal(decodedExpired.licenseKey, 'KG-EXP-1234');
  assert.throws(
    () => verifyEd25519Jwt(expiredToken.slice(0, -3) + 'AAA', publicKey, { ignoreExpiration: true }),
    /Assinatura digital/
  );
});

test('validateOfflineLicensePayload bloqueia hardware errado, produto errado, relógio adulterado e offline expirado', () => {
  const hwId = getHardwareId();
  assert.equal(hwId.length, 64);

  const now = Date.now();
  const basePayload = {
    licenseKey: 'BAR-OK',
    products: ['barcash'],
    hardwareId: hwId,
    expiresAt: new Date(now + 10 * 86400_000).toISOString(),
    offlineUntil: new Date(now + 7 * 86400_000).toISOString()
  };

  assert.doesNotThrow(() => validateOfflineLicensePayload(basePayload, {
    productSlug: 'barcash',
    hardwareId: hwId,
    lastSeenMs: now - 1000,
    nowMs: now
  }));

  assert.throws(() => validateOfflineLicensePayload({ ...basePayload, hardwareId: 'outro-pc' }, {
    productSlug: 'barcash',
    hardwareId: hwId,
    nowMs: now
  }), /outro computador/);

  assert.throws(() => validateOfflineLicensePayload({ ...basePayload, products: ['erp'] }, {
    productSlug: 'barcash',
    hardwareId: hwId,
    nowMs: now
  }), /não autorizada/);

  assert.throws(() => validateOfflineLicensePayload(basePayload, {
    productSlug: 'barcash',
    hardwareId: hwId,
    lastSeenMs: now + 3600_000,
    nowMs: now
  }), /relógio/);

  assert.throws(() => validateOfflineLicensePayload({
    ...basePayload,
    offlineUntil: new Date(now - 1000).toISOString()
  }, {
    productSlug: 'barcash',
    hardwareId: hwId,
    nowMs: now
  }), /Período offline expirado/);
});
