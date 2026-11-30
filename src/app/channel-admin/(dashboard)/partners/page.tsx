import React from 'react';
import Link from 'next/link';
import { Prisma } from '@prisma/client';
import { Building2 } from 'lucide-react';
import { requireStaffSession } from '@/lib/auth/session';
import { prisma } from '@/lib/db';
import { countryScopeWhere, narrowToCountry, partnerOrgScopeWhere } from '@/lib/hierarchy/scope';
import { AFFILIATION_STATUS_LABELS } from '@/lib/hierarchy/approval-rules';
import { OrgStatusBadge } from '@/components/ui/badge';
import {
  AffiliationStatusBadge,
  DataTable,
  EmptyState,
  FilterBar,
  PAGE_SIZE,
  PageHeader,
  Pagination,
  formatDate,
  parsePage,
  tdClass,
  thClass,
} from '@/components/hierarchy/ui';
import { ChannelAdminPartnersClient } from './partners-client';

export const dynamic = 'force-dynamic';

const AFFILIATION_FILTERS = ['direct', 'pending', 'approved', 'rejected', 'suspended'] as const;

export default async function ChannelAdminPartnersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; country?: string; type?: string; affiliation?: string; distributor?: string; page?: string }>;
}) {
  const staff = await requireStaffSession();
  const sp = await searchParams;
  const page = parsePage(sp.page);
  const search = sp.q?.trim().slice(0, 100);
  const affiliation = AFFILIATION_FILTERS.includes(sp.affiliation as (typeof AFFILIATION_FILTERS)[number]) ? sp.affiliation : undefined;
  const scope = narrowToCountry(staff.scope, sp.country);

  // Global Admins see every organization (partners and distributors, with or
  // without a country); country managers only partners in their countries.
  const typeFilter = staff.isGlobalAdmin && (sp.type === 'partner' || sp.type === 'distributor') ? sp.type : undefined;
  const base: Prisma.PartnerOrganizationWhereInput = staff.isGlobalAdmin
    ? {
        ...(sp.country ? { country_id: sp.country } : {}),
        ...(typeFilter ? { organization_type: typeFilter } : {}),
      }
    : partnerOrgScopeWhere(scope);

  const where: Prisma.PartnerOrganizationWhereInput = {
    AND: [
      base,
      search
        ? {
            OR: [
              { display_name: { contains: search, mode: 'insensitive' } },
              { legal_name: { contains: search, mode: 'insensitive' } },
              { website: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {},
      affiliation === 'direct'
        ? { organization_type: 'partner', distributor_organization_id: null }
        : affiliation
          ? { affiliation_status: affiliation as 'pending' | 'approved' | 'rejected' | 'suspended' }
          : {},
      sp.distributor ? { distributor_organization_id: sp.distributor } : {},
    ],
  };

  const [countryOptions, distributorOptions, total] = await Promise.all([
    prisma.country.findMany({ where: countryScopeWhere(staff.scope), select: { id: true, name: true }, orderBy: { name: 'asc' } }),
    prisma.partnerOrganization.findMany({
      where: {
        organization_type: 'distributor',
        ...(staff.isGlobalAdmin ? {} : { distributor_countries: { some: { country_id: { in: staff.countryIds } } } }),
      },
      select: { id: true, display_name: true },
      orderBy: { display_name: 'asc' },
    }),
    prisma.partnerOrganization.count({ where }),
  ]);

  const filters = (
    <FilterBar
      action="/channel-admin/partners"
      query={search}
      searchPlaceholder="Search by name or website"
      selects={[
        { name: 'country', label: 'Country', value: sp.country, options: countryOptions.map((c) => ({ value: c.id, label: c.name })) },
        { name: 'distributor', label: 'Distributor', value: sp.distributor, options: distributorOptions.map((d) => ({ value: d.id, label: d.display_name })) },
        {
          name: 'affiliation',
          label: 'Approval',
          value: affiliation,
          options: [
            { value: 'direct', label: 'Direct OmniPriv partner' },
            ...(['pending', 'approved', 'rejected', 'suspended'] as const).map((s) => ({ value: s, label: AFFILIATION_STATUS_LABELS[s] })),
          ],
        },
        ...(staff.isGlobalAdmin
          ? [
              {
                name: 'type',
                label: 'Type',
                value: typeFilter,
                options: [
                  { value: 'partner', label: 'Partners' },
                  { value: 'distributor', label: 'Distributors' },
                ],
              },
            ]
          : []),
      ]}
    />
  );
  const pagination = (
    <Pagination
      basePath="/channel-admin/partners"
      params={{ q: search, country: sp.country, type: typeFilter, affiliation, distributor: sp.distributor }}
      page={page}
      total={total}
    />
  );

  if (staff.isGlobalAdmin) {
    const partners = await prisma.partnerOrganization.findMany({
      where,
      include: {
        operating_country: { select: { name: true } },
        distributor: { select: { id: true, display_name: true } },
        memberships: {
          include: {
            user: {
              select: {
                full_name: true,
                email: true,
                role: true,
                _count: { select: { memberships: true } },
              },
            },
          },
        },
        deals: {
          select: { estimated_deal_value: true, status: true },
        },
        _count: {
          select: {
            memberships: true,
            deals: true,
            lead_assignments: true,
            renewals: true,
            commercial_requests: true,
            support_tickets: true,
            product_licenses: true,
          },
        },
      },
      orderBy: { created_at: 'desc' },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    });
    return <ChannelAdminPartnersClient partners={partners} toolbar={filters} footer={pagination} />;
  }

  // Country manager: read-only, scoped to their countries.
  const partners = await prisma.partnerOrganization.findMany({
    where,
    select: {
      id: true,
      display_name: true,
      website: true,
      tier: true,
      status: true,
      affiliation_status: true,
      created_at: true,
      operating_country: { select: { name: true } },
      distributor: { select: { id: true, display_name: true } },
      _count: { select: { deals: true, owned_leads: true, lead_assignments: true } },
    },
    orderBy: { created_at: 'desc' },
    skip: (page - 1) * PAGE_SIZE,
    take: PAGE_SIZE,
  });

  return (
    <div className="space-y-6">
      <PageHeader icon={Building2} title="Partners" description="Partners registered in your countries and the distributor each belongs to." />
      {filters}
      {partners.length === 0 ? (
        <div className="border border-slate-800 rounded-xl bg-slate-900/50">
          <EmptyState icon={Building2} title="No partners match" description="Partners appear here when they register under a distributor in one of your countries." />
        </div>
      ) : (
        <DataTable
          head={
            <>
              <th className={thClass}>Partner</th>
              <th className={thClass}>Country</th>
              <th className={thClass}>Distributor</th>
              <th className={thClass}>Approval</th>
              <th className={`${thClass} text-right`}>Deals / leads</th>
              <th className={thClass}>Account</th>
            </>
          }
        >
          {partners.map((p) => (
            <tr key={p.id} className="hover:bg-slate-800/40">
              <td className={tdClass}>
                <Link href={`/channel-admin/partners/${p.id}`} className="font-semibold text-slate-100 hover:text-cyan-400">
                  {p.display_name}
                </Link>
                <div className="text-slate-500">{p.website} · {p.tier} · since {formatDate(p.created_at)}</div>
              </td>
              <td className={tdClass}>{p.operating_country?.name ?? '—'}</td>
              <td className={tdClass}>
                {p.distributor ? (
                  <Link href={`/channel-admin/distributors/${p.distributor.id}`} className="hover:text-cyan-400">
                    {p.distributor.display_name}
                  </Link>
                ) : (
                  'Direct'
                )}
              </td>
              <td className={tdClass}><AffiliationStatusBadge status={p.affiliation_status} /></td>
              <td className={`${tdClass} text-right tabular-nums`}>
                {p._count.deals} / {p._count.owned_leads + p._count.lead_assignments}
              </td>
              <td className={tdClass}><OrgStatusBadge status={p.status} size="sm" /></td>
            </tr>
          ))}
        </DataTable>
      )}
      {pagination}
    </div>
  );
}
