import React from 'react';
import Link from 'next/link';
import { Prisma } from '@prisma/client';
import { ClipboardCheck, Check, X, ShieldCheck, History } from 'lucide-react';
import { requireStaffSession } from '@/lib/auth/session';
import { prisma } from '@/lib/db';
import {
  countryScopeWhere,
  distributorCountryScopeWhere,
  narrowToCountry,
  partnerOrgScopeWhere,
} from '@/lib/hierarchy/scope';
import type { AssignmentStatus, StaffActor } from '@/lib/hierarchy/approval-rules';
import { overridePartnerAffiliationAction } from '@/lib/actions/hierarchy-admin';
import { ActionDialog } from '@/components/ui/action-dialog';
import { AssignmentActions } from '@/components/hierarchy/assignment-actions';
import {
  ApprovalEventBadge,
  ApprovalPath,
  AssignmentStatusBadge,
  DataTable,
  EmptyState,
  FilterBar,
  PAGE_SIZE,
  PageHeader,
  Pagination,
  TabNav,
  formatDate,
  parsePage,
  tdClass,
  thClass,
} from '@/components/hierarchy/ui';

export const dynamic = 'force-dynamic';

type Tab = 'open' | 'global' | 'partners' | 'history';

const APPROVAL_EVENTS = [
  'distributor_country.requested',
  'distributor_country.re_requested',
  'distributor_country.under_review',
  'distributor_country.country_manager_approved',
  'distributor_country.approved',
  'distributor_country.rejected',
  'distributor_country.suspended',
  'distributor_country.reinstated',
  'distributor_country.revoked',
  'distributor_country.added_by_global_admin',
  'distributor_country.removed',
  'partner.affiliation_requested',
  'partner.affiliation_approved',
  'partner.affiliation_rejected',
  'partner.affiliation_suspended',
  'partner.affiliation_reinstated',
  'global_admin.override',
];

