/**
 * Approval state machines for the distribution hierarchy (pure: no Prisma /
 * Next imports). Server actions load the record, call these functions, then
 * persist the returned changes in a transaction together with the audit
 * event and notifications.
 */

export type AssignmentStatus =
  | 'pending'
  | 'under_review'
  | 'awaiting_global_admin_approval'
  | 'approved'
  | 'rejected'
  | 'suspended'
  | 'revoked';

export type StepStatus = 'pending' | 'approved' | 'rejected' | 'not_required';

export interface AssignmentState {
  country_id: string;
  status: AssignmentStatus;
  requires_global_admin_approval: boolean;
  country_manager_status: StepStatus;
  global_admin_status: StepStatus;
}

export type StaffActor =
  | { role: 'global_admin'; userId: string }
  | { role: 'country_manager'; userId: string; countryIds: string[] };

export type AssignmentAction = 'review' | 'approve' | 'reject' | 'suspend' | 'reinstate' | 'revoke';

export interface AssignmentChange {
  status: AssignmentStatus;
  country_manager_status?: StepStatus;
  country_manager_decided_by_user_id?: string;
  country_manager_decided_at?: Date;
  global_admin_status?: StepStatus;
  global_admin_decided_by_user_id?: string;
  global_admin_decided_at?: Date;
  approved_by_user_id?: string | null;
  approved_at?: Date | null;
  rejection_reason?: string | null;
  status_reason?: string | null;
}

export type AssignmentDecision =
  | { ok: true; change: AssignmentChange; override: boolean; event: string }
  | { ok: false; error: string };

/** Only an approved assignment grants access to its country. */
export function assignmentGrantsAccess(status: AssignmentStatus): boolean {
  return status === 'approved';
}

/** Statuses still waiting for someone's decision. */
export const OPEN_ASSIGNMENT_STATUSES: AssignmentStatus[] = [
  'pending',
  'under_review',
  'awaiting_global_admin_approval',
];

export const ASSIGNMENT_STATUS_LABELS: Record<AssignmentStatus, string> = {
  pending: 'Pending',
  under_review: 'Under Review',
  awaiting_global_admin_approval: 'Awaiting Global Admin Approval',
  approved: 'Approved',
  rejected: 'Rejected',
  suspended: 'Suspended',
  revoked: 'Revoked',
};

/** Initial state of a new request. Additional (non-primary) countries need the Global Admin too. */
export function initialAssignmentState(isPrimary: boolean): Omit<AssignmentState, 'country_id'> {
  return {
    status: 'pending',
    requires_global_admin_approval: !isPrimary,
    country_manager_status: 'pending',
    global_admin_status: isPrimary ? 'not_required' : 'pending',
  };
}

const REASON_REQUIRED: AssignmentAction[] = ['reject', 'suspend', 'revoke'];

/**
 * Decide an approval action on a distributor-country assignment.
 *
 * - Country managers act only on their own countries and only on the country
 *   manager step (approve / reject / under review), plus suspend / reinstate.
 * - Global Admins decide the Global Admin step of multi-country requests and
 *   may override any step (recorded as `override: true`), and revoke.
 */
