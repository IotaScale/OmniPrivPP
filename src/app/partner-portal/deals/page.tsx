import React from 'react';
import Link from 'next/link';
import { requirePartnerSession } from '@/lib/auth/session';
import { prisma } from '@/lib/db';
import { DealStatus, Prisma } from '@prisma/client';
import { Card, CardContent } from '@/components/ui/card';
import { buttonVariants } from '@/components/ui/button';
import { StatusBadge } from '@/components/ui/badge';
import { FilterPills, SearchBox, hrefWith } from '@/components/ui/list-controls';
import { formatDate, formatMoney } from '@/components/hierarchy/ui';
import { FileSpreadsheet, FilePlus2, ShieldCheck, ArrowRight, AlertTriangle } from 'lucide-react';
import { redirect } from 'next/navigation';
import { getPortalScope } from '@/lib/hierarchy/portal-context';
import { dealScopeWhere } from '@/lib/hierarchy/scope';

export const dynamic = 'force-dynamic';

export default async function PartnerDealsListPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; q?: string }>;
}) {
  const session = await requirePartnerSession();
  const orgId = session.partnerOrgId!;
  const { status: filterStatus, q: query } = await searchParams;

  // Partners see their own deals; a distributor sees its own and its
  // partners' deals in its active (approved) country. Derived server-side.
  const { scope, distributor } = await getPortalScope(session);
  if (!scope) redirect('/partner-portal/countries');
  const scopeWhere = dealScopeWhere(scope);
  const isDistributor = Boolean(distributor);

  const where: Prisma.DealRegistrationWhereInput = { ...scopeWhere };

  if (filterStatus && Object.values(DealStatus).includes(filterStatus as DealStatus)) {
    where.status = filterStatus as DealStatus;
  }

  if (query && query.trim()) {
    const search = query.trim();
    where.OR = [
      { customer_legal_name: { contains: search, mode: 'insensitive' } },
      { customer_domain: { contains: search, mode: 'insensitive' } },
      { public_reference: { contains: search, mode: 'insensitive' } },
    ];
  }

  const [deals, totalCount] = await Promise.all([
    prisma.dealRegistration.findMany({
      where,
      include: { organization: { select: { id: true, display_name: true } } },
      orderBy: { created_at: 'desc' },
    }),
    prisma.dealRegistration.count({ where: scopeWhere }),
  ]);

  const filterTabs = [
    { label: 'All deals', value: undefined },
    { label: 'Awaiting approval', value: DealStatus.awaiting_approval },
    { label: 'Approved & protected', value: DealStatus.approved },
    { label: 'Declined', value: DealStatus.declined },
    { label: 'Closed won', value: DealStatus.closed_won },
    { label: 'Closed lost', value: DealStatus.closed_lost },
    { label: 'Expired', value: DealStatus.expired },
  ];
  const activeStatus = filterTabs.some((t) => t.value === filterStatus) ? filterStatus : undefined;
  const nowrap = 'whitespace-nowrap';

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight text-white flex items-center gap-2.5">
            <FileSpreadsheet className="h-6 w-6 text-cyan-400 shrink-0" />
            <span>Deal Registrations</span>
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Register and track the customer opportunities you bring to OmniPriv, with 90-day protection once approved.
          </p>
        </div>

        <Link href="/partner-portal/deals/new" className={buttonVariants({ variant: 'primary', size: 'md', className: 'gap-2 shrink-0' })}>
          <FilePlus2 className="h-4 w-4" />
          <span>Register a Deal</span>
        </Link>
      </div>

      {/* Filter Tabs and Search */}
      <Card>
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 px-5 sm:px-6 py-4 border-b border-line">
          <FilterPills
            label="Filter deals by status"
            items={filterTabs.map((tab) => ({
              label: tab.label,
              href: hrefWith('/partner-portal/deals', { status: tab.value, q: query?.trim() || undefined }),
              active: activeStatus === tab.value,
            }))}
          />
          <SearchBox
            action="/partner-portal/deals"
            query={query}
            placeholder="Search company, domain or reference"
            label="Search deals"
            hidden={{ status: activeStatus }}
            className="w-full xl:w-72 shrink-0"
          />
        </div>

        {/* Deals Table */}
        {deals.length === 0 ? (
          <CardContent>
            <div className="py-10 text-center space-y-3">
              <div className="mx-auto h-12 w-12 rounded-xl bg-slate-800/80 border border-slate-700/80 flex items-center justify-center text-slate-400">
                <FileSpreadsheet className="h-6 w-6" />
              </div>
              <div className="space-y-1">
                <h2 className="text-sm font-semibold text-slate-200">
                  {totalCount === 0 ? 'No deals registered yet' : 'No deal registrations match this filter'}
                </h2>
                <p className="text-xs text-slate-400 max-w-sm mx-auto">
                  {totalCount === 0
                    ? 'Protect a new customer opportunity by registering it before engagement.'
                    : 'Clear the search or pick another status.'}
                </p>
              </div>
              <div className="pt-2">
                {totalCount === 0 ? (
                  <Link href="/partner-portal/deals/new" className={buttonVariants({ variant: 'primary', size: 'sm', className: 'gap-2' })}>
                    <FilePlus2 className="h-4 w-4" />
                    <span>Register a Deal</span>
                  </Link>
                ) : (
                  <Link href="/partner-portal/deals" className={buttonVariants({ variant: 'secondary', size: 'sm' })}>
                    Show all deals
                  </Link>
                )}
              </div>
            </div>
          </CardContent>
        ) : (
          <div className="overflow-x-auto overscroll-x-contain">
            <table className="w-full text-left text-xs text-slate-300">
              <thead className="bg-slate-950/80 text-slate-400 uppercase tracking-wider text-[11px] border-b border-slate-800">
                <tr>
                  <th scope="col" className={`py-3 px-3 font-semibold ${nowrap}`}>Reference</th>
                  <th scope="col" className={`py-3 px-3 font-semibold ${nowrap}`}>Customer</th>
                  <th scope="col" className={`py-3 px-3 font-semibold ${nowrap}`}>Status</th>
                  <th scope="col" className={`py-3 px-3 font-semibold text-right ${nowrap}`}>Value</th>
                  <th scope="col" className={`py-3 px-3 font-semibold ${nowrap}`}>Dates</th>
                  <th scope="col" className={`py-3 px-3 font-semibold hidden 2xl:table-cell ${nowrap}`}>Product</th>
                  <th scope="col" className={`py-3 px-3 font-semibold hidden xl:table-cell ${nowrap}`}>Updated</th>
                  <th scope="col" className="py-3 px-3">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {deals.map((deal) => (
                  <tr key={deal.id} className="hover:bg-slate-800/30 transition-colors">
                    <td className={`py-3.5 px-3 font-mono font-medium text-cyan-400 ${nowrap}`}>{deal.public_reference}</td>
                    <td className="py-3.5 px-3 min-w-[11rem]">
                      <Link
                        href={`/partner-portal/deals/${deal.id}`}
                        className="font-semibold text-slate-200 hover:text-brand-ink focus-visible:outline-none focus-visible:underline"
                      >
                        {deal.customer_legal_name}
                      </Link>
                      <div className="font-mono text-[11px] text-slate-400 break-all">{deal.customer_domain}</div>
                      {isDistributor && deal.partner_organization_id !== orgId && (
                        <div className="text-[11px] text-slate-500">via {deal.organization.display_name}</div>
                      )}
                    </td>
                    <td className="py-3.5 px-3">
                      <span className={nowrap}>
                        <StatusBadge status={deal.status} />
                      </span>
                      {deal.conflict_detected && deal.status === DealStatus.awaiting_approval && (
                        <span
                          className="mt-1.5 flex items-center gap-1 text-[11px] text-amber-400 whitespace-nowrap"
                          title="Under review: possible overlap with an existing registration"
                        >
                          <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
                          Possible overlap
                        </span>
                      )}
                    </td>
                    <td className={`py-3.5 px-3 text-right tabular-nums text-slate-200 ${nowrap}`}>
                      {deal.estimated_deal_value ? formatMoney(Number(deal.estimated_deal_value), deal.currency) : '—'}
                    </td>
                    <td className={`py-3.5 px-3 text-[11px] ${nowrap}`}>
                      {deal.expected_close_date ? (
                        <div className="text-slate-300">
                          <span className="text-slate-500">Closes </span>
                          {formatDate(deal.expected_close_date)}
                        </div>
                      ) : (
                        <div className="text-slate-500">No close date</div>
                      )}
                      {deal.protection_expires_at && (
                        <div className="mt-1 inline-flex items-center gap-1 text-emerald-400 font-medium" title="Deal protection ends">
                          <ShieldCheck className="h-3 w-3 shrink-0" aria-hidden="true" />
                          Protected to {formatDate(deal.protection_expires_at)}
                        </div>
                      )}
                    </td>
                    <td className="py-3.5 px-3 max-w-[12rem] truncate text-slate-300 hidden 2xl:table-cell" title={deal.product_interest}>
                      {deal.product_interest}
                    </td>
                    <td className={`py-3.5 px-3 text-slate-400 hidden xl:table-cell ${nowrap}`}>{formatDate(deal.updated_at)}</td>
                    <td className="py-3.5 px-3 text-right">
                      <Link
                        href={`/partner-portal/deals/${deal.id}`}
                        aria-label={`Open ${deal.customer_legal_name} (${deal.public_reference})`}
                        className={buttonVariants({ variant: 'ghost', size: 'sm', className: 'h-8 w-8 px-0' })}
                      >
                        <ArrowRight className="h-4 w-4" aria-hidden="true" />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