export default async function ApprovalsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; q?: string; country?: string; page?: string; id?: string }>;
}) {
  const staff = await requireStaffSession();
  const sp = await searchParams;
  const requestedTab = (['open', 'global', 'partners', 'history'] as const).includes(sp.tab as Tab) ? (sp.tab as Tab) : null;
  const page = parsePage(sp.page);
  const search = sp.q?.trim().slice(0, 100);
  const scope = narrowToCountry(staff.scope, sp.country);

  const actor: StaffActor = staff.isGlobalAdmin
    ? { role: 'global_admin', userId: staff.session.userId }
    : { role: 'country_manager', userId: staff.session.userId, countryIds: staff.countryIds };

  const openStatuses: AssignmentStatus[] = ['pending', 'under_review'];
  const assignmentWhere = (statuses: AssignmentStatus[]): Prisma.DistributorCountryWhereInput => ({
    AND: [
      distributorCountryScopeWhere(scope),
      // A notification link (?id=) shows that request whatever its current status.
      sp.id ? { id: sp.id } : { status: { in: statuses } },
      search ? { distributor: { display_name: { contains: search, mode: 'insensitive' } } } : {},
    ],
  });
  const partnerWhere: Prisma.PartnerOrganizationWhereInput = {
    AND: [
      partnerOrgScopeWhere(scope),
      { affiliation_status: 'pending' },
      search ? { display_name: { contains: search, mode: 'insensitive' } } : {},
    ],
  };

  const [countryOptions, openCount, globalCount, partnerCount] = await Promise.all([
    prisma.country.findMany({ where: countryScopeWhere(staff.scope), select: { id: true, name: true }, orderBy: { name: 'asc' } }),
    prisma.distributorCountry.count({ where: { AND: [distributorCountryScopeWhere(scope), { status: { in: openStatuses } }] } }),
    prisma.distributorCountry.count({ where: { AND: [distributorCountryScopeWhere(scope), { status: 'awaiting_global_admin_approval' }] } }),
    prisma.partnerOrganization.count({ where: { AND: [partnerOrgScopeWhere(scope), { affiliation_status: 'pending' }] } }),
  ]);

  // Without an explicit tab, open the first queue that has work in it (the
  // Global Admin's own queue first). A notification link (?id=) keeps the
  // request tab, which shows that record whatever its status.
  const counts: Record<'open' | 'global' | 'partners', number> = { open: openCount, global: globalCount, partners: partnerCount };
  const preference: ('open' | 'global' | 'partners')[] = staff.isGlobalAdmin ? ['global', 'open', 'partners'] : ['open', 'partners'];
  const tab: Tab = requestedTab ?? (sp.id ? 'open' : (preference.find((t) => counts[t] > 0) ?? 'open'));

  const tabs: { id: Tab; label: string; count?: number }[] = [
    { id: 'open', label: staff.isGlobalAdmin ? 'Waiting for country manager' : 'Waiting for you', count: openCount },
    { id: 'global', label: 'Awaiting Global Admin', count: globalCount },
    { id: 'partners', label: 'Partner registrations', count: partnerCount },
    { id: 'history', label: 'History' },
  ];

  const tabHref = (id: Tab) => {
    const p = new URLSearchParams();
    p.set('tab', id);
    if (sp.country) p.set('country', sp.country);
    return `/channel-admin/approvals?${p.toString()}`;
  };

  let content: React.ReactNode;
  let total = 0;

  if (tab === 'open' || tab === 'global') {
    const where = assignmentWhere(tab === 'open' ? openStatuses : ['awaiting_global_admin_approval']);
    const [count, rows] = await Promise.all([
      prisma.distributorCountry.count({ where }),
      prisma.distributorCountry.findMany({
        where,
        include: {
          country: { select: { id: true, name: true } },
          distributor: { select: { id: true, display_name: true, website: true, status: true } },
          requested_by: { select: { full_name: true, email: true } },
        },
        orderBy: { created_at: 'asc' },
        skip: (page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
      }),
    ]);
    total = count;
    content =
      rows.length === 0 ? (
        <EmptyState
          icon={ShieldCheck}
          title="Nothing waiting"
          description={
            tab === 'open'
              ? 'New distributor registrations and country expansion requests appear here.'
              : 'Additional-country requests approved by a country manager wait here for a Global Admin.'
          }
        />
      ) : (
        <DataTable
          head={
            <>
              <th className={thClass}>Distributor</th>
              <th className={thClass}>Country</th>
              <th className={thClass}>Approval path</th>
              <th className={`${thClass} text-right`}>Decision</th>
            </>
          }
        >
          {rows.map((r) => (
            <tr key={r.id} className={sp.id === r.id ? 'bg-cyan-500/5' : 'hover:bg-slate-800/40'}>
              <td className={`${tdClass} min-w-[11rem]`}>
                <Link href={`/channel-admin/distributors/${r.distributor.id}`} className="font-semibold text-slate-100 hover:text-cyan-400">
                  {r.distributor.display_name}
                </Link>
                <div className="text-slate-500">{r.distributor.website}</div>
                {r.distributor.status === 'suspended' && <div className="text-rose-400">Account suspended</div>}
              </td>
              <td className={tdClass}>
                <div className="text-slate-200 whitespace-nowrap">{r.country.name}</div>
                <div className="text-slate-500 whitespace-nowrap">{r.is_primary ? 'Primary' : 'Additional country'}</div>
                <div className="text-slate-500 whitespace-nowrap">
                  {formatDate(r.created_at)}
                  {r.requested_by ? ` · ${r.requested_by.full_name}` : ''}
                </div>
              </td>
              <td className={`${tdClass} space-y-2`}>
                <AssignmentStatusBadge status={r.status} />
                <ApprovalPath
                  status={r.status}
                  countryManagerStatus={r.country_manager_status}
                  globalAdminStatus={r.global_admin_status}
                  requiresGlobalAdmin={r.requires_global_admin_approval}
                />
              </td>
              <td className={`${tdClass} text-right`}>
                <AssignmentActions actor={actor} assignment={r} distributorName={r.distributor.display_name} countryName={r.country.name} />
              </td>
            </tr>
          ))}
        </DataTable>
      );
  } else if (tab === 'partners') {
    const [count, rows] = await Promise.all([
      prisma.partnerOrganization.count({ where: partnerWhere }),
      prisma.partnerOrganization.findMany({
        where: partnerWhere,
        select: {
          id: true,
          display_name: true,
          website: true,
          affiliation_requested_at: true,
          operating_country: { select: { name: true } },
          distributor: { select: { id: true, display_name: true } },
        },
        orderBy: { affiliation_requested_at: 'asc' },
        skip: (page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
      }),
    ]);
    total = count;
    content =
      rows.length === 0 ? (
        <EmptyState icon={ShieldCheck} title="No pending partner registrations" description="Partners waiting for their distributor's decision appear here." />
      ) : (
        <DataTable
          head={
            <>
              <th className={thClass}>Partner</th>
              <th className={thClass}>Country</th>
              <th className={thClass}>Distributor</th>
              <th className={thClass}>Registered</th>
              <th className={`${thClass} text-right`}>{staff.isGlobalAdmin ? 'Override' : ''}</th>
            </>
          }
        >
          {rows.map((p) => (
            <tr key={p.id} className="hover:bg-slate-800/40">
              <td className={tdClass}>
                <Link href={`/channel-admin/partners/${p.id}`} className="font-semibold text-slate-100 hover:text-cyan-400">
                  {p.display_name}
                </Link>
                <div className="text-slate-500">{p.website}</div>
              </td>
              <td className={tdClass}>{p.operating_country?.name ?? '—'}</td>
              <td className={tdClass}>
                {p.distributor ? (
                  <Link href={`/channel-admin/distributors/${p.distributor.id}`} className="hover:text-cyan-400">
                    {p.distributor.display_name}
                  </Link>
                ) : (
                  '—'
                )}
                <div className="text-slate-500">Decides this registration</div>
              </td>
              <td className={tdClass}>{formatDate(p.affiliation_requested_at)}</td>
              <td className={`${tdClass} text-right`}>
                {staff.isGlobalAdmin && (
                  <div className="flex flex-wrap justify-end gap-1.5">
                    <ActionDialog
                      label="Approve"
                      icon={<Check className="h-3.5 w-3.5" />}
                      title={`Approve ${p.display_name} on behalf of the distributor?`}
                      description="Global Admin override: the partner gets access now and the distributor is notified. Recorded as an override."
                      fields={{ partnerId: p.id, decision: 'approve' }}
                      reason="optional"
                      reasonLabel="Note"
                      action={overridePartnerAffiliationAction}
                      successMessage="Partner approved"
                    />
                    <ActionDialog
                      label="Reject"
                      icon={<X className="h-3.5 w-3.5" />}
                      tone="danger"
                      title={`Reject ${p.display_name}?`}
                      description="Global Admin override: the partner and its distributor are notified."
                      fields={{ partnerId: p.id, decision: 'reject' }}
                      reason="required"
                      action={overridePartnerAffiliationAction}
                      successMessage="Partner rejected"
                    />
                  </div>
                )}
              </td>
            </tr>
          ))}
        </DataTable>
      );
  } else {
    // The separate `global_admin.override` row duplicates the decision row
    // (which carries `override: true`); it stays in the full audit log.
    const where: Prisma.AuditEventWhereInput = {
      event_type: { in: APPROVAL_EVENTS.filter((e) => e !== 'global_admin.override') },
      ...(scope.kind === 'country' ? { country_id: { in: scope.countryIds } } : {}),
    };
    const [count, rows] = await Promise.all([
      prisma.auditEvent.count({ where }),
      prisma.auditEvent.findMany({
        where,
        include: {
          actor: { select: { full_name: true, role: true } },
          country: { select: { name: true } },
          organization: { select: { id: true, display_name: true, organization_type: true } },
        },
        orderBy: { created_at: 'desc' },
        skip: (page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
      }),
    ]);
    total = count;
    content =
      rows.length === 0 ? (
        <EmptyState icon={History} title="No approval history yet" description="Every approval decision is recorded here with its actor, country and reason." />
      ) : (
        <DataTable
          head={
            <>
              <th className={thClass}>Organization</th>
              <th className={thClass}>Decision</th>
              <th className={thClass}>Country</th>
              <th className={thClass}>By</th>
              <th className={thClass}>Reason</th>
            </>
          }
        >
          {rows.map((h) => {
            const meta = (h.metadata ?? {}) as Record<string, unknown>;
            const orgHref = h.organization
              ? h.organization.organization_type === 'distributor'
                ? `/channel-admin/distributors/${h.organization.id}`
                : `/channel-admin/partners/${h.organization.id}`
              : null;
            return (
              <tr key={h.id}>
                <td className={`${tdClass} min-w-[10rem]`}>
                  {h.organization && orgHref ? (
                    <Link href={orgHref} className="font-semibold text-slate-100 hover:text-cyan-400">
                      {h.organization.display_name}
                    </Link>
                  ) : (
                    <span className="font-semibold text-slate-100">{(meta.distributor as string) ?? '—'}</span>
                  )}
                  <div className="text-slate-500 whitespace-nowrap">{new Date(h.created_at).toLocaleString('en-US')}</div>
                </td>
                <td className={tdClass}>
                  <ApprovalEventBadge eventType={h.event_type} override={meta.override === true} />
                </td>
                <td className={`${tdClass} whitespace-nowrap`}>{h.country?.name ?? '—'}</td>
                <td className={`${tdClass} whitespace-nowrap`}>{h.actor?.full_name ?? 'System'}</td>
                <td className={`${tdClass} max-w-xs text-slate-400`}>{typeof meta.reason === 'string' && meta.reason ? meta.reason : '—'}</td>
              </tr>
            );
          })}
        </DataTable>
      );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        icon={ClipboardCheck}
        title="Approvals"
        description={
          staff.isGlobalAdmin
            ? 'Distributor country requests, multi-country Global Admin approvals, and partner registrations across all countries.'
            : 'Distributor requests in your countries. Additional countries also need a Global Admin; partner registrations are decided by their distributor.'
        }
      />

      <TabNav
        label="Approval queues"
        tabs={tabs.map((t) => ({ href: tabHref(t.id), label: t.label, active: tab === t.id, count: t.count }))}
      />

      {tab !== 'history' && (
        <FilterBar
          action="/channel-admin/approvals"
          query={search}
          searchPlaceholder={tab === 'partners' ? 'Search partners' : 'Search distributors'}
          hidden={{ tab }}
          selects={[{ name: 'country', label: 'Country', value: sp.country, options: countryOptions.map((c) => ({ value: c.id, label: c.name })) }]}
        />
      )}
      {sp.id && (
        <p className="text-xs text-slate-400">
          Showing one request.{' '}
          <Link href={tabHref(tab)} className="text-cyan-400 hover:underline">
            Show all
          </Link>
        </p>
      )}

      {content}

      <Pagination basePath="/channel-admin/approvals" params={{ tab, q: search, country: sp.country }} page={page} total={total} />
    </div>
  );
}
