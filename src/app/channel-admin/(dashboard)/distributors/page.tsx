import React from 'react';
import Link from 'next/link';
import { Prisma } from '@prisma/client';
import { Network } from 'lucide-react';
import { requireStaffSession } from '@/lib/auth/session';
import { prisma } from '@/lib/db';
import { countryScopeWhere, distributorCountryScopeWhere, distributorOrgScopeWhere, narrowToCountry } from '@/lib/hierarchy/scope';
import { ASSIGNMENT_STATUS_LABELS, type AssignmentStatus } from '@/lib/hierarchy/approval-rules';
import { OrgStatusBadge } from '@/components/ui/badge';
import {
  AssignmentStatusBadge,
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

const STATUSES = Object.keys(ASSIGNMENT_STATUS_LABELS) as AssignmentStatus[];

export default async function DistributorsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; country?: string; status?: string; page?: string }>;
}) {
  const staff = await requireStaffSession();
  const { q, country, status, page: pageParam } = await searchParams;
  const page = parsePage(pageParam);
  const search = q?.trim().slice(0, 100);
  const statusFilter = STATUSES.includes(status as AssignmentStatus) ? (status as AssignmentStatus) : undefined;

  // The country filter can only narrow the staff member's scope, never widen it.
  const scope = narrowToCountry(staff.scope, country);
  const assignmentWhere: Prisma.DistributorCountryWhereInput = {
    ...distributorCountryScopeWhere(scope),
    ...(statusFilter ? { status: statusFilter } : {}),
  };
  const where: Prisma.PartnerOrganizationWhereInput = {
    AND: [
      distributorOrgScopeWhere(scope),
      statusFilter || country ? { distributor_countries: { some: assignmentWhere } } : {},
      search
        ? {
            OR: [
              { display_name: { contains: search, mode: 'insensitive' } },
              { legal_name: { contains: search, mode: 'insensitive' } },
              { website: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {},
    ],
  };

  const [countryOptions, total, distributors] = await Promise.all([
    prisma.country.findMany({ where: countryScopeWhere(staff.scope), select: { id: true, name: true }, orderBy: { name: 'asc' } }),
    prisma.partnerOrganization.count({ where }),
    prisma.partnerOrganization.findMany({
      where,
      orderBy: { display_name: 'asc' },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      select: {
        id: true,
        display_name: true,
        legal_name: true,
        website: true,
        status: true,
        created_at: true,
        // Country managers only ever receive the rows for their own countries.
        distributor_countries: {
          where: distributorCountryScopeWhere(staff.scope),
          select: { id: true, status: true, is_primary: true, country: { select: { name: true } } },
          orderBy: [{ is_primary: 'desc' }, { created_at: 'asc' }],
        },
        partners: {
          where: staff.isGlobalAdmin ? {} : { country_id: { in: staff.countryIds } },
          select: { id: true },
        },
      },
    }),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader
        icon={Network}
        title="Distributors"
        description={
          staff.isGlobalAdmin
            ? 'Every distributor, its countries and their independent approval statuses.'
            : 'Distributors operating in, or applying for, your countries.'
        }
      />

      <FilterBar
        action="/channel-admin/distributors"
        query={search}
        searchPlaceholder="Search by name or website"
        selects={[
          { name: 'country', label: 'Country', value: country, options: countryOptions.map((c) => ({ value: c.id, label: c.name })) },
          { name: 'status', label: 'Country status', value: statusFilter, options: STATUSES.map((s) => ({ value: s, label: ASSIGNMENT_STATUS_LABELS[s] })) },
        ]}
      />

      {distributors.length === 0 ? (
        <div className="border border-slate-800 rounded-xl bg-slate-900/50">
          <EmptyState
            icon={Network}
            title={search || country || statusFilter ? 'No distributors match' : 'No distributors yet'}
            description="Distributors register through the public registration page and appear here once they request a country."
          />
        </div>
      ) : (
        <DataTable
          head={
            <>
              <th className={thClass}>Distributor</th>
              <th className={thClass}>Countries</th>
              <th className={`${thClass} text-right`}>Partners</th>
              <th className={thClass}>Account</th>
              <th className={thClass}>Registered</th>
            </>
          }
        >
          {distributors.map((d) => (
            <tr key={d.id} className="hover:bg-slate-800/40 transition-colors">
              <td className={tdClass}>
                <Link href={`/channel-admin/distributors/${d.id}`} className="font-semibold text-slate-100 hover:text-cyan-400 hover:underline underline-offset-2">
                  {d.display_name}
                </Link>
                <div className="text-slate-500">{d.website}</div>
              </td>
              <td className={tdClass}>
                <ul className="space-y-1">
                  {d.distributor_countries.map((a) => (
                    <li key={a.id} className="flex items-center gap-2">
                      <span className="text-slate-200">{a.country.name}</span>
                      {a.is_primary && <span className="text-[10px] uppercase tracking-wider text-slate-500">primary</span>}
                      <AssignmentStatusBadge status={a.status} />
                    </li>
                  ))}
                </ul>
              </td>
              <td className={`${tdClass} text-right tabular-nums`}>{d.partners.length}</td>
              <td className={tdClass}><OrgStatusBadge status={d.status} size="sm" /></td>
              <td className={tdClass}>{formatDate(d.created_at)}</td>
            </tr>
          ))}
        </DataTable>
      )}

      <Pagination basePath="/channel-admin/distributors" params={{ q: search, country, status: statusFilter }} page={page} total={total} />
    </div>
  );
}
