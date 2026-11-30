import React from 'react';
import { BarChart3, Download, Building2, Inbox, FileCheck2, TrendingUp, Trophy, Clock } from 'lucide-react';
import { requireDistributorSession } from '@/lib/hierarchy/portal-context';
import { dealValueTotals, hierarchyTotals, partnerPerformance } from '@/lib/hierarchy/analytics';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { buttonVariants } from '@/components/ui/button';
import { PerformanceTable } from '@/components/hierarchy/performance';
import { PageHeader, StatCard, formatMoney } from '@/components/hierarchy/ui';

export const dynamic = 'force-dynamic';

export default async function DistributorReportsPage() {
  const ctx = await requireDistributorSession();
  const scope = ctx.scope as Extract<typeof ctx.scope, { kind: 'distributor' }>;
  const [totals, values, partners] = await Promise.all([hierarchyTotals(scope), dealValueTotals(scope), partnerPerformance(scope)]);

  return (
    <div className="space-y-6">
      <PageHeader
        icon={BarChart3}
        title="Reports"
        description={`Performance of your organization and partner network in ${ctx.activeCountry.name}.`}
        actions={
          <a href="/partner-portal/reports/export" className={buttonVariants({ variant: 'secondary', size: 'sm' })}>
            <Download className="h-3.5 w-3.5" /> Partner performance CSV
          </a>
        }
      />
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
        <StatCard label="Partners" value={totals.partners} icon={Building2} />
        <StatCard label="Pending approvals" value={totals.pendingPartnerApprovals} icon={Clock} tone={totals.pendingPartnerApprovals > 0 ? 'amber' : 'emerald'} href="/partner-portal/approvals" />
        <StatCard label="Leads" value={totals.leads} icon={Inbox} />
        <StatCard label="Deals" value={totals.deals} icon={FileCheck2} />
        <StatCard label="Open pipeline" value={formatMoney(values.pipelineValue)} icon={TrendingUp} tone="sky" />
        <StatCard label="Won" value={formatMoney(values.wonValue)} hint={`${values.wonDeals} deals`} icon={Trophy} tone="emerald" />
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Partner performance</CardTitle>
          <CardDescription>Leads and deals of each partner in {ctx.activeCountry.name}.</CardDescription>
        </CardHeader>
        <CardContent className="px-0 sm:px-6">
          <PerformanceTable rows={partners} entityLabel="Partner" showPartners={false} emptyText="No partners in this country yet." />
        </CardContent>
      </Card>
    </div>
  );
}
