import React from 'react';
import Link from 'next/link';
import { Check, ChevronLeft, ChevronRight, Clock, Minus, Search, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { LinkPendingIndicator } from '@/components/ui/link-pending';
import { fieldBaseClass, fieldStateClass } from '@/components/ui/field-styles';
import { AutoSubmitSelect } from './auto-submit-select';
import { ASSIGNMENT_STATUS_LABELS, AFFILIATION_STATUS_LABELS } from '@/lib/hierarchy/approval-rules';

/*
 * Building blocks for the distribution-hierarchy pages. They reuse the
 * existing Card / Badge / field tokens so the new pages match the rest of the
 * portal and console.
 */

type BadgeVariant = React.ComponentProps<typeof Badge>['variant'];

const ASSIGNMENT_VARIANTS: Record<string, BadgeVariant> = {
  pending: 'warning',
  under_review: 'info',
  awaiting_global_admin_approval: 'warning',
  approved: 'success',
  rejected: 'danger',
  suspended: 'danger',
  revoked: 'outline',
};

export function AssignmentStatusBadge({ status, size = 'sm' }: { status: string; size?: 'sm' | 'md' }) {
  return (
    <Badge variant={ASSIGNMENT_VARIANTS[status] ?? 'neutral'} size={size}>
      {ASSIGNMENT_STATUS_LABELS[status as keyof typeof ASSIGNMENT_STATUS_LABELS] ?? status}
    </Badge>
  );
}

const STEP_LABELS: Record<string, { label: string; variant: BadgeVariant }> = {
  pending: { label: 'Pending', variant: 'warning' },
  approved: { label: 'Approved', variant: 'success' },
  rejected: { label: 'Rejected', variant: 'danger' },
  not_required: { label: 'Not required', variant: 'outline' },
};

export function StepBadge({ status }: { status: string }) {
  const conf = STEP_LABELS[status] ?? { label: status, variant: 'neutral' as BadgeVariant };
  return (
    <Badge variant={conf.variant} size="sm">
      {conf.label}
    </Badge>
  );
}

const AFFILIATION_VARIANTS: Record<string, BadgeVariant> = {
  pending: 'warning',
  approved: 'success',
  rejected: 'danger',
  suspended: 'danger',
};

export function AffiliationStatusBadge({ status }: { status: string | null | undefined }) {
  if (!status) {
    return (
      <Badge variant="outline" size="sm">
        Direct partner
      </Badge>
    );
  }
  return (
    <Badge variant={AFFILIATION_VARIANTS[status] ?? 'neutral'} size="sm">
      {AFFILIATION_STATUS_LABELS[status as keyof typeof AFFILIATION_STATUS_LABELS] ?? status}
    </Badge>
  );
}

export function OrgTypeBadge({ type }: { type: string }) {
  return (
    <Badge variant={type === 'distributor' ? 'info' : 'neutral'} size="sm">
      {type === 'distributor' ? 'Distributor' : 'Partner'}
    </Badge>
  );
}

export function PageHeader({
  icon: Icon,
  title,
  description,
  actions,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-2xl font-bold tracking-tight text-white flex items-center gap-2.5">
          <Icon className="h-6 w-6 text-cyan-400 shrink-0" />
          <span>{title}</span>
        </h1>
        <p className="text-sm text-slate-400 mt-1">{description}</p>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function StatCard({
  label,
  value,
  hint,
  icon: Icon,
  tone = 'cyan',
  href,
}: {
  label: string;
  value: React.ReactNode;
  hint?: string;
  icon: React.ComponentType<{ className?: string }>;
  tone?: 'cyan' | 'amber' | 'emerald' | 'rose' | 'sky';
  href?: string;
}) {
  const tones: Record<string, string> = {
    cyan: 'bg-cyan-500/10 border-cyan-500/20 text-cyan-400',
    amber: 'bg-amber-500/10 border-amber-500/20 text-amber-400',
    emerald: 'bg-emerald-500/10 border-emerald-500/20 text-emerald-400',
    rose: 'bg-rose-500/10 border-rose-500/20 text-rose-400',
    sky: 'bg-sky-500/10 border-sky-500/20 text-sky-400',
  };
  const body = (
    <Card
      className={`bg-slate-900/60 border-slate-800 h-full ${
        href ? 'transition-colors duration-200 group-hover:border-brand/40 group-hover:bg-surface-hover/40' : ''
      }`}
    >
      <CardContent className="pt-6">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">{label}</span>
          <div className={`h-8 w-8 rounded-lg border flex items-center justify-center ${tones[tone]}`}>
            <Icon className="h-4 w-4" />
          </div>
        </div>
        <div className="mt-3">
          <span className="text-2xl font-bold text-white">{value}</span>
          {hint && <p className="text-xs text-slate-500 mt-1">{hint}</p>}
        </div>
      </CardContent>
    </Card>
  );
  return href ? (
    <Link href={href} className="group block rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50">
      {body}
    </Link>
  ) : (
    body
  );
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="py-12 px-4 text-center space-y-3">
      <div className="mx-auto h-12 w-12 rounded-xl bg-slate-800/80 border border-slate-700/80 flex items-center justify-center text-slate-400">
        <Icon className="h-6 w-6" />
      </div>
      <div className="space-y-1">
        <h4 className="text-sm font-semibold text-slate-200">{title}</h4>
        <p className="text-xs text-slate-400 max-w-md mx-auto">{description}</p>
      </div>
      {action && <div className="pt-1">{action}</div>}
    </div>
  );
}

/** Table shell matching the existing console tables. */
/*
 * On narrow screens the table scrolls sideways; the first column (the record
 * name) stays pinned so every row remains identifiable while scrolling.
 */
const stickyFirstColumn =
  'max-md:[&_td:first-child]:sticky max-md:[&_td:first-child]:left-0 max-md:[&_td:first-child]:z-[1] ' +
  'max-md:[&_td:first-child]:bg-surface max-md:[&_td:first-child]:border-r max-md:[&_td:first-child]:border-line ' +
  'max-md:[&_td:first-child]:max-w-[11rem] ' +
  'max-md:[&_th:first-child]:sticky max-md:[&_th:first-child]:left-0 max-md:[&_th:first-child]:z-[1] ' +
  'max-md:[&_th:first-child]:bg-surface-muted max-md:[&_th:first-child]:border-r max-md:[&_th:first-child]:border-line';

export function DataTable({ head, children }: { head: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="border border-slate-800 rounded-xl bg-slate-900/70 overflow-hidden">
      <div className="overflow-x-auto overscroll-x-contain">
        <table className={`w-full text-left text-xs text-slate-300 ${stickyFirstColumn}`}>
          <thead className="bg-slate-950 text-slate-400 uppercase tracking-wider text-[11px] border-b border-slate-800">
            <tr>{head}</tr>
          </thead>
          <tbody className="divide-y divide-slate-800/80">{children}</tbody>
        </table>
      </div>
    </div>
  );
}

export const thClass = 'py-3 px-3 first:pl-4 last:pr-4 font-semibold whitespace-nowrap';
export const tdClass = 'py-3 px-3 first:pl-4 last:pr-4 align-top';

/**
 * Underlined tab bar (matches the console navigation). Horizontal overflow
 * scrolls without a visible scrollbar; vertical overflow from the -1px active
 * underline is clipped so no stray scrollbar appears.
 */
export function TabNav({
  label,
  tabs,
}: {
  label: string;
  tabs: { href: string; label: string; active: boolean; count?: number; countTone?: 'amber' | 'neutral' }[];
}) {
  return (
    <nav
      aria-label={label}
      className="flex gap-1 overflow-x-auto overflow-y-hidden border-b border-slate-800 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {tabs.map((t) => (
        <Link
          key={t.href}
          href={t.href}
          aria-current={t.active ? 'page' : undefined}
          className={`relative shrink-0 inline-flex items-center gap-2 px-3 h-10 text-[0.8125rem] font-medium border-b-2 transition-colors focus-visible:outline-none focus-visible:bg-surface-hover ${
            t.active ? 'border-brand text-ink' : 'border-transparent text-ink-muted hover:text-ink hover:border-line-strong'
          }`}
        >
          {t.label}
          {t.count !== undefined && (t.count > 0 || t.countTone === 'neutral') && (
            <span
              className={`min-w-5 h-5 px-1.5 inline-flex items-center justify-center rounded-full text-[0.6875rem] font-bold border ${
                t.countTone === 'neutral'
                  ? 'bg-surface-hover text-ink-soft border-line'
                  : 'bg-amber-500/15 text-amber-400 border-amber-500/30'
              }`}
            >
              {t.count}
            </span>
          )}
          <LinkPendingIndicator variant="bar" />
        </Link>
      ))}
    </nav>
  );
}

