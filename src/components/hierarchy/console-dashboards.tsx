import React from 'react';
import Link from 'next/link';
import {
  Globe2,
  UserCog,
  Network,
  Building2,
  Inbox,
  FileCheck2,
  ClipboardCheck,
  ShieldCheck,
  ArrowRight,
  Clock,
} from 'lucide-react';
import { prisma } from '@/lib/db';
import type { StaffContext } from '@/lib/auth/session';
import { countryPerformance, dealValueTotals, distributorPerformance, hierarchyTotals } from '@/lib/hierarchy/analytics';
import { distributorCountryScopeWhere, type DataScope } from '@/lib/hierarchy/scope';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { buttonVariants } from '@/components/ui/button';
import { PerformanceTable } from './performance';
import { AssignmentStatusBadge, EmptyState, StatCard, formatDate, formatMoney } from './ui';

/** Distribution-hierarchy section of the Global Admin overview. */
export async function GlobalHierarchyOverview() {
  const scope: DataScope = { kind: 'global' };
  const [totals, countries, distributors] = await Promise.all([
    hierarchyTotals(scope),
    countryPerformance(scope),
    distributorPerformance(scope),
  ]);
  const pending = totals.pendingDistributorApprovals + totals.awaitingGlobalAdmin;

  return (
    <section className="space-y-4" aria-labelledby="hierarchy-heading">
      <div className="flex items-center justify-between gap-3">
        <h2 id="hierarchy-heading" className="text-sm font-bold uppercase tracking-wider text-slate-400">
          Distribution hierarchy
        </h2>
        <Link href="/channel-admin/reports" className="text-xs font-semibold text-cyan-400 hover:underline underline-offset-2 inline-flex items-center gap-1">
          Global analytics <ArrowRight className="h-3 w-3" />
        </Link>
      </div>
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
        <StatCard label="Countries" value={totals.countries} hint="Active countries" icon={Globe2} href="/channel-admin/countries" />
        <StatCard label="Country managers" value={totals.managers} hint="Active staff" icon={UserCog} href="/channel-admin/country-managers" />
        <StatCard label="Distributors" value={totals.distributors} icon={Network} href="/channel-admin/distributors" />
        <StatCard label="Partners" value={totals.partners} icon={Building2} href="/channel-admin/partners" />
        <StatCard label="Leads / deals" value={`${totals.leads} / ${totals.deals}`} icon={Inbox} />
        <StatCard
          label="Pending approvals"
          value={pending}
          hint={`${totals.awaitingGlobalAdmin} awaiting Global Admin · ${totals.pendingPartnerApprovals} partner`}
          icon={ClipboardCheck}
          tone={pending > 0 ? 'amber' : 'emerald'}
          href="/channel-admin/approvals"
        />
      </div>
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <Card>
          <CardHeader>
            <CardTitle>Country-wise performance</CardTitle>
            <CardDescription>Distributors, partners, leads and deal value by channel country.</CardDescription>
          </CardHeader>
          <CardContent className="px-0 sm:px-6">
            <PerformanceTable
              rows={countries}
              entityLabel="Country"
              showDistributors
              limit={8}
              hrefFor={(r) => `/channel-admin/countries/${r.id}`}
              emptyText="Country figures appear once distributors, partners, leads or deals are assigned to countries."
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Distributor-wise performance</CardTitle>
            <CardDescription>Partner networks and deal value per distributor.</CardDescription>
          </CardHeader>
          <CardContent className="px-0 sm:px-6">
            <PerformanceTable
              rows={distributors}
              entityLabel="Distributor"
              limit={8}
              hrefFor={(r) => `/channel-admin/distributors/${r.id}`}
              emptyText="No distributors are registered yet."
            />
          </CardContent>
        </Card>
      </div>
    </section>
  );
}

