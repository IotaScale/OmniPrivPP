import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';

/*
 * Attacks against the real auth flows and API, run against PostgreSQL.
 * Opt-in and local only (same rules as hierarchy-workflow.test.ts):
 *   RUN_DB_INTEGRATION_TESTS=1 DATABASE_URL=postgresql://...@localhost:.../db npx vitest run src/tests/integration/security.test.ts
 */

const h = vi.hoisted(() => {
  class RedirectError extends Error {
    constructor(readonly url: string) {
      super(`NEXT_REDIRECT:${url}`);
    }
  }
  return { cookieJar: new Map<string, string>(), RedirectError, ip: '203.0.113.7' };
});

vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => (h.cookieJar.has(name) ? { name, value: h.cookieJar.get(name)! } : undefined),
    set: (name: string, value: string) => void h.cookieJar.set(name, value),
    delete: (name: string) => void h.cookieJar.delete(name),
  }),
  headers: async () => new Headers({ 'x-forwarded-for': h.ip }),
}));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new h.RedirectError(url);
  },
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
}));
vi.mock('@/lib/email/mailer', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/email/mailer')>();
  return { ...actual, isEmailConfigured: () => false, sendEmail: async () => ({ sent: false, error: 'disabled in tests' }) };
});

import { NextRequest } from 'next/server';
import { prisma } from '@/lib/db';
import { UserRole } from '@prisma/client';
import { hashPassword } from '@/lib/auth/password';
import { passwordVersion } from '@/lib/auth/password-token';
import { createSession, requirePartnerSession, requireStaffSession, SESSION_EXPIRED_PATH } from '@/lib/auth/session';
import { signInAction, signInAdminAction, signUpPartnerAction } from '@/lib/actions/auth';
import { POST as verifyLicense } from '@/app/api/licenses/verify/route';

const dbUrl = process.env.DATABASE_URL ?? '';
const enabled = process.env.RUN_DB_INTEGRATION_TESTS === '1' && /@(localhost|127\.0\.0\.1)(:\d+)?\//.test(dbUrl);

const RUN = Date.now().toString(36);
const DOMAIN = `${RUN}.sec.test`;
const PASSWORD = 'Secure-Passw0rd-2026';

function form(values: Record<string, string>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) f.set(k, v);
  return f;
}

async function outcome(p: Promise<unknown>): Promise<{ redirect?: string; error?: string }> {
  try {
    const r = (await p) as { error?: string } | undefined;
    return { error: r?.error };
  } catch (e) {
    if (e instanceof h.RedirectError) return { redirect: e.url };
    throw e;
  }
}

