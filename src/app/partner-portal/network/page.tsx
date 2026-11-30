import React from 'react';
import Link from 'next/link';
import { Prisma } from '@prisma/client';
import { Network, PauseCircle, PlayCircle } from 'lucide-react';
import { prisma } from '@/lib/db';
import { requireDistributorSession } from '@/lib/hierarchy/portal-context';
import { partnerOrgScopeWhere } from '@/lib/hierarchy/scope';
import { decidePartnerAction } from '@/lib/actions/distributor';
import { AFFILIATION_STATUS_LABELS } from '@/lib/hierarchy/approval-rules';
import { ActionDialog } from '@/components/ui/action-dialog';
import { OrgStatusBadge } from '@/components/ui/badge';
import { buttonVariants } from '@/components/ui/button';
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

export const dynamic = 'force-dynamic';

const STATUSES = ['pending', 'approved', 'rejected', 'suspended'] as const;

export default async function PartnerNetworkPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string; page?: string }>;
}) {
  const ctx = await requireDistributorSession();
  const sp = await searchParams;
  const page = parsePage(sp.page);
  const search = sp.q?.trim().slice(0, 100);
  const status = STATUSES.includes(sp.status as (typeof STATUSES)[number]) ? (sp.status as (typeof STATUSES)[number]) : undefined;
  const isOwner = ctx.session.membershipRole === 'partner_owner';

  const where: Prisma.PartnerOrganizationWhereInput = {
    AND: [
      partnerOrgScopeWhere(ctx.scope),
      status ? { affiliation_status: status } : {},
      search ? { OR: [{ display_name: { contains: search, mode: 'insensitive' } }, { website: { contains: search, mode: 'insensitive' } }] } : {},
    ],
  };

  const [total, partners] = await Promise.all([
    prisma.partnerOrganization.count({ where }),
    prisma.partnerOrganization.findMany({
      where,
      select: {
        id: true,
        display_name: true,
        legal_name: true,
        website: true,
        partner_type: true,
        status: true,
        affiliation_status: true,
        affiliation_requested_at: true,
        affiliation_decided_at: true,
        memberships: { where: { role: 'partner_owner' }, select: { user: { select: { full_name: true, email: true } } }, take: 1 },
        _count: { select: { deals: true, owned_leads: true, lead_assignments: true } },
      },
      orderBy: [{ affiliation_status: 'asc' }, { display_name: 'asc' }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader
        icon={Network}
        title="Partner Network"
        description={`Partners registered under your organization in ${ctx.activeCountry.name}. Switch country in the top bar to see your other networks.`}
      />
      <FilterBar
        action="/partner-portal/network"
        query={search}
        searchPlaceholder="Search partners"
        selects={[{ name: 'status', label: 'Approval', value: status, options: STATUSES.map((s) => ({ value: s, label: AFFILIATION_STATUS_LABELS[s] })) }]}
      />
      {partners.length === 0 ? (
        <div className="border border-slate-800 rounded-xl bg-slate-900/50">
          <EmptyState
            icon={Network}
            title={search || status ? 'No partners match' : `No partners in ${ctx.activeCountry.name} yet`}
            description="Partners pick your organization when they register in this country. New registrations appear under Approvals."
          />
        </div>
      ) : (
        <DataTable
          head={
            <>
              <th className={thClass}>Partner</th>
              <th className={thClass}>Approval</th>
              <th className={`${thClass} text-right`}>Deals</th>
              <th className={`${thClass} text-right`}>Leads</th>
              <th className={`${thClass} text-right`}>
                <span className="sr-only">Actions</span>
              </th>
            </>
          }
        >
          {partners.map((p) => (
            <tr key={p.id} className="hover:bg-slate-800/40">
              <td className={`${tdClass} min-w-[12rem]`}>
                <div className="font-semibold text-slate-100">{p.display_name}</div>
                <div className="text-slate-500">{p.website} · {p.partner_type}</div>
                {p.memberships[0] && (
                  <div className="text-slate-500 mt-0.5">
                    {p.memberships[0].user.full_name} · <span className="break-all">{p.memberships[0].user.email}</span>
                  </div>
                )}
              </td>
              <td className={`${tdClass} whitespace-nowrap`}>
                <div className="flex flex-wrap items-center gap-1.5">
                  <AffiliationStatusBadge status={p.affiliation_status} />
                  {p.status === 'suspended' && <OrgStatusBadge status={p.status} size="sm" />}
                </div>
                <div className="text-slate-500 mt-1">
                  {p.affiliation_decided_at ? `decided ${formatDate(p.affiliation_decided_at)}` : `registered ${formatDate(p.affiliation_requested_at)}`}
                </div>
              </td>
              <td className={`${tdClass} text-right tabular-nums text-slate-200`}>{p._count.deals}</td>
              <td className={`${tdClass} text-right tabular-nums text-slate-200`}>{p._count.owned_leads + p._count.lead_assignments}</td>
              <td className={`${tdClass} text-right`}>
                <div className="flex flex-wrap justify-end gap-1.5">
                  {p.affiliation_status === 'pending' && (
                    <Link href="/partner-portal/approvals" className={buttonVariants({ variant: 'primary', size: 'sm' })}>
                      Review
                    </Link>
                  )}
                  {isOwner && p.affiliation_status === 'approved' && (
                    <ActionDialog
                      label="Suspend"
                      icon={<PauseCircle className="h-3.5 w-3.5" />}
                      tone="danger"
                      title={`Suspend ${p.display_name}?`}
                      description="The partner loses access to the portal until you reinstate it. Its deals and leads are kept."
                      fields={{ partnerId: p.id, decision: 'suspend' }}
                      reason="required"
                      action={decidePartnerAction}
                      successMessage="Partner suspended"
                    />
                  )}
                  {isOwner && p.affiliation_status === 'suspended' && (
                    <ActionDialog
                      label="Reinstate"
                      icon={<PlayCircle className="h-3.5 w-3.5" />}
                      title={`Reinstate ${p.display_name}?`}
                      fields={{ partnerId: p.id, decision: 'reinstate' }}
                      action={decidePartnerAction}
                      successMessage="Partner reinstated"
                    />
                  )}
                </div>
              </td>
            </tr>
          ))}
        </DataTable>
      )}
      <Pagination basePath="/partner-portal/network" params={{ q: search, status }} page={page} total={total} />
    </div>
  );
}
