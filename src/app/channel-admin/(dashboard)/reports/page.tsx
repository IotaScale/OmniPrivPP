import React from 'react';
import { BarChart3, Download, Network, Building2, Inbox, FileCheck2, TrendingUp, Trophy } from 'lucide-react';
import { requireStaffSession } from '@/lib/auth/session';
import { prisma } from '@/lib/db';
import { countryPerformance, dealValueTotals, distributorPerformance, hierarchyTotals } from '@/lib/hierarchy/analytics';
import { countryScopeWhere, narrowToCountry } from '@/lib/hierarchy/scope';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { buttonVariants } from '@/components/ui/button';
import { PerformanceTable } from '@/components/hierarchy/performance';
import { FilterBar, PageHeader, StatCard, formatMoney } from '@/components/hierarchy/ui';

export const dynamic = 'force-dynamic';

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ country?: string }> }) {
  const staff = await requireStaffSession();
  const { country } = await searchParams;
  // The country filter narrows the staff scope; it can never widen it.
  const scope = narrowToCountry(staff.scope, country);

  const [countryOptions, totals, values, perCountry, perDistributor] = await Promise.all([
    prisma.country.findMany({ where: countryScopeWhere(staff.scope), select: { id: true, name: true }, orderBy: { name: 'asc' } }),
    hierarchyTotals(scope),
    dealValueTotals(scope),
    countryPerformance(scope),
    distributorPerformance(scope),
  ]);

  const exportHref = (type: 'countries' | 'distributors') =>
    `/channel-admin/reports/export?type=${type}${country ? `&country=${encodeURIComponent(country)}` : ''}`;

  return (
    <div className="space-y-6">
      <PageHeader
        icon={BarChart3}
        title="Reports"
        description={
          staff.isGlobalAdmin
            ? 'Global and country-specific channel analytics from live records.'
            : 'Analytics for your assigned countries, from live records.'
        }
        actions={
          <>
            <a href={exportHref('countries')} className={buttonVariants({ variant: 'secondary', size: 'sm' })}>
              <Download className="h-3.5 w-3.5" /> Countries CSV
            </a>
            <a href={exportHref('distributors')} className={buttonVariants({ variant: 'secondary', size: 'sm' })}>
              <Download className="h-3.5 w-3.5" /> Distributors CSV
            </a>
          </>
        }
      />

      <FilterBar
        action="/channel-admin/reports"
        showSearch={false}
        selects={[{ name: 'country', label: 'Country', value: country, options: countryOptions.map((c) => ({ value: c.id, label: c.name })) }]}
      />

      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
        <StatCard label="Distributors" value={totals.distributors} icon={Network} />
        <StatCard label="Partners" value={totals.partners} icon={Building2} />
        <StatCard label="Leads" value={totals.leads} icon={Inbox} />
        <StatCard label="Deals" value={totals.deals} icon={FileCheck2} />
        <StatCard label="Open pipeline" value={formatMoney(values.pipelineValue)} hint="Awaiting approval + approved" icon={TrendingUp} tone="sky" />
        <StatCard label="Won" value={formatMoney(values.wonValue)} hint={`${values.wonDeals} closed-won deals`} icon={Trophy} tone="emerald" />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Country performance</CardTitle>
          <CardDescription>Countries with at least one distributor, partner, lead or deal.</CardDescription>
        </CardHeader>
        <CardContent className="px-0 sm:px-6">
          <PerformanceTable
            rows={perCountry}
            entityLabel="Country"
            showDistributors
            hrefFor={staff.isGlobalAdmin ? (r) => `/channel-admin/countries/${r.id}` : undefined}
            emptyText="No country-assigned activity yet."
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Distributor performance</CardTitle>
          <CardDescription>{country ? 'Inside the selected country.' : staff.isGlobalAdmin ? 'All countries.' : 'Inside your countries only.'}</CardDescription>
        </CardHeader>
        <CardContent className="px-0 sm:px-6">
          <PerformanceTable
            rows={perDistributor}
            entityLabel="Distributor"
            hrefFor={(r) => `/channel-admin/distributors/${r.id}`}
            emptyText="No distributors in scope yet."
          />
        </CardContent>
      </Card>
    </div>
  );
}
