import { generateKeyPairSync } from 'node:crypto';
import { createPublicKey } from 'node:crypto';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { decodeProtectedHeader, jwtVerify } from 'jose';

vi.mock('server-only', () => ({}));

import {
  OFFLINE_LICENSE_AUDIENCE,
  OFFLINE_LICENSE_ISSUER,
  loadOfflineLicenseSigner,
  signOfflineLicense,
} from '@/lib/licensing/offline-license';

function keyPair() {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  return {
    privatePem: privateKey.export({ type: 'pkcs8', format: 'pem' }) as string,
    publicPem: publicKey.export({ type: 'spki', format: 'pem' }) as string,
  };
}

const ORG = '6f1c2b9e-8d4a-4c3e-9b7a-1e2d3c4b5a69';
const license = {
  id: 'cl_abc123',
  org_id: ORG,
  customer_name: 'Acme Corp',
  starts_at: new Date('2026-12-01T00:00:00Z'),
  expires_at: new Date('2027-12-01T00:00:00Z'),
  updated_at: new Date('2026-12-01T00:00:05Z'),
  max_assets: 50,
  max_users: null,
  modules: 'ssh,rdp,db,web',
};

describe('offline license signing (Partner Portal)', () => {
  const original = { ...process.env };
  afterEach(() => {
    process.env = { ...original };
  });

  it('is disabled when no signing key is configured', async () => {
    delete process.env.OFFLINE_LICENSE_SIGNING_KEY;
    delete process.env.OFFLINE_LICENSE_KEY_ID;
    expect(await loadOfflineLicenseSigner()).toBeNull();
  });

  it('signs an ES256 JWT that the matching public key verifies, with the license values', async () => {
    // Arrange
    const keys = keyPair();
    process.env.OFFLINE_LICENSE_SIGNING_KEY = keys.privatePem;
    process.env.OFFLINE_LICENSE_KEY_ID = 'pp-2026-1';
    const signer = await loadOfflineLicenseSigner();
    expect(signer).not.toBeNull();

    // Act
    const token = await signOfflineLicense(license, signer!);

    // Assert
    expect(decodeProtectedHeader(token)).toMatchObject({ alg: 'ES256', kid: 'pp-2026-1' });
    const { payload } = await jwtVerify(token, createPublicKey(keys.publicPem), {
      algorithms: ['ES256'],
      issuer: OFFLINE_LICENSE_ISSUER,
      audience: OFFLINE_LICENSE_AUDIENCE,
      currentDate: new Date('2027-01-01T00:00:00Z'),
    });
    expect(payload).toMatchObject({
      sub: ORG,
      jti: 'cl_abc123',
      ver: 1,
      customer: 'Acme Corp',
      max_assets: 50,
      max_users: null,
      modules: 'ssh,rdp,db,web',
      iat: Math.floor(license.updated_at.getTime() / 1000),
      nbf: Math.floor(license.starts_at.getTime() / 1000),
      exp: Math.floor(license.expires_at.getTime() / 1000),
    });
  });

  it('produces the same token when the same license is copied again', async () => {
    const keys = keyPair();
    process.env.OFFLINE_LICENSE_SIGNING_KEY = keys.privatePem;
    process.env.OFFLINE_LICENSE_KEY_ID = 'pp-2026-1';
    const signer = (await loadOfflineLicenseSigner())!;
    const a = await signOfflineLicense(license, signer);
    const b = await signOfflineLicense(license, signer);
    // ECDSA signatures are randomised, but the signed claims are identical.
    expect(a.split('.')[1]).toBe(b.split('.')[1]);
  });

  it('accepts a key stored on one line with escaped newlines', async () => {
    const keys = keyPair();
    process.env.OFFLINE_LICENSE_SIGNING_KEY = keys.privatePem.replace(/\n/g, '\\n');
    process.env.OFFLINE_LICENSE_KEY_ID = 'pp-2026-1';
    expect(await loadOfflineLicenseSigner()).not.toBeNull();
  });

  it('refuses a misconfigured key instead of signing with it', async () => {
    process.env.OFFLINE_LICENSE_SIGNING_KEY = 'not a key';
    process.env.OFFLINE_LICENSE_KEY_ID = 'pp-2026-1';
    await expect(loadOfflineLicenseSigner()).rejects.toThrow(/signing key/i);
  });

  it('requires a key id with the key', async () => {
    process.env.OFFLINE_LICENSE_SIGNING_KEY = keyPair().privatePem;
    delete process.env.OFFLINE_LICENSE_KEY_ID;
    await expect(loadOfflineLicenseSigner()).rejects.toThrow(/OFFLINE_LICENSE_KEY_ID/);
  });
});
