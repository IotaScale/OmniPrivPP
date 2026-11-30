import React from 'react';
import { ClipboardCheck, Check, X } from 'lucide-react';
import { prisma } from '@/lib/db';
import { requireDistributorSession } from '@/lib/hierarchy/portal-context';
import { decidePartnerAction } from '@/lib/actions/distributor';
import { ActionDialog } from '@/components/ui/action-dialog';
import { ApprovalEventBadge, DataTable, EmptyState, PageHeader, formatDate, tdClass, thClass } from '@/components/hierarchy/ui';

export const dynamic = 'force-dynamic';

/**
 * Partner registrations waiting for this distributor, in every country where
 * the distributor is currently approved (so none is missed when switching
 * countries). The server action re-checks the country approval.
 */
export default async function DistributorApprovalsPage() {
  const ctx = await requireDistributorSession();
  const isOwner = ctx.session.membershipRole === 'partner_owner';
  const approvedIds = ctx.approvedCountries.map((c) => c.id);

  const [pending, recent] = await Promise.all([
    prisma.partnerOrganization.findMany({
      where: { distributor_organization_id: ctx.session.partnerOrgId, affiliation_status: 'pending', country_id: { in: approvedIds } },
      select: {
        id: true,
        display_name: true,
        legal_name: true,
        website: true,
        partner_type: true,
        primary_focus: true,
        company_summary: true,
        affiliation_requested_at: true,
        operating_country: { select: { name: true } },
        memberships: {
          where: { role: 'partner_owner' },
          select: { user: { select: { full_name: true, email: true, phone: true, job_title: true } } },
          take: 1,
        },
      },
      orderBy: { affiliation_requested_at: 'asc' },
    }),
    prisma.auditEvent.findMany({
      where: {
        event_type: { in: ['partner.affiliation_approved', 'partner.affiliation_rejected', 'partner.affiliation_suspended', 'partner.affiliation_reinstated'] },
        organization: { distributor_organization_id: ctx.session.partnerOrgId },
      },
      include: { organization: { select: { display_name: true } }, actor: { select: { full_name: true } }, country: { select: { name: true } } },
      orderBy: { created_at: 'desc' },
      take: 15,
    }),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader
        icon={ClipboardCheck}
        title="Partner Approvals"
        description="Partners who registered under your organization and are waiting for your decision. They get workspace access once you approve them."
      />

      {pending.length === 0 ? (
        <div className="border border-slate-800 rounded-xl bg-slate-900/50">
          <EmptyState icon={ClipboardCheck} title="No pending registrations" description="New partner registrations in your approved countries appear here, and you are notified." />
        </div>
      ) : (
        <DataTable
          head={
            <>
              <th className={thClass}>Partner</th>
              <th className={thClass}>Contact</th>
              <th className={thClass}>Country</th>
              <th className={thClass}>Registered</th>
              <th className={`${thClass} text-right`}>Decision</th>
            </>
          }
        >
          {pending.map((p) => {
            const owner = p.memberships[0]?.user;
            return (
              <tr key={p.id} className="hover:bg-slate-800/40 align-top">
                <td className={`${tdClass} max-w-sm`}>
                  <div className="font-semibold text-slate-100">{p.display_name}</div>
                  <div className="text-slate-500">{p.legal_name} · {p.website}</div>
                  <div className="text-slate-500">{p.partner_type}{p.primary_focus ? ` · ${p.primary_focus}` : ''}</div>
                  {p.company_summary && <p className="text-slate-400 mt-1 line-clamp-3">{p.company_summary}</p>}
                </td>
                <td className={tdClass}>
                  {owner ? (
                    <>
                      <div className="text-slate-200">{owner.full_name}</div>
                      <div className="text-slate-500">{owner.job_title ?? ''}</div>
                      <div className="text-slate-500 break-all">{owner.email}</div>
                      {owner.phone && <div className="text-slate-500">{owner.phone}</div>}
                    </>
                  ) : (
                    '—'
                  )}
                </td>
                <td className={tdClass}>{p.operating_country?.name ?? '—'}</td>
                <td className={tdClass}>{formatDate(p.affiliation_requested_at)}</td>
                <td className={`${tdClass} text-right`}>
                  {isOwner ? (
                    <div className="flex flex-wrap justify-end gap-1.5">
                      <ActionDialog
                        label="Approve"
                        icon={<Check className="h-3.5 w-3.5" />}
                        variant="primary"
                        title={`Approve ${p.display_name}?`}
                        description="The partner gets access to the OmniPriv Partner Portal under your organization and is notified by email."
                        fields={{ partnerId: p.id, decision: 'approve' }}
                        action={decidePartnerAction}
                        successMessage="Partner approved"
                      />
                      <ActionDialog
                        label="Reject"
                        icon={<X className="h-3.5 w-3.5" />}
                        tone="danger"
                        title={`Reject ${p.display_name}?`}
                        description="The partner is notified with your reason and does not get access."
                        fields={{ partnerId: p.id, decision: 'reject' }}
                        reason="required"
                        action={decidePartnerAction}
                        successMessage="Partner rejected"
                      />
                    </div>
                  ) : (
                    <span className="text-slate-500">An owner decides</span>
                  )}
                </td>
              </tr>
            );
          })}
        </DataTable>
      )}

      {recent.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-bold uppercase tracking-wider text-slate-400">Recent decisions</h2>
          <ul className="divide-y divide-slate-800 rounded-xl border border-slate-800 bg-slate-900/50">
            {recent.map((r) => {
              const meta = (r.metadata ?? {}) as Record<string, unknown>;
              return (
                <li key={r.id} className="px-4 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2">
                  <span className="flex flex-wrap items-center gap-2 text-slate-200">
                    <span className="font-semibold">{r.organization?.display_name ?? 'Partner'}</span>
                    <ApprovalEventBadge eventType={r.event_type} override={meta.override === true} />
                    {r.country && <span className="text-slate-500">{r.country.name}</span>}
                    {typeof meta.reason === 'string' && meta.reason && <span className="text-slate-500">“{meta.reason}”</span>}
                  </span>
                  <span className="text-slate-500">
                    {r.actor?.full_name ?? 'System'} · {formatDate(r.created_at)}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