describe.skipIf(!enabled)('Security hardening (against PostgreSQL)', () => {
  let partnerUserId = '';
  let partnerOrgId = '';
  let adminEmail = '';

  beforeAll(async () => {
    const hash = await hashPassword(PASSWORD);
    const org = await prisma.partnerOrganization.create({
      data: {
        legal_name: `HTSEC-${RUN} Ltd`,
        display_name: `HTSEC-${RUN}`,
        website: 'sec.example',
        country: 'Pakistan',
        region: 'Sindh',
        partner_type: 'Reseller',
      },
    });
    const user = await prisma.user.create({ data: { email: `owner@${DOMAIN}`, full_name: 'Sec Owner', password_hash: hash } });
    await prisma.partnerMembership.create({ data: { user_id: user.id, partner_organization_id: org.id, role: 'partner_owner' } });
    partnerUserId = user.id;
    partnerOrgId = org.id;
    adminEmail = `admin@${DOMAIN}`;
    await prisma.user.create({ data: { email: adminEmail, full_name: 'Sec Admin', password_hash: hash, role: UserRole.global_admin } });
    // Separate partner account for the console test (the owner above gets locked out by the first test).
    const member = await prisma.user.create({ data: { email: `member@${DOMAIN}`, full_name: 'Sec Member', password_hash: hash } });
    await prisma.partnerMembership.create({ data: { user_id: member.id, partner_organization_id: org.id, role: 'partner_member' } });
  });

  afterAll(async () => {
    await prisma.auditEvent.deleteMany({ where: { OR: [{ entity_type: 'auth_throttle' }, { actor: { email: { endsWith: DOMAIN } } }] } });
    await prisma.partnerOrganization.deleteMany({ where: { display_name: { startsWith: `HTSEC-${RUN}` } } });
    await prisma.user.deleteMany({ where: { email: { endsWith: DOMAIN } } });
    await prisma.$disconnect();
  });

  it('locks an account after repeated wrong passwords, even with the right one (on both login pages)', async () => {
    h.ip = '203.0.113.10';
    for (let i = 0; i < 5; i++) {
      const r = await outcome(signInAction(undefined, form({ email: `owner@${DOMAIN}`, password: `wrong-guess-${i}` })));
      expect(r.error).toBe('Invalid email or password.');
    }
    h.ip = '203.0.113.11'; // a different address does not reset the per-account limit
    const locked = await outcome(signInAction(undefined, form({ email: `owner@${DOMAIN}`, password: PASSWORD })));
    expect(locked.error).toMatch(/Too many attempts/);
    const viaConsole = await outcome(signInAdminAction(undefined, form({ email: `owner@${DOMAIN}`, password: PASSWORD })));
    expect(viaConsole.error).toMatch(/Too many attempts/);
  });

  it('answers unknown and known accounts the same way', async () => {
    h.ip = '203.0.113.20';
    const unknown = await outcome(signInAction(undefined, form({ email: `nobody@${DOMAIN}`, password: 'whatever-123' })));
    expect(unknown.error).toBe('Invalid email or password.');
  });

  it('does not reveal partner accounts on the console login before the password is checked', async () => {
    h.ip = '203.0.113.30';
    const wrong = await outcome(signInAdminAction(undefined, form({ email: `member@${DOMAIN}`, password: 'not-the-password-1' })));
    expect(wrong.error).toBe('Invalid administrator credentials.');
    const right = await outcome(signInAdminAction(undefined, form({ email: `member@${DOMAIN}`, password: PASSWORD })));
    expect(right.error).toMatch(/not authorized for the OmniPriv administration console/);
    const ok = await outcome(signInAdminAction(undefined, form({ email: adminEmail, password: PASSWORD })));
    expect(ok.redirect).toBe('/channel-admin');
  });

  it('caps registrations per network address and enforces the password policy', async () => {
    h.ip = '203.0.113.40';
    const weak = await outcome(
      signUpPartnerAction(undefined, form({ registrationType: 'partner', companyLegalName: 'Weak Co', website: 'weak.example', countryId: 'ctry_ae', partnerType: 'Reseller', fullName: 'Weak User', email: `weak@${DOMAIN}`, password: 'password', termsAccepted: 'on' }))
    );
    expect(weak.error).toBeDefined();
    for (let i = 0; i < 5; i++) {
      await outcome(
        signUpPartnerAction(undefined, form({ registrationType: 'partner', companyLegalName: `HTSEC-${RUN} Probe ${i}`, website: 'probe.example', countryId: 'ctry_ae', partnerType: 'Reseller', fullName: 'Probe', email: `probe${i}@${DOMAIN}`, password: PASSWORD, termsAccepted: 'on' }))
      );
    }
    const blocked = await outcome(
      signUpPartnerAction(undefined, form({ registrationType: 'partner', companyLegalName: 'One Too Many', website: 'many.example', countryId: 'ctry_ae', partnerType: 'Reseller', fullName: 'Many', email: `many@${DOMAIN}`, password: PASSWORD, termsAccepted: 'on' }))
    );
    expect(blocked.error).toMatch(/Too many attempts/);
  });

  it('ends existing sessions when the password changes', async () => {
    const user = await prisma.user.findUniqueOrThrow({ where: { id: partnerUserId } });
    h.cookieJar.clear();
    await createSession({ userId: user.id, email: user.email, fullName: user.full_name, role: 'partner_user', partnerOrgId, membershipRole: 'partner_owner', pwv: passwordVersion(user.password_hash) });
    expect((await requirePartnerSession()).partnerOrgId).toBe(partnerOrgId);

    await prisma.user.update({ where: { id: user.id }, data: { password_hash: await hashPassword('Changed-Passw0rd-2026') } });
    expect((await outcome(requirePartnerSession())).redirect).toBe(SESSION_EXPIRED_PATH);

    const admin = await prisma.user.findUniqueOrThrow({ where: { email: adminEmail } });
    h.cookieJar.clear();
    await createSession({ userId: admin.id, email: admin.email, fullName: admin.full_name, role: 'global_admin', pwv: 'stale-fingerprint' });
    expect((await outcome(requireStaffSession())).redirect).toBe(`${SESSION_EXPIRED_PATH}?to=console`);
  });

  it('refuses license verification without the shared key, and when no key is configured', async () => {
    const call = (auth?: string) =>
      verifyLicense(
        new NextRequest('http://localhost/api/licenses/verify', {
          method: 'POST',
          headers: { 'content-type': 'application/json', ...(auth ? { authorization: auth } : {}) },
          body: JSON.stringify({ org_id: 'org', license_key: 'OMNI-TEST' }),
        })
      );
    const saved = process.env.PP_API_KEY;
    try {
      process.env.PP_API_KEY = 'test-shared-key-0123456789';
      expect((await call()).status).toBe(401);
      expect((await call('Bearer wrong-key')).status).toBe(401);
      expect((await call('Bearer test-shared-key-0123456789')).status).toBe(200);
      delete process.env.PP_API_KEY;
      expect((await call('Bearer anything')).status).toBe(503);
    } finally {
      if (saved === undefined) delete process.env.PP_API_KEY;
      else process.env.PP_API_KEY = saved;
    }
  });
});
