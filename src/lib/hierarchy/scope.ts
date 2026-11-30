import type { Prisma } from '@prisma/client';

/**
 * Data scopes for the Global Admin → Country Manager → Distributor → Partner
 * hierarchy. Every list, count, report and export builds its WHERE clause
 * from one of these, so the visibility rules live in exactly one place.
 *
 * Scopes are always derived on the server from the session and the database
 * (never from request input). A country scope with no countries matches
 * nothing (fail closed).
 */
export type DataScope =
  | { kind: 'global' }
  | { kind: 'country'; countryIds: string[] }
  | { kind: 'distributor'; organizationId: string; countryId: string }
  | { kind: 'partner'; organizationId: string };

/**
 * Pick the distributor's active country: the one it selected if that country
 * is still approved, else its primary country if approved, else the first
 * approved one. Returns null when no country is approved (no access).
 */
export function pickActiveCountryId(
  approvedCountryIds: string[],
  preferredCountryId: string | null | undefined,
  primaryCountryId: string | null | undefined
): string | null {
  if (approvedCountryIds.length === 0) return null;
  if (preferredCountryId && approvedCountryIds.includes(preferredCountryId)) return preferredCountryId;
  if (primaryCountryId && approvedCountryIds.includes(primaryCountryId)) return primaryCountryId;
  return approvedCountryIds[0];
}

/** Narrow a global / country scope further to one country, if allowed. */
export function narrowToCountry(scope: DataScope, countryId: string | null | undefined): DataScope {
  if (!countryId) return scope;
  if (scope.kind === 'global') return { kind: 'country', countryIds: [countryId] };
  if (scope.kind === 'country') {
    return {
      kind: 'country',
      countryIds: scope.countryIds.includes(countryId) ? [countryId] : [],
    };
  }
  return scope;
}

/** True when the scope may see records of this country. */
export function scopeCoversCountry(scope: DataScope, countryId: string | null | undefined): boolean {
  switch (scope.kind) {
    case 'global':
      return true;
    case 'country':
      return Boolean(countryId) && scope.countryIds.includes(countryId as string);
    case 'distributor':
      return countryId === scope.countryId;
    case 'partner':
      return false;
  }
}

export function dealScopeWhere(scope: DataScope): Prisma.DealRegistrationWhereInput {
  switch (scope.kind) {
    case 'global':
      return {};
    case 'country':
      return { country_id: { in: scope.countryIds } };
    case 'distributor':
      return { distributor_organization_id: scope.organizationId, country_id: scope.countryId };
    case 'partner':
      return { partner_organization_id: scope.organizationId };
  }
}

export function leadScopeWhere(scope: DataScope): Prisma.LeadWhereInput {
  switch (scope.kind) {
    case 'global':
      return {};
    case 'country':
      return { country_id: { in: scope.countryIds } };
    case 'distributor':
      return { distributor_organization_id: scope.organizationId, country_id: scope.countryId };
    case 'partner':
      return {
        OR: [
          { owner_organization_id: scope.organizationId },
          { assignments: { some: { partner_organization_id: scope.organizationId } } },
        ],
      };
  }
}

/** Partner organizations (organization_type = partner) visible to the scope. */
export function partnerOrgScopeWhere(scope: DataScope): Prisma.PartnerOrganizationWhereInput {
  switch (scope.kind) {
    case 'global':
      return { organization_type: 'partner' };
    case 'country':
      return { organization_type: 'partner', country_id: { in: scope.countryIds } };
    case 'distributor':
      return {
        organization_type: 'partner',
        distributor_organization_id: scope.organizationId,
        country_id: scope.countryId,
      };
    case 'partner':
      return { organization_type: 'partner', id: scope.organizationId };
  }
}

/** Distributor organizations visible to the scope. */
export function distributorOrgScopeWhere(scope: DataScope): Prisma.PartnerOrganizationWhereInput {
  switch (scope.kind) {
    case 'global':
      return { organization_type: 'distributor' };
    case 'country':
      return {
        organization_type: 'distributor',
        distributor_countries: { some: { country_id: { in: scope.countryIds } } },
      };
    case 'distributor':
      return { organization_type: 'distributor', id: scope.organizationId };
    case 'partner':
      return { id: { in: [] } };
  }
}

/** Distributor-country assignments visible to the scope. */
export function distributorCountryScopeWhere(scope: DataScope): Prisma.DistributorCountryWhereInput {
  switch (scope.kind) {
    case 'global':
      return {};
    case 'country':
      return { country_id: { in: scope.countryIds } };
    case 'distributor':
      return { distributor_organization_id: scope.organizationId };
    case 'partner':
      return { id: { in: [] } };
  }
}

/** Countries visible to the scope. */
export function countryScopeWhere(scope: DataScope): Prisma.CountryWhereInput {
  switch (scope.kind) {
    case 'global':
      return {};
    case 'country':
      return { id: { in: scope.countryIds } };
    case 'distributor':
      return { id: scope.countryId };
    case 'partner':
      return { id: { in: [] } };
  }
}
