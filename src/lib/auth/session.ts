import { cache } from 'react';
import { cookies } from 'next/headers';
import { SignJWT, jwtVerify } from 'jose';
import { redirect } from 'next/navigation';
import { prisma } from '@/lib/db';
import {
  ACCOUNT_STATUS_PATH,
  evaluatePartnerAccess,
  type PartnerAccessDecision,
} from '@/lib/auth/partner-access';
import { normalizeRole, type AppRole } from '@/lib/auth/roles';
import { passwordVersion } from '@/lib/auth/password-token';

/** Clears a session that no longer matches the account (route handler can delete cookies). */
export const SESSION_EXPIRED_PATH = '/api/auth/session-expired';
import type { DataScope } from '@/lib/hierarchy/scope';

export interface SessionUser {
  userId: string;
  email: string;
  fullName: string;
  role: AppRole;
  partnerOrgId?: string;
  partnerOrgName?: string;
  partnerTier?: string;
  membershipRole?: 'partner_owner' | 'partner_member';
  /** Live value from the database on partner guards; not trusted from the token. */
  organizationType?: 'partner' | 'distributor';
  /** Fingerprint of the password the session was created with; a password change ends the session. */
  pwv?: string;
}

const SESSION_COOKIE_NAME = 'omnipriv_pp_session';
const SESSION_EXPIRY_DAYS = 7;

function getSecretKey(): Uint8Array {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) {
    // Never sign or accept sessions with a guessable key in production.
    if (process.env.NODE_ENV === 'production') {
      throw new Error('SESSION_SECRET must be set to at least 32 characters.');
    }
    return new TextEncoder().encode('omnipriv-fallback-development-secret-minimum-32-chars');
  }
  return new TextEncoder().encode(secret);
}

/**
 * Sign session user into a JWT token and set HTTP-only cookie.
 */
export async function createSession(user: SessionUser): Promise<void> {
  const secret = getSecretKey();
  // organizationType is always re-read from the database, never stored.
  const { organizationType: _ignored, ...claims } = user;
  void _ignored;
  const token = await new SignJWT({ ...claims })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(`${SESSION_EXPIRY_DAYS}d`)
    .sign(secret);

  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 60 * 24 * SESSION_EXPIRY_DAYS,
  });
}

/**
 * Read and verify session from HTTP-only cookie. Tokens issued before the
 * Global Admin rename carry role 'channel_admin'; they are normalized here.
 */
export async function getSession(): Promise<SessionUser | null> {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    if (!token) return null;

    const secret = getSecretKey();
    const { payload } = await jwtVerify(token, secret, { algorithms: ['HS256'] });
    const role = normalizeRole(payload.role);
    if (!role) return null;

    return {
      userId: payload.userId as string,
      email: payload.email as string,
      fullName: payload.fullName as string,
      role,
      partnerOrgId: payload.partnerOrgId as string | undefined,
      partnerOrgName: payload.partnerOrgName as string | undefined,
      partnerTier: payload.partnerTier as string | undefined,
      membershipRole: payload.membershipRole as 'partner_owner' | 'partner_member' | undefined,
      pwv: typeof payload.pwv === 'string' ? payload.pwv : undefined,
    };
  } catch {
    return null;
  }
}

/**
 * Destroy the current session cookie.
 */
export async function destroySession(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(SESSION_COOKIE_NAME);
}

/**
 * Authenticated partner identity from the JWT only (no org-status check).
 * Redirects to /sign-in if unauthenticated, or /channel-admin for staff.
 */
async function requirePartnerIdentity(): Promise<SessionUser & { partnerOrgId: string }> {
  const session = await getSession();
  if (!session) {
    redirect('/sign-in');
  }

  if (session.role !== 'partner_user') {
    redirect('/channel-admin');
  }

  if (!session.partnerOrgId) {
    redirect('/sign-in');
  }

  return session as SessionUser & { partnerOrgId: string };
}

/**
 * Live membership + organization state from PostgreSQL, de-duplicated per
 * request (layout and page both call the guard).
 */
const loadPartnerAccess = cache(async (userId: string, partnerOrgId: string) =>
  prisma.partnerMembership.findUnique({
    where: {
      user_id_partner_organization_id: {
        user_id: userId,
        partner_organization_id: partnerOrgId,
      },
    },
    select: {
      role: true,
      user: { select: { is_active: true, password_hash: true } },
      organization: {
        select: {
          status: true,
          display_name: true,
          tier: true,
          organization_type: true,
          distributor_organization_id: true,
          affiliation_status: true,
        },
      },
    },
  })
);

