import React from 'react';
import Link from 'next/link';
import { Prisma } from '@prisma/client';
import { Link2, Network, MapPin } from 'lucide-react';
import { requireAdminSession } from '@/lib/auth/session';
import { prisma } from '@/lib/db';
import { loadRegistrationOptions } from '@/lib/hierarchy/registration';
import { countryIdForIso, suggestIsoCode } from '@/lib/countries/iso-3166';
import {
  assignPartnerHierarchyAction,
  assignRecordCountryAction,
  convertToDistributorAction,
} from '@/lib/actions/hierarchy-admin';
import { ActionDialog } from '@/components/ui/action-dialog';
import { Badge } from '@/components/ui/badge';
import { Select } from '@/components/ui/select';
import { CountryDistributorPicker } from '@/components/hierarchy/country-distributor-picker';
import {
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

type Tab = 'partners' | 'deals' | 'leads';

/**
 * Controlled assignment of records created before the distribution
 * hierarchy existed. Nothing is assigned automatically: the page suggests a
 * country only when the legacy free-text value is an exact name / ISO match,
 * and a Global Admin confirms every assignment (audited).
 */
export default async function AssignmentsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; q?: string; page?: string }>;
}) {
  await requireAdminSession();
  const sp = await searchParams;
  const tab: Tab = (['partners', 'deals', 'leads'] as const).includes(sp.tab as Tab) ? (sp.tab as Tab) : 'partners';
  const page = parsePage(sp.page);
  const search = sp.q?.trim().slice(0, 100);

  const partnerWhere: Prisma.PartnerOrganizationWhereInput = {
    country_id: null,
    ...(search ? { display_name: { contains: search, mode: 'insensitive' } } : {}),
  };
  const dealWhere: Prisma.DealRegistrationWhereInput = {
    country_id: null,
    ...(search
      ? {
          OR: [
            { public_reference: { contains: search, mode: 'insensitive' } },
            { customer_legal_name: { contains: search, mode: 'insensitive' } },
          ],
        }
      : {}),
  };
  const leadWhere: Prisma.LeadWhereInput = {
    country_id: null,
    ...(search
      ? { OR: [{ public_reference: { contains: search, mode: 'insensitive' } }, { company: { contains: search, mode: 'insensitive' } }] }
      : {}),
  };

  const [options, partnerCount, dealCount, leadCount] = await Promise.all([
    loadRegistrationOptions(),
    prisma.partnerOrganization.count({ where: { country_id: null } }),
    prisma.dealRegistration.count({ where: { country_id: null } }),
    prisma.lead.count({ where: { country_id: null } }),
  ]);
  const countryIds = new Set(options.countries.map((c) => c.id));
  const suggestionFor = (text: string | null | undefined) => {
    const iso = suggestIsoCode(text);
    const id = iso ? countryIdForIso(iso) : null;
    return id && countryIds.has(id) ? id : null;
  };
  const countryName = (id: string | null) => options.countries.find((c) => c.id === id)?.name;

  const tabs: { id: Tab; label: string; count: number }[] = [
    { id: 'partners', label: 'Organizations', count: partnerCount },
    { id: 'deals', label: 'Deals', count: dealCount },
    { id: 'leads', label: 'Leads', count: leadCount },
  ];

  let content: React.ReactNode;
  let total = 0;

  if (tab === 'partners') {
    const [count, rows] = await Promise.all([
      prisma.partnerOrganization.count({ where: partnerWhere }),
      prisma.partnerOrganization.findMany({
        where: partnerWhere,
        select: {
          id: true,
          display_name: true,
          country: true,
          region: true,
          partner_type: true,
          organization_type: true,
          created_at: true,
          _count: { select: { deals: true, owned_leads: true, lead_assignments: true } },
        },
        orderBy: { created_at: 'asc' },
        skip: (page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
      }),
    ]);
    total = count;
    content =
      rows.length === 0 ? (
        <EmptyState icon={Link2} title="All organizations are assigned" description="Every partner organization has a country." />
      ) : (
        <DataTable
          head={
            <>
              <th className={thClass}>Organization</th>
              <th className={thClass}>Recorded country (free text)</th>
              <th className={thClass}>Suggestion</th>
              <th className={`${thClass} text-right`}>Deals / leads</th>
              <th className={`${thClass} text-right`}>Assign</th>
            </>
          }
        >
          {rows.map((o) => {
            const suggested = suggestionFor(o.country);
            return (
              <tr key={o.id} className="hover:bg-slate-800/40">
                <td className={tdClass}>
                  <Link href={`/channel-admin/partners/${o.id}`} className="font-semibold text-slate-100 hover:text-cyan-400">
                    {o.display_name}
                  </Link>
                  <div className="text-slate-500">{o.partner_type} · since {formatDate(o.created_at)}</div>
                </td>
                <td className={tdClass}>{o.country || '—'}{o.region && o.region !== o.country ? `, ${o.region}` : ''}</td>
                <td className={tdClass}>
                  {suggested ? <Badge variant="info" size="sm">{countryName(suggested)}</Badge> : <span className="text-slate-500">No exact match</span>}
                </td>
                <td className={`${tdClass} text-right tabular-nums`}>
                  {o._count.deals} / {o._count.owned_leads + o._count.lead_assignments}
                </td>
                <td className={`${tdClass} text-right`}>
                  <div className="flex flex-wrap justify-end gap-1.5">
                    <ActionDialog
                      label="Assign"
                      icon={<MapPin className="h-3.5 w-3.5" />}
                      variant="primary"
                      title={`Assign ${o.display_name}`}
                      description="Sets the operating country and, optionally, the distributor it belongs to. The partner keeps its current access."
                      fields={{ organizationId: o.id }}
                      confirmLabel="Assign"
                      action={assignPartnerHierarchyAction}
                      successMessage="Organization assigned"
                    >
                      <CountryDistributorPicker
                        countries={options.countries}
                        distributorsByCountry={options.distributorsByCountry}
                        defaultCountryId={suggested}
                        excludeDistributorId={o.id}
                      />
                      <label className="flex items-start gap-2.5 text-[0.8125rem] text-ink-soft">
                        <input type="checkbox" name="cascade" defaultChecked className="mt-0.5 h-4 w-4 rounded accent-[#00B8DB]" />
                        <span>Also apply to this organization&apos;s deals and leads that have no country yet.</span>
                      </label>
                    </ActionDialog>
                    <ActionDialog
                      label="Make distributor"
                      icon={<Network className="h-3.5 w-3.5" />}
                      title={`Convert ${o.display_name} into a distributor?`}
                      description="Use this for existing organizations that are really distributors. It becomes a distributor approved in the chosen primary country; its users keep their accounts."
                      fields={{ organizationId: o.id }}
                      confirmLabel="Convert"
                      action={convertToDistributorAction}
                      successMessage="Converted to distributor"
                    >
                      <Select label="Primary country" name="countryId" required defaultValue={suggested ?? ''}>
                        <option value="" disabled>
                          Select a country
                        </option>
                        {options.countries.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </Select>
                    </ActionDialog>
                  </div>
                </td>
              </tr>
            );
          })}
        </DataTable>
      );
  } else if (tab === 'deals') {
    const [count, rows] = await Promise.all([
      prisma.dealRegistration.count({ where: dealWhere }),
      prisma.dealRegistration.findMany({
        where: dealWhere,
        select: {
          id: true,
          public_reference: true,
          customer_legal_name: true,
          customer_country: true,
          status: true,
          created_at: true,
          organization: { select: { id: true, display_name: true } },
        },
        orderBy: { created_at: 'asc' },
        skip: (page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
      }),
    ]);
    total = count;
    content =
      rows.length === 0 ? (
        <EmptyState icon={Link2} title="All deals are assigned" description="Every deal registration has a channel country." />
      ) : (
        <DataTable
          head={
            <>
              <th className={thClass}>Deal</th>
              <th className={thClass}>Registered by</th>
              <th className={thClass}>Customer country</th>
              <th className={`${thClass} text-right`}>Assign</th>
            </>
          }
        >
          {rows.map((d) => {
            const suggested = suggestionFor(d.customer_country);
            return (
              <tr key={d.id} className="hover:bg-slate-800/40">
                <td className={tdClass}>
                  <div className="font-mono font-semibold text-slate-100">{d.public_reference}</div>
                  <div className="text-slate-500">{d.customer_legal_name} · {d.status.replace(/_/g, ' ')}</div>
                </td>
                <td className={tdClass}>{d.organization.display_name}</td>
                <td className={tdClass}>{d.customer_country}</td>
                <td className={`${tdClass} text-right`}>
                  <ActionDialog
                    label="Assign"
                    icon={<MapPin className="h-3.5 w-3.5" />}
                    title={`Assign ${d.public_reference}`}
                    description="Sets the channel country (and distributor) this deal is reported under. Assigning the registering organization instead updates all its records at once."
                    fields={{ recordType: 'deal', recordId: d.id }}
                    action={assignRecordCountryAction}
                    successMessage="Deal assigned"
                  >
                    <CountryDistributorPicker countries={options.countries} distributorsByCountry={options.distributorsByCountry} defaultCountryId={suggested} />
                  </ActionDialog>
                </td>
              </tr>
            );
          })}
        </DataTable>
      );
  } else {
    const [count, rows] = await Promise.all([
      prisma.lead.count({ where: leadWhere }),
      prisma.lead.findMany({
        where: leadWhere,
        select: { id: true, public_reference: true, company: true, country: true, status: true, created_at: true },
        orderBy: { created_at: 'asc' },
        skip: (page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
      }),
    ]);
    total = count;
    content =
      rows.length === 0 ? (
        <EmptyState icon={Link2} title="All leads are assigned" description="Every lead has a channel country." />
      ) : (
        <DataTable
          head={
            <>
              <th className={thClass}>Lead</th>
              <th className={thClass}>Customer country</th>
              <th className={thClass}>Created</th>
              <th className={`${thClass} text-right`}>Assign</th>
            </>
          }
        >
          {rows.map((l) => {
            const suggested = suggestionFor(l.country);
            return (
              <tr key={l.id} className="hover:bg-slate-800/40">
                <td className={tdClass}>
                  <div className="font-mono font-semibold text-slate-100">{l.public_reference}</div>
                  <div className="text-slate-500">{l.company} · {l.status}</div>
                </td>
                <td className={tdClass}>{l.country}</td>
                <td className={tdClass}>{formatDate(l.created_at)}</td>
                <td className={`${tdClass} text-right`}>
                  <ActionDialog
                    label="Assign"
                    icon={<MapPin className="h-3.5 w-3.5" />}
                    title={`Assign ${l.public_reference}`}
                    description="Sets the channel country (and distributor) of this lead."
                    fields={{ recordType: 'lead', recordId: l.id }}
                    action={assignRecordCountryAction}
                    successMessage="Lead assigned"
                  >
                    <CountryDistributorPicker countries={options.countries} distributorsByCountry={options.distributorsByCountry} defaultCountryId={suggested} />
                  </ActionDialog>
                </td>
              </tr>
            );
          })}
        </DataTable>
      );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        icon={Link2}
        title="Unassigned Records"
        description="Records created before countries and distributors existed. Nothing is assigned automatically: review each record, then assign it. Every assignment is audited."
      />
      <TabNav
        label="Record types"
        tabs={tabs.map((t) => ({
          href: `/channel-admin/assignments?tab=${t.id}`,
          label: t.label,
          active: tab === t.id,
          count: t.count,
          countTone: t.count > 0 ? 'amber' : 'neutral',
        }))}
      />
      <FilterBar action="/channel-admin/assignments" query={search} hidden={{ tab }} searchPlaceholder="Search by name or reference" />
      {content}
      <Pagination basePath="/channel-admin/assignments" params={{ tab, q: search }} page={page} total={total} />
    </div>
  );
}
