import React from 'react';
import Link from 'next/link';
import { ShieldAlert, ArrowLeft, Lock, LogOut } from 'lucide-react';
import { buttonVariants } from '@/components/ui/button';
import { AuthShell, authCardClass } from '@/components/ui/auth-shell';
import { getSession } from '@/lib/auth/session';
import { signOutAction } from '@/lib/actions/auth';

export const dynamic = 'force-dynamic';

export default async function AccessDeniedPage({
  searchParams,
}: {
  searchParams: Promise<{ reason?: string }>;
}) {
  const [{ reason }, session] = await Promise.all([searchParams, getSession()]);
  const inactive = reason === 'inactive';
  const isCountryManager = session?.role === 'country_manager' && !inactive;
  const isStaff = session && session.role !== 'partner_user';

  const heading = inactive
    ? 'Console access is no longer active'
    : isCountryManager
      ? 'Global Admin section'
      : 'Admin console access denied';

  const body = inactive
    ? 'Your OmniPriv staff account was deactivated or its role changed. Sign out and contact a Global Admin if you believe this is a mistake.'
    : isCountryManager
      ? 'This part of the console is limited to Global Admins. As a Country Manager you can use the dashboard, distributors, partners, approvals, leads, deals and reports for your assigned countries.'
      : 'The OmniPriv administration console is restricted to authorized OmniPriv staff (Global Admins and Country Managers). Partner and distributor accounts use the Partner Portal workspace.';

  return (
    <AuthShell>
      <div className={`${authCardClass} text-center space-y-6`}>
        <div className="mx-auto w-14 h-14 rounded-2xl bg-rose-500/10 border border-rose-500/30 flex items-center justify-center text-rose-400">
          <ShieldAlert className="h-7 w-7" />
        </div>

        <div className="space-y-3">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-rose-500/10 border border-rose-500/30 text-rose-400 text-[0.6875rem] font-mono uppercase tracking-[0.08em]">
            <Lock className="h-3 w-3" />
            403 Security Boundary Enforced
          </div>
          <h1 className="font-heading text-[1.5rem] font-bold tracking-[-0.03em] text-ink">{heading}</h1>
          <p className="text-[0.875rem] text-ink-muted leading-relaxed">{body}</p>
        </div>

        <div className="pt-5 border-t border-line flex flex-col gap-3">
          {isCountryManager ? (
            <Link href="/channel-admin" className={buttonVariants({ variant: 'primary', size: 'lg', className: 'w-full' })}>
              <ArrowLeft className="h-4 w-4" />
              <span>Back to your dashboard</span>
            </Link>
          ) : inactive || isStaff ? (
            <form action={signOutAction}>
              <button type="submit" className={buttonVariants({ variant: 'primary', size: 'lg', className: 'w-full' })}>
                <LogOut className="h-4 w-4" />
                <span>Sign out</span>
              </button>
            </form>
          ) : (
            <Link href="/partner-portal" className={buttonVariants({ variant: 'primary', size: 'lg', className: 'w-full' })}>
              <ArrowLeft className="h-4 w-4" />
              <span>Return to Partner Portal</span>
            </Link>
          )}
          <Link href="/sign-in" className="text-[0.8125rem] text-ink-muted hover:text-brand-ink transition-colors">
            Sign in with a different account
          </Link>
        </div>
      </div>
    </AuthShell>
  );
}
