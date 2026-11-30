import React from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, Globe2, Network, Building2, Inbox, FileCheck2, UserCog, ClipboardCheck } from 'lucide-react';
import { requireAdminSession } from '@/lib/auth/session';
import { prisma } from '@/lib/db';
import { distributorPerformance, dealValueTotals, hierarchyTotals } from '@/lib/hierarchy/analytics';
import type { DataScope } from '@/lib/hierarchy/scope';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { PerformanceTable } from '@/components/hierarchy/performance';
import { AssignmentStatusBadge, DataTable, EmptyState, StatCard, formatDate, formatMoney, tdClass, thClass } from '@/components/hierarchy/ui';

export const dynamic = 'force-dynamic';

/** Global Admin: country-specific analytics. */
export default async function CountryDetailPage({ params }: { params: Promise<{ countryId: string }> }) {
  await requireAdminSession();
  const { countryId } = await params;
  const country = await prisma.country.findUnique({ where: { id: countryId } });
  if (!country) notFound();

  const scope: DataScope = { kind: 'country', countryIds: [country.id] };
  const [totals, values, distributors, managers, assignments] = await Promise.all([
    hierarchyTotals(scope),
    dealValueTotals(scope),
    distributorPerformance(scope),
    prisma.countryManagerAssignment.findMany({
      where: { country_id: country.id },
      include: { user: { select: { id: true, full_name: true, email: true, is_active: true } } },
    }),
    prisma.distributorCountry.findMany({
      where: { country_id: country.id },
      include: { distributor: { select: { id: true, display_name: true, status: true } } },
      orderBy: [{ status: 'asc' }, { created_at: 'desc' }],
    }),
  ]);

  return (
    <div className="space-y-6">
      <Link href="/channel-admin/countries" className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-400 hover:text-cyan-400">
        <ArrowLeft className="h-3.5 w-3.5" /> All countries
      </Link>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold tracking-tight text-white flex items-center gap-2.5">
          <Globe2 className="h-6 w-6 text-cyan-400" />
          {country.name}
        </h1>
        <Badge variant="outline" size="sm">{country.iso_code}</Badge>
        <Badge variant={country.is_active ? 'success' : 'outline'} size="sm">
          {country.is_active ? 'Active' : 'Inactive'}
        </Badge>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
        <StatCard label="Country managers" value={managers.filter((m) => m.user.is_active).length} icon={UserCog} />
        <StatCard label="Distributors" value={totals.distributors} icon={Network} />
        <StatCard label="Partners" value={totals.partners} icon={Building2} />
        <StatCard label="Leads" value={totals.leads} icon={Inbox} />
        <StatCard label="Deals" value={totals.deals} hint={`${formatMoney(values.pipelineValue)} open · ${formatMoney(values.wonValue)} won`} icon={FileCheck2} />
        <StatCard label="Pending approvals" value={totals.pendingDistributorApprovals + totals.awaitingGlobalAdmin} icon={ClipboardCheck} tone="amber" href="/channel-admin/approvals" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card>
          <CardHeader>
            <CardTitle>Country managers</CardTitle>
            <CardDescription>Staff responsible for approvals in {country.name}.</CardDescription>
          </CardHeader>
          <CardContent>
            {managers.length === 0 ? (
              <p className="text-xs text-slate-400">
                No country manager is assigned. Requests in this country go to Global Admins.{' '}
                <Link href="/channel-admin/country-managers" className="text-cyan-400 hover:underline">Assign one</Link>.
              </p>
            ) : (
              <ul className="space-y-2">
                {managers.map((m) => (
                  <li key={m.user.id} className="flex items-center justify-between gap-2 text-sm">
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-100 truncate">{m.user.full_name}</div>
                      <div className="text-xs text-slate-500 truncate">{m.user.email}</div>
                    </div>
                    {!m.user.is_active && <Badge variant="outline" size="sm">Inactive</Badge>}
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Distributor assignments</CardTitle>
            <CardDescription>Every distributor that asked to operate in {country.name}.</CardDescription>
          </CardHeader>
          <CardContent className="px-0 sm:px-6">
            {assignments.length === 0 ? (
              <EmptyState icon={Network} title="No distributors yet" description={`No distributor has requested ${country.name}.`} />
            ) : (
              <DataTable
                head={
                  <>
                    <th className={thClass}>Distributor</th>
                    <th className={thClass}>Type</th>
                    <th className={thClass}>Status</th>
                    <th className={thClass}>Requested</th>
                  </>
                }
              >
                {assignments.map((a) => (
                  <tr key={a.id}>
                    <td className={`${tdClass} font-semibold text-slate-100`}>
                      <Link href={`/channel-admin/distributors/${a.distributor.id}`} className="hover:text-cyan-400">
                        {a.distributor.display_name}
                      </Link>
                      {a.distributor.status === 'suspended' && <span className="ml-2 text-rose-400 text-[11px]">(account suspended)</span>}
                    </td>
                    <td className={tdClass}>{a.is_primary ? 'Primary' : 'Additional'}</td>
                    <td className={tdClass}><AssignmentStatusBadge status={a.status} /></td>
                    <td className={tdClass}>{formatDate(a.created_at)}</td>
                  </tr>
                ))}
              </DataTable>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Distributor performance in {country.name}</CardTitle>
          <CardDescription>Partners, leads and deal value inside this country.</CardDescription>
        </CardHeader>
        <CardContent className="px-0 sm:px-6">
          <PerformanceTable
            rows={distributors}
            entityLabel="Distributor"
            hrefFor={(r) => `/channel-admin/distributors/${r.id}`}
            emptyText="No distributor activity in this country yet."
          />
        </CardContent>
      </Card>
    </div>
  );
}
