import React from 'react';
import Link from 'next/link';
import { LeadStatus, Prisma } from '@prisma/client';
import { Inbox, ArrowRight } from 'lucide-react';
import { prisma } from '@/lib/db';
import type { DataScope } from '@/lib/hierarchy/scope';
import { leadScopeWhere } from '@/lib/hierarchy/scope';
import { StatusBadge, humanizeStatus } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import {
  DataTable,
  EmptyState,
  FilterBar,
  PAGE_SIZE,
  Pagination,
  formatDate,
  parsePage,
  tdClass,
  thClass,
} from '@/components/hierarchy/ui';

/**
 * Leads registered by this organization ("registered"), or, for a
 * distributor, leads of its partner network in the active country
 * ("network"). The WHERE clause is built from the server-side scope.
 */
export async function RegisteredLeadsTable({
  organizationId,
  scope,
  view,
  params,
}: {
  organizationId: string;
  scope: DataScope;
  view: 'registered' | 'network';
  params: { q?: string; status?: string; page?: string };
}) {
  const page = parsePage(params.page);
  const search = params.q?.trim().slice(0, 100);
  const status = Object.values(LeadStatus).includes(params.status as LeadStatus) ? (params.status as LeadStatus) : undefined;

  const viewWhere: Prisma.LeadWhereInput =
    view === 'registered'
      ? scope.kind === 'distributor'
        ? { owner_organization_id: organizationId, country_id: scope.countryId }
        : { owner_organization_id: organizationId }
      : // network: everything in the distributor scope that the distributor did not register itself
        { AND: [leadScopeWhere(scope), { NOT: { owner_organization_id: organizationId } }] };

  const where: Prisma.LeadWhereInput = {
    AND: [
      viewWhere,
      status ? { status } : {},
      search
        ? {
            OR: [
              { public_reference: { contains: search, mode: 'insensitive' } },
              { company: { contains: search, mode: 'insensitive' } },
              { contact_email: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {},
    ],
  };

  const [total, leads] = await Promise.all([
    prisma.lead.count({ where }),
    prisma.lead.findMany({
      where,
      select: {
        id: true,
        public_reference: true,
        company: true,
        country: true,
        contact_first_name: true,
        contact_last_name: true,
        contact_email: true,
        product_interest: true,
        status: true,
        created_at: true,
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
    <div className="space-y-4">
      <FilterBar
        action="/partner-portal/leads"
        query={search}
        hidden={{ view }}
        searchPlaceholder="Search reference, company or email"
        selects={[{ name: 'status', label: 'Status', value: status, options: Object.values(LeadStatus).map((s) => ({ value: s, label: humanizeStatus(s) })) }]}
      />
      <Card>
        <CardContent className="p-0">
          {leads.length === 0 ? (
            <EmptyState
              icon={Inbox}
              title={view === 'registered' ? 'No leads registered yet' : 'No partner leads yet'}
              description={
                view === 'registered'
                  ? 'Register a prospect you sourced to track it and convert it into a deal registration.'
                  : 'Leads your partners register, or that you route to them, appear here.'
              }
            />
          ) : (
            <DataTable
              head={
                <>
                  <th className={thClass}>Lead</th>
                  <th className={thClass}>Contact</th>
                  {view === 'network' && <th className={thClass}>Partner</th>}
                  <th className={`${thClass} hidden xl:table-cell`}>Working it</th>
                  <th className={thClass}>Status</th>
                  <th className={`${thClass} text-right`}>
                    <span className="sr-only">Open</span>
                  </th>
                </>
              }
            >
              {leads.map((l) => (
                <tr key={l.id} className="hover:bg-slate-800/40">
                  <td className={`${tdClass} min-w-[11rem]`}>
                    <Link
                      href={`/partner-portal/leads/registered/${l.id}`}
                      className="font-semibold text-slate-100 hover:text-cyan-400 hover:underline underline-offset-2"
                    >
                      {l.company}
                    </Link>
                    <div className="font-mono text-[11px] text-cyan-400 whitespace-nowrap">{l.public_reference}</div>
                    <div className="text-slate-500">{l.country}{l.product_interest ? ` · ${l.product_interest}` : ''}</div>
                  </td>
                  <td className={`${tdClass} max-w-[13rem]`}>
                    <div className="text-slate-200 truncate">{l.contact_first_name} {l.contact_last_name}</div>
                    <div className="text-slate-500 truncate" title={l.contact_email}>{l.contact_email}</div>
                  </td>
                  {view === 'network' && <td className={`${tdClass} min-w-[8rem]`}>{l.owner_organization?.display_name ?? 'OmniPriv'}</td>}
                  <td className={`${tdClass} min-w-[8rem] hidden xl:table-cell`}>
                    {l.assignments[0] ? (
                      <>
                        <div className="text-slate-200">{l.assignments[0].organization.display_name}</div>
                        <div className="text-slate-500 capitalize">{l.assignments[0].partner_acceptance_status}</div>
                      </>
                    ) : (
                      <span className="text-slate-200">{l.assigned_to?.full_name ?? '—'}</span>
                    )}
                  </td>
                  <td className={`${tdClass} whitespace-nowrap`}>
                    <StatusBadge status={l.status} />
                    <div className="text-slate-500 mt-1">{formatDate(l.created_at)}</div>
                  </td>
                  <td className={`${tdClass} text-right`}>
                    <Link
                      href={`/partner-portal/leads/registered/${l.id}`}
                      aria-label={`Open ${l.company}`}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-cyan-400 hover:underline whitespace-nowrap"
                    >
                      Open <ArrowRight className="h-3 w-3" />
                    </Link>
                  </td>
                </tr>
              ))}
            </DataTable>
          )}
        </CardContent>
      </Card>
      <Pagination basePath="/partner-portal/leads" params={{ view, q: search, status }} page={page} total={total} />
    </div>
  );
}