export function decideAssignmentAction(
  actor: StaffActor,
  state: AssignmentState,
  action: AssignmentAction,
  reason: string | null | undefined,
  now: Date = new Date()
): AssignmentDecision {
  const isGA = actor.role === 'global_admin';
  if (!isGA && !actor.countryIds.includes(state.country_id)) {
    return { ok: false, error: 'You can only act on distributors in the countries assigned to you.' };
  }

  const cleanReason = reason?.trim() || null;
  if (REASON_REQUIRED.includes(action) && !cleanReason) {
    return { ok: false, error: 'A reason is required for this decision.' };
  }

  const s = state.status;

  switch (action) {
    case 'review': {
      if (s !== 'pending') return { ok: false, error: 'Only pending requests can be marked under review.' };
      return { ok: true, override: false, event: 'distributor_country.under_review', change: { status: 'under_review' } };
    }

    case 'approve': {
      if (!isGA) {
        if (s !== 'pending' && s !== 'under_review') {
          return { ok: false, error: 'This request is not waiting for a country manager decision.' };
        }
        if (state.requires_global_admin_approval) {
          return {
            ok: true,
            override: false,
            event: 'distributor_country.country_manager_approved',
            change: {
              status: 'awaiting_global_admin_approval',
              country_manager_status: 'approved',
              country_manager_decided_by_user_id: actor.userId,
              country_manager_decided_at: now,
              global_admin_status: 'pending',
              rejection_reason: null,
            },
          };
        }
        return {
          ok: true,
          override: false,
          event: 'distributor_country.approved',
          change: {
            status: 'approved',
            country_manager_status: 'approved',
            country_manager_decided_by_user_id: actor.userId,
            country_manager_decided_at: now,
            approved_by_user_id: actor.userId,
            approved_at: now,
            rejection_reason: null,
            status_reason: null,
          },
        };
      }

      // Global Admin
      if (s === 'awaiting_global_admin_approval') {
        return {
          ok: true,
          override: false,
          event: 'distributor_country.approved',
          change: {
            status: 'approved',
            global_admin_status: 'approved',
            global_admin_decided_by_user_id: actor.userId,
            global_admin_decided_at: now,
            approved_by_user_id: actor.userId,
            approved_at: now,
            rejection_reason: null,
            status_reason: null,
          },
        };
      }
      if (s === 'pending' || s === 'under_review' || s === 'rejected') {
        // Deciding on behalf of the country manager (or reversing a rejection).
        return {
          ok: true,
          override: true,
          event: 'distributor_country.approved',
          change: {
            status: 'approved',
            country_manager_status: 'approved',
            country_manager_decided_by_user_id: actor.userId,
            country_manager_decided_at: now,
            ...(state.requires_global_admin_approval
              ? {
                  global_admin_status: 'approved' as StepStatus,
                  global_admin_decided_by_user_id: actor.userId,
                  global_admin_decided_at: now,
                }
              : {}),
            approved_by_user_id: actor.userId,
            approved_at: now,
            rejection_reason: null,
            status_reason: null,
          },
        };
      }
      return { ok: false, error: 'This request cannot be approved from its current status.' };
    }

    case 'reject': {
      if (!isGA) {
        if (s !== 'pending' && s !== 'under_review') {
          return { ok: false, error: 'This request is not waiting for a country manager decision.' };
        }
        return {
          ok: true,
          override: false,
          event: 'distributor_country.rejected',
          change: {
            status: 'rejected',
            country_manager_status: 'rejected',
            country_manager_decided_by_user_id: actor.userId,
            country_manager_decided_at: now,
            rejection_reason: cleanReason,
          },
        };
      }
      if (s === 'awaiting_global_admin_approval') {
        return {
          ok: true,
          override: false,
          event: 'distributor_country.rejected',
          change: {
            status: 'rejected',
            global_admin_status: 'rejected',
            global_admin_decided_by_user_id: actor.userId,
            global_admin_decided_at: now,
            rejection_reason: cleanReason,
          },
        };
      }
      if (s === 'pending' || s === 'under_review') {
        return {
          ok: true,
          override: true,
          event: 'distributor_country.rejected',
          change: {
            status: 'rejected',
            country_manager_status: 'rejected',
            country_manager_decided_by_user_id: actor.userId,
            country_manager_decided_at: now,
            rejection_reason: cleanReason,
          },
        };
      }
      return { ok: false, error: 'Only open requests can be rejected. Suspend or revoke approved countries instead.' };
    }

    case 'suspend': {
      if (s !== 'approved') return { ok: false, error: 'Only approved countries can be suspended.' };
      return {
        ok: true,
        override: false,
        event: 'distributor_country.suspended',
        change: { status: 'suspended', status_reason: cleanReason },
      };
    }

    case 'reinstate': {
      if (s !== 'suspended') return { ok: false, error: 'Only suspended countries can be reinstated.' };
      return {
        ok: true,
        override: false,
        event: 'distributor_country.reinstated',
        change: { status: 'approved', status_reason: null },
      };
    }

    case 'revoke': {
      if (!isGA) return { ok: false, error: 'Only a Global Admin can revoke a country authorization.' };
      if (s === 'revoked') return { ok: false, error: 'This authorization is already revoked.' };
      return {
        ok: true,
        override: false,
        event: 'distributor_country.revoked',
        change: { status: 'revoked', status_reason: cleanReason },
      };
    }
  }
}

/**
 * A distributor may ask again for a country that was rejected or revoked; the
 * request restarts from the beginning. Any other existing row blocks a
 * duplicate request (the unique constraint enforces it in the database too).
 */
export function canReRequestCountry(status: AssignmentStatus): boolean {
  return status === 'rejected' || status === 'revoked';
}

// ---------------------------------------------------------------------------
// Partner approval by its distributor
// ---------------------------------------------------------------------------

export type AffiliationStatus = 'pending' | 'approved' | 'rejected' | 'suspended';
export type AffiliationAction = 'approve' | 'reject' | 'suspend' | 'reinstate';

export type AffiliationActor =
  | { kind: 'distributor'; organizationId: string }
  | { kind: 'global_admin' };

export interface AffiliationState {
  distributor_organization_id: string | null;
  affiliation_status: AffiliationStatus | null;
}

export type AffiliationDecision =
  | { ok: true; next: AffiliationStatus; override: boolean; event: string }
  | { ok: false; error: string };

export const AFFILIATION_STATUS_LABELS: Record<AffiliationStatus, string> = {
  pending: 'Pending Approval',
  approved: 'Approved',
  rejected: 'Rejected',
  suspended: 'Suspended',
};

export function decideAffiliationAction(
  actor: AffiliationActor,
  partner: AffiliationState,
  action: AffiliationAction,
  reason: string | null | undefined
): AffiliationDecision {
  if (!partner.distributor_organization_id || !partner.affiliation_status) {
    return { ok: false, error: 'This partner is not registered under a distributor.' };
  }
  const isGA = actor.kind === 'global_admin';
  if (!isGA && actor.organizationId !== partner.distributor_organization_id) {
    return { ok: false, error: 'This partner is not registered under your organization.' };
  }
  if ((action === 'reject' || action === 'suspend') && !reason?.trim()) {
    return { ok: false, error: 'A reason is required for this decision.' };
  }

  const s = partner.affiliation_status;
  switch (action) {
    case 'approve':
      if (s === 'pending') return { ok: true, next: 'approved', override: isGA, event: 'partner.affiliation_approved' };
      if (isGA && s === 'rejected') return { ok: true, next: 'approved', override: true, event: 'partner.affiliation_approved' };
      return { ok: false, error: 'Only pending registrations can be approved.' };
    case 'reject':
      if (s === 'pending') return { ok: true, next: 'rejected', override: isGA, event: 'partner.affiliation_rejected' };
      return { ok: false, error: 'Only pending registrations can be rejected.' };
    case 'suspend':
      if (s === 'approved') return { ok: true, next: 'suspended', override: isGA, event: 'partner.affiliation_suspended' };
      return { ok: false, error: 'Only approved partners can be suspended.' };
    case 'reinstate':
      if (s === 'suspended') return { ok: true, next: 'approved', override: isGA, event: 'partner.affiliation_reinstated' };
      return { ok: false, error: 'Only suspended partners can be reinstated.' };
  }
}
