import React from 'react';
import Link from 'next/link';
import { requireStaffSession } from '@/lib/auth/session';
import { prisma } from '@/lib/db';
import { signOutAction } from '@/lib/actions/auth';
import {
  ShieldAlert,
  LayoutDashboard,
  Building2,
  FileCheck2,
  Inbox,
  RefreshCw,
  ScrollText,
  LogOut,
  Headphones,
  Key,
  LifeBuoy,
  Globe2,
  UserCog,
  Network,
  ClipboardCheck,
  BarChart3,
  Link2,
  Bell,
} from 'lucide-react';
import { DealStatus, LeadAcceptanceStatus } from '@prisma/client';
import { SUPPORT_SSO_PATH } from '@/lib/auth/support-sso-path';
import { ROLE_LABELS } from '@/lib/auth/roles';
import { staffNotificationWhere } from '@/lib/notifications';
import { OmniPrivLogo } from '@/components/ui/omnipriv-logo';
import { ThemeToggle } from '@/components/theme-toggle';
import { AdminNav } from './admin-nav';
import { isEmailConfigured } from '@/lib/email/mailer';

export const dynamic = 'force-dynamic';

type NavLink = {
  label: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: number;
  external?: boolean;
};

const badge = (n: number) => (n > 0 ? n : undefined);

