import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';

/*
 * End-to-end workflow for the distribution hierarchy, driving the real server
 * actions and guards against PostgreSQL. Next.js request APIs (cookies,
 * redirect, revalidatePath) are replaced with in-memory stand-ins and email
 * is disabled.
 *
 * Opt-in and local only:
 *   RUN_DB_INTEGRATION_TESTS=1 DATABASE_URL=postgresql://...@localhost:.../db npm test
 * The suite refuses to run unless DATABASE_URL points at localhost. Every
 * record it creates is tagged with a run id and removed in afterAll.
 */

const h = vi.hoisted(() => {
  class RedirectError extends Error {
    constructor(readonly url: string) {
      super(`NEXT_REDIRECT:${url}`);
    }
  }
  return { cookieJar: new Map<string, string>(), RedirectError };
});

vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => (h.cookieJar.has(name) ? { name, value: h.cookieJar.get(name)! } : undefined),
    set: (name: string, value: string) => void h.cookieJar.set(name, value),
    delete: (name: string) => void h.cookieJar.delete(name),
  }),
  headers: async () => new Headers(),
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

import { prisma } from '@/lib/db';
import { UserRole } from '@prisma/client';
import { hashPassword } from '@/lib/auth/password';
import { createSession, getSession, requirePartnerSession, requireStaffSession, type SessionUser } from '@/lib/auth/session';
import { signUpPartnerAction } from '@/lib/actions/auth';
import {
  assignPartnerHierarchyAction,
  createCountryManagerAction,
  decideDistributorCountryAction,
  setCountryManagerActiveAction,
} from '@/lib/actions/hierarchy-admin';
import { decidePartnerAction, registerLeadAction, requestCountryAction, setActiveCountryAction } from '@/lib/actions/distributor';
import { submitDealRegistrationAction } from '@/lib/actions/deals';
import { markAllNotificationsReadAction, markNotificationReadAction } from '@/lib/actions/notifications';
import { requireDistributorSession } from '@/lib/hierarchy/portal-context';
import { dealScopeWhere, leadScopeWhere } from '@/lib/hierarchy/scope';
import { distributorPerformance } from '@/lib/hierarchy/analytics';

const dbUrl = process.env.DATABASE_URL ?? '';
const isLocalDb = /@(localhost|127\.0\.0\.1)(:\d+)?\//.test(dbUrl);
const enabled = process.env.RUN_DB_INTEGRATION_TESTS === '1' && isLocalDb;

const RUN = Date.now().toString(36);
const DOMAIN = `${RUN}.hier.test`;
const NAME = (s: string) => `HT-${RUN} ${s}`;
const PK = 'ctry_pk';
const MY = 'ctry_my';
const SA = 'ctry_sa';
const AE = 'ctry_ae';
const PASSWORD = 'Test-Passw0rd!';

function form(values: Record<string, string | string[] | undefined>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) {
    if (Array.isArray(v)) v.forEach((x) => f.append(k, x));
    else if (v !== undefined) f.set(k, v);
  }
  return f;
}

async function redirectOf(promise: Promise<unknown>): Promise<string> {
  let result: unknown;
  try {
    result = await promise;
  } catch (e) {
    if (e instanceof h.RedirectError) return e.url;
    throw e;
  }
  throw new Error(`Expected a redirect, got ${JSON.stringify(result)}`);
}

async function signInAs(user: SessionUser) {
  h.cookieJar.clear();
  await createSession(user);
}

async function staffUser(email: string): Promise<SessionUser> {
  const u = await prisma.user.findUniqueOrThrow({ where: { email } });
  return { userId: u.id, email: u.email, fullName: u.full_name, role: u.role === UserRole.global_admin ? 'global_admin' : 'country_manager' };
}

