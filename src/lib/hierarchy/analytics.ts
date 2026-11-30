import 'server-only';
import { DealStatus, Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import {
  countryScopeWhere,
  dealScopeWhere,
  distributorCountryScopeWhere,
  distributorOrgScopeWhere,
  leadScopeWhere,
  partnerOrgScopeWhere,
  type DataScope,
} from '@/lib/hierarchy/scope';

/**
 * Live hierarchy metrics. Every query is built from a `DataScope`, so a
 * country manager's or distributor's numbers can only ever include records
 * they are allowed to see. No cached or synthetic figures.
 */

const PIPELINE_STATUSES: DealStatus[] = [DealStatus.awaiting_approval, DealStatus.approved];

export interface PerformanceRow {
  id: string;
  name: string;
  distributors?: number;
  partners: number;
  leads: number;
  deals: number;
  pipelineValue: number;
  wonValue: number;
  wonDeals: number;
}

function sumOf(v: { _sum: { estimated_deal_value: number | null } } | undefined) {
  return v?._sum.estimated_deal_value ?? 0;
}

export async function hierarchyTotals(scope: DataScope) {
  const [countries, managers, distributors, partners, leads, deals, pendingDistributorApprovals, awaitingGlobalAdmin, pendingPartnerApprovals] =
    await Promise.all([
      prisma.country.count({ where: { ...countryScopeWhere(scope), is_active: true } }),
      scope.kind === 'global'
        ? prisma.user.count({ where: { role: 'country_manager', is_active: true } })
        : Promise.resolve(0),
      prisma.partnerOrganization.count({ where: distributorOrgScopeWhere(scope) }),
      prisma.partnerOrganization.count({ where: partnerOrgScopeWhere(scope) }),
      prisma.lead.count({ where: leadScopeWhere(scope) }),
      prisma.dealRegistration.count({ where: dealScopeWhere(scope) }),
      prisma.distributorCountry.count({
        where: { ...distributorCountryScopeWhere(scope), status: { in: ['pending', 'under_review'] } },
      }),
      prisma.distributorCountry.count({
        where: { ...distributorCountryScopeWhere(scope), status: 'awaiting_global_admin_approval' },
      }),
      prisma.partnerOrganization.count({ where: { ...partnerOrgScopeWhere(scope), affiliation_status: 'pending' } }),
    ]);
  return {
    countries,
    managers,
    distributors,
    partners,
    leads,
    deals,
    pendingDistributorApprovals,
    awaitingGlobalAdmin,
    pendingPartnerApprovals,
  };
}

/** Per-country performance for the countries the scope can see (only countries with any activity). */
export async function countryPerformance(scope: DataScope): Promise<PerformanceRow[]> {
  const dealWhere = dealScopeWhere(scope);
  const [deals, pipeline, won, leads, partners, distributors] = await Promise.all([
    prisma.dealRegistration.groupBy({ by: ['country_id'], where: { AND: [dealWhere, { country_id: { not: null } }] }, _count: { _all: true } }),
    prisma.dealRegistration.groupBy({
      by: ['country_id'],
      where: { AND: [dealWhere, { country_id: { not: null }, status: { in: PIPELINE_STATUSES } }] },
      _sum: { estimated_deal_value: true },
    }),
    prisma.dealRegistration.groupBy({
      by: ['country_id'],
      where: { AND: [dealWhere, { country_id: { not: null }, status: DealStatus.closed_won }] },
      _sum: { estimated_deal_value: true },
      _count: { _all: true },
    }),
    prisma.lead.groupBy({ by: ['country_id'], where: { AND: [leadScopeWhere(scope), { country_id: { not: null } }] }, _count: { _all: true } }),
    prisma.partnerOrganization.groupBy({
      by: ['country_id'],
      where: { AND: [partnerOrgScopeWhere(scope), { country_id: { not: null } }] },
      _count: { _all: true },
    }),
    prisma.distributorCountry.groupBy({
      by: ['country_id'],
      where: { ...distributorCountryScopeWhere(scope), status: 'approved' },
      _count: { _all: true },
    }),
  ]);

  const ids = new Set<string>();
  for (const list of [deals, leads, partners, distributors]) for (const r of list) if (r.country_id) ids.add(r.country_id);
  if (ids.size === 0) return [];

  const countries = await prisma.country.findMany({
    where: { AND: [countryScopeWhere(scope), { id: { in: [...ids] } }] },
    select: { id: true, name: true },
  });
  const by = <T extends { country_id: string | null }>(list: T[], id: string) => list.find((r) => r.country_id === id);

  return countries
    .map((c) => ({
      id: c.id,
      name: c.name,
      distributors: by(distributors, c.id)?._count._all ?? 0,
      partners: by(partners, c.id)?._count._all ?? 0,
      leads: by(leads, c.id)?._count._all ?? 0,
      deals: by(deals, c.id)?._count._all ?? 0,
      pipelineValue: sumOf(by(pipeline, c.id)),
      wonValue: sumOf(by(won, c.id)),
      wonDeals: by(won, c.id)?._count._all ?? 0,
    }))
    .sort((a, b) => b.pipelineValue + b.wonValue - (a.pipelineValue + a.wonValue) || a.name.localeCompare(b.name));
}

/**
 * Per-distributor performance. Country managers see only the activity inside
 * their countries (each count is filtered by the same country scope).
 */
export async function distributorPerformance(scope: DataScope, countryId?: string | null): Promise<PerformanceRow[]> {
  const countryFilter: { country_id?: string | { in: string[] } } = countryId ? { country_id: countryId } : {};
  const dealWhere: Prisma.DealRegistrationWhereInput = { AND: [dealScopeWhere(scope), countryFilter, { distributor_organization_id: { not: null } }] };
  const leadWhere: Prisma.LeadWhereInput = { AND: [leadScopeWhere(scope), countryFilter, { distributor_organization_id: { not: null } }] };
  const partnerWhere: Prisma.PartnerOrganizationWhereInput = {
    AND: [partnerOrgScopeWhere(scope), countryFilter, { distributor_organization_id: { not: null } }],
  };

  const [distributors, deals, pipeline, won, leads, partners] = await Promise.all([
    prisma.partnerOrganization.findMany({
      where: {
        AND: [
          distributorOrgScopeWhere(scope),
          countryId ? { distributor_countries: { some: { country_id: countryId } } } : {},
        ],
      },
      select: { id: true, display_name: true },
      orderBy: { display_name: 'asc' },
      take: 500,
    }),
    prisma.dealRegistration.groupBy({ by: ['distributor_organization_id'], where: dealWhere, _count: { _all: true } }),
    prisma.dealRegistration.groupBy({
      by: ['distributor_organization_id'],
      where: { AND: [dealWhere, { status: { in: PIPELINE_STATUSES } }] },
      _sum: { estimated_deal_value: true },
    }),
    prisma.dealRegistration.groupBy({
      by: ['distributor_organization_id'],
      where: { AND: [dealWhere, { status: DealStatus.closed_won }] },
      _sum: { estimated_deal_value: true },
      _count: { _all: true },
    }),
    prisma.lead.groupBy({ by: ['distributor_organization_id'], where: leadWhere, _count: { _all: true } }),
    prisma.partnerOrganization.groupBy({ by: ['distributor_organization_id'], where: partnerWhere, _count: { _all: true } }),
  ]);
  const by = <T extends { distributor_organization_id: string | null }>(list: T[], id: string) =>
    list.find((r) => r.distributor_organization_id === id);

  return distributors
    .map((d) => ({
      id: d.id,
      name: d.display_name,
      partners: by(partners, d.id)?._count._all ?? 0,
      leads: by(leads, d.id)?._count._all ?? 0,
      deals: by(deals, d.id)?._count._all ?? 0,
      pipelineValue: sumOf(by(pipeline, d.id)),
      wonValue: sumOf(by(won, d.id)),
      wonDeals: by(won, d.id)?._count._all ?? 0,
    }))
    .sort((a, b) => b.pipelineValue + b.wonValue - (a.pipelineValue + a.wonValue) || a.name.localeCompare(b.name));
}

/** Per-partner performance inside a distributor's active country. */
export async function partnerPerformance(scope: Extract<DataScope, { kind: 'distributor' }>): Promise<PerformanceRow[]> {
  const partners = await prisma.partnerOrganization.findMany({
    where: partnerOrgScopeWhere(scope),
    select: { id: true, display_name: true },
    orderBy: { display_name: 'asc' },
  });
  if (partners.length === 0) return [];
  const ids = partners.map((p) => p.id);
  const dealWhere: Prisma.DealRegistrationWhereInput = { ...dealScopeWhere(scope), partner_organization_id: { in: ids } };

  const [deals, pipeline, won, ownLeads, assigned] = await Promise.all([
    prisma.dealRegistration.groupBy({ by: ['partner_organization_id'], where: dealWhere, _count: { _all: true } }),
    prisma.dealRegistration.groupBy({
      by: ['partner_organization_id'],
      where: { ...dealWhere, status: { in: PIPELINE_STATUSES } },
      _sum: { estimated_deal_value: true },
    }),
    prisma.dealRegistration.groupBy({
      by: ['partner_organization_id'],
      where: { ...dealWhere, status: DealStatus.closed_won },
      _sum: { estimated_deal_value: true },
      _count: { _all: true },
    }),
    prisma.lead.groupBy({
      by: ['owner_organization_id'],
      where: { ...leadScopeWhere(scope), owner_organization_id: { in: ids } },
      _count: { _all: true },
    }),
    prisma.leadAssignment.groupBy({
      by: ['partner_organization_id'],
      where: { partner_organization_id: { in: ids }, lead: leadScopeWhere(scope) },
      _count: { _all: true },
    }),
  ]);
  const by = <T extends { partner_organization_id: string }>(list: T[], id: string) =>
    list.find((r) => r.partner_organization_id === id);

  return partners
    .map((p) => ({
      id: p.id,
      name: p.display_name,
      partners: 0,
      leads: (ownLeads.find((r) => r.owner_organization_id === p.id)?._count._all ?? 0) + (by(assigned, p.id)?._count._all ?? 0),
      deals: by(deals, p.id)?._count._all ?? 0,
      pipelineValue: sumOf(by(pipeline, p.id)),
      wonValue: sumOf(by(won, p.id)),
      wonDeals: by(won, p.id)?._count._all ?? 0,
    }))
    .sort((a, b) => b.pipelineValue + b.wonValue - (a.pipelineValue + a.wonValue) || a.name.localeCompare(b.name));
}

/** Pipeline / won totals for a scope (dashboard headline figures). */
export async function dealValueTotals(scope: DataScope) {
  const where = dealScopeWhere(scope);
  const [pipeline, won] = await Promise.all([
    prisma.dealRegistration.aggregate({ where: { ...where, status: { in: PIPELINE_STATUSES } }, _sum: { estimated_deal_value: true } }),
    prisma.dealRegistration.aggregate({ where: { ...where, status: DealStatus.closed_won }, _sum: { estimated_deal_value: true }, _count: { _all: true } }),
  ]);
  return {
    pipelineValue: pipeline._sum.estimated_deal_value ?? 0,
    wonValue: won._sum.estimated_deal_value ?? 0,
    wonDeals: won._count._all,
  };
}

export { toCsv } from '@/lib/utils/csv';
