'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { StatusBadge } from '@/components/ui/badge';
import { FilterPills, SearchBox, hrefWith } from '@/components/ui/list-controls';
import { DealReviewDrawer, DeleteDealButton } from './deal-review-drawer';
import { MatchSeverityBadge } from './match-badges';
import type { DealMatchView } from '@/lib/utils/deal-matching';
import { ArrowRight } from 'lucide-react';

interface DealRow {
  id: string;
  public_reference: string;
  customer_legal_name: string;
  customer_domain: string;
  customer_country: string;
  customer_industry?: string | null;
  customer_contact_name: string;
  customer_contact_email: string;
  customer_contact_phone?: string | null;
  product_interest: string;
  deployment_type: string;
  estimated_deal_value?: number | null;
  currency: string;
  expected_seat_count?: number | null;
  expected_close_date?: Date | string | null;
  status: string;
  conflict_detected: boolean;
  conflict_reason?: string | null;
  protection_starts_at?: Date | string | null;
  protection_expires_at?: Date | string | null;
  admin_decision_reason?: string | null;
  created_at: Date | string;
  organization: {
    id: string;
    display_name: string;
    tier: string;
  };
  submitted_by: {
    full_name: string;
    email: string;
  };
  status_history: Array<{
    id: string;
    new_status: string;
    note?: string | null;
    created_at: Date | string;
  }>;
}

