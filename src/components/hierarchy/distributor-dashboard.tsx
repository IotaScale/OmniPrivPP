import React from 'react';
import Link from 'next/link';
import { ArrowRight, Building2, ClipboardCheck, Clock, FileCheck2, FilePlus2, Globe2, Inbox, TrendingUp, Trophy, UserPlus } from 'lucide-react';
import { prisma } from '@/lib/db';
import type { DistributorContext } from '@/lib/hierarchy/portal-context';
import { dealValueTotals, hierarchyTotals, partnerPerformance } from '@/lib/hierarchy/analytics';
import { dealScopeWhere } from '@/lib/hierarchy/scope';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge, StatusBadge } from '@/components/ui/badge';
import { buttonVariants } from '@/components/ui/button';
import { PerformanceTable } from './performance';
import { AffiliationStatusBadge, AssignmentStatusBadge, EmptyState, StatCard, formatDate, formatMoney } from './ui';

/** Distributor dashboard: approved countries, selector context and country-specific figures. */
export async function DistributorDashboard({ ctx }: { ctx: DistributorContext }) {
  const firstName = ctx.session.fullName?.split(' ')[0] ?? 'there';

  if (!ctx.activeCountry || !ctx.scope || ctx.scope.kind !== 'distributor') {
    return (
      <div className="space-y-6">
        <div className="rounded-xl bg-slate-900 dark:bg-[#15171a] border border-slate-800 p-6 space-y-2">
          <h1 className="text-xl sm:text-2xl font-semibold text-white tracking-tight">Welcome, {firstName}</h1>
          <p className="text-sm text-slate-400">
            {ctx.session.partnerOrgName} is registered as an OmniPriv distributor. Your workspace opens as soon as a country manager approves one of your countries.
          </p>
        </div>
        <Card>
          <CardHeader>
            <CardTitle>Approval status</CardTitle>
            <CardDescription>Every country is reviewed separately. You are notified of each decision.</CardDescription>
          </CardHeader>
          <CardContent>
            {ctx.assignments.length === 0 ? (
              <EmptyState icon={Globe2} title="No countries requested" description="Request a country to start the approval process." action={<Link href="/partner-portal/countries" className={buttonVariants({ size: 'sm' })}>Request a country</Link>} />
            ) : (
              <ul className="divide-y divide-slate-800">
                {ctx.assignments.map((a) => (
                  <li key={a.id} className="py-3 flex items-center justify-between gap-3">
                    <div>
                      <div className="text-sm font-semibold text-slate-100">{a.country.name}</div>
                      <div className="text-xs text-slate-500">{a.is_primary ? 'Primary' : 'Additional'} · requested {formatDate(a.created_at)}</div>
                    </div>
                    <AssignmentStatusBadge status={a.status} />
                  </li>
                ))}
              </ul>
            )}
            <Link href="/partner-portal/countries" className="mt-4 inline-block text-xs font-semibold text-cyan-400 hover:underline">
              View countries
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  const scope = ctx.scope;
  const [totals, values, partners, recentRegistrations, recentDeals] = await Promise.all([
    hierarchyTotals(scope),
    dealValueTotals(scope),
    partnerPerformance(scope),
    prisma.partnerOrganization.findMany({
      where: { distributor_organization_id: ctx.session.partnerOrgId, country_id: ctx.activeCountry.id },
      select: { id: true, display_name: true, affiliation_status: true, affiliation_requested_at: true },
      orderBy: { affiliation_requested_at: 'desc' },
      take: 5,
    }),
    prisma.dealRegistration.findMany({
      where: dealScopeWhere(scope),
      select: { id: true, public_reference: true, customer_legal_name: true, status: true, created_at: true, organization: { select: { display_name: true } } },
      orderBy: { created_at: 'desc' },
      take: 5,
    }),
  ]);
  const otherCountries = ctx.approvedCountries.filter((c) => c.id !== ctx.activeCountry!.id);
  const openRequests = ctx.assignments.filter((a) => ['pending', 'under_review', 'awaiting_global_admin_approval'].includes(a.status));

  return (
    <div className="space-y-6">
      <div className="rounded-2xl bg-slate-900 dark:bg-[#15171a] border border-slate-800 p-6 flex flex-col xl:flex-row xl:items-center justify-between gap-5">
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl sm:text-2xl font-semibold text-white tracking-tight">Welcome back, {firstName}</h1>
            <Badge variant="info" size="sm" className="gap-1">
              <Globe2 className="h-3 w-3" aria-hidden="true" /> {ctx.activeCountry.name}
            </Badge>
          </div>
          <p className="text-sm text-slate-400">
            {ctx.session.partnerOrgName} · distributor workspace for {ctx.activeCountry.name}
            {otherCountries.length > 0 && `. Also approved in ${otherCountries.map((c) => c.name).join(', ')}; switch country in the top bar.`}
          </p>
          {openRequests.length > 0 && (
            <p className="text-xs font-medium text-amber-400">
              {openRequests.length} country request{openRequests.length === 1 ? '' : 's'} pending: {openRequests.map((a) => a.country.name).join(', ')}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Link href="/partner-portal/leads/new" className={buttonVariants({ variant: 'primary', size: 'sm' })}>
            <UserPlus className="h-3.5 w-3.5" /> Register a Lead
          </Link>
          <Link href="/partner-portal/deals/new" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
            <FilePlus2 className="h-3.5 w-3.5" /> Register a Deal
          </Link>
          {totals.pendingPartnerApprovals > 0 && (
            <Link href="/partner-portal/approvals" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
              <ClipboardCheck className="h-3.5 w-3.5" /> Review approvals ({totals.pendingPartnerApprovals})
            </Link>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
        <StatCard label="Approved countries" value={ctx.approvedCountries.length} icon={Globe2} href="/partner-portal/countries" />
        <StatCard label="Partners" value={totals.partners} icon={Building2} href="/partner-portal/network" />
        <StatCard
          label="Pending approvals"
          value={totals.pendingPartnerApprovals}
          hint={totals.pendingPartnerApprovals > 0 ? 'Partners waiting for you' : 'Nothing waiting'}
          icon={Clock}
          tone={totals.pendingPartnerApprovals > 0 ? 'amber' : 'emerald'}
          href="/partner-portal/approvals"
        />
        <StatCard label="Leads" value={totals.leads} icon={Inbox} href="/partner-portal/leads" />
        <StatCard
          label="Deals"
          value={totals.deals}
          hint={values.pipelineValue > 0 ? `${formatMoney(values.pipelineValue)} open pipeline` : 'No open pipeline'}
          icon={FileCheck2}
          href="/partner-portal/deals"
        />
        <StatCard
          label="Won"
          value={values.wonValue > 0 ? formatMoney(values.wonValue) : '$0'}
          hint={values.wonDeals === 0 ? 'No deals won yet' : `${values.wonDeals} deal${values.wonDeals === 1 ? '' : 's'}`}
          icon={Trophy}
          tone="emerald"
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><TrendingUp className="h-4 w-4 text-cyan-400" /> Partner performance</CardTitle>
          <CardDescription>Your partners in {ctx.activeCountry.name}, by deal value.</CardDescription>
        </CardHeader>
        <CardContent className="px-0 sm:px-6">
          <PerformanceTable rows={partners} entityLabel="Partner" showPartners={false} limit={8} emptyText="No partners have joined your network in this country yet." />
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-3">
            <CardTitle className="flex items-center gap-2">
              <Building2 className="h-4 w-4 text-cyan-400" aria-hidden="true" /> Recent partner registrations
            </CardTitle>
            <Link href="/partner-portal/network" className="shrink-0 inline-flex items-center gap-1 text-xs font-semibold text-cyan-400 hover:underline underline-offset-2">
              Partner network <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </Link>
          </CardHeader>
          <CardContent>
            {recentRegistrations.length === 0 ? (
              <p className="py-4 text-center text-xs text-slate-400">No partner registrations in {ctx.activeCountry.name} yet.</p>
            ) : (
              <ul className="divide-y divide-slate-800 -my-2">
                {recentRegistrations.map((p) => (
                  <li key={p.id}>
                    <Link
                      href={p.affiliation_status === 'pending' ? '/partner-portal/approvals' : '/partner-portal/network'}
                      className="group -mx-2 flex items-center justify-between gap-3 rounded-lg px-2 py-3 hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50"
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium text-slate-200 group-hover:text-brand-ink">{p.display_name}</span>
                        <span className="block text-xs text-slate-500">Registered {formatDate(p.affiliation_requested_at)}</span>
                      </span>
                      <AffiliationStatusBadge status={p.affiliation_status} />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-3">
            <CardTitle className="flex items-center gap-2">
              <FileCheck2 className="h-4 w-4 text-cyan-400" aria-hidden="true" /> Recent deal registrations
            </CardTitle>
            <Link href="/partner-portal/deals" className="shrink-0 inline-flex items-center gap-1 text-xs font-semibold text-cyan-400 hover:underline underline-offset-2">
              All deals <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </Link>
          </CardHeader>
          <CardContent>
            {recentDeals.length === 0 ? (
              <p className="py-4 text-center text-xs text-slate-400">No deals registered in {ctx.activeCountry.name} yet.</p>
            ) : (
              <ul className="divide-y divide-slate-800 -my-2">
                {recentDeals.map((d) => (
                  <li key={d.id}>
                    <Link
                      href={`/partner-portal/deals/${d.id}`}
                      className="group -mx-2 flex items-center justify-between gap-3 rounded-lg px-2 py-3 hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50"
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium text-slate-200 group-hover:text-brand-ink">{d.customer_legal_name}</span>
                        <span className="block truncate text-xs text-slate-500">
                          <span className="font-mono">{d.public_reference}</span> · {d.organization.display_name} · {formatDate(d.created_at)}
                        </span>
                      </span>
                      <span className="shrink-0">
                        <StatusBadge status={d.status} />
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