/** Country Manager dashboard: everything filtered to the assigned countries. */
export async function CountryManagerDashboard({ staff }: { staff: StaffContext }) {
  const scope = staff.scope;
  const [countries, totals, values, perCountry, perDistributor, queue] = await Promise.all([
    prisma.country.findMany({ where: { id: { in: staff.countryIds } }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
    hierarchyTotals(scope),
    dealValueTotals(scope),
    countryPerformance(scope),
    distributorPerformance(scope),
    prisma.distributorCountry.findMany({
      where: { ...distributorCountryScopeWhere(scope), status: { in: ['pending', 'under_review'] } },
      include: { distributor: { select: { id: true, display_name: true } }, country: { select: { name: true } } },
      orderBy: { created_at: 'asc' },
      take: 6,
    }),
  ]);

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-slate-800">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Country Manager Dashboard</h1>
          <p className="text-sm text-slate-400 mt-1">
            {countries.length > 0
              ? `Distributors, partners, leads and deals in ${countries.map((c) => c.name).join(', ')}.`
              : 'No countries are assigned to you yet. A Global Admin assigns your countries.'}
          </p>
        </div>
        <Link href="/channel-admin/approvals" className={buttonVariants({ variant: 'primary', size: 'md' })}>
          <ClipboardCheck className="h-4 w-4" />
          <span>Review approvals ({totals.pendingDistributorApprovals})</span>
        </Link>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
        <StatCard label="Assigned countries" value={countries.length} icon={Globe2} />
        <StatCard label="Distributors" value={totals.distributors} icon={Network} href="/channel-admin/distributors" />
        <StatCard label="Partners" value={totals.partners} hint={`${totals.pendingPartnerApprovals} awaiting distributor`} icon={Building2} href="/channel-admin/partners" />
        <StatCard label="Leads" value={totals.leads} icon={Inbox} href="/channel-admin/leads" />
        <StatCard label="Deals" value={totals.deals} hint={`${formatMoney(values.pipelineValue)} open pipeline`} icon={FileCheck2} href="/channel-admin/deals" />
        <StatCard
          label="Pending approvals"
          value={totals.pendingDistributorApprovals}
          hint={`${totals.awaitingGlobalAdmin} with Global Admin`}
          icon={Clock}
          tone={totals.pendingDistributorApprovals > 0 ? 'amber' : 'emerald'}
          href="/channel-admin/approvals"
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Distributor requests waiting for you</CardTitle>
          <CardDescription>Oldest first. Only requests in your countries are listed.</CardDescription>
        </CardHeader>
        <CardContent>
          {queue.length === 0 ? (
            <EmptyState icon={ShieldCheck} title="No pending distributor requests" description="New distributor registrations and country expansion requests in your countries appear here." />
          ) : (
            <ul className="divide-y divide-slate-800">
              {queue.map((q) => (
                <li key={q.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <Link href={`/channel-admin/distributors/${q.distributor.id}`} className="text-sm font-semibold text-slate-100 hover:text-cyan-400">
                      {q.distributor.display_name}
                    </Link>
                    <p className="text-xs text-slate-500">
                      {q.country.name} · {q.is_primary ? 'Primary country' : 'Additional country'} · requested {formatDate(q.created_at)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <AssignmentStatusBadge status={q.status} />
                    <Link href={`/channel-admin/approvals?id=${q.id}`} className="text-xs font-semibold text-cyan-400 hover:underline underline-offset-2">
                      Review
                    </Link>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <Card>
          <CardHeader>
            <CardTitle>Country performance</CardTitle>
            <CardDescription>Your assigned countries.</CardDescription>
          </CardHeader>
          <CardContent className="px-0 sm:px-6">
            <PerformanceTable rows={perCountry} entityLabel="Country" showDistributors emptyText="No activity in your countries yet." />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Distributor performance</CardTitle>
            <CardDescription>Activity inside your countries only.</CardDescription>
          </CardHeader>
          <CardContent className="px-0 sm:px-6">
            <PerformanceTable
              rows={perDistributor}
              entityLabel="Distributor"
              hrefFor={(r) => `/channel-admin/distributors/${r.id}`}
              emptyText="No distributors operate in your countries yet."
            />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
