import React from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, Inbox, Send, RefreshCw, FilePlus2 } from 'lucide-react';
import { LeadStatus, Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { requirePartnerSession } from '@/lib/auth/session';
import { getPortalScope } from '@/lib/hierarchy/portal-context';
import { leadScopeWhere, partnerOrgScopeWhere } from '@/lib/hierarchy/scope';
import { assignLeadToPartnerAction, updateRegisteredLeadAction } from '@/lib/actions/distributor';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { StatusBadge } from '@/components/ui/badge';
import { Select } from '@/components/ui/select';
import { buttonVariants } from '@/components/ui/button';
import { ActionDialog } from '@/components/ui/action-dialog';
import { formatDate } from '@/components/hierarchy/ui';

export const dynamic = 'force-dynamic';

const OWNER_STATUSES: LeadStatus[] = ['new', 'working', 'qualified', 'disqualified', 'converted'];

/**
 * A lead registered by this organization (editable), or for a distributor a
 * lead in its partner network in the active country (read-only).
 */
export default async function RegisteredLeadPage({ params }: { params: Promise<{ leadId: string }> }) {
  const session = await requirePartnerSession();
  const { leadId } = await params;
  const { scope, distributor } = await getPortalScope(session);
  if (!scope) notFound();

  const visible: Prisma.LeadWhereInput =
    scope.kind === 'distributor'
      ? { OR: [{ owner_organization_id: session.partnerOrgId, country_id: scope.countryId }, leadScopeWhere(scope)] }
      : { owner_organization_id: session.partnerOrgId };

  const lead = await prisma.lead.findFirst({
    where: { AND: [visible, { id: leadId }] },
    include: {
      channel_country: { select: { name: true } },
      owner_organization: { select: { id: true, display_name: true } },
      created_by: { select: { full_name: true } },
      assigned_to: { select: { id: true, full_name: true } },
      assignments: {
        include: { organization: { select: { display_name: true } }, converted_deal: { select: { id: true, public_reference: true } } },
        orderBy: { assigned_at: 'desc' },
      },
    },
  });
  if (!lead) notFound();

  const isOwner = lead.owner_organization_id === session.partnerOrgId;
  const openAssignment = lead.assignments.find((a) => a.partner_acceptance_status !== 'declined');

  const [members, partners] = await Promise.all([
    isOwner
      ? prisma.partnerMembership.findMany({
          where: { partner_organization_id: session.partnerOrgId, user: { is_active: true } },
          select: { user: { select: { id: true, full_name: true } } },
        })
      : Promise.resolve([]),
    isOwner && distributor?.scope && !openAssignment && lead.status !== 'converted'
      ? prisma.partnerOrganization.findMany({
          where: { AND: [partnerOrgScopeWhere(distributor.scope), { affiliation_status: 'approved', status: 'active' }] },
          select: { id: true, display_name: true },
          orderBy: { display_name: 'asc' },
        })
      : Promise.resolve([]),
  ]);

  const field = (label: string, value: React.ReactNode) => (
    <div>
      <dt className="text-[11px] uppercase tracking-wider text-slate-500">{label}</dt>
      <dd className="mt-0.5 text-sm text-slate-200 break-words">{value || '—'}</dd>
    </div>
  );

  return (
    <div className="max-w-5xl space-y-6">
      <Link href={`/partner-portal/leads?view=${isOwner ? 'registered' : 'network'}`} className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-400 hover:text-cyan-400">
        <ArrowLeft className="h-3.5 w-3.5" /> Back to leads
      </Link>

      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white flex items-center gap-2.5">
            <Inbox className="h-6 w-6 text-cyan-400" />
            <span>{lead.company}</span>
            <StatusBadge status={lead.status} />
          </h1>
          <p className="text-sm text-slate-400 mt-1 font-mono">{lead.public_reference}</p>
        </div>
        {isOwner && (
          <div className="flex flex-wrap gap-2">
            {lead.status !== 'converted' && (
              <ActionDialog
                label="Update"
                icon={<RefreshCw className="h-4 w-4" />}
                size="md"
                title="Update lead"
                fields={{ leadId: lead.id }}
                confirmLabel="Save"
                action={updateRegisteredLeadAction}
                successMessage="Lead updated"
              >
                <Select label="Status" name="status" defaultValue={lead.status}>
                  {OWNER_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </Select>
                <Select label="Owner" name="assignedToUserId" defaultValue={lead.assigned_to?.id ?? ''}>
                  {members.map((m) => (
                    <option key={m.user.id} value={m.user.id}>
                      {m.user.full_name}
                    </option>
                  ))}
                </Select>
              </ActionDialog>
            )}
            {partners.length > 0 && (
              <ActionDialog
                label="Route to partner"
                icon={<Send className="h-4 w-4" />}
                size="md"
                title="Route this lead to a partner"
                description="The partner is notified and has 7 days to accept or decline."
                fields={{ leadId: lead.id }}
                confirmLabel="Assign"
                action={assignLeadToPartnerAction}
                successMessage="Lead assigned"
              >
                <Select label="Partner" name="partnerId" required defaultValue="">
                  <option value="" disabled>
                    Select a partner
                  </option>
                  {partners.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.display_name}
                    </option>
                  ))}
                </Select>
              </ActionDialog>
            )}
            {lead.status !== 'converted' && !openAssignment && (
              <Link href="/partner-portal/deals/new" className={buttonVariants({ variant: 'primary', size: 'md' })}>
                <FilePlus2 className="h-4 w-4" /> Register a deal
              </Link>
            )}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Prospect</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {field('Contact', `${lead.contact_first_name} ${lead.contact_last_name}`)}
              {field('Email', lead.contact_email)}
              {field('Phone', lead.contact_phone)}
              {field('Domain', lead.customer_domain)}
              {field('Customer country', `${lead.country}${lead.region ? `, ${lead.region}` : ''}`)}
              {field('Industry', lead.industry)}
              {field('Product interest', lead.product_interest)}
              {field('Estimated seats / nodes', lead.estimated_seat_count)}
              <div className="sm:col-span-2">{field('Notes', lead.customer_comment)}</div>
            </dl>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Channel</CardTitle>
            <CardDescription>Where this lead sits in the hierarchy.</CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="space-y-3">
              {field('Registered by', lead.owner_organization?.display_name ?? 'OmniPriv')}
              {field('Created by', lead.created_by?.full_name)}
              {field('Owner', lead.assigned_to?.full_name)}
              {field('Channel country', lead.channel_country?.name)}
              {field('Created', formatDate(lead.created_at))}
              {field('Last updated', formatDate(lead.updated_at))}
            </dl>
          </CardContent>
        </Card>
      </div>

      {lead.assignments.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Partner routing</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="divide-y divide-slate-800">
              {lead.assignments.map((a) => (
                <li key={a.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span className="text-slate-200">{a.organization.display_name}</span>
                  <span className="flex items-center gap-2 text-xs text-slate-500">
                    assigned {formatDate(a.assigned_at)} · due {formatDate(a.acceptance_deadline_at)}
                    <StatusBadge status={a.partner_acceptance_status} />
                    {a.converted_deal && <span className="font-mono text-cyan-400">{a.converted_deal.public_reference}</span>}
                  </span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
