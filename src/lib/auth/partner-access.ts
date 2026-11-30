/**
 * Pure partner-access rules (no Prisma / Next imports so they are unit-testable).
 *
 * A partner session only carries the org id; whether that org may use the
 * workspace is always decided from the database on every request.
 */

/** Only page a partner whose access was revoked (e.g. suspended org) can see. */
export const ACCOUNT_STATUS_PATH = '/partner-portal/account-status';

export type PartnerOrgStatus = 'active' | 'suspended';

export type PartnerAffiliationState = 'pending' | 'approved' | 'rejected' | 'suspended';

export interface PartnerAccessRecord {
  orgStatus: PartnerOrgStatus;
  userActive: boolean;
  /** 'partner' unless the organization is a distributor. */
  organizationType?: 'partner' | 'distributor';
  /** Set when a partner registered under a distributor. */
  hasDistributor?: boolean;
  /** Distributor's decision on that registration. NULL / undefined on direct partners. */
  affiliationStatus?: PartnerAffiliationState | null;
}

export type PartnerAccessDenial =
  | 'suspended'
  | 'no_membership'
  | 'user_inactive'
  | 'pending_approval'
  | 'approval_rejected'
  | 'affiliation_suspended';

export type PartnerAccessDecision = { allowed: true } | { allowed: false; reason: PartnerAccessDenial };

/**
 * Decide whether a partner may use the operational workspace.
 * `record` is null when the membership (or org) no longer exists.
 *
 * Partners registered under a distributor only get the workspace once that
 * distributor approved them. Direct OmniPriv partners (no distributor, the
 * pre-hierarchy model) and distributors are not gated here: distributors are
 * gated per country by their country assignments instead.
 */
export function evaluatePartnerAccess(record: PartnerAccessRecord | null): PartnerAccessDecision {
  if (!record) return { allowed: false, reason: 'no_membership' };
  if (!record.userActive) return { allowed: false, reason: 'user_inactive' };
  if (record.orgStatus !== 'active') return { allowed: false, reason: 'suspended' };

  if (record.organizationType !== 'distributor' && record.hasDistributor) {
    switch (record.affiliationStatus) {
      case 'approved':
        return { allowed: true };
      case 'rejected':
        return { allowed: false, reason: 'approval_rejected' };
      case 'suspended':
        return { allowed: false, reason: 'affiliation_suspended' };
      default:
        return { allowed: false, reason: 'pending_approval' };
    }
  }

  return { allowed: true };
}

/** Only members of active organizations may sign in. */
export function canSignInWithOrgStatus(status: PartnerOrgStatus): boolean {
  return status === 'active';
}

/** Pick the membership a user signs in with: the first active organization. */
export function pickSignInMembership<T extends { organization: { status: PartnerOrgStatus } }>(
  memberships: T[]
): T | null {
  return memberships.find((m) => canSignInWithOrgStatus(m.organization.status)) ?? null;
}
