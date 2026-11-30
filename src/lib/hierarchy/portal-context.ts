import 'server-only';
import { cache } from 'react';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { prisma } from '@/lib/db';
import { requirePartnerSession, type SessionUser } from '@/lib/auth/session';
import { pickActiveCountryId, type DataScope } from '@/lib/hierarchy/scope';
import { assignmentGrantsAccess, type AssignmentStatus } from '@/lib/hierarchy/approval-rules';

/**
 * Hierarchy context for the partner portal (partners and distributors).
 * Everything here is read from the database for the signed-in organization;
 * the only client input is the distributor's preferred country (a cookie),
 * which is accepted only if that country is currently approved.
 */

export const ACTIVE_COUNTRY_COOKIE = 'omnipriv_pp_country';

export interface CountryRef {
  id: string;
  name: string;
  iso_code: string;
}

export interface DistributorAssignmentRow {
  id: string;
  country: CountryRef & { is_active: boolean };
  is_primary: boolean;
  status: AssignmentStatus;
  requires_global_admin_approval: boolean;
  country_manager_status: string;
  global_admin_status: string;
  rejection_reason: string | null;
  status_reason: string | null;
  approved_at: Date | null;
  created_at: Date;
}

const loadDistributorAssignments = cache(async (organizationId: string) =>
  prisma.distributorCountry.findMany({
    where: { distributor_organization_id: organizationId },
    select: {
      id: true,
      is_primary: true,
      status: true,
      requires_global_admin_approval: true,
      country_manager_status: true,
      global_admin_status: true,
      rejection_reason: true,
      status_reason: true,
      approved_at: true,
      created_at: true,
      country: { select: { id: true, name: true, iso_code: true, is_active: true } },
    },
    orderBy: [{ is_primary: 'desc' }, { created_at: 'asc' }],
  })
);

export interface DistributorContext {
  session: SessionUser & { partnerOrgId: string };
  assignments: DistributorAssignmentRow[];
  /** Approved assignments in active countries: the only countries this distributor may operate in. */
  approvedCountries: CountryRef[];
  activeCountry: CountryRef | null;
  /** Data scope for the active country; null when no country is approved yet. */
  scope: DataScope | null;
}

async function buildDistributorContext(session: SessionUser & { partnerOrgId: string }): Promise<DistributorContext> {
  const assignments = await loadDistributorAssignments(session.partnerOrgId);
  const approved = assignments.filter((a) => assignmentGrantsAccess(a.status) && a.country.is_active);
  const approvedCountries = approved.map((a) => ({ id: a.country.id, name: a.country.name, iso_code: a.country.iso_code }));

  const cookieStore = await cookies();
  const preferred = cookieStore.get(ACTIVE_COUNTRY_COOKIE)?.value;
  const primary = assignments.find((a) => a.is_primary)?.country.id;
  const activeId = pickActiveCountryId(
    approvedCountries.map((c) => c.id),
    preferred,
    primary
  );
  const activeCountry = approvedCountries.find((c) => c.id === activeId) ?? null;

  return {
    session,
    assignments,
    approvedCountries,
    activeCountry,
    scope: activeCountry
      ? { kind: 'distributor', organizationId: session.partnerOrgId, countryId: activeCountry.id }
      : null,
  };
}

/** Distributor context, or null when the signed-in organization is not a distributor. */
export async function getDistributorContext(
  session: SessionUser & { partnerOrgId: string }
): Promise<DistributorContext | null> {
  if (session.organizationType !== 'distributor') return null;
  return buildDistributorContext(session);
}

/**
 * Guard for distributor-only pages and actions. By default the distributor
 * must have at least one approved country (pending distributors are sent to
 * the Countries page, where they can follow their approval status).
 */
export async function requireDistributorSession(): Promise<
  DistributorContext & { activeCountry: CountryRef; scope: DataScope }
>;
export async function requireDistributorSession(options: { allowNoCountry: true }): Promise<DistributorContext>;
export async function requireDistributorSession(options?: { allowNoCountry?: boolean }): Promise<DistributorContext> {
  const session = await requirePartnerSession();
  if (session.organizationType !== 'distributor') {
    redirect('/partner-portal');
  }
  const ctx = await buildDistributorContext(session);
  if (!options?.allowNoCountry && !ctx.activeCountry) {
    redirect('/partner-portal/countries');
  }
  return ctx;
}

export interface PartnerHierarchyInfo {
  country: CountryRef | null;
  distributor: { id: string; display_name: string } | null;
  affiliation_status: string | null;
  affiliation_rejection_reason: string | null;
}

export const loadPartnerHierarchyInfo = cache(async (organizationId: string): Promise<PartnerHierarchyInfo> => {
  const org = await prisma.partnerOrganization.findUnique({
    where: { id: organizationId },
    select: {
      affiliation_status: true,
      affiliation_rejection_reason: true,
      operating_country: { select: { id: true, name: true, iso_code: true } },
      distributor: { select: { id: true, display_name: true } },
    },
  });
  return {
    country: org?.operating_country ?? null,
    distributor: org?.distributor ?? null,
    affiliation_status: org?.affiliation_status ?? null,
    affiliation_rejection_reason: org?.affiliation_rejection_reason ?? null,
  };
});

/**
 * Data scope for a portal page: a distributor sees its active country, a
 * partner sees its own organization. Distributors without an approved
 * country get null (callers render the "no approved country" state).
 */
export async function getPortalScope(session: SessionUser & { partnerOrgId: string }): Promise<{
  scope: DataScope | null;
  distributor: DistributorContext | null;
}> {
  const distributor = await getDistributorContext(session);
  if (distributor) return { scope: distributor.scope, distributor };
  return { scope: { kind: 'partner', organizationId: session.partnerOrgId }, distributor: null };
}

/**
 * Channel country + distributor to stamp on a deal or lead created by the
 * signed-in organization. Distributors use their active country; partners
 * use their operating country and their distributor (both NULL on legacy
 * direct partners until a Global Admin assigns them).
 */
export async function channelStampForOrganization(
  session: SessionUser & { partnerOrgId: string }
): Promise<{ country_id: string | null; distributor_organization_id: string | null }> {
  const distributor = await getDistributorContext(session);
  if (distributor) {
    return {
      country_id: distributor.activeCountry?.id ?? null,
      distributor_organization_id: session.partnerOrgId,
    };
  }
  const org = await prisma.partnerOrganization.findUnique({
    where: { id: session.partnerOrgId },
    select: { country_id: true, distributor_organization_id: true },
  });
  return {
    country_id: org?.country_id ?? null,
    distributor_organization_id: org?.distributor_organization_id ?? null,
  };
}
