import React from 'react';
import Link from 'next/link';
import { Network, MapPin, Check, X, PauseCircle, PlayCircle } from 'lucide-react';
import { prisma } from '@/lib/db';
import { loadRegistrationOptions } from '@/lib/hierarchy/registration';
import { decideAffiliationAction } from '@/lib/hierarchy/approval-rules';
import { assignPartnerHierarchyAction, overridePartnerAffiliationAction } from '@/lib/actions/hierarchy-admin';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ActionDialog } from '@/components/ui/action-dialog';
import { CountryDistributorPicker } from '@/components/hierarchy/country-distributor-picker';
import { AffiliationStatusBadge, OrgTypeBadge, formatDate } from '@/components/hierarchy/ui';

/** Global Admin: the organization's place in the hierarchy, with assignment and override controls. */
export async function PartnerHierarchyCard({ partnerId }: { partnerId: string }) {
  const [org, options] = await Promise.all([
    prisma.partnerOrganization.findUnique({
      where: { id: partnerId },
      select: {
        id: true,
        display_name: true,
        organization_type: true,
        country_id: true,
        distributor_organization_id: true,
        affiliation_status: true,
        affiliation_requested_at: true,
        affiliation_decided_at: true,
        affiliation_rejection_reason: true,
        operating_country: { select: { name: true } },
        distributor: { select: { id: true, display_name: true } },
        affiliation_decided_by: { select: { full_name: true } },
      },
    }),
    loadRegistrationOptions(),
  ]);
  if (!org) return null;

  if (org.organization_type === 'distributor') {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-sm flex items-center gap-2">
            <Network className="h-4 w-4 text-cyan-400" /> Distributor
          </CardTitle>
          <CardDescription>This organization is a distributor. Its countries and approvals are managed on its distributor page.</CardDescription>
        </CardHeader>
        <CardContent>
          <Link href={`/channel-admin/distributors/${org.id}`} className="text-xs font-semibold text-cyan-400 hover:underline">
            Open distributor page
          </Link>
        </CardContent>
      </Card>
    );
  }

  const can = (a: 'approve' | 'reject' | 'suspend' | 'reinstate') =>
    decideAffiliationAction({ kind: 'global_admin' }, org, a, 'check').ok;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm flex items-center gap-2">
          <MapPin className="h-4 w-4 text-cyan-400" /> Country &amp; distributor
        </CardTitle>
        <CardDescription>Where this partner sits in the distribution hierarchy.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <dl className="grid grid-cols-2 gap-3 text-xs">
          <div>
            <dt className="text-slate-500">Type</dt>
            <dd className="mt-0.5"><OrgTypeBadge type={org.organization_type} /></dd>
          </div>
          <div>
            <dt className="text-slate-500">Operating country</dt>
            <dd className="mt-0.5 text-slate-200">{org.operating_country?.name ?? <span className="text-amber-400">Unassigned</span>}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Distributor</dt>
            <dd className="mt-0.5 text-slate-200">
              {org.distributor ? (
                <Link href={`/channel-admin/distributors/${org.distributor.id}`} className="hover:text-cyan-400">
                  {org.distributor.display_name}
                </Link>
              ) : (
                'Direct OmniPriv partner'
              )}
            </dd>
          </div>
          <div>
            <dt className="text-slate-500">Approval</dt>
            <dd className="mt-0.5"><AffiliationStatusBadge status={org.affiliation_status} /></dd>
          </div>
        </dl>
        {org.affiliation_decided_at && (
          <p className="text-[11px] text-slate-500">
            Decided {formatDate(org.affiliation_decided_at)}
            {org.affiliation_decided_by ? ` by ${org.affiliation_decided_by.full_name}` : ''}
            {org.affiliation_rejection_reason ? ` · “${org.affiliation_rejection_reason}”` : ''}
          </p>
        )}

        <div className="flex flex-wrap gap-1.5 pt-1">
          <ActionDialog
            label={org.country_id ? 'Reassign' : 'Assign'}
            icon={<MapPin className="h-3.5 w-3.5" />}
            title={`${org.country_id ? 'Reassign' : 'Assign'} ${org.display_name}`}
            description="Sets the operating country and distributor. A Global Admin assignment counts as approved, so the partner keeps its access."
            fields={{ organizationId: org.id }}
            action={assignPartnerHierarchyAction}
            successMessage="Assignment saved"
          >
            <CountryDistributorPicker
              countries={options.countries}
              distributorsByCountry={options.distributorsByCountry}
              defaultCountryId={org.country_id}
              excludeDistributorId={org.id}
            />
            <label className="flex items-start gap-2.5 text-[0.8125rem] text-ink-soft">
              <input type="checkbox" name="cascade" defaultChecked className="mt-0.5 h-4 w-4 rounded accent-[#00B8DB]" />
              <span>Also apply to this partner&apos;s deals and leads that have no country yet.</span>
            </label>
          </ActionDialog>
          {can('approve') && (
            <ActionDialog
              label="Approve"
              icon={<Check className="h-3.5 w-3.5" />}
              title={`Approve ${org.display_name}?`}
              description="Global Admin override of the distributor's decision. Recorded as an override."
              fields={{ partnerId: org.id, decision: 'approve' }}
              reason="optional"
              reasonLabel="Note"
              action={overridePartnerAffiliationAction}
              successMessage="Partner approved"
            />
          )}
          {can('reject') && (
            <ActionDialog
              label="Reject"
              icon={<X className="h-3.5 w-3.5" />}
              tone="danger"
              title={`Reject ${org.display_name}?`}
              fields={{ partnerId: org.id, decision: 'reject' }}
              reason="required"
              action={overridePartnerAffiliationAction}
              successMessage="Partner rejected"
            />
          )}
          {can('suspend') && (
            <ActionDialog
              label="Suspend under distributor"
              icon={<PauseCircle className="h-3.5 w-3.5" />}
              tone="danger"
              title={`Suspend ${org.display_name} under its distributor?`}
              description="The partner loses workspace access until reinstated. Use account suspension to block the organization entirely."
              fields={{ partnerId: org.id, decision: 'suspend' }}
              reason="required"
              action={overridePartnerAffiliationAction}
              successMessage="Partner suspended"
            />
          )}
          {can('reinstate') && (
            <ActionDialog
              label="Reinstate"
              icon={<PlayCircle className="h-3.5 w-3.5" />}
              title={`Reinstate ${org.display_name}?`}
              fields={{ partnerId: org.id, decision: 'reinstate' }}
              action={overridePartnerAffiliationAction}
              successMessage="Partner reinstated"
            />
          )}
        </div>
      </CardContent>
    </Card>
  );
}