export default async function ChannelAdminDashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const staff = await requireStaffSession();
  const { session, isGlobalAdmin, countryIds } = staff;

  const unreadCount = await prisma.notification.count({
    where: { AND: [staffNotificationWhere(session.userId, isGlobalAdmin), { is_read: false }] },
  });

  let navLinks: NavLink[];
  let scopeLabel: string | null = null;

  if (isGlobalAdmin) {
    // Query live counts for badges
    const [
      dealsReviewCount,
      conflictsCount,
      leadsPendingCount,
      requestsPendingCount,
      jbpPendingCount,
      supportTicketsCount,
      approvalsCount,
      unassignedPartners,
    ] = await Promise.all([
      prisma.dealRegistration.count({ where: { status: DealStatus.awaiting_approval } }),
      prisma.dealRegistration.count({ where: { conflict_detected: true, status: DealStatus.awaiting_approval } }),
      prisma.leadAssignment.count({ where: { partner_acceptance_status: LeadAcceptanceStatus.pending } }),
      prisma.commercialRequest.count({ where: { status: 'submitted' } }),
      prisma.jointBusinessPlan.count({ where: { status: 'submitted' } }),
      prisma.supportTicket.count({ where: { status: { in: ['open', 'in_progress', 'awaiting_partner'] } } }),
      prisma.distributorCountry.count({
        where: { status: { in: ['pending', 'under_review', 'awaiting_global_admin_approval'] } },
      }),
      prisma.partnerOrganization.count({ where: { country_id: null } }),
    ]);

    navLinks = [
      { label: 'Overview', href: '/channel-admin', icon: LayoutDashboard },
      { label: 'Countries', href: '/channel-admin/countries', icon: Globe2 },
      { label: 'Country Managers', href: '/channel-admin/country-managers', icon: UserCog },
      { label: 'Distributors', href: '/channel-admin/distributors', icon: Network },
      { label: 'Partners', href: '/channel-admin/partners', icon: Building2 },
      { label: 'Approvals', href: '/channel-admin/approvals', icon: ClipboardCheck, badge: badge(approvalsCount) },
      { label: 'Licenses', href: '/channel-admin/licenses', icon: Key },
      { label: 'Deals', href: '/channel-admin/deals', icon: FileCheck2, badge: badge(dealsReviewCount) },
      { label: 'Conflicts', href: '/channel-admin/deal-conflicts', icon: ShieldAlert, badge: badge(conflictsCount) },
      { label: 'Leads', href: '/channel-admin/leads', icon: Inbox, badge: badge(leadsPendingCount) },
      { label: 'Requests', href: '/channel-admin/commercial-requests', icon: ScrollText, badge: badge(requestsPendingCount) },
      { label: 'Renewals', href: '/channel-admin/renewals', icon: RefreshCw },
      // Hidden from the admin nav for now (pages still exist at their URLs):
      // { label: 'Programs', href: '/channel-admin/programs', icon: Building2 },
      // { label: 'Resources', href: '/channel-admin/resources', icon: ScrollText },
      // { label: 'Learning', href: '/channel-admin/learning', icon: ScrollText },
      // { label: 'Campaigns', href: '/channel-admin/campaigns', icon: ScrollText },
      // { label: 'Events', href: '/channel-admin/events', icon: ScrollText },
      { label: 'JBP', href: '/channel-admin/jbp', icon: ScrollText, badge: badge(jbpPendingCount) },
      { label: 'Reports', href: '/channel-admin/reports', icon: BarChart3 },
      { label: 'Assignments', href: '/channel-admin/assignments', icon: Link2, badge: badge(unassignedPartners) },
      { label: 'Support Tickets', href: '/channel-admin/support-tickets', icon: Headphones, badge: badge(supportTicketsCount) },
      { label: 'Audit Log', href: '/channel-admin/audit-log', icon: ScrollText },
      // Route handler that signs the admin in to the support console (SSO);
      // rendered as a plain <a> so the browser follows the redirect.
      { label: 'Support console', href: SUPPORT_SSO_PATH, icon: LifeBuoy, external: true },
    ];
  } else {
    // Country manager: only their countries, only their sections.
    const [approvalsCount, countries] = await Promise.all([
      prisma.distributorCountry.count({
        where: { country_id: { in: countryIds }, status: { in: ['pending', 'under_review'] } },
      }),
      prisma.country.findMany({ where: { id: { in: countryIds } }, select: { name: true }, orderBy: { name: 'asc' } }),
    ]);
    scopeLabel = countries.length > 0 ? countries.map((c) => c.name).join(', ') : 'No countries assigned';

    navLinks = [
      { label: 'Dashboard', href: '/channel-admin', icon: LayoutDashboard },
      { label: 'Distributors', href: '/channel-admin/distributors', icon: Network },
      { label: 'Partners', href: '/channel-admin/partners', icon: Building2 },
      { label: 'Approvals', href: '/channel-admin/approvals', icon: ClipboardCheck, badge: badge(approvalsCount) },
      { label: 'Leads', href: '/channel-admin/leads', icon: Inbox },
      { label: 'Deals', href: '/channel-admin/deals', icon: FileCheck2 },
      { label: 'Reports', href: '/channel-admin/reports', icon: BarChart3 },
    ];
  }

  const navItems = navLinks.map(({ icon: Icon, ...link }) => ({
    ...link,
    icon: <Icon className="h-4 w-4" />,
  }));

  const roleLabel = ROLE_LABELS[session.role];

  return (
    <div className="min-h-dvh bg-page text-ink-soft flex flex-col">
      {/* Top Console Bar */}
      <header className="sticky top-0 z-40 border-b border-line bg-surface/85 backdrop-blur-xl">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-3">
          <OmniPrivLogo variant="admin" href="/channel-admin" priority />

          <div className="flex items-center gap-2 sm:gap-3">
            <div className="hidden md:flex flex-col text-right leading-tight min-w-0">
              <span className="text-[0.8125rem] font-semibold text-ink">{session.fullName}</span>
              <span className="text-[0.6875rem] font-mono uppercase tracking-[0.08em] text-brand-ink truncate max-w-[16rem]" title={scopeLabel ?? undefined}>
                {roleLabel}
                {scopeLabel ? ` · ${scopeLabel}` : ''}
              </span>
            </div>

            <Link
              href="/channel-admin/notifications"
              className="relative inline-flex h-9 w-9 items-center justify-center rounded-[10px] border border-line-strong text-ink-muted hover:text-brand-ink hover:border-brand/40 hover:bg-brand/[0.06] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50"
              title="Notifications"
              aria-label={unreadCount > 0 ? `Notifications (${unreadCount} unread)` : 'Notifications'}
            >
              <Bell className="h-4 w-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-1.5 -right-1.5 min-w-5 h-5 px-1 inline-flex items-center justify-center rounded-full bg-brand text-on-brand text-[0.625rem] font-bold ring-2 ring-surface">
                  {unreadCount > 99 ? '99+' : unreadCount}
                </span>
              )}
            </Link>

            <ThemeToggle />

            <form action={signOutAction}>
              <button
                type="submit"
                className="inline-flex h-9 items-center gap-1.5 px-3 rounded-[10px] border border-line-strong text-[0.8125rem] font-semibold text-ink-muted hover:text-rose-400 hover:border-rose-500/30 hover:bg-rose-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50 transition-colors"
                title="Sign Out"
              >
                <LogOut className="h-4 w-4" />
                <span className="hidden sm:inline">Sign Out</span>
              </button>
            </form>
          </div>
        </div>

        {/* Console Navigation Tabs */}
        <div className="max-w-7xl mx-auto px-2 sm:px-4 lg:px-6">
          <AdminNav links={navItems} label={isGlobalAdmin ? 'Global admin' : 'Country manager'} />
        </div>
      </header>

      {/* Main Container */}
      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 min-w-0">
        {isGlobalAdmin && !isEmailConfigured() && (
          <div
            role="status"
            className="mb-6 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-[0.8125rem] leading-relaxed text-amber-400 dark:text-amber-300"
          >
            <strong className="font-semibold">Email delivery is off.</strong> The server has no SMTP settings, so
            invitations, password-reset links and notifications are not emailed. Invite dialogs show a single-use link
            to share instead. Set <code className="font-mono">SMTP_HOST</code>, <code className="font-mono">SMTP_USER</code>{' '}
            and <code className="font-mono">SMTP_PASSWORD</code> in the hosting environment to turn email on.
          </div>
        )}
        {children}
      </main>

      {/* Internal Footer */}
      <footer className="border-t border-line py-5 px-4 text-center text-[0.75rem] text-ink-subtle">
        OmniPriv Internal Privileged Operations &bull; Strictly Confidential &amp; Audited
      </footer>
    </div>
  );
}
