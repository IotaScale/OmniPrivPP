import React from 'react';
import { Prisma, UserRole } from '@prisma/client';
import { UserCog, UserPlus, Pencil, Power, PowerOff, Mail } from 'lucide-react';
import { requireAdminSession } from '@/lib/auth/session';
import { prisma } from '@/lib/db';
import {
  createCountryManagerAction,
  resendCountryManagerInviteAction,
  setCountryManagerActiveAction,
  updateCountryManagerAction,
} from '@/lib/actions/hierarchy-admin';
import { hasEstablishedPassword } from '@/lib/auth/password-flows';
import { ActionDialog } from '@/components/ui/action-dialog';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { CountryMultiSelect } from '@/components/hierarchy/country-multi-select';
import {
  DataTable,
  EmptyState,
  FilterBar,
  PAGE_SIZE,
  PageHeader,
  Pagination,
  formatDate,
  parsePage,
  tdClass,
  thClass,
} from '@/components/hierarchy/ui';

export const dynamic = 'force-dynamic';

export default async function CountryManagersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; country?: string; status?: string; page?: string }>;
}) {
  await requireAdminSession();
  const { q, country, status, page: pageParam } = await searchParams;
  const page = parsePage(pageParam);
  const search = q?.trim().slice(0, 100);

  const where: Prisma.UserWhereInput = {
    role: UserRole.country_manager,
    ...(search
      ? { OR: [{ full_name: { contains: search, mode: 'insensitive' } }, { email: { contains: search, mode: 'insensitive' } }] }
      : {}),
    ...(country ? { country_manager_assignments: { some: { country_id: country } } } : {}),
    ...(status === 'active' ? { is_active: true } : status === 'inactive' ? { is_active: false } : {}),
  };

  const [countries, total, managers] = await Promise.all([
    prisma.country.findMany({ where: { is_active: true }, select: { id: true, name: true, iso_code: true }, orderBy: { name: 'asc' } }),
    prisma.user.count({ where }),
    prisma.user.findMany({
      where,
      orderBy: [{ is_active: 'desc' }, { full_name: 'asc' }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      select: {
        id: true,
        full_name: true,
        email: true,
        job_title: true,
        is_active: true,
        created_at: true,
        country_manager_assignments: {
          select: { country: { select: { id: true, name: true } } },
          orderBy: { country: { name: 'asc' } },
        },
      },
    }),
  ]);
  const invitePending = new Map(
    await Promise.all(managers.map(async (m) => [m.id, !(await hasEstablishedPassword(m.id))] as const))
  );

  return (
    <div className="space-y-6">
      <PageHeader
        icon={UserCog}
        title="Country Managers"
        description="OmniPriv staff who approve distributors and oversee the channel in their assigned countries. Country managers cannot register publicly."
        actions={
          <ActionDialog
            label="Add country manager"
            icon={<UserPlus className="h-4 w-4" />}
            variant="primary"
            size="md"
            title="Add a country manager"
            description="They receive an email with a single-use link to set their password, then sign in at the console login."
            confirmLabel="Create and invite"
            action={createCountryManagerAction}
            successMessage="Country manager created"
          >
            <Input label="Full name" name="fullName" required maxLength={120} />
            <Input label="Work email" name="email" type="email" required />
            <Input label="Job title" name="jobTitle" maxLength={120} />
            <CountryMultiSelect countries={countries} required helperText="They will only see data from these countries." />
          </ActionDialog>
        }
      />

      <FilterBar
        action="/channel-admin/country-managers"
        query={search}
        searchPlaceholder="Search by name or email"
        selects={[
          { name: 'country', label: 'Country', value: country, options: countries.map((c) => ({ value: c.id, label: c.name })) },
          {
            name: 'status',
            label: 'Status',
            value: status,
            options: [
              { value: 'active', label: 'Active' },
              { value: 'inactive', label: 'Inactive' },
            ],
          },
        ]}
      />

      {managers.length === 0 ? (
        <div className="border border-slate-800 rounded-xl bg-slate-900/50">
          <EmptyState
            icon={UserCog}
            title={search || country || status ? 'No country managers match' : 'No country managers yet'}
            description="Add a country manager to route distributor approvals in their countries. Without one, requests go to Global Admins."
          />
        </div>
      ) : (
        <DataTable
          head={
            <>
              <th className={thClass}>Country manager</th>
              <th className={thClass}>Countries</th>
              <th className={thClass}>Status</th>
              <th className={thClass}>Created</th>
              <th className={`${thClass} text-right`}>Actions</th>
            </>
          }
        >
          {managers.map((m) => (
            <tr key={m.id} className="hover:bg-slate-800/40 transition-colors">
              <td className={tdClass}>
                <div className="font-semibold text-slate-100">{m.full_name}</div>
                <div className="text-slate-500">{m.email}</div>
                {m.job_title && <div className="text-slate-500">{m.job_title}</div>}
              </td>
              <td className={`${tdClass} max-w-xs`}>
                {m.country_manager_assignments.length === 0 ? (
                  <span className="text-rose-400">None</span>
                ) : (
                  <div className="flex flex-wrap gap-1">
                    {m.country_manager_assignments.map((a) => (
                      <Badge key={a.country.id} variant="neutral" size="sm">
                        {a.country.name}
                      </Badge>
                    ))}
                  </div>
                )}
              </td>
              <td className={tdClass}>
                <div className="flex flex-col items-start gap-1">
                  <Badge variant={m.is_active ? 'success' : 'outline'} size="sm">
                    {m.is_active ? 'Active' : 'Inactive'}
                  </Badge>
                  {m.is_active && invitePending.get(m.id) && (
                    <Badge variant="warning" size="sm">Invite pending</Badge>
                  )}
                </div>
              </td>
              <td className={tdClass}>{formatDate(m.created_at)}</td>
              <td className={`${tdClass} text-right`}>
                <div className="flex flex-wrap justify-end gap-1.5">
                  <ActionDialog
                    label="Edit"
                    icon={<Pencil className="h-3.5 w-3.5" />}
                    title={`Edit ${m.full_name}`}
                    description="Changing countries takes effect on their next request."
                    fields={{ userId: m.id }}
                    confirmLabel="Save changes"
                    action={updateCountryManagerAction}
                    successMessage="Country manager updated"
                  >
                    <Input label="Full name" name="fullName" defaultValue={m.full_name} required maxLength={120} />
                    <Input label="Job title" name="jobTitle" defaultValue={m.job_title ?? ''} maxLength={120} />
                    <CountryMultiSelect
                      countries={countries}
                      defaultSelected={m.country_manager_assignments.map((a) => a.country.id)}
                      required
                    />
                  </ActionDialog>
                  {m.is_active && invitePending.get(m.id) && (
                    <ActionDialog
                      label="Resend invite"
                      icon={<Mail className="h-3.5 w-3.5" />}
                      title={`Resend the invitation to ${m.email}?`}
                      description="A new single-use set-password link is emailed. Earlier links stop working once a password is set."
                      fields={{ userId: m.id }}
                      action={resendCountryManagerInviteAction}
                      successMessage="Invitation re-sent"
                    />
                  )}
                  <ActionDialog
                    label={m.is_active ? 'Deactivate' : 'Activate'}
                    icon={m.is_active ? <PowerOff className="h-3.5 w-3.5" /> : <Power className="h-3.5 w-3.5" />}
                    tone={m.is_active ? 'danger' : 'default'}
                    title={`${m.is_active ? 'Deactivate' : 'Activate'} ${m.full_name}?`}
                    description={
                      m.is_active
                        ? 'They lose console access immediately. Their past decisions stay in the audit log.'
                        : 'They regain access to their assigned countries.'
                    }
                    fields={{ userId: m.id, active: String(!m.is_active) }}
                    action={setCountryManagerActiveAction}
                    successMessage={m.is_active ? 'Country manager deactivated' : 'Country manager activated'}
                  />
                </div>
              </td>
            </tr>
          ))}
        </DataTable>
      )}

      <Pagination basePath="/channel-admin/country-managers" params={{ q: search, country, status }} page={page} total={total} />
    </div>
  );
}
