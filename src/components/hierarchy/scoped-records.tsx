import React from 'react';
import { DealStatus, LeadStatus, Prisma } from '@prisma/client';
import { FileCheck2, Inbox } from 'lucide-react';
import { prisma } from '@/lib/db';
import type { StaffContext } from '@/lib/auth/session';
import { countryScopeWhere, dealScopeWhere, leadScopeWhere, narrowToCountry } from '@/lib/hierarchy/scope';
import { StatusBadge } from '@/components/ui/badge';
import {
  DataTable,
  EmptyState,
  FilterBar,
  PAGE_SIZE,
  PageHeader,
  Pagination,
  formatDate,
  formatMoney,
  parsePage,
  tdClass,
  thClass,
} from './ui';

interface ScopedParams {
  q?: string;
  country?: string;
  distributor?: string;
  status?: string;
  page?: string;
}

async function filterOptions(staff: StaffContext) {
  return Promise.all([
    prisma.country.findMany({ where: countryScopeWhere(staff.scope), select: { id: true, name: true }, orderBy: { name: 'asc' } }),
    prisma.partnerOrganization.findMany({
      where: {
        organization_type: 'distributor',
        ...(staff.isGlobalAdmin ? {} : { distributor_countries: { some: { country_id: { in: staff.countryIds } } } }),
      },
      select: { id: true, display_name: true },
      orderBy: { display_name: 'asc' },
    }),
  ]);
}

