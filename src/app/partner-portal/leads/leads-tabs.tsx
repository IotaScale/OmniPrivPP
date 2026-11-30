import React from 'react';
import Link from 'next/link';
import { Inbox, UserPlus } from 'lucide-react';
import { buttonVariants } from '@/components/ui/button';
import { TabNav } from '@/components/hierarchy/ui';

export type LeadsView = 'assigned' | 'registered' | 'network';

/** Shared header and tabs for the portal leads views. */
export function LeadsTabs({
  active,
  isDistributor,
  countryName,
  counts,
}: {
  active: LeadsView;
  isDistributor: boolean;
  countryName?: string | null;
  counts?: Partial<Record<LeadsView, number>>;
}) {
  const tabs: { id: LeadsView; label: string }[] = [
    { id: 'assigned', label: 'Assigned to us' },
    { id: 'registered', label: 'Registered by us' },
    ...(isDistributor ? [{ id: 'network' as const, label: 'Partner network' }] : []),
  ];
  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white flex items-center gap-2.5">
            <Inbox className="h-6 w-6 text-cyan-400" />
            <span>Leads</span>
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            {isDistributor
              ? `Leads in ${countryName ?? 'your active country'}: routed to you, registered by you, and registered by your partners.`
              : 'Prospects routed to your organization (respond within the 7-day SLA) and leads you registered yourself.'}
          </p>
        </div>
        <Link href="/partner-portal/leads/new" className={buttonVariants({ variant: 'primary', size: 'md' })}>
          <UserPlus className="h-4 w-4" />
          <span>Register a Lead</span>
        </Link>
      </div>
      <TabNav
        label="Lead views"
        tabs={tabs.map((t) => ({
          href: t.id === 'assigned' ? '/partner-portal/leads' : `/partner-portal/leads?view=${t.id}`,
          label: t.label,
          active: active === t.id,
          count: counts?.[t.id],
          countTone: 'neutral',
        }))}
      />
    </div>
  );
}
