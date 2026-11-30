/**
 * Application roles (pure module: no Prisma / Next imports, so middleware and
 * unit tests can use it).
 *
 * `global_admin` is the renamed Channel / General Admin. Its stored database
 * value is still 'channel_admin' (shared with the customer-support app), and
 * session tokens issued before the rename carry 'channel_admin' too, so every
 * role read from a token goes through `normalizeRole`.
 */

export type AppRole = 'partner_user' | 'global_admin' | 'country_manager';

/** Value stored in `users.role` and in pre-rename session tokens for Global Admins. */
export const LEGACY_GLOBAL_ADMIN_ROLE = 'channel_admin';

export function normalizeRole(value: unknown): AppRole | null {
  if (value === 'global_admin' || value === LEGACY_GLOBAL_ADMIN_ROLE) return 'global_admin';
  if (value === 'country_manager') return 'country_manager';
  if (value === 'partner_user') return 'partner_user';
  return null;
}

export function isGlobalAdminRole(role: unknown): boolean {
  return normalizeRole(role) === 'global_admin';
}

/** OmniPriv staff who use the internal console (`/channel-admin`). */
export function isStaffRole(role: unknown): boolean {
  const r = normalizeRole(role);
  return r === 'global_admin' || r === 'country_manager';
}

export const ROLE_LABELS: Record<AppRole, string> = {
  global_admin: 'Global Admin',
  country_manager: 'Country Manager',
  partner_user: 'Partner User',
};

export const MEMBERSHIP_ROLE_LABELS: Record<string, string> = {
  partner_owner: 'Owner',
  partner_member: 'Member',
};

export const ORGANIZATION_TYPE_LABELS: Record<string, string> = {
  partner: 'Partner',
  distributor: 'Distributor',
};

/** Where a signed-in user of this role lands. */
export function homePathForRole(role: unknown): string {
  return isStaffRole(role) ? '/channel-admin' : '/partner-portal';
}

/**
 * Console sections a Country Manager may open. Everything else under
 * `/channel-admin` is Global Admin only. Pages and server actions enforce the
 * same rule again on the server; this list only drives the middleware
 * redirect and the navigation.
 */
export const COUNTRY_MANAGER_CONSOLE_SECTIONS = [
  '/channel-admin/distributors',
  '/channel-admin/partners',
  '/channel-admin/deals',
  '/channel-admin/leads',
  '/channel-admin/approvals',
  '/channel-admin/reports',
  '/channel-admin/notifications',
] as const;

export function countryManagerCanOpen(pathname: string): boolean {
  if (pathname === '/channel-admin' || pathname === '/channel-admin/') return true;
  return COUNTRY_MANAGER_CONSOLE_SECTIONS.some(
    (section) => pathname === section || pathname.startsWith(`${section}/`)
  );
}