/** Read-only deal registrations for a country manager (assigned countries only). */
export async function ScopedDealsView({ staff, params }: { staff: StaffContext; params: ScopedParams }) {
  const page = parsePage(params.page);
  const search = params.q?.trim().slice(0, 100);
  const status = Object.values(DealStatus).includes(params.status as DealStatus) ? (params.status as DealStatus) : undefined;
  const scope = narrowToCountry(staff.scope, params.country);
  const where: Prisma.DealRegistrationWhereInput = {
    AND: [
      dealScopeWhere(scope),
      status ? { status } : {},
      params.distributor ? { distributor_organization_id: params.distributor } : {},
      search
        ? {
            OR: [
              { public_reference: { contains: search, mode: 'insensitive' } },
              { customer_legal_name: { contains: search, mode: 'insensitive' } },
              { organization: { display_name: { contains: search, mode: 'insensitive' } } },
            ],
          }
        : {},
    ],
  };
  const [[countries, distributors], total, deals] = await Promise.all([
    filterOptions(staff),
    prisma.dealRegistration.count({ where }),
    prisma.dealRegistration.findMany({
      where,
      select: {
        id: true,
        public_reference: true,
        customer_legal_name: true,
        status: true,
        estimated_deal_value: true,
        currency: true,
        expected_close_date: true,
        protection_expires_at: true,
        created_at: true,
        organization: { select: { display_name: true } },
        distributor: { select: { display_name: true } },
        country: { select: { name: true } },
      },
      orderBy: { created_at: 'desc' },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader icon={FileCheck2} title="Deal Registrations" description="Deals registered by distributors and partners in your countries. Deal approval stays with OmniPriv Global Admins." />
      <FilterBar
        action="/channel-admin/deals"
        query={search}
        searchPlaceholder="Search reference, customer or partner"
        selects={[
          { name: 'country', label: 'Country', value: params.country, options: countries.map((c) => ({ value: c.id, label: c.name })) },
          { name: 'distributor', label: 'Distributor', value: params.distributor, options: distributors.map((d) => ({ value: d.id, label: d.display_name })) },
          { name: 'status', label: 'Status', value: status, options: Object.values(DealStatus).map((s) => ({ value: s, label: s.replace(/_/g, ' ') })) },
        ]}
      />
      {deals.length === 0 ? (
        <div className="border border-slate-800 rounded-xl bg-slate-900/50">
          <EmptyState icon={FileCheck2} title="No deals match" description="Deals appear here when partners or distributors in your countries register them." />
        </div>
      ) : (
        <DataTable
          head={
            <>
              <th className={thClass}>Reference</th>
              <th className={thClass}>Customer</th>
              <th className={thClass}>Registered by</th>
              <th className={thClass}>Country</th>
              <th className={thClass}>Status</th>
              <th className={`${thClass} text-right`}>Value</th>
              <th className={thClass}>Protection ends</th>
            </>
          }
        >
          {deals.map((d) => (
            <tr key={d.id} className="hover:bg-slate-800/40">
              <td className={`${tdClass} font-mono text-slate-100`}>
                {d.public_reference}
                <div className="font-sans text-slate-500">{formatDate(d.created_at)}</div>
              </td>
              <td className={tdClass}>{d.customer_legal_name}</td>
              <td className={tdClass}>
                {d.organization.display_name}
                {d.distributor && d.distributor.display_name !== d.organization.display_name && (
                  <div className="text-slate-500">via {d.distributor.display_name}</div>
                )}
              </td>
              <td className={tdClass}>{d.country?.name ?? '—'}</td>
              <td className={tdClass}><StatusBadge status={d.status} /></td>
              <td className={`${tdClass} text-right tabular-nums`}>{formatMoney(d.estimated_deal_value, d.currency)}</td>
              <td className={tdClass}>{formatDate(d.protection_expires_at)}</td>
            </tr>
          ))}
        </DataTable>
      )}
      <Pagination basePath="/channel-admin/deals" params={{ q: search, country: params.country, distributor: params.distributor, status }} page={page} total={total} />
    </div>
  );
}

/** Read-only leads for a country manager (assigned countries only). */
export async function ScopedLeadsView({ staff, params }: { staff: StaffContext; params: ScopedParams }) {
  const page = parsePage(params.page);
  const search = params.q?.trim().slice(0, 100);
  const status = Object.values(LeadStatus).includes(params.status as LeadStatus) ? (params.status as LeadStatus) : undefined;
  const scope = narrowToCountry(staff.scope, params.country);
  const where: Prisma.LeadWhereInput = {
    AND: [
      leadScopeWhere(scope),
      status ? { status } : {},
      params.distributor ? { distributor_organization_id: params.distributor } : {},
      search
        ? { OR: [{ public_reference: { contains: search, mode: 'insensitive' } }, { company: { contains: search, mode: 'insensitive' } }] }
        : {},
    ],
  };
  const [[countries, distributors], total, leads] = await Promise.all([
    filterOptions(staff),
    prisma.lead.count({ where }),
    prisma.lead.findMany({
      where,
      select: {
        id: true,
        public_reference: true,
        company: true,
        status: true,
        lead_source: true,
        created_at: true,
        channel_country: { select: { name: true } },
        distributor: { select: { display_name: true } },
        owner_organization: { select: { display_name: true } },
        assigned_to: { select: { full_name: true } },
        assignments: {
          select: { partner_acceptance_status: true, organization: { select: { display_name: true } } },
          orderBy: { assigned_at: 'desc' },
          take: 1,
        },
      },
      orderBy: { created_at: 'desc' },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader icon={Inbox} title="Leads" description="Leads registered or routed in your countries." />
      <FilterBar
        action="/channel-admin/leads"
        query={search}
        searchPlaceholder="Search reference or company"
        selects={[
          { name: 'country', label: 'Country', value: params.country, options: countries.map((c) => ({ value: c.id, label: c.name })) },
          { name: 'distributor', label: 'Distributor', value: params.distributor, options: distributors.map((d) => ({ value: d.id, label: d.display_name })) },
          { name: 'status', label: 'Status', value: status, options: Object.values(LeadStatus).map((s) => ({ value: s, label: s })) },
        ]}
      />
      {leads.length === 0 ? (
        <div className="border border-slate-800 rounded-xl bg-slate-900/50">
          <EmptyState icon={Inbox} title="No leads match" description="Leads appear here when distributors or partners in your countries register or receive them." />
        </div>
      ) : (
        <DataTable
          head={
            <>
              <th className={thClass}>Reference</th>
              <th className={thClass}>Company</th>
              <th className={thClass}>Registered by</th>
              <th className={thClass}>Assigned to</th>
              <th className={thClass}>Country</th>
              <th className={thClass}>Status</th>
            </>
          }
        >
          {leads.map((l) => (
            <tr key={l.id} className="hover:bg-slate-800/40">
              <td className={`${tdClass} font-mono text-slate-100`}>
                {l.public_reference}
                <div className="font-sans text-slate-500">{formatDate(l.created_at)}</div>
              </td>
              <td className={tdClass}>
                {l.company}
                <div className="text-slate-500">{l.lead_source}</div>
              </td>
              <td className={tdClass}>
                {l.owner_organization?.display_name ?? 'OmniPriv'}
                {l.distributor && l.distributor.display_name !== l.owner_organization?.display_name && (
                  <div className="text-slate-500">via {l.distributor.display_name}</div>
                )}
              </td>
              <td className={tdClass}>
                {l.assignments[0] ? (
                  <>
                    {l.assignments[0].organization.display_name}
                    <div className="text-slate-500">{l.assignments[0].partner_acceptance_status}</div>
                  </>
                ) : (
                  l.assigned_to?.full_name ?? '—'
                )}
              </td>
              <td className={tdClass}>{l.channel_country?.name ?? '—'}</td>
              <td className={tdClass}><StatusBadge status={l.status} /></td>
            </tr>
          ))}
        </DataTable>
      )}
      <Pagination basePath="/channel-admin/leads" params={{ q: search, country: params.country, distributor: params.distributor, status }} page={page} total={total} />
    </div>
  );
}
