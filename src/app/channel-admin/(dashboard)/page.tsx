import React from 'react';
import Link from 'next/link';
import { requireStaffSession } from '@/lib/auth/session';
import { prisma } from '@/lib/db';
import { CountryManagerDashboard, GlobalHierarchyOverview } from '@/components/hierarchy/console-dashboards';
import { StatCard, formatMoney } from '@/components/hierarchy/ui';
import { DealStatus, LeadAcceptanceStatus, LeadStatus } from '@prisma/client';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { buttonVariants } from '@/components/ui/button';
import { auditEventLabel, formatRelativeTime } from '@/lib/utils/audit-labels';
import {
  Building2,
  FileCheck2,
  AlertTriangle,
  Inbox,
  Clock,
  RefreshCw,
  ScrollText,
  ArrowRight,
  TrendingUp,
  Send,
} from 'lucide-react';

export const dynamic = 'force-dynamic';

export default async function ChannelAdminDashboardPage() {
  const staff = await requireStaffSession();
  // Country managers get a dashboard limited to their assigned countries.
  if (!staff.isGlobalAdmin) {
    return <CountryManagerDashboard staff={staff} />;
  }
  const now = new Date();
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  const fortyEightHoursFromNow = new Date(now.getTime() + 48 * 60 * 60 * 1000);

  // Query live metrics directly from PostgreSQL
  const [
    newOrganizationsMonthCount,
    dealsAwaitingCount,
    conflictsCount,
    pipelineSum,
    openRequestsCount,
    unassignedLeadsCount,
    slaNearCount,
    upcomingRenewalsCount,
    urgentDeals,
    recentAudits,
  ] = await Promise.all([
    prisma.partnerOrganization.count({ where: { created_at: { gte: startOfMonth } } }),
    prisma.dealRegistration.count({ where: { status: DealStatus.awaiting_approval } }),
    prisma.dealRegistration.count({
      where: { status: DealStatus.awaiting_approval, conflict_detected: true },
    }),
    prisma.dealRegistration.aggregate({
      _sum: { estimated_deal_value: true },
      where: { status: DealStatus.approved },
    }),
    prisma.commercialRequest.count({ where: { status: { in: ['submitted', 'in_review'] } } }),
    prisma.lead.count({ where: { status: LeadStatus.new } }),
    prisma.leadAssignment.count({
      where: {
        partner_acceptance_status: LeadAcceptanceStatus.pending,
        acceptance_deadline_at: { lte: fortyEightHoursFromNow },
      },
    }),
    prisma.renewal.count({ where: { renewal_date: { gte: now } } }),
    prisma.dealRegistration.findMany({
      where: { status: DealStatus.awaiting_approval },
      include: { organization: true },
      orderBy: [{ conflict_detected: 'desc' }, { created_at: 'asc' }],
      take: 6,
    }),
    prisma.auditEvent.findMany({
      // Rate-limit counters are bookkeeping, not activity.
      where: { entity_type: { not: 'auth_throttle' } },
      include: {
        organization: { select: { id: true, display_name: true } },
        actor: { select: { full_name: true, email: true } },
      },
      orderBy: { created_at: 'desc' },
      take: 6,
    }),
  ]);

  const protectedPipeline = pipelineSum._sum.estimated_deal_value || 0;

  return (
    <div className="space-y-8">
      {/* Top Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-slate-800">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white flex items-center gap-2">
            Global Operations Console
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Partner health, deal reviews, domain conflicts and lead routing across every country.
          </p>
        </div>

        <Link href="/channel-admin/deals" className={buttonVariants({ variant: 'primary', size: 'md', className: 'gap-2 shrink-0' })}>
          <FileCheck2 className="h-4 w-4" />
          <span>Review deals{dealsAwaitingCount > 0 ? ` (${dealsAwaitingCount})` : ''}</span>
        </Link>
      </div>

      {/* Global Admin: countries, country managers, distributors and partners */}
      <GlobalHierarchyOverview />

      {/* Deals, leads and commercial work */}
      <section className="space-y-4" aria-labelledby="operations-heading">
        <h2 id="operations-heading" className="text-sm font-bold uppercase tracking-wider text-slate-400">
          Deals, leads &amp; renewals
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard
            label="Deals awaiting review"
            value={dealsAwaitingCount}
            hint={dealsAwaitingCount > 0 ? 'Need a Global Admin decision' : 'Queue is clear'}
            icon={Clock}
            tone={dealsAwaitingCount > 0 ? 'amber' : 'emerald'}
            href="/channel-admin/deals"
          />
          <StatCard
            label="Domain conflicts"
            value={conflictsCount}
            hint={conflictsCount > 0 ? 'Overlapping customer domain claims' : 'No overlapping claims'}
            icon={AlertTriangle}
            tone={conflictsCount > 0 ? 'rose' : 'emerald'}
            href="/channel-admin/deal-conflicts"
          />
          <StatCard
            label="Protected pipeline"
            value={protectedPipeline > 0 ? formatMoney(protectedPipeline) : '$0'}
            hint="Approved deals under 90-day protection"
            icon={TrendingUp}
            tone="emerald"
            href="/channel-admin/deals"
          />
          <StatCard
            label="Open requests"
            value={openRequestsCount}
            hint="Trials, POCs and quotes to review"
            icon={Send}
            tone={openRequestsCount > 0 ? 'amber' : 'cyan'}
            href="/channel-admin/commercial-requests"
          />
          <StatCard
            label="Unassigned leads"
            value={unassignedLeadsCount}
            hint="Inbound prospects awaiting routing"
            icon={Inbox}
            tone={unassignedLeadsCount > 0 ? 'amber' : 'cyan'}
            href="/channel-admin/leads"
          />
          <StatCard
            label="Leads near SLA breach"
            value={slaNearCount}
            hint="Under 48 hours left to accept"
            icon={Clock}
            tone={slaNearCount > 0 ? 'rose' : 'cyan'}
            href="/channel-admin/leads"
          />
          <StatCard
            label="Upcoming renewals"
            value={upcomingRenewalsCount}
            hint="Customer subscriptions coming due"
            icon={RefreshCw}
            href="/channel-admin/renewals"
          />
          <StatCard
            label="New this month"
            value={newOrganizationsMonthCount}
            hint="Distributors and partners registered"
            icon={Building2}
            href="/channel-admin/partners"
          />
        </div>
      </section>

      {/* Two Column Layout: Urgent Queue & Audit Events */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Urgent Deals Queue (2 Cols) */}
        <div className="lg:col-span-2">
          <Card className="h-full">
            <CardHeader className="flex flex-row items-start justify-between gap-4">
              <div className="min-w-0">
                <CardTitle className="flex items-center gap-2">
                  <FileCheck2 className="h-4 w-4 text-cyan-400 shrink-0" />
                  <span>Deals awaiting a decision</span>
                </CardTitle>
                <CardDescription>Partner opportunities waiting for approval, conflicts first.</CardDescription>
              </div>
              {dealsAwaitingCount > 0 && (
                <Link
                  href="/channel-admin/deals"
                  className="shrink-0 inline-flex items-center gap-1 text-xs font-semibold text-cyan-400 hover:underline underline-offset-2"
                >
                  View all ({dealsAwaitingCount}) <ArrowRight className="h-3 w-3" />
                </Link>
              )}
            </CardHeader>
            <CardContent>
              {urgentDeals.length === 0 ? (
                <div className="py-10 text-center space-y-1">
                  <p className="text-sm font-semibold text-ink">No deals waiting</p>
                  <p className="text-xs text-slate-500">New partner registrations will appear here for review.</p>
                </div>
              ) : (
                <ul className="divide-y divide-slate-800 -my-2">
                  {urgentDeals.map((deal) => (
                    <li
                      key={deal.id}
                      className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <Link
                            href={`/channel-admin/deals?id=${deal.id}`}
                            className="font-semibold text-ink hover:text-brand-ink text-sm"
                          >
                            {deal.customer_legal_name}
                          </Link>
                          <span className="text-xs font-mono text-slate-500 whitespace-nowrap">
                            {deal.public_reference}
                          </span>
                          {deal.conflict_detected && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/15 text-rose-400 border border-rose-500/30 inline-flex items-center gap-1">
                              <AlertTriangle className="h-3 w-3" />
                              Conflict
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-400">
                          <span className="text-slate-300 font-medium">{deal.organization.display_name}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono text-brand-ink">{deal.customer_domain}</span>
                          <span aria-hidden="true">·</span>
                          <span className="whitespace-nowrap">
                            {deal.estimated_deal_value
                              ? `${deal.currency} ${deal.estimated_deal_value.toLocaleString()}`
                              : 'Value not given'}
                          </span>
                        </div>
                      </div>

                      <Link
                        href={`/channel-admin/deals?id=${deal.id}`}
                        className={buttonVariants({ variant: 'primary', size: 'sm', className: 'self-start sm:self-center shrink-0 gap-1' })}
                      >
                        Review
                        <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Audit Log Activity (1 Col) */}
        <div>
          <Card className="h-full">
            <CardHeader className="flex flex-row items-start justify-between gap-4">
              <div className="min-w-0">
                <CardTitle className="flex items-center gap-2">
                  <ScrollText className="h-4 w-4 text-cyan-400 shrink-0" />
                  <span>Recent activity</span>
                </CardTitle>
                <CardDescription>Latest entries in the audit log.</CardDescription>
              </div>
              <Link
                href="/channel-admin/audit-log"
                className="shrink-0 inline-flex items-center gap-1 text-xs font-semibold text-cyan-400 hover:underline underline-offset-2"
              >
                Full log <ArrowRight className="h-3 w-3" />
              </Link>
            </CardHeader>
            <CardContent>
              {recentAudits.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-500">No activity recorded yet.</div>
              ) : (
                <ol className="space-y-3.5">
                  {recentAudits.map((event) => (
                    <li key={event.id} className="text-xs space-y-0.5">
                      <div className="flex items-baseline justify-between gap-3">
                        <span className="font-semibold text-slate-200" title={event.event_type}>
                          {auditEventLabel(event.event_type)}
                        </span>
                        <time
                          dateTime={new Date(event.created_at).toISOString()}
                          title={new Date(event.created_at).toLocaleString('en-US')}
                          className="shrink-0 text-[11px] text-slate-500"
                        >
                          {formatRelativeTime(event.created_at, now)}
                        </time>
                      </div>
                      <div className="text-[11px] text-slate-400 truncate">
                        {event.actor?.full_name || 'System'}
                        {event.organization?.display_name ? ` · ${event.organization.display_name}` : ''}
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
