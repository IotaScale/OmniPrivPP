import React from 'react';
import { Check, X, Eye, PauseCircle, PlayCircle, Ban, Trash2 } from 'lucide-react';
import { decideDistributorCountryAction, removeDistributorCountryAction } from '@/lib/actions/hierarchy-admin';
import {
  decideAssignmentAction,
  type AssignmentAction,
  type AssignmentState,
  type StaffActor,
} from '@/lib/hierarchy/approval-rules';
import { ActionDialog } from '@/components/ui/action-dialog';

/**
 * Decision buttons for one distributor-country assignment. Only actions the
 * approval rules allow for this actor are rendered; the server action runs
 * the same rules again before writing anything.
 */
export function AssignmentActions({
  actor,
  assignment,
  distributorName,
  countryName,
  allowRemove = false,
}: {
  actor: StaffActor;
  assignment: AssignmentState & { id: string; is_primary: boolean };
  distributorName: string;
  countryName: string;
  allowRemove?: boolean;
}) {
  const can = (a: AssignmentAction) => decideAssignmentAction(actor, assignment, a, 'check').ok;
  const isGA = actor.role === 'global_admin';
  const fields = { assignmentId: assignment.id };
  const who = `${distributorName} in ${countryName}`;
  const gaStep = assignment.status === 'awaiting_global_admin_approval';

  return (
    <div className="flex flex-wrap justify-end gap-1.5">
      {can('review') && (
        <ActionDialog
          label="Under review"
          icon={<Eye className="h-3.5 w-3.5" />}
          title={`Mark ${who} as under review?`}
          description="The distributor sees that its request is being reviewed."
          fields={{ ...fields, decision: 'review' }}
          action={decideDistributorCountryAction}
          successMessage="Marked under review"
        />
      )}
      {can('approve') && (
        <ActionDialog
          label={gaStep ? 'Final approve' : 'Approve'}
          icon={<Check className="h-3.5 w-3.5" />}
          variant="primary"
          title={`Approve ${who}?`}
          description={
            isGA
              ? gaStep
                ? 'This is the Global Admin approval for an additional country. The distributor gets access to this country immediately.'
                : 'You are deciding as Global Admin. This overrides the country manager step and is recorded as an override in the audit log.'
              : assignment.requires_global_admin_approval
                ? 'This is an additional country for a multi-country distributor: after your approval a Global Admin makes the final decision.'
                : 'The distributor gets access to this country immediately.'
          }
          fields={{ ...fields, decision: 'approve' }}
          reason="optional"
          reasonLabel="Note"
          action={decideDistributorCountryAction}
          successMessage="Approved"
        />
      )}
      {can('reject') && (
        <ActionDialog
          label="Reject"
          icon={<X className="h-3.5 w-3.5" />}
          tone="danger"
          title={`Reject ${who}?`}
          description="The distributor is notified with your reason and gets no access to this country. It may submit a new request later."
          fields={{ ...fields, decision: 'reject' }}
          reason="required"
          action={decideDistributorCountryAction}
          successMessage="Rejected"
        />
      )}
      {can('suspend') && (
        <ActionDialog
          label="Suspend"
          icon={<PauseCircle className="h-3.5 w-3.5" />}
          tone="danger"
          title={`Suspend ${who}?`}
          description="Access to this country stops immediately. Access to the distributor's other countries is not affected."
          fields={{ ...fields, decision: 'suspend' }}
          reason="required"
          action={decideDistributorCountryAction}
          successMessage="Suspended"
        />
      )}
      {can('reinstate') && (
        <ActionDialog
          label="Reinstate"
          icon={<PlayCircle className="h-3.5 w-3.5" />}
          title={`Reinstate ${who}?`}
          description="The distributor regains access to this country."
          fields={{ ...fields, decision: 'reinstate' }}
          action={decideDistributorCountryAction}
          successMessage="Reinstated"
        />
      )}
      {isGA && can('revoke') && (
        <ActionDialog
          label="Revoke"
          icon={<Ban className="h-3.5 w-3.5" />}
          tone="danger"
          title={`Revoke ${who}?`}
          description="The authorization is withdrawn. Partners and history stay linked; the distributor may apply again later."
          fields={{ ...fields, decision: 'revoke' }}
          reason="required"
          action={decideDistributorCountryAction}
          successMessage="Revoked"
        />
      )}
      {isGA && allowRemove && !assignment.is_primary && (
        <ActionDialog
          label="Remove"
          icon={<Trash2 className="h-3.5 w-3.5" />}
          tone="danger"
          title={`Remove ${countryName} from ${distributorName}?`}
          description="The assignment is deleted. This is blocked while partners are registered under this distributor in this country; revoke instead to keep their history."
          fields={fields}
          action={removeDistributorCountryAction}
          successMessage="Country removed"
        />
      )}
    </div>
  );
}
