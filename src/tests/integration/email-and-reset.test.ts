import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';

/*
 * Staff notification emails and the post-reset redirect, against PostgreSQL.
 * Opt-in and local only (same rules as hierarchy-workflow.test.ts):
 *   RUN_DB_INTEGRATION_TESTS=1 DATABASE_URL=postgresql://...@localhost:.../db npx vitest run src/tests/integration/email-and-reset.test.ts
 */

const h = vi.hoisted(() => {
  class RedirectError extends Error {
    constructor(readonly url: string) {
      super(`NEXT_REDIRECT:${url}`);
    }
  }
  return {
    cookieJar: new Map<string, string>(),
    afterQueue: [] as (() => unknown)[],
    sent: [] as { to: string; subject: string }[],
    RedirectError,
  };
});

vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => (h.cookieJar.has(name) ? { name, value: h.cookieJar.get(name)! } : undefined),
    set: (name: string, value: string) => void h.cookieJar.set(name, value),
    delete: (name: string) => void h.cookieJar.delete(name),
  }),
  headers: async () => new Headers({ 'x-forwarded-for': '203.0.113.90' }),
}));
vi.mock('next/server', async (importOriginal) => {
  const actual = await importOriginal<typeof import('next/server')>();
  return { ...actual, after: (fn: () => unknown) => void h.afterQueue.push(fn) };
});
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
  return {
    ...actual,
    isEmailConfigured: () => true,
    sendEmail: async (input: { to: string; subject: string }) => {
      h.sent.push({ to: input.to, subject: input.subject });
      return { sent: true };
    },
  };
});

import { prisma } from '@/lib/db';
import { UserRole } from '@prisma/client';
import { hashPassword } from '@/lib/auth/password';
import { createPasswordToken } from '@/lib/auth/password-token';
import { notifyCountryManagers } from '@/lib/notifications';
import { resetPasswordAction } from '@/lib/actions/password-reset';

const dbUrl = process.env.DATABASE_URL ?? '';
const enabled = process.env.RUN_DB_INTEGRATION_TESTS === '1' && /@(localhost|127\.0\.0\.1)(:\d+)?\//.test(dbUrl);

const RUN = Date.now().toString(36);
const DOMAIN = `${RUN}.mail.test`;
const COUNTRY_ID = 'ctry_ae';
const NEW_PASSWORD = 'Brand-New-Passw0rd-2026';

async function flushAfter() {
  const queued = h.afterQueue.splice(0);
  for (const fn of queued) await fn();
}

async function redirectOf(p: Promise<unknown>): Promise<string | undefined> {
  try {
    await p;
    return undefined;
  } catch (e) {
    if (e instanceof h.RedirectError) return e.url;
    throw e;
  }
}

describe.skipIf(!enabled)('Staff notification email and post-reset redirect (against PostgreSQL)', () => {
  let managerId = '';
  const managerEmail = `cm@${DOMAIN}`;

  beforeAll(async () => {
    const manager = await prisma.user.create({
      data: { email: managerEmail, full_name: 'Mail Manager', password_hash: await hashPassword('Old-Passw0rd-2026'), role: UserRole.country_manager },
    });
    managerId = manager.id;
    await prisma.countryManagerAssignment.create({ data: { user_id: manager.id, country_id: COUNTRY_ID } });
  });

  beforeEach(() => {
    h.afterQueue.length = 0;
    h.sent.length = 0;
    h.cookieJar.clear();
  });

  afterAll(async () => {
    await prisma.notification.deleteMany({ where: { title: { startsWith: `MAILTEST-${RUN}` } } });
    await prisma.auditEvent.deleteMany({ where: { actor: { email: { endsWith: DOMAIN } } } });
    await prisma.user.deleteMany({ where: { email: { endsWith: DOMAIN } } });
    await prisma.$disconnect();
  });

  it('emails the country manager once the notification is committed', async () => {
    const title = `MAILTEST-${RUN} committed`;
    await prisma.$transaction((tx) =>
      notifyCountryManagers(tx, COUNTRY_ID, { title, message: 'A distributor is waiting for you.', link: '/channel-admin/approvals' })
    );
    expect(h.sent).toEqual([]); // nothing goes out until after the response
    await flushAfter();
    expect(h.sent).toContainEqual({ to: managerEmail, subject: `OmniPriv: ${title}` });
  });

  it('does not email when the transaction rolls back', async () => {
    const title = `MAILTEST-${RUN} rolled back`;
    await expect(
      prisma.$transaction(async (tx) => {
        await notifyCountryManagers(tx, COUNTRY_ID, { title, message: 'Should never arrive.' });
        throw new Error('rollback');
      })
    ).rejects.toThrow('rollback');
    await flushAfter();
    expect(h.sent.filter((m) => m.subject.includes(title))).toEqual([]);
  });

  it('sends a Country Manager to the console login after setting a password, signed out', async () => {
    const user = await prisma.user.findUniqueOrThrow({ where: { id: managerId } });
    const token = await createPasswordToken({ userId: user.id, purpose: 'reset', passwordHash: user.password_hash });
    h.cookieJar.set('omnipriv_pp_session', 'someone-elses-session');
    h.cookieJar.set('omnipriv_pp_country', 'ctry_pk');

    expect(await redirectOf(resetPasswordAction(token, NEW_PASSWORD, NEW_PASSWORD))).toBe('/channel-admin/login?reset=1');
    expect(h.cookieJar.has('omnipriv_pp_session')).toBe(false);
    expect(h.cookieJar.has('omnipriv_pp_country')).toBe(false);
  });

  it('sends a partner team member to the partner sign-in after setting a password', async () => {
    const member = await prisma.user.create({
      data: { email: `member@${DOMAIN}`, full_name: 'Mail Member', password_hash: await hashPassword('Old-Passw0rd-2026') },
    });
    const token = await createPasswordToken({ userId: member.id, purpose: 'reset', passwordHash: member.password_hash });
    expect(await redirectOf(resetPasswordAction(token, NEW_PASSWORD, NEW_PASSWORD))).toBe('/sign-in?reset=1');
  });
});
