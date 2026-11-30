import React from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, Building2, FileCheck2, Inbox } from 'lucide-react';
import { prisma } from '@/lib/db';
import type { StaffContext } from '@/lib/auth/session';
import { dealScopeWhere, leadScopeWhere, partnerOrgScopeWhere } from '@/lib/hierarchy/scope';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge, OrgStatusBadge, StatusBadge } from '@/components/ui/badge';
import { AffiliationStatusBadge, DataTable, EmptyState, formatDate, formatMoney, tdClass, thClass } from '@/components/hierarchy/ui';

/** Read-only partner view for a country manager (only partners in their countries). */
export async function CountryManagerPartnerView({ staff, partnerId }: { staff: StaffContext; partnerId: string }) {
  const partner = await prisma.partnerOrganization.findFirst({
    where: { AND: [partnerOrgScopeWhere(staff.scope), { id: partnerId }] },
    select: {
      id: true,
      legal_name: true,
      display_name: true,
      website: true,
      partner_type: true,
      tier: true,
      status: true,
      affiliation_status: true,
      created_at: true,
      operating_country: { select: { name: true } },
      distributor: { select: { id: true, display_name: true } },
      _count: { select: { memberships: true } },
    },
  });
  if (!partner) notFound();

  const [deals, leads] = await Promise.all([
    prisma.dealRegistration.findMany({
      where: { AND: [dealScopeWhere(staff.scope), { partner_organization_id: partner.id }] },
      select: { id: true, public_reference: true, customer_legal_name: true, status: true, estimated_deal_value: true, currency: true, created_at: true },
      orderBy: { created_at: 'desc' },
      take: 20,
    }),
    prisma.lead.findMany({
      where: {
        AND: [
          leadScopeWhere(staff.scope),
          { OR: [{ owner_organization_id: partner.id }, { assignments: { some: { partner_organization_id: partner.id } } }] },
        ],
      },
      select: { id: true, public_reference: true, company: true, status: true, created_at: true },
      orderBy: { created_at: 'desc' },
      take: 20,
    }),
  ]);

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <Link href="/channel-admin/partners" className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-400 hover:text-cyan-400">
        <ArrowLeft className="h-3.5 w-3.5" /> All partners
      </Link>
      <div className="p-6 rounded-xl bg-slate-900/70 border border-slate-800 space-y-2">
        <div className="flex flex-wrap items-center gap-3">
          <Building2 className="h-6 w-6 text-cyan-400" />
          <h1 className="text-2xl font-bold text-white tracking-tight">{partner.display_name}</h1>
          <Badge variant="info" size="sm">{partner.tier} Tier</Badge>
          <OrgStatusBadge status={partner.status} size="sm" />
          <AffiliationStatusBadge status={partner.affiliation_status} />
        </div>
        <p className="text-xs text-slate-400">
          {partner.legal_name} · {partner.website} · {partner.partner_type} · {partner.operating_country?.name ?? '—'} ·{' '}
          {partner.distributor ? (
            <Link href={`/channel-admin/distributors/${partner.distributor.id}`} className="hover:text-cyan-400">
              via {partner.distributor.display_name}
            </Link>
          ) : (
            'direct OmniPriv partner'
          )}{' '}
          · {partner._count.memberships} users · registered {formatDate(partner.created_at)}
        </p>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm flex items-center gap-2"><FileCheck2 className="h-4 w-4 text-cyan-400" /> Deal registrations</CardTitle>
            <CardDescription>Most recent 20 in your countries.</CardDescription>
          </CardHeader>
          <CardContent className="px-0 sm:px-6">
            {deals.length === 0 ? (
              <EmptyState icon={FileCheck2} title="No deals" description="This partner has not registered deals in your countries." />
            ) : (
              <DataTable head={<><th className={thClass}>Reference</th><th className={thClass}>Customer</th><th className={thClass}>Status</th><th className={`${thClass} text-right`}>Value</th></>}>
                {deals.map((d) => (
                  <tr key={d.id}>
                    <td className={`${tdClass} font-mono`}>{d.public_reference}</td>
                    <td className={tdClass}>{d.customer_legal_name}</td>
                    <td className={tdClass}><StatusBadge status={d.status} /></td>
                    <td className={`${tdClass} text-right tabular-nums`}>{formatMoney(d.estimated_deal_value, d.currency)}</td>
                  </tr>
                ))}
              </DataTable>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-sm flex items-center gap-2"><Inbox className="h-4 w-4 text-cyan-400" /> Leads</CardTitle>
            <CardDescription>Registered by or assigned to this partner.</CardDescription>
          </CardHeader>
          <CardContent className="px-0 sm:px-6">
            {leads.length === 0 ? (
              <EmptyState icon={Inbox} title="No leads" description="No leads for this partner in your countries." />
            ) : (
              <DataTable head={<><th className={thClass}>Reference</th><th className={thClass}>Company</th><th className={thClass}>Status</th><th className={thClass}>Created</th></>}>
                {leads.map((l) => (
                  <tr key={l.id}>
                    <td className={`${tdClass} font-mono`}>{l.public_reference}</td>
                    <td className={tdClass}>{l.company}</td>
                    <td className={tdClass}><StatusBadge status={l.status} /></td>
                    <td className={tdClass}>{formatDate(l.created_at)}</td>
                  </tr>
                ))}
              </DataTable>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
