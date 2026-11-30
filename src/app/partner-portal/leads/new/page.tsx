import React from 'react';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ArrowLeft, UserPlus } from 'lucide-react';
import { prisma } from '@/lib/db';
import { requirePartnerSession } from '@/lib/auth/session';
import { getDistributorContext, loadPartnerHierarchyInfo } from '@/lib/hierarchy/portal-context';
import { partnerOrgScopeWhere } from '@/lib/hierarchy/scope';
import { PageHeader } from '@/components/hierarchy/ui';
import { RegisterLeadForm } from './register-lead-form';

export const dynamic = 'force-dynamic';

export default async function RegisterLeadPage() {
  const session = await requirePartnerSession();
  const distributor = await getDistributorContext(session);
  if (distributor && !distributor.scope) redirect('/partner-portal/countries');

  const [members, partners, channel] = await Promise.all([
    prisma.partnerMembership.findMany({
      where: { partner_organization_id: session.partnerOrgId, user: { is_active: true } },
      select: { user: { select: { id: true, full_name: true } } },
      orderBy: { user: { full_name: 'asc' } },
    }),
    distributor?.scope
      ? prisma.partnerOrganization.findMany({
          where: { AND: [partnerOrgScopeWhere(distributor.scope), { affiliation_status: 'approved', status: 'active' }] },
          select: { id: true, display_name: true },
          orderBy: { display_name: 'asc' },
        })
      : Promise.resolve(null),
    distributor ? Promise.resolve(null) : loadPartnerHierarchyInfo(session.partnerOrgId),
  ]);

  const countryName = distributor?.activeCountry?.name ?? channel?.country?.name ?? '';

  return (
    <div className="max-w-4xl space-y-6">
      <Link href="/partner-portal/leads?view=registered" className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-400 hover:text-cyan-400">
        <ArrowLeft className="h-3.5 w-3.5" /> Back to leads
      </Link>
      <PageHeader
        icon={UserPlus}
        title="Register a Lead"
        description={
          distributor
            ? `Register a prospect for ${distributor.activeCountry?.name}. You can keep it or route it to one of your partners.`
            : channel?.distributor
              ? `Register a prospect you sourced. It is recorded under ${channel.distributor.display_name}${countryName ? ` in ${countryName}` : ''}.`
              : 'Register a prospect you sourced, then work it and convert it into a deal registration.'
        }
      />
      <RegisterLeadForm
        members={members.map((m) => ({ id: m.user.id, name: m.user.full_name }))}
        currentUserId={session.userId}
        partners={partners ? partners.map((p) => ({ id: p.id, name: p.display_name })) : null}
        defaultCountry={countryName}
      />
    </div>
  );
}