type StepState = 'done' | 'current' | 'blocked' | 'skipped' | 'waiting';

function stepState(step: string, isCurrent: boolean): StepState {
  if (step === 'approved') return 'done';
  if (step === 'rejected') return 'blocked';
  if (step === 'not_required') return 'skipped';
  return isCurrent ? 'current' : 'waiting';
}

const STEP_STYLE: Record<StepState, { dot: string; text: string; Icon: React.ComponentType<{ className?: string }> }> = {
  done: { dot: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/40', text: 'text-ink-soft', Icon: Check },
  current: { dot: 'bg-amber-500/15 text-amber-400 border-amber-500/40', text: 'text-ink font-semibold', Icon: Clock },
  blocked: { dot: 'bg-rose-500/15 text-rose-400 border-rose-500/40', text: 'text-rose-400 font-semibold', Icon: X },
  skipped: { dot: 'bg-surface-hover text-ink-subtle border-line', text: 'text-ink-subtle', Icon: Minus },
  waiting: { dot: 'bg-surface-hover text-ink-subtle border-line', text: 'text-ink-subtle', Icon: Clock },
};

/**
 * The approval path of one distributor-country request:
 * Country manager → Global Admin (multi-country only) → Access.
 */
export function ApprovalPath({
  status,
  countryManagerStatus,
  globalAdminStatus,
  requiresGlobalAdmin,
  layout = 'row',
}: {
  status: string;
  countryManagerStatus: string;
  globalAdminStatus: string;
  requiresGlobalAdmin: boolean;
  layout?: 'row' | 'column';
}) {
  const access: StepState =
    status === 'approved' ? 'done' : status === 'suspended' || status === 'revoked' || status === 'rejected' ? 'blocked' : 'waiting';
  const cmCurrent = status === 'pending' || status === 'under_review';
  const steps: { label: string; state: StepState; hint?: string }[] = [
    {
      label: 'Country manager',
      state: stepState(countryManagerStatus, cmCurrent),
      hint: status === 'under_review' && countryManagerStatus === 'pending' ? 'reviewing' : undefined,
    },
    ...(requiresGlobalAdmin
      ? [{ label: 'Global Admin', state: stepState(globalAdminStatus, status === 'awaiting_global_admin_approval') }]
      : []),
    {
      label: status === 'suspended' ? 'Suspended' : status === 'revoked' ? 'Revoked' : 'Access',
      state: access,
    },
  ];

  return (
    <ol
      className={`flex ${layout === 'row' ? 'flex-row flex-wrap items-center gap-x-1.5 gap-y-1' : 'flex-col gap-1.5'} text-[0.75rem]`}
      aria-label="Approval steps"
    >
      {steps.map((s, i) => {
        const style = STEP_STYLE[s.state];
        return (
          <li key={s.label} className="inline-flex items-center gap-1.5 whitespace-nowrap">
            {layout === 'row' && i > 0 && <span aria-hidden="true" className="h-px w-3 bg-line-strong" />}
            <span className={`inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border ${style.dot}`}>
              <style.Icon className="h-2.5 w-2.5" />
            </span>
            <span className={style.text}>
              {s.label}
              {s.hint ? <span className="text-ink-subtle font-normal"> · {s.hint}</span> : null}
            </span>
            <span className="sr-only">
              {s.state === 'done' ? '(done)' : s.state === 'blocked' ? '(stopped)' : s.state === 'skipped' ? '(not needed)' : s.state === 'current' ? '(in progress)' : '(waiting)'}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

const APPROVAL_EVENT_COPY: Record<string, { label: string; variant: BadgeVariant }> = {
  'distributor_country.requested': { label: 'Country requested', variant: 'info' },
  'distributor_country.re_requested': { label: 'Requested again', variant: 'info' },
  'distributor_country.under_review': { label: 'Under review', variant: 'info' },
  'distributor_country.country_manager_approved': { label: 'Approved by country manager', variant: 'success' },
  'distributor_country.approved': { label: 'Country approved', variant: 'success' },
  'distributor_country.rejected': { label: 'Country rejected', variant: 'danger' },
  'distributor_country.suspended': { label: 'Country suspended', variant: 'danger' },
  'distributor_country.reinstated': { label: 'Country reinstated', variant: 'success' },
  'distributor_country.revoked': { label: 'Country revoked', variant: 'danger' },
  'distributor_country.added_by_global_admin': { label: 'Added by Global Admin', variant: 'success' },
  'distributor_country.removed': { label: 'Country removed', variant: 'outline' },
  'partner.affiliation_requested': { label: 'Partner registered', variant: 'info' },
  'partner.affiliation_approved': { label: 'Partner approved', variant: 'success' },
  'partner.affiliation_rejected': { label: 'Partner rejected', variant: 'danger' },
  'partner.affiliation_suspended': { label: 'Partner suspended', variant: 'danger' },
  'partner.affiliation_reinstated': { label: 'Partner reinstated', variant: 'success' },
  'organization.account_suspended': { label: 'Account suspended', variant: 'danger' },
  'organization.account_reactivated': { label: 'Account reactivated', variant: 'success' },
  'global_admin.override': { label: 'Global Admin override', variant: 'warning' },
};

/** Plain-language badge for an approval audit event. */
export function ApprovalEventBadge({ eventType, override }: { eventType: string; override?: boolean }) {
  const copy = APPROVAL_EVENT_COPY[eventType] ?? { label: eventType.replace(/[._]/g, ' '), variant: 'neutral' as BadgeVariant };
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <Badge variant={copy.variant} size="sm">
        {copy.label}
      </Badge>
      {override && (
        <Badge variant="warning" size="sm">
          Override
        </Badge>
      )}
    </span>
  );
}

export interface FilterOption {
  value: string;
  label: string;
}

/**
 * Server-rendered GET filter form (works without JavaScript). Values come
 * back as search params and are validated by the page before use.
 */
export function FilterBar({
  action,
  query,
  searchPlaceholder = 'Search…',
  selects = [],
  hidden = {},
  showSearch = true,
}: {
  action: string;
  showSearch?: boolean;
  query?: string;
  searchPlaceholder?: string;
  selects?: { name: string; label: string; value?: string; options: FilterOption[] }[];
  hidden?: Record<string, string | undefined>;
}) {
  const control = `${fieldBaseClass} ${fieldStateClass.normal} h-10 text-sm`;
  return (
    <form action={action} method="get" className="flex flex-col lg:flex-row gap-2.5 lg:items-end" role="search">
      {Object.entries(hidden).map(([k, v]) => (v ? <input key={k} type="hidden" name={k} value={v} /> : null))}
      {showSearch && (
        <label className="relative flex-1 min-w-0">
          <span className="sr-only">Search</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-ink-subtle" />
          <input name="q" defaultValue={query} placeholder={searchPlaceholder} className={`${control} pl-9 pr-3`} />
        </label>
      )}
      {selects.map((s) => (
        <label key={s.name} className="flex flex-col gap-1 lg:w-52">
          <span className="text-[0.6875rem] font-semibold uppercase tracking-[0.08em] text-ink-subtle">{s.label}</span>
          <AutoSubmitSelect name={s.name} defaultValue={s.value ?? ''} className={`${control} px-3 cursor-pointer`}>
            <option value="">All</option>
            {s.options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </AutoSubmitSelect>
        </label>
      ))}
      <button
        type="submit"
        className="h-10 px-4 rounded-[10px] border border-line-strong bg-surface text-ink text-sm font-semibold hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50"
      >
        Apply
      </button>
    </form>
  );
}

export const PAGE_SIZE = 25;

/** Parse a 1-based page number from a search param. */
export function parsePage(value: string | undefined): number {
  const n = Number.parseInt(value || '1', 10);
  return Number.isFinite(n) && n > 0 ? Math.min(n, 10_000) : 1;
}

export function Pagination({
  basePath,
  params,
  page,
  total,
  pageSize = PAGE_SIZE,
}: {
  basePath: string;
  params: Record<string, string | undefined>;
  page: number;
  total: number;
  pageSize?: number;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) {
    return <p className="text-xs text-slate-500">{total} record{total === 1 ? '' : 's'}</p>;
  }
  const href = (p: number) => {
    const sp = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v) sp.set(k, v);
    sp.set('page', String(p));
    return `${basePath}?${sp.toString()}`;
  };
  const linkClass =
    'inline-flex h-8 items-center gap-1 px-3 rounded-lg border border-line-strong text-xs font-semibold text-ink-muted hover:text-ink hover:bg-surface-hover';
  return (
    <nav aria-label="Pagination" className="flex items-center justify-between gap-3 text-xs text-slate-400">
      <span>
        Page {Math.min(page, pages)} of {pages} · {total} records
      </span>
      <div className="flex gap-2">
        {page > 1 ? (
          <Link href={href(page - 1)} className={linkClass}>
            <ChevronLeft className="h-3.5 w-3.5" /> Previous
          </Link>
        ) : null}
        {page < pages ? (
          <Link href={href(page + 1)} className={linkClass}>
            Next <ChevronRight className="h-3.5 w-3.5" />
          </Link>
        ) : null}
      </div>
    </nav>
  );
}

export function formatDate(value: Date | string | null | undefined): string {
  if (!value) return '—';
  return new Date(value).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
}

export function formatMoney(value: number | null | undefined, currency = 'USD'): string {
  if (!value) return '—';
  return new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: 0 }).format(value);
}