async function orgOwner(orgName: string): Promise<SessionUser> {
  const org = await prisma.partnerOrganization.findFirstOrThrow({
    where: { display_name: orgName },
    include: { memberships: { include: { user: true } } },
  });
  const m = org.memberships[0];
  return {
    userId: m.user.id,
    email: m.user.email,
    fullName: m.user.full_name,
    role: 'partner_user',
    partnerOrgId: org.id,
    partnerOrgName: org.display_name,
    partnerTier: org.tier,
    membershipRole: m.role,
  };
}

async function register(values: Record<string, string>) {
  h.cookieJar.clear();
  return signUpPartnerAction(
    undefined,
    form({ website: `${values.email.split('@')[0]}.example`, partnerType: 'Reseller', password: PASSWORD, termsAccepted: 'on', ...values })
  ).catch((e) => {
    if (e instanceof h.RedirectError) return { redirect: e.url };
    throw e;
  });
}

const assignmentOf = (orgName: string, countryId: string) =>
  prisma.distributorCountry.findFirstOrThrow({ where: { distributor: { display_name: orgName }, country_id: countryId } });

describe.skipIf(!enabled)('Distribution hierarchy workflow (server actions against PostgreSQL)', () => {
  const GA_EMAIL = `global-admin@${DOMAIN}`;
  const CM_PK_EMAIL = `cm-pk@${DOMAIN}`;
  const CM_MY_EMAIL = `cm-my@${DOMAIN}`;
  const DIST_A = NAME('Distributor A');
  const DIST_B = NAME('Distributor B');
  const PARTNER_1 = NAME('Partner One');
  const LEGACY = NAME('Legacy Partner');

  beforeAll(async () => {
    process.env.SMTP_HOST = '';
    await prisma.user.create({
      data: { email: GA_EMAIL, full_name: 'Test Global Admin', password_hash: await hashPassword(PASSWORD), role: UserRole.global_admin },
    });
  });

  afterAll(async () => {
    const users = await prisma.user.findMany({ where: { email: { endsWith: DOMAIN } }, select: { id: true } });
    const userIds = users.map((u) => u.id);
    await prisma.partnerOrganization.deleteMany({ where: { display_name: { startsWith: `HT-${RUN}` }, organization_type: 'partner' } });
    await prisma.partnerOrganization.deleteMany({ where: { display_name: { startsWith: `HT-${RUN}` } } });
    await prisma.auditEvent.deleteMany({ where: { actor_user_id: { in: userIds } } });
    await prisma.lead.deleteMany({ where: { created_by_user_id: { in: userIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.$disconnect();
  });

  it('keeps the stored role value for existing General / Channel Admins and accepts their old tokens', async () => {
    const [row] = await prisma.$queryRaw<{ role: string }[]>`SELECT role::text AS role FROM users WHERE email = ${GA_EMAIL}`;
    expect(row.role).toBe('channel_admin');

    const ga = await staffUser(GA_EMAIL);
    await signInAs({ ...ga, role: 'channel_admin' as unknown as SessionUser['role'] });
    expect((await getSession())?.role).toBe('global_admin');
    const staff = await requireStaffSession();
    expect(staff.isGlobalAdmin).toBe(true);
  });

  it('lets the Global Admin create country managers, and nobody else', async () => {
    await signInAs(await staffUser(GA_EMAIL));
    const pk = await createCountryManagerAction(form({ fullName: 'Manager Pakistan', email: CM_PK_EMAIL, countryIds: [PK] }));
    const my = await createCountryManagerAction(form({ fullName: 'Manager Malaysia', email: CM_MY_EMAIL, countryIds: [MY] }));
    expect(pk.success && my.success).toBe(true);
    expect(pk.inviteUrl).toContain('/reset-password?token=');

    const cm = await prisma.user.findUniqueOrThrow({ where: { email: CM_PK_EMAIL }, include: { country_manager_assignments: true } });
    expect(cm.role).toBe(UserRole.country_manager);
    expect(cm.country_manager_assignments.map((a) => a.country_id)).toEqual([PK]);

    await signInAs(await staffUser(CM_PK_EMAIL));
    expect(await redirectOf(createCountryManagerAction(form({ fullName: 'Nope', email: `x@${DOMAIN}`, countryIds: [PK] })))).toBe(
      '/channel-admin/access-denied'
    );
  });

  it('registers distributors with one independent request per country', async () => {
    const a = await register({ registrationType: 'distributor', companyLegalName: DIST_A, fullName: 'Owner A', email: `owner@a.${DOMAIN}`, countryId: PK });
    const b = await register({
      registrationType: 'distributor',
      companyLegalName: DIST_B,
      fullName: 'Owner B',
      email: `owner@b.${DOMAIN}`,
      countryId: PK,
      additionalCountryIds: `${MY},${SA}`,
    });
    expect(a).toEqual({ redirect: '/partner-portal' });
    expect(b).toEqual({ redirect: '/partner-portal' });

    const rows = await prisma.distributorCountry.findMany({ where: { distributor: { display_name: DIST_B } } });
    expect(rows).toHaveLength(3);
    const byCountry = Object.fromEntries(rows.map((r) => [r.country_id, r]));
    expect(byCountry[PK]).toMatchObject({ is_primary: true, status: 'pending', requires_global_admin_approval: false });
    expect(byCountry[MY]).toMatchObject({ is_primary: false, status: 'pending', requires_global_admin_approval: true, global_admin_status: 'pending' });

    // The Pakistan manager is notified; Saudi Arabia has no manager, so Global Admins are.
    const cmPk = await prisma.user.findUniqueOrThrow({ where: { email: CM_PK_EMAIL } });
    expect(await prisma.notification.count({ where: { user_id: cmPk.id, title: 'New distributor registration' } })).toBe(2);
    const ga = await prisma.user.findUniqueOrThrow({ where: { email: GA_EMAIL } });
    expect(await prisma.notification.count({ where: { user_id: ga.id, message: { contains: 'No country manager is assigned' } } })).toBeGreaterThanOrEqual(1);
  });

  it('enforces country-manager scope and the Global Admin step for multi-country distributors', async () => {
    await signInAs(await staffUser(CM_PK_EMAIL));
    for (const name of [DIST_A, DIST_B]) {
      const res = await decideDistributorCountryAction(form({ assignmentId: (await assignmentOf(name, PK)).id, decision: 'approve' }));
      expect(res.success).toBe(true);
    }
    // Pakistan's manager cannot touch the Malaysian request.
    const foreign = await decideDistributorCountryAction(form({ assignmentId: (await assignmentOf(DIST_B, MY)).id, decision: 'approve' }));
    expect(foreign.error).toBe('Approval request not found.');

    await signInAs(await staffUser(CM_MY_EMAIL));
    expect((await decideDistributorCountryAction(form({ assignmentId: (await assignmentOf(DIST_B, MY)).id, decision: 'approve' }))).success).toBe(true);
    expect((await assignmentOf(DIST_B, MY)).status).toBe('awaiting_global_admin_approval');

    await signInAs(await staffUser(GA_EMAIL));
    expect((await decideDistributorCountryAction(form({ assignmentId: (await assignmentOf(DIST_B, MY)).id, decision: 'approve' }))).success).toBe(true);
    expect((await assignmentOf(DIST_B, MY)).status).toBe('approved');
    expect((await assignmentOf(DIST_B, SA)).status).toBe('pending');
  });

  it('gives distributors access only to fully approved countries, and isolates suspensions per country', async () => {
    await signInAs(await orgOwner(DIST_B));
    let ctx = await requireDistributorSession({ allowNoCountry: true });
    expect(ctx.approvedCountries.map((c) => c.id).sort()).toEqual([MY, PK].sort());

    await signInAs(await staffUser(CM_PK_EMAIL));
    const suspend = await decideDistributorCountryAction(form({ assignmentId: (await assignmentOf(DIST_B, PK)).id, decision: 'suspend', reason: 'Audit' }));
    expect(suspend.success).toBe(true);

    await signInAs(await orgOwner(DIST_B));
    ctx = await requireDistributorSession({ allowNoCountry: true });
    expect(ctx.approvedCountries.map((c) => c.id)).toEqual([MY]);

    // The country selector only accepts approved countries.
    expect((await setActiveCountryAction(form({ countryId: SA }))).error).toBeDefined();
    expect((await setActiveCountryAction(form({ countryId: MY }))).success).toBe(true);
    expect(h.cookieJar.get('omnipriv_pp_country')).toBe(MY);
  });

  it('records a Global Admin override and its audit trail', async () => {
    await signInAs(await staffUser(GA_EMAIL));
    const sa = await assignmentOf(DIST_B, SA);
    expect((await decideDistributorCountryAction(form({ assignmentId: sa.id, decision: 'approve' }))).success).toBe(true);
    const overrides = await prisma.auditEvent.findMany({ where: { entity_id: sa.id, event_type: 'global_admin.override' } });
    expect(overrides).toHaveLength(1);
    expect(overrides[0].country_id).toBe(SA);
  });

  it('only lists approved distributors at partner registration and gates the partner until its distributor approves', async () => {
    // Distributor B is suspended in Pakistan: it cannot be chosen there.
    const blocked = await register({ registrationType: 'partner', companyLegalName: NAME('Blocked Partner'), fullName: 'Blocked', email: `owner@blocked.${DOMAIN}`, countryId: PK, distributorId: (await orgOwner(DIST_B)).partnerOrgId! });
    expect('error' in blocked && blocked.fieldErrors?.distributorId).toBeTruthy();

    // A partner must pick a distributor where one is approved.
    const missing = await register({ registrationType: 'partner', companyLegalName: NAME('No Distributor'), fullName: 'Nobody', email: `owner@none.${DOMAIN}`, countryId: PK });
    expect('error' in missing && missing.error).toContain('authorized distributor');

    const ok = await register({ registrationType: 'partner', companyLegalName: PARTNER_1, fullName: 'Owner One', email: `owner@p1.${DOMAIN}`, countryId: PK, distributorId: (await orgOwner(DIST_A)).partnerOrgId! });
    expect(ok).toEqual({ redirect: '/partner-portal' });

    const p1 = await prisma.partnerOrganization.findFirstOrThrow({ where: { display_name: PARTNER_1 } });
    expect(p1).toMatchObject({ country_id: PK, affiliation_status: 'pending' });
    expect(await prisma.notification.count({ where: { partner_organization_id: (await orgOwner(DIST_A)).partnerOrgId, title: 'New partner registration' } })).toBe(1);

    await signInAs(await orgOwner(PARTNER_1));
    expect(await redirectOf(requirePartnerSession())).toBe('/partner-portal/account-status');
  });

  it('lets only the chosen distributor approve its partner', async () => {
    const p1 = await prisma.partnerOrganization.findFirstOrThrow({ where: { display_name: PARTNER_1 } });

    await signInAs(await orgOwner(DIST_B));
    expect((await decidePartnerAction(form({ partnerId: p1.id, decision: 'approve' }))).error).toBe('Partner registration not found.');

    await signInAs(await orgOwner(DIST_A));
    expect((await decidePartnerAction(form({ partnerId: p1.id, decision: 'approve' }))).success).toBe(true);

    await signInAs(await orgOwner(PARTNER_1));
    const session = await requirePartnerSession();
    expect(session.partnerOrgId).toBe(p1.id);
  });

  it('stamps leads and deals with country and distributor and scopes them by role', async () => {
    await signInAs(await orgOwner(PARTNER_1));
    const lead = await registerLeadAction(
      form({ company: 'Karachi Bank', contactFirstName: 'Ali', contactLastName: 'Khan', contactEmail: `ali@bank.${DOMAIN}`, customerCountry: 'Pakistan' })
    );
    expect(lead.success).toBe(true);
    expect((await registerLeadAction(form({ company: 'X Co', contactFirstName: 'A', contactLastName: 'B', contactEmail: `a@x.${DOMAIN}`, customerCountry: 'Pakistan', assignToPartnerId: 'anything' }))).error).toBe(
      'Only distributors can route leads to partners.'
    );

    const dealRedirect = await redirectOf(
      submitDealRegistrationAction(
        undefined,
        form({
          customerLegalName: 'Karachi Bank Ltd',
          customerDomain: `bank-${RUN}.example`,
          customerCountry: 'Pakistan',
          customerContactName: 'Ali Khan',
          customerContactEmail: `ali@bank-${RUN}.example`,
          // The wizard always posts its optional fields (empty when unused).
          customerIndustry: '',
          customerContactPhone: '',
          productInterest: 'OmniPriv AI-PAM',
          deploymentType: 'cloud',
          estimatedDealValue: '50000',
          declarationConfirmed: 'on',
        })
      )
    );
    expect(dealRedirect).toMatch(/^\/partner-portal\/deals\/.+\?submitted=true$/);

    const distA = (await orgOwner(DIST_A)).partnerOrgId!;
    const distB = (await orgOwner(DIST_B)).partnerOrgId!;
    const p1 = await prisma.partnerOrganization.findFirstOrThrow({ where: { display_name: PARTNER_1 } });
    const savedLead = await prisma.lead.findUniqueOrThrow({ where: { id: lead.leadId! } });
    expect(savedLead).toMatchObject({ country_id: PK, distributor_organization_id: distA, owner_organization_id: p1.id });
    const deal = await prisma.dealRegistration.findFirstOrThrow({ where: { partner_organization_id: p1.id } });
    expect(deal).toMatchObject({ country_id: PK, distributor_organization_id: distA });

    // Distributor A sees its partner's records in Pakistan; distributor B does not.
    expect(await prisma.dealRegistration.count({ where: { AND: [dealScopeWhere({ kind: 'distributor', organizationId: distA, countryId: PK }), { id: deal.id }] } })).toBe(1);
    expect(await prisma.dealRegistration.count({ where: { AND: [dealScopeWhere({ kind: 'distributor', organizationId: distB, countryId: MY }), { id: deal.id }] } })).toBe(0);
    // The Pakistan manager sees the lead; the Malaysia manager does not.
    expect(await prisma.lead.count({ where: { AND: [leadScopeWhere({ kind: 'country', countryIds: [PK] }), { id: savedLead.id }] } })).toBe(1);
    expect(await prisma.lead.count({ where: { AND: [leadScopeWhere({ kind: 'country', countryIds: [MY] }), { id: savedLead.id }] } })).toBe(0);

    const perf = await distributorPerformance({ kind: 'country', countryIds: [PK] });
    expect(perf.find((r) => r.id === distA)).toMatchObject({ partners: 1, deals: 1, leads: 1, pipelineValue: 50000 });
    expect((await distributorPerformance({ kind: 'country', countryIds: [MY] })).find((r) => r.id === distA)).toBeUndefined();
  });

  it('handles country expansion requests from distributors', async () => {
    await signInAs(await orgOwner(DIST_A));
    expect((await requestCountryAction(form({ countryId: AE }))).success).toBe(true);
    expect(await assignmentOf(DIST_A, AE)).toMatchObject({ status: 'pending', is_primary: false, requires_global_admin_approval: true });
    expect((await requestCountryAction(form({ countryId: AE }))).error).toContain('already have a request');
  });

  it('keeps notifications private and marks them read', async () => {
    const cmPk = await prisma.user.findUniqueOrThrow({ where: { email: CM_PK_EMAIL } });
    const cmNote = await prisma.notification.findFirstOrThrow({ where: { user_id: cmPk.id } });

    // A distributor cannot mark a country manager's notification (no cross-user access).
    await signInAs(await orgOwner(DIST_A));
    expect((await markNotificationReadAction(form({ notificationId: cmNote.id }))).error).toBe('Notification not found.');

    await signInAs(await staffUser(CM_PK_EMAIL));
    expect(await prisma.notification.count({ where: { user_id: cmPk.id, is_read: false } })).toBeGreaterThan(0);
    await markAllNotificationsReadAction();
    expect(await prisma.notification.count({ where: { user_id: cmPk.id, is_read: false } })).toBe(0);
    const ga = await prisma.user.findUniqueOrThrow({ where: { email: GA_EMAIL } });
    expect(await prisma.notification.count({ where: { user_id: ga.id, is_read: false } })).toBeGreaterThan(0);
  });

  it('keeps legacy partners working and assigns them only through a Global Admin', async () => {
    const owner = await prisma.user.create({
      data: { email: `owner@legacy.${DOMAIN}`, full_name: 'Legacy Owner', password_hash: await hashPassword(PASSWORD) },
    });
    const legacy = await prisma.partnerOrganization.create({
      data: {
        legal_name: LEGACY,
        display_name: LEGACY,
        website: 'legacy.example',
        country: 'Pakistan',
        region: 'Sindh',
        partner_type: 'Reseller',
        memberships: { create: { user_id: owner.id, role: 'partner_owner' } },
      },
    });
    await prisma.dealRegistration.create({
      data: {
        public_reference: `OPR-HT-${RUN}`,
        partner_organization_id: legacy.id,
        submitted_by_user_id: owner.id,
        customer_legal_name: 'Legacy Customer',
        customer_domain: `legacy-${RUN}.example`,
        customer_country: 'Pakistan',
        customer_contact_name: 'C',
        customer_contact_email: `c@legacy-${RUN}.example`,
        product_interest: 'PAM',
        deployment_type: 'cloud',
        status: 'approved',
      },
    });

    // Untouched legacy partner keeps its workspace.
    await signInAs(await orgOwner(LEGACY));
    expect((await requirePartnerSession()).partnerOrgId).toBe(legacy.id);

    await signInAs(await staffUser(CM_PK_EMAIL));
    expect(await redirectOf(assignPartnerHierarchyAction(form({ organizationId: legacy.id, countryId: PK })))).toBe('/channel-admin/access-denied');

    await signInAs(await staffUser(GA_EMAIL));
    const distA = (await orgOwner(DIST_A)).partnerOrgId!;
    const res = await assignPartnerHierarchyAction(form({ organizationId: legacy.id, countryId: PK, distributorId: distA, cascade: 'on' }));
    expect(res.success).toBe(true);
    expect(await prisma.partnerOrganization.findUniqueOrThrow({ where: { id: legacy.id } })).toMatchObject({
      country_id: PK,
      distributor_organization_id: distA,
      affiliation_status: 'approved',
    });
    expect(await prisma.dealRegistration.findFirstOrThrow({ where: { partner_organization_id: legacy.id } })).toMatchObject({
      country_id: PK,
      distributor_organization_id: distA,
    });

    await signInAs(await orgOwner(LEGACY));
    expect((await requirePartnerSession()).partnerOrgId).toBe(legacy.id);
  });

  it('revokes console access immediately when a country manager is deactivated', async () => {
    await signInAs(await staffUser(GA_EMAIL));
    const cmPk = await prisma.user.findUniqueOrThrow({ where: { email: CM_PK_EMAIL } });
    expect((await setCountryManagerActiveAction(form({ userId: cmPk.id, active: 'false' }))).success).toBe(true);

    await signInAs({ userId: cmPk.id, email: cmPk.email, fullName: cmPk.full_name, role: 'country_manager' });
    expect(await redirectOf(requireStaffSession())).toBe('/channel-admin/access-denied?reason=inactive');
  });
});
