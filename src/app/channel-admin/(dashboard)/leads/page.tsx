import React from 'react';
import { requireStaffSession } from '@/lib/auth/session';
import { ScopedLeadsView } from '@/components/hierarchy/scoped-records';
import { prisma } from '@/lib/db';
import { LeadManagementClient } from './lead-management-client';

export const dynamic = 'force-dynamic';

export default async function ChannelAdminLeadsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; country?: string; distributor?: string; status?: string; page?: string }>;
}) {
  const staff = await requireStaffSession();
  // Country managers get a read-only list limited to their countries.
  if (!staff.isGlobalAdmin) {
    return <ScopedLeadsView staff={staff} params={await searchParams} />;
  }

  const [leads, partners] = await Promise.all([
    prisma.lead.findMany({
      include: {
        assignments: {
          include: {
            organization: { select: { id: true, display_name: true } },
            converted_deal: { select: { id: true, public_reference: true } },
          },
          orderBy: { assigned_at: 'desc' },
        },
      },
      orderBy: { created_at: 'desc' },
    }),
    prisma.partnerOrganization.findMany({
      where: { status: 'active' },
      select: { id: true, display_name: true, tier: true },
      orderBy: { display_name: 'asc' },
    }),
  ]);

  return <LeadManagementClient leads={leads} partners={partners} />;
}
