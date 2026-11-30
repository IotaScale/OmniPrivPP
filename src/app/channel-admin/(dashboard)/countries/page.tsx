import React from 'react';
import Link from 'next/link';
import { Globe2, Power, PowerOff } from 'lucide-react';
import { Prisma } from '@prisma/client';
import { requireAdminSession } from '@/lib/auth/session';
import { prisma } from '@/lib/db';
import { setCountryActiveAction } from '@/lib/actions/hierarchy-admin';
import { ActionDialog } from '@/components/ui/action-dialog';
import { Badge } from '@/components/ui/badge';
import {
  DataTable,
  EmptyState,
  FilterBar,
  PAGE_SIZE,
  PageHeader,
  Pagination,
  parsePage,
  tdClass,
  thClass,
} from '@/components/hierarchy/ui';

export const dynamic = 'force-dynamic';

export default async function CountriesPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string; coverage?: string; page?: string }>;
}) {
  await requireAdminSession();
  const { q, status, coverage, page: pageParam } = await searchParams;
  const page = parsePage(pageParam);
  const search = q?.trim().slice(0, 100);

  // Countries with any distributor request or organization ("in use").
  const inUse: Prisma.CountryWhereInput = { OR: [{ distributor_assignments: { some: {} } }, { organizations: { some: {} } }] };
  const coverageWhere: Prisma.CountryWhereInput =
    coverage === 'in_use'
      ? inUse
      : coverage === 'needs_manager'
        ? { AND: [inUse, { manager_assignments: { none: {} } }] }
        : coverage === 'managed'
          ? { manager_assignments: { some: {} } }
          : {};

  const where: Prisma.CountryWhereInput = {
    AND: [
      search ? { OR: [{ name: { contains: search, mode: 'insensitive' } }, { iso_code: { equals: search.toUpperCase() } }] } : {},
      status === 'active' ? { is_active: true } : status === 'inactive' ? { is_active: false } : {},
      coverageWhere,
    ],
  };

  const [total, countries, activeCount, inUseCount, needsManagerCount] = await Promise.all([
    prisma.country.count({ where }),
    prisma.country.findMany({
      where,
      // Countries the channel actually works in come first.
      orderBy: [
        { is_active: 'desc' },
        { distributor_assignments: { _count: 'desc' } },
        { organizations: { _count: 'desc' } },
        { manager_assignments: { _count: 'desc' } },
        { name: 'asc' },
      ],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: {
        _count: { select: { manager_assignments: true, organizations: true, distributor_assignments: true } },
        distributor_assignments: { where: { status: 'approved' }, select: { id: true } },
      },
    }),
    prisma.country.count({ where: { is_active: true } }),
    prisma.country.count({ where: inUse }),
    prisma.country.count({ where: { AND: [inUse, { manager_assignments: { none: {} } }] } }),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader
        icon={Globe2}
        title="Countries"
        description="Activate the countries the channel operates in. Inactive countries are hidden from registration and grant no distributor access."
      />

      <div className="flex flex-wrap gap-2">
        <Link href="/channel-admin/countries?status=active" className="rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50">
          <Badge variant="success" size="md">{activeCount} active</Badge>
        </Link>
        <Link href="/channel-admin/countries?coverage=in_use" className="rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50">
          <Badge variant="info" size="md">{inUseCount} in use</Badge>
        </Link>
        {needsManagerCount > 0 && (
          <Link href="/channel-admin/countries?coverage=needs_manager" className="rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50">
            <Badge variant="warning" size="md">
              {needsManagerCount} in use without a country manager
            </Badge>
          </Link>
        )}
      </div>

      <FilterBar
        action="/channel-admin/countries"
        query={search}
        searchPlaceholder="Search by country name or ISO code"
        selects={[
          {
            name: 'coverage',
            label: 'Coverage',
            value: coverage,
            options: [
              { value: 'in_use', label: 'In use' },
              { value: 'needs_manager', label: 'In use, no country manager' },
              { value: 'managed', label: 'Has a country manager' },
            ],
          },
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

      {countries.length === 0 ? (
        <div className="border border-slate-800 rounded-xl bg-slate-900/50">
          <EmptyState icon={Globe2} title="No countries match" description="Clear the filters to see every country." />
        </div>
      ) : (
        <DataTable
          head={
            <>
              <th className={thClass}>Country</th>
              <th className={thClass}>ISO</th>
              <th className={thClass}>Status</th>
              <th className={`${thClass} text-right`}>Country managers</th>
              <th className={`${thClass} text-right`}>Approved distributors</th>
              <th className={`${thClass} text-right`}>Organizations</th>
              <th className={`${thClass} text-right`}>Actions</th>
            </>
          }
        >
          {countries.map((c) => (
            <tr key={c.id} className="hover:bg-slate-800/40 transition-colors">
              <td className={`${tdClass} font-semibold text-slate-100`}>
                <Link href={`/channel-admin/countries/${c.id}`} className="hover:text-cyan-400 hover:underline underline-offset-2">
                  {c.name}
                </Link>
              </td>
              <td className={`${tdClass} font-mono`}>{c.iso_code}</td>
              <td className={tdClass}>
                <Badge variant={c.is_active ? 'success' : 'outline'} size="sm">
                  {c.is_active ? 'Active' : 'Inactive'}
                </Badge>
              </td>
              <td className={`${tdClass} text-right tabular-nums`}>
                {c._count.manager_assignments === 0 && (c._count.distributor_assignments > 0 || c._count.organizations > 0) ? (
                  <Link href="/channel-admin/country-managers" className="text-amber-400 font-semibold hover:underline" title="Approvals here go to Global Admins">
                    None
                  </Link>
                ) : (
                  c._count.manager_assignments
                )}
              </td>
              <td className={`${tdClass} text-right tabular-nums`}>{c.distributor_assignments.length}</td>
              <td className={`${tdClass} text-right tabular-nums`}>{c._count.organizations}</td>
              <td className={`${tdClass} text-right`}>
                <ActionDialog
                  label={c.is_active ? 'Deactivate' : 'Activate'}
                  icon={c.is_active ? <PowerOff className="h-3.5 w-3.5" /> : <Power className="h-3.5 w-3.5" />}
                  tone={c.is_active ? 'danger' : 'default'}
                  title={`${c.is_active ? 'Deactivate' : 'Activate'} ${c.name}?`}
                  description={
                    c.is_active
                      ? 'The country disappears from registration, and distributors lose access to it until it is reactivated. Existing records are kept.'
                      : 'The country becomes available for distributor and partner registration.'
                  }
                  fields={{ countryId: c.id, active: String(!c.is_active) }}
                  action={setCountryActiveAction}
                  successMessage={c.is_active ? 'Country deactivated' : 'Country activated'}
                />
              </td>
            </tr>
          ))}
        </DataTable>
      )}

      <Pagination basePath="/channel-admin/countries" params={{ q: search, status, coverage }} page={page} total={total} />
    </div>
  );
}