export interface PartnerAccessContext {
  session: SessionUser & { partnerOrgId: string };
  decision: PartnerAccessDecision;
}

/**
 * Partner guard that does NOT require an active organization. Use it only for
 * the account-status page (and the partner layout, which renders no
 * workspace chrome for suspended orgs / revoked access / pending approval).
 * Every other page and server action must use `requirePartnerSession`.
 */
export async function requirePartnerSessionAnyStatus(): Promise<PartnerAccessContext> {
  const session = await requirePartnerIdentity();
  const access = await loadPartnerAccess(session.userId, session.partnerOrgId);
  // The password changed since this session was issued: end the session.
  if (access && session.pwv && passwordVersion(access.user.password_hash) !== session.pwv) {
    redirect(SESSION_EXPIRED_PATH);
  }
  const decision = evaluatePartnerAccess(
    access
      ? {
          orgStatus: access.organization.status,
          userActive: access.user.is_active,
          organizationType: access.organization.organization_type,
          hasDistributor: Boolean(access.organization.distributor_organization_id),
          affiliationStatus: access.organization.affiliation_status,
        }
      : null
  );

  return {
    session: access
      ? {
          ...session,
          membershipRole: access.role,
          partnerOrgName: access.organization.display_name,
          partnerTier: access.organization.tier,
          organizationType: access.organization.organization_type,
        }
      : session,
    decision,
  };
}

/**
 * Enforce partner session guard for server components and actions.
 * Redirects to /sign-in if unauthenticated, /channel-admin for staff, and to
 * the account-status page unless the user still holds a membership in an
 * `active` organization that is allowed to operate (checked against the
 * database, not the JWT). The returned membership role, org name, tier and
 * organization type are the live DB values.
 */
export async function requirePartnerSession(): Promise<SessionUser & { partnerOrgId: string }> {
  const { session, decision } = await requirePartnerSessionAnyStatus();
  if (!decision.allowed) {
    redirect(ACCOUNT_STATUS_PATH);
  }
  return session;
}

/**
 * Live staff record (role, active flag, country assignments), de-duplicated
 * per request. A deactivated or re-scoped country manager loses access on the
 * next request, regardless of the token they hold.
 */
const loadStaffRecord = cache(async (userId: string) =>
  prisma.user.findUnique({
    where: { id: userId },
    select: {
      role: true,
      is_active: true,
      password_hash: true,
      country_manager_assignments: {
        where: { country: { is_active: true } },
        select: { country_id: true },
      },
    },
  })
);

export interface StaffContext {
  session: SessionUser;
  isGlobalAdmin: boolean;
  /** Countries a country manager may see. Empty for Global Admins (they see everything). */
  countryIds: string[];
  /** Data scope for every query this staff member runs. */
  scope: DataScope;
}

/**
 * Guard for console pages and actions shared by Global Admins and Country
 * Managers. Country managers get a country scope taken from the database.
 */
export async function requireStaffSession(): Promise<StaffContext> {
  const session = await getSession();
  if (!session) {
    redirect('/channel-admin/login');
  }
  if (session.role === 'partner_user') {
    redirect('/channel-admin/access-denied');
  }

  const record = await loadStaffRecord(session.userId);
  const liveRole = normalizeRole(record?.role);
  if (!record || !record.is_active || liveRole !== session.role) {
    redirect('/channel-admin/access-denied?reason=inactive');
  }
  // The password changed since this session was issued: end the session.
  if (session.pwv && passwordVersion(record.password_hash) !== session.pwv) {
    redirect(`${SESSION_EXPIRED_PATH}?to=console`);
  }

  if (liveRole === 'global_admin') {
    return { session, isGlobalAdmin: true, countryIds: [], scope: { kind: 'global' } };
  }

  const countryIds = record.country_manager_assignments.map((a) => a.country_id);
  return { session, isGlobalAdmin: false, countryIds, scope: { kind: 'country', countryIds } };
}

/**
 * Global Admin guard (the former Channel Admin guard). Country managers and
 * partners are sent to the in-app 403 screen.
 */
export async function requireAdminSession(): Promise<SessionUser> {
  const ctx = await requireStaffSession();
  if (!ctx.isGlobalAdmin) {
    redirect('/channel-admin/access-denied');
  }
  return ctx.session;
}

/** Alias that reads better in new code. */
export const requireGlobalAdminSession = requireAdminSession;
