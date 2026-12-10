import { generateKeyPairSync, createPublicKey } from 'node:crypto';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { jwtVerify } from 'jose';

vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

const mocks = vi.hoisted(() => ({
  requireAdminSession: vi.fn(),
  logAuditEvent: vi.fn(),
  executeRaw: vi.fn(),
  findUnique: vi.fn(),
}));

vi.mock('@/lib/auth/session', () => ({
  requireAdminSession: mocks.requireAdminSession,
}));
vi.mock('@/lib/audit', () => ({ logAuditEvent: mocks.logAuditEvent }));
vi.mock('@/lib/db', () => ({
  prisma: {
    $executeRaw: mocks.executeRaw,
    productLicense: { findUnique: mocks.findUnique },
    partnerOrganization: { findFirst: vi.fn() },
  },
}));

import {
  generateProductLicenseAction,
  getOfflineLicenseAction,
} from '@/lib/actions/admin-licenses';

const ORG = '6f1c2b9e-8d4a-4c3e-9b7a-1e2d3c4b5a69';

function configureSigningKey() {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  process.env.OFFLINE_LICENSE_SIGNING_KEY = privateKey.export({
    type: 'pkcs8',
    format: 'pem',
  }) as string;
  process.env.OFFLINE_LICENSE_KEY_ID = 'pp-test';
  return publicKey.export({ type: 'spki', format: 'pem' }) as string;
}

function row(overrides: Record<string, unknown> = {}) {
  return {
    id: 'cl_1',
    org_id: ORG,
    customer_name: 'Acme',
    status: 'active',
    starts_at: new Date('2026-12-01T00:00:00Z'),
    expires_at: new Date('2099-12-01T00:00:00Z'),
    updated_at: new Date('2026-12-01T00:00:00Z'),
    max_assets: 10,
    max_users: 5,
    modules: 'ssh,rdp,db,web',
    ...overrides,
  };
}

describe('Partner Portal admin offline license actions', () => {
  const original = { ...process.env };

  beforeEach(() => {
    mocks.requireAdminSession.mockResolvedValue({ userId: 'admin-1' });
    mocks.executeRaw.mockResolvedValue(0);
    mocks.logAuditEvent.mockResolvedValue(undefined);
  });

  afterEach(() => {
    process.env = { ...original };
    vi.clearAllMocks();
  });

  describe('generateProductLicenseAction', () => {
    it('returns the existing license key and, when configured, the signed offline license', async () => {
      // Arrange
      const publicPem = configureSigningKey();

      // Act
      const res = await generateProductLicenseAction({
        orgId: ORG,
        customerName: 'Acme',
        durationValue: 365,
        durationUnit: 'days',
        maxAssets: 10,
        maxUsers: 5,
      });

      // Assert
      expect(res.success).toBe(true);
      expect(res.licenseKey).toMatch(/^LIC-/);
      const { payload } = await jwtVerify(res.offlineLicense!, createPublicKey(publicPem), {
        algorithms: ['ES256'],
      });
      expect(payload).toMatchObject({ sub: ORG, max_assets: 10, max_users: 5 });
    });

    it('keeps today\'s behaviour when offline signing is not configured', async () => {
      delete process.env.OFFLINE_LICENSE_SIGNING_KEY;
      const res = await generateProductLicenseAction({
        orgId: ORG,
        durationValue: 1,
        durationUnit: 'years',
      });
      expect(res.success).toBe(true);
      expect(res.licenseKey).toMatch(/^LIC-/);
      expect(res.offlineLicense).toBeUndefined();
    });
  });

  describe('getOfflineLicenseAction', () => {
    it('signs the offline license for an active license and audits it without the token', async () => {
      // Arrange
      const publicPem = configureSigningKey();
      mocks.findUnique.mockResolvedValue(row());

      // Act
      const res = await getOfflineLicenseAction('cl_1');

      // Assert
      expect(res.success).toBe(true);
      const { payload } = await jwtVerify(res.offlineLicense!, createPublicKey(publicPem), {
        algorithms: ['ES256'],
      });
      expect(payload).toMatchObject({ jti: 'cl_1', sub: ORG });
      expect(mocks.logAuditEvent).toHaveBeenCalledWith(
        expect.objectContaining({ eventType: 'PRODUCT_LICENSE_OFFLINE_ISSUED', entityId: 'cl_1' })
      );
      expect(JSON.stringify(mocks.logAuditEvent.mock.calls)).not.toContain(res.offlineLicense!);
    });

    it('refuses a revoked or expired license', async () => {
      configureSigningKey();
      mocks.findUnique.mockResolvedValueOnce(row({ status: 'revoked' }));
      expect((await getOfflineLicenseAction('cl_1')).success).toBe(false);
      mocks.findUnique.mockResolvedValueOnce(
        row({ expires_at: new Date('2020-01-01T00:00:00Z') })
      );
      expect((await getOfflineLicenseAction('cl_1')).success).toBe(false);
    });

    it('explains when offline signing is not configured', async () => {
      delete process.env.OFFLINE_LICENSE_SIGNING_KEY;
      mocks.findUnique.mockResolvedValue(row());
      const res = await getOfflineLicenseAction('cl_1');
      expect(res.success).toBe(false);
      expect(res.error).toMatch(/not configured/i);
    });

    it('is refused for anyone who is not a Global Admin', async () => {
      mocks.requireAdminSession.mockRejectedValue(new Error('NEXT_REDIRECT'));
      await expect(getOfflineLicenseAction('cl_1')).rejects.toThrow('NEXT_REDIRECT');
      expect(mocks.findUnique).not.toHaveBeenCalled();
    });
  });
});
