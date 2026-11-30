import React from 'react';
import { Globe2, Plus, RotateCcw, CheckCircle2, Info } from 'lucide-react';
import { prisma } from '@/lib/db';
import { requireDistributorSession } from '@/lib/hierarchy/portal-context';
import { requestCountryAction } from '@/lib/actions/distributor';
import { canReRequestCountry, type AssignmentStatus } from '@/lib/hierarchy/approval-rules';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Select } from '@/components/ui/select';
import { ActionDialog } from '@/components/ui/action-dialog';
import { ApprovalPath, AssignmentStatusBadge, EmptyState, PageHeader, formatDate } from '@/components/hierarchy/ui';
import { SwitchCountryButton } from './switch-country-button';

export const dynamic = 'force-dynamic';

/** What the distributor should expect next, per status. */
const NEXT_STEP: Record<AssignmentStatus, string> = {
  pending: 'Waiting for the OmniPriv country manager to review your request.',
  under_review: 'The country manager is reviewing your request.',
  awaiting_global_admin_approval: 'Approved by the country manager. An OmniPriv Global Admin makes the final decision for additional countries.',
  approved: 'You can manage partners, leads and deals in this country.',
  rejected: 'This request was not approved. You can submit a new request.',
  suspended: 'Access to this country is paused. Your other countries are not affected.',
  revoked: 'This authorization was withdrawn. You can submit a new request.',
};

export default async function DistributorCountriesPage() {
  const ctx = await requireDistributorSession({ allowNoCountry: true });
  const isOwner = ctx.session.membershipRole === 'partner_owner';

  const blocked = new Set(ctx.assignments.filter((a) => !canReRequestCountry(a.status)).map((a) => a.country.id));
  const requestable = isOwner
    ? (await prisma.country.findMany({ where: { is_active: true }, select: { id: true, name: true }, orderBy: { name: 'asc' } })).filter(
        (c) => !blocked.has(c.id)
      )
    : [];

  const approvedCount = ctx.approvedCountries.length;
  const openCount = ctx.assignments.filter((a) => ['pending', 'under_review', 'awaiting_global_admin_approval'].includes(a.status)).length;

  return (
    <div className="space-y-6">
      <PageHeader
        icon={Globe2}
        title="Countries"
        description="Each country is approved separately. Work in any approved country by selecting it here or in the top bar."
        actions={
          isOwner && (
            <ActionDialog
              label="Request a country"
              icon={<Plus className="h-4 w-4" />}
              variant="primary"
              size="md"
              title="Request authorization in another country"
              description="The country manager reviews your request; additional countries also need OmniPriv Global Admin approval. You keep working in your approved countries meanwhile."
              confirmLabel="Submit request"
              action={requestCountryAction}
              successMessage="Request submitted"
              disabledReason={requestable.length === 0 ? 'No other countries available' : undefined}
            >
              <Select label="Country" name="countryId" required defaultValue="">
                <option value="" disabled>
                  Select a country
                </option>
                {requestable.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </ActionDialog>
          )
        }
      />

      <div className="flex flex-wrap gap-2 text-xs">
        <Badge variant="success" size="md">{approvedCount} approved</Badge>
        {openCount > 0 && <Badge variant="warning" size="md">{openCount} in review</Badge>}
        {ctx.activeCountry && (
          <Badge variant="info" size="md">
            <Globe2 className="h-3 w-3" /> Working in {ctx.activeCountry.name}
          </Badge>
        )}
      </div>

      {!ctx.activeCountry && (
        <div role="status" className="flex gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-800 dark:text-amber-300">
          <Info className="h-4 w-4 mt-0.5 shrink-0" />
          <span>
            Your organization is not approved in any country yet. Partner management, leads and deals unlock as soon as a country manager approves one of your countries.
          </span>
        </div>
      )}

      {ctx.assignments.length === 0 ? (
        <Card>
          <EmptyState icon={Globe2} title="No countries requested" description="Request your first country to start the approval process." />
        </Card>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {ctx.assignments.map((a) => {
            const isActive = ctx.activeCountry?.id === a.country.id;
            const usable = a.status === 'approved' && a.country.is_active;
            const note = a.rejection_reason || a.status_reason;
            return (
              <Card key={a.id} className={isActive ? 'ring-1 ring-brand/40 border-brand/40' : undefined}>
                <CardContent className="space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
                    <div className="min-w-0">
                      <h2 className="font-heading text-base font-bold text-ink break-words">{a.country.name}</h2>
                      <p className="text-xs text-ink-subtle mt-0.5">
                        {a.is_primary ? 'Primary country' : 'Additional country'} · requested {formatDate(a.created_at)}
                        {a.approved_at && a.status === 'approved' ? ` · approved ${formatDate(a.approved_at)}` : ''}
                      </p>
                    </div>
                    <AssignmentStatusBadge status={a.status} size="md" />
                  </div>

                  <ApprovalPath
                    status={a.status}
                    countryManagerStatus={a.country_manager_status}
                    globalAdminStatus={a.global_admin_status}
                    requiresGlobalAdmin={a.requires_global_admin_approval}
                  />

                  <p className="text-[0.8125rem] text-ink-muted leading-relaxed">
                    {!a.country.is_active ? 'OmniPriv has paused operations in this country.' : NEXT_STEP[a.status]}
                  </p>

                  {note && (
                    <div className="rounded-lg border border-line bg-surface-muted px-3 py-2 text-[0.8125rem] text-ink-soft">
                      <span className="text-ink-subtle">Reason: </span>
                      {note}
                    </div>
                  )}

                  {(isActive || usable || (isOwner && canReRequestCountry(a.status))) && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {isActive && (
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-ink">
                          <CheckCircle2 className="h-4 w-4" /> Currently selected
                        </span>
                      )}
                      {usable && !isActive && <SwitchCountryButton countryId={a.country.id} countryName={a.country.name} />}
                      {isOwner && canReRequestCountry(a.status) && a.country.is_active && (
                        <ActionDialog
                          label="Request again"
                          icon={<RotateCcw className="h-3.5 w-3.5" />}
                          title={`Request ${a.country.name} again?`}
                          description="Your request starts the approval process again from the country manager."
                          fields={{ countryId: a.country.id }}
                          confirmLabel="Submit request"
                          action={requestCountryAction}
                          successMessage="Request submitted"
                        />
                      )}
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
      {!isOwner && <p className="text-xs text-ink-subtle">Only owners of your organization can request new countries.</p>}
    </div>
  );
}
