/*
 * Plain-language labels for audit event codes, for activity feeds that staff
 * read at a glance. The audit log itself keeps showing the raw code.
 */

const LABELS: Record<string, string> = {
  'user.authenticated': 'Signed in',
  'channel_admin.authenticated': 'Global Admin signed in',
  'country_manager.authenticated': 'Country manager signed in',
  'auth.login_attempt': 'Failed sign-in',
  'auth.signup_attempt': 'Registration attempt',
  'auth.reset_attempt': 'Password reset requested',
  'user.password_reset_requested': 'Password reset requested',
  'user.password_reset': 'Password changed',
  'team.invite_accepted': 'Invitation accepted',
  'team.member_invited': 'Team member invited',
  'team.invite_resent': 'Invitation resent',
  'team.member_removed': 'Team member removed',
  'team.role_changed': 'Team role changed',
  'partner.organization.created': 'Organization registered',
  'partner.organization.deleted': 'Organization deleted',
  'partner.affiliation_requested': 'Partner registered',
  'partner.affiliation_approved': 'Partner approved',
  'partner.affiliation_rejected': 'Partner rejected',
  'partner.profile_updated': 'Company profile updated',
  'partner.tier_updated': 'Partner tier changed',
  'partner.user.deleted': 'User deleted',
  'partner.license_key_copied': 'License key copied',
  'deal.submitted': 'Deal registered',
  'deal.approved': 'Deal approved',
  'deal.declined': 'Deal declined',
  'deal.conflict_flagged': 'Deal conflict flagged',
  'deal.protection_extended': 'Deal protection extended',
  'deal.approval_override': 'Deal approved by override',
  'deal.registration.deleted': 'Deal deleted',
  'lead.registered': 'Lead registered',
  'lead.assigned': 'Lead assigned',
  'lead.accepted': 'Lead accepted',
  'lead.declined': 'Lead declined',
  'lead.updated': 'Lead updated',
  'lead.progress_update': 'Lead progress updated',
  'lead.converted_to_deal': 'Lead converted to deal',
  'lead.deleted': 'Lead deleted',
  'commercial_request.submitted': 'Commercial request submitted',
  'commercial_request.status_changed': 'Commercial request updated',
  'commercial_request.deleted': 'Commercial request deleted',
  'country_manager.created': 'Country manager added',
  'country_manager.updated': 'Country manager updated',
  'country_manager.invite_resent': 'Country manager invite resent',
  'country_manager.country_assigned': 'Country assigned to manager',
  'country_manager.country_removed': 'Country removed from manager',
  'distributor_country.requested': 'Country requested',
  'distributor_country.approved': 'Country approved',
  'distributor_country.rejected': 'Country rejected',
  'distributor_country.added_by_global_admin': 'Country added by Global Admin',
  'distributor_country.removed': 'Country removed',
  'global_admin.override': 'Global Admin override',
  'hierarchy.partner_assigned': 'Partner assigned to distributor',
  'hierarchy.record_assigned': 'Record assigned',
  'hierarchy.converted_to_distributor': 'Converted to distributor',
  'jbp.submitted': 'Business plan submitted',
  'jbp.status_changed': 'Business plan updated',
  'renewal.created': 'Renewal created',
  'report.exported': 'Report exported',
};

/** Human label for an audit event code; unknown codes are turned into words. */
export function auditEventLabel(eventType: string): string {
  const known = LABELS[eventType];
  if (known) return known;
  const words = eventType.replace(/[._]+/g, ' ').trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : 'Event';
}

const RELATIVE = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });

/**
 * "just now", "5 min ago", "3 hours ago", "yesterday", then a short date.
 * `now` is injectable for tests.
 */
export function formatRelativeTime(value: Date | string, now: Date = new Date()): string {
  const date = new Date(value);
  const seconds = Math.round((date.getTime() - now.getTime()) / 1000);
  const abs = Math.abs(seconds);
  if (abs < 45) return 'just now';
  if (abs < 60 * 60) return RELATIVE.format(Math.round(seconds / 60), 'minute').replace('minutes', 'min').replace('minute', 'min');
  if (abs < 24 * 60 * 60) return RELATIVE.format(Math.round(seconds / 3600), 'hour');
  if (abs < 7 * 24 * 60 * 60) return RELATIVE.format(Math.round(seconds / 86400), 'day');
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: date.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
}
