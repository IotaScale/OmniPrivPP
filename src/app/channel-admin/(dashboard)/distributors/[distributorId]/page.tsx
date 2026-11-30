import React from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, Network, Plus, PauseCircle, PlayCircle, History, Building2 } from 'lucide-react';
import { requireStaffSession } from '@/lib/auth/session';
import { prisma } from '@/lib/db';
import { distributorCountryScopeWhere } from '@/lib/hierarchy/scope';
import type { StaffActor } from '@/lib/hierarchy/approval-rules';
import { addDistributorCountryAction, setOrganizationAccountStatusAction } from '@/lib/actions/hierarchy-admin';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { OrgStatusBadge } from '@/components/ui/badge';
import { Select } from '@/components/ui/select';
import { ActionDialog } from '@/components/ui/action-dialog';
import { AssignmentActions } from '@/components/hierarchy/assignment-actions';
import {
  AffiliationStatusBadge,
  ApprovalEventBadge,
  ApprovalPath,
  AssignmentStatusBadge,
  DataTable,
  EmptyState,
  formatDate,
  tdClass,
  thClass,
} from '@/components/hierarchy/ui';

export const dynamic = 'force-dynamic';

export default async function DistributorDetailPage({ params }: { params: Promise<{ distributorId: string }> }) {
  const staff = await requireStaffSession();
  const { distributorId } = await params;
  const assignmentScope = distributorCountryScopeWhere(staff.scope);

  const distributor = await prisma.partnerOrganization.findFirst({
    where: {
      id: distributorId,
      organization_type: 'distributor',
      // Country managers can only open distributors with a row in their countries.
      ...(staff.isGlobalAdmin ? {} : { distributor_countries: { some: assignmentScope } }),
    },
    include: {
      distributor_countries: {
        where: assignmentScope,
        include: {
          country: { select: { id: true, name: true } },
          country_manager_decided_by: { select: { full_name: true } },
          global_admin_decided_by: { select: { full_name: true } },
        },
        orderBy: [{ is_primary: 'desc' }, { created_at: 'asc' }],
      },
      memberships: {
        where: { role: 'partner_owner' },
        include: { user: { select: { full_name: true, email: true, phone: true } } },
        take: 3,
      },
    },
  });
  if (!distributor) notFound();

  const [partners, history, otherCountryCount, addableCountries] = await Promise.all([
    prisma.partnerOrganization.findMany({
      where: {
        distributor_organization_id: distributor.id,
        ...(staff.isGlobalAdmin ? {} : { country_id: { in: staff.countryIds } }),
      },
      select: {
        id: true,
        display_name: true,
        status: true,
        affiliation_status: true,
        affiliation_requested_at: true,
        operating_country: { select: { name: true } },
        _count: { select: { deals: true } },
      },
      orderBy: { display_name: 'asc' },
      take: 200,
    }),
    prisma.auditEvent.findMany({
      where: {
        partner_organization_id: distributor.id,
        OR: [{ entity_type: 'distributor_country' }, { event_type: { startsWith: 'organization.account_' } }],
        NOT: { event_type: 'global_admin.override' },
        ...(staff.isGlobalAdmin ? {} : { country_id: { in: staff.countryIds } }),
      },
      include: { actor: { select: { full_name: true } }, country: { select: { name: true } } },
      orderBy: { created_at: 'desc' },
      take: 40,
    }),
    staff.isGlobalAdmin
      ? Promise.resolve(0)
      : prisma.distributorCountry.count({ where: { distributor_organization_id: distributor.id, country_id: { notIn: staff.countryIds } } }),
    staff.isGlobalAdmin
      ? prisma.country.findMany({
          where: {
            is_active: true,
            distributor_assignments: {
              none: { distributor_organization_id: distributor.id, status: { notIn: ['rejected', 'revoked'] } },
            },
          },
          select: { id: true, name: true },
          orderBy: { name: 'asc' },
        })
      : Promise.resolve([]),
  ]);

  const actor: StaffActor = staff.isGlobalAdmin
    ? { role: 'global_admin', userId: staff.session.userId }
    : { role: 'country_manager', userId: staff.session.userId, countryIds: staff.countryIds };

  return (
    <div className="space-y-6">
      <Link href="/channel-admin/distributors" className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-400 hover:text-cyan-400">
        <ArrowLeft className="h-3.5 w-3.5" /> All distributors
      </Link>

      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight text-white flex items-center gap-2.5">
            <Network className="h-6 w-6 text-cyan-400 shrink-0" />
            <span className="truncate">{distributor.display_name}</span>
            <OrgStatusBadge status={distributor.status} size="sm" />
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            {distributor.legal_name} · {distributor.website} · registered {formatDate(distributor.created_at)}
          </p>
          {distributor.memberships.length > 0 && (
            <p className="text-xs text-slate-500 mt-1">
              Owner{distributor.memberships.length > 1 ? 's' : ''}:{' '}
              {distributor.memberships.map((m) => `${m.user.full_name} (${m.user.email})`).join(', ')}
            </p>
          )}
        </div>

        {staff.isGlobalAdmin && (
          <div className="flex flex-wrap gap-2">
            <ActionDialog
              label="Add country"
              icon={<Plus className="h-3.5 w-3.5" />}
              title={`Authorize ${distributor.display_name} in another country`}
              description="As Global Admin your decision is final: the country is approved immediately and its country managers are notified."
              fields={{ distributorId: distributor.id }}
              confirmLabel="Add and approve"
              action={addDistributorCountryAction}
              successMessage="Country added"
              disabledReason={addableCountries.length === 0 ? 'No other active countries available' : undefined}
            >
              <Select label="Country" name="countryId" required defaultValue="">
                <option value="" disabled>
                  Select a country
                </option>
                {addableCountries.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </ActionDialog>
            {distributor.status === 'active' ? (
              <ActionDialog
                label="Suspend account"
                icon={<PauseCircle className="h-3.5 w-3.5" />}
                tone="danger"
                title={`Suspend the whole ${distributor.display_name} account?`}
                description="Every user of this distributor loses access in all countries until the account is reactivated. To stop one country only, suspend that country instead."
                fields={{ organizationId: distributor.id, status: 'suspended' }}
                reason="required"
                action={setOrganizationAccountStatusAction}
                successMessage="Account suspended"
              />
            ) : (
              <ActionDialog
                label="Reactivate account"
                icon={<PlayCircle className="h-3.5 w-3.5" />}
                title={`Reactivate ${distributor.display_name}?`}
                description="Users regain access to every country whose authorization is still approved."
                fields={{ organizationId: distributor.id, status: 'active' }}
                action={setOrganizationAccountStatusAction}
                successMessage="Account reactivated"
              />
            )}
          </div>
        )}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Country authorizations</CardTitle>
          <CardDescription>
            Each country has its own approval status. Additional countries need the country manager and then a Global Admin.
            {otherCountryCount > 0 && ` This distributor also operates in ${otherCountryCount} ${otherCountryCount === 1 ? 'country' : 'countries'} outside your scope.`}
          </CardDescription>
        </CardHeader>
        <CardContent className="px-0 sm:px-6">
          {distributor.distributor_countries.length === 0 ? (
            <EmptyState icon={Network} title="No country assignments" description="This distributor has not requested any country yet." />
          ) : (
            <DataTable
              head={
                <>
                  <th className={thClass}>Country</th>
                  <th className={thClass}>Approval</th>
                  <th className={`${thClass} text-right`}>Actions</th>
                </>
              }
            >
              {distributor.distributor_countries.map((a) => (
                <tr key={a.id} className="align-top">
                  <td className={`${tdClass} min-w-[9rem]`}>
                    <div className="font-semibold text-slate-100">{a.country.name}</div>
                    <div className="text-slate-500">{a.is_primary ? 'Primary country' : 'Additional country'}</div>
                    <div className="text-slate-500 whitespace-nowrap">requested {formatDate(a.created_at)}</div>
                  </td>
                  <td className={`${tdClass} space-y-2 min-w-[16rem]`}>
                    <div className="flex flex-wrap items-center gap-2">
                      <AssignmentStatusBadge status={a.status} />
                      {a.approved_at && a.status === 'approved' && <span className="text-slate-500">since {formatDate(a.approved_at)}</span>}
                    </div>
                    <ApprovalPath
                      status={a.status}
                      countryManagerStatus={a.country_manager_status}
                      globalAdminStatus={a.global_admin_status}
                      requiresGlobalAdmin={a.requires_global_admin_approval}
                    />
                    {(a.country_manager_decided_by || a.global_admin_decided_by) && (
                      <div className="text-slate-500 space-y-0.5">
                        {a.country_manager_decided_by && (
                          <div>
                            Country manager step: {a.country_manager_decided_by.full_name}, {formatDate(a.country_manager_decided_at)}
                          </div>
                        )}
                        {a.global_admin_decided_by && (
                          <div>
                            Global Admin step: {a.global_admin_decided_by.full_name}, {formatDate(a.global_admin_decided_at)}
                          </div>
                        )}
                      </div>
                    )}
                    {(a.rejection_reason || a.status_reason) && (
                      <div className="rounded-lg border border-line bg-surface-muted px-2.5 py-1.5 text-slate-300">
                        {a.rejection_reason ? `Rejected: ${a.rejection_reason}` : a.status_reason}
                      </div>
                    )}
                  </td>
                  <td className={`${tdClass} text-right`}>
                    <AssignmentActions
                      actor={actor}
                      assignment={a}
                      distributorName={distributor.display_name}
                      countryName={a.country.name}
                      allowRemove
                    />
                  </td>
                </tr>
              ))}
            </DataTable>
          )}
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Building2 className="h-4 w-4 text-cyan-400" /> Partners
            </CardTitle>
            <CardDescription>Partners registered under this distributor{staff.isGlobalAdmin ? '' : ' in your countries'}.</CardDescription>
          </CardHeader>
          <CardContent className="px-0 sm:px-6">
            {partners.length === 0 ? (
              <EmptyState icon={Building2} title="No partners yet" description="Partners pick this distributor when they register in one of its approved countries." />
            ) : (
              <DataTable
                head={
                  <>
                    <th className={thClass}>Partner</th>
                    <th className={thClass}>Country</th>
                    <th className={thClass}>Approval</th>
                    <th className={`${thClass} text-right`}>Deals</th>
                  </>
                }
              >
                {partners.map((p) => (
                  <tr key={p.id}>
                    <td className={`${tdClass} font-semibold text-slate-100`}>
                      <Link href={`/channel-admin/partners/${p.id}`} className="hover:text-cyan-400">
                        {p.display_name}
                      </Link>
                    </td>
                    <td className={tdClass}>{p.operating_country?.name ?? '—'}</td>
                    <td className={tdClass}><AffiliationStatusBadge status={p.affiliation_status} /></td>
                    <td className={`${tdClass} text-right tabular-nums`}>{p._count.deals}</td>
                  </tr>
                ))}
              </DataTable>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <History className="h-4 w-4 text-cyan-400" /> Approval history
            </CardTitle>
            <CardDescription>Immutable audit trail of decisions{staff.isGlobalAdmin ? '' : ' in your countries'}.</CardDescription>
          </CardHeader>
          <CardContent>
            {history.length === 0 ? (
              <p className="text-xs text-slate-400">No decisions recorded yet.</p>
            ) : (
              <ol className="relative space-y-4 border-l border-line pl-4">
                {history.map((h) => {
                  const meta = (h.metadata ?? {}) as Record<string, unknown>;
                  return (
                    <li key={h.id} className="relative text-xs">
                      <span aria-hidden="true" className="absolute -left-[21px] top-1.5 h-2 w-2 rounded-full bg-line-strong ring-4 ring-surface" />
                      <div className="flex flex-wrap items-center gap-2">
                        <ApprovalEventBadge eventType={h.event_type} override={meta.override === true} />
                        {h.country && <span className="text-slate-300 font-semibold">{h.country.name}</span>}
                      </div>
                      <div className="text-slate-500 mt-1">
                        {h.actor?.full_name ?? 'System'} · {new Date(h.created_at).toLocaleString('en-US')}
                      </div>
                      {typeof meta.reason === 'string' && meta.reason && <div className="text-slate-400 mt-0.5">“{meta.reason}”</div>}
                    </li>
                  );
                })}
              </ol>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