export function ChannelAdminDealsTable({
  deals,
  selectedDeal,
  matchesByDeal,
  currentStatus,
  currentQuery,
}: {
  deals: DealRow[];
  selectedDeal?: DealRow | null;
  matchesByDeal: Record<string, DealMatchView[]>;
  currentStatus?: string;
  currentQuery?: string;
}) {
  const router = useRouter();
  const [activeDeal, setActiveDeal] = useState<DealRow | null>(selectedDeal || null);

  const listParams = new URLSearchParams();
  if (currentStatus) listParams.set('status', currentStatus);
  if (currentQuery) listParams.set('q', currentQuery);
  const listHref = `/channel-admin/deals${listParams.size ? `?${listParams.toString()}` : ''}`;

  const filterTabs = [
    { label: 'All deals', value: undefined },
    { label: 'Awaiting approval', value: 'awaiting_approval' },
    { label: 'Needs attention', value: 'attention' },
    { label: 'Approved & protected', value: 'approved' },
    { label: 'Declined', value: 'declined' },
    { label: 'Closed won', value: 'closed_won' },
    { label: 'Closed lost', value: 'closed_lost' },
  ];
  const nowrap = 'whitespace-nowrap';
  const tierLabel = (tier: string) => tier.charAt(0).toUpperCase() + tier.slice(1).replace(/_/g, ' ');

  return (
    <div className="space-y-4">
      {/* Top Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <FilterPills
          label="Filter deals by status"
          items={filterTabs.map((tab) => ({
            label: tab.label,
            href: hrefWith('/channel-admin/deals', { status: tab.value, q: currentQuery || undefined }),
            active: currentStatus === tab.value,
          }))}
        />
        <SearchBox
          action="/channel-admin/deals"
          query={currentQuery}
          placeholder="Search deals"
          label="Search deals"
          hidden={{ status: currentStatus }}
          className="w-full lg:w-72 shrink-0"
        />
      </div>

      {/* Table */}
      {deals.length === 0 ? (
        <div className="py-12 text-center space-y-1 border border-slate-800 rounded-xl bg-slate-900/50">
          <p className="text-sm font-semibold text-ink">No deal registrations found</p>
          <p className="text-xs text-slate-500">
            {currentStatus || currentQuery ? 'Clear the search or pick another status.' : 'Partner registrations will appear here.'}
          </p>
        </div>
      ) : (
        <div className="border border-slate-800 rounded-xl bg-slate-900/70 overflow-hidden">
          <div className="overflow-x-auto overscroll-x-contain">
            <table className="w-full text-left text-xs text-slate-300">
              <thead className="bg-slate-950 text-slate-400 uppercase tracking-wider text-[11px] border-b border-slate-800">
                <tr>
                  <th scope="col" className={`py-3 px-3 font-semibold ${nowrap}`}>Reference</th>
                  <th scope="col" className={`py-3 px-3 font-semibold ${nowrap}`}>Customer</th>
                  <th scope="col" className={`py-3 px-3 font-semibold ${nowrap}`}>Partner</th>
                  <th scope="col" className={`py-3 px-3 font-semibold text-right ${nowrap}`}>Value</th>
                  <th scope="col" className={`py-3 px-3 font-semibold ${nowrap}`}>Status &amp; overlap</th>
                  <th scope="col" className={`py-3 px-3 font-semibold ${nowrap}`}>Protection</th>
                  <th scope="col" className="py-3 px-3">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {deals.map((deal) => (
                  <tr
                    key={deal.id}
                    onClick={() => setActiveDeal(deal)}
                    className="hover:bg-slate-800/40 transition-colors cursor-pointer group"
                  >
                    <td className={`py-3.5 px-3 font-mono font-medium text-cyan-300 ${nowrap}`}>
                      {deal.public_reference}
                    </td>
                    <td className="py-3.5 px-3 min-w-[11rem]">
                      <div className="font-semibold text-slate-100 group-hover:text-brand-ink transition-colors">
                        {deal.customer_legal_name}
                      </div>
                      <div className="font-mono text-[11px] text-cyan-400 break-all">
                        {deal.customer_domain}
                      </div>
                    </td>
                    <td className="py-3.5 px-3 min-w-[8rem]">
                      <div className="font-medium text-slate-200">{deal.organization.display_name}</div>
                      <span className="text-[11px] text-slate-500">{tierLabel(deal.organization.tier)} tier</span>
                    </td>
                    <td className={`py-3.5 px-3 text-right tabular-nums text-slate-200 ${nowrap}`}>
                      {deal.estimated_deal_value
                        ? `${deal.currency} ${deal.estimated_deal_value.toLocaleString('en-US')}`
                        : '—'}
                    </td>
                    <td className={`py-3.5 px-3 ${nowrap}`}>
                      <div className="flex flex-col items-start gap-1.5">
                        <StatusBadge status={deal.status} />
                        {matchesByDeal[deal.id]?.length ? (
                          <MatchSeverityBadge matches={matchesByDeal[deal.id]} />
                        ) : deal.status === 'awaiting_approval' ? (
                          <span className="text-slate-500 text-[11px]">No overlap found</span>
                        ) : null}
                      </div>
                    </td>
                    <td className={`py-3.5 px-3 ${nowrap}`}>
                      {deal.protection_expires_at ? (
                        <span className="text-emerald-400 font-semibold">
                          {new Date(deal.protection_expires_at).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })}
                        </span>
                      ) : (
                        <span className="text-slate-500">—</span>
                      )}
                    </td>
                    <td className="py-3.5 px-3 text-right">
                      <div className="flex items-center justify-end gap-2">
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={`Review ${deal.customer_legal_name} (${deal.public_reference})`}
                          className="h-7 px-2.5 text-xs text-brand-ink hover:text-ink hover:bg-brand/10"
                          onClick={(e) => {
                            e.stopPropagation();
                            setActiveDeal(deal);
                          }}
                        >
                          <span>Review</span>
                          <ArrowRight className="h-3 w-3 ml-1" />
                        </Button>
                        <DeleteDealButton deal={deal} iconOnly />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Review Drawer */}
      {activeDeal && (
        <DealReviewDrawer
          deal={activeDeal}
          onClose={() => {
            setActiveDeal(null);
            router.replace(listHref);
          }}
          matches={matchesByDeal[activeDeal.id] || []}
        />
      )}
    </div>
  );
}
