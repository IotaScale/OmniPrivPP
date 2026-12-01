import React from 'react';
import Link from 'next/link';
import { Search } from 'lucide-react';
import { twMerge } from 'tailwind-merge';
import { fieldBaseClass, fieldStateClass } from './field-styles';

/*
 * Controls above a list: status filter pills and a GET search box. Both are
 * plain links/forms, so they work without JavaScript and keep the URL as the
 * source of truth.
 */

export interface FilterPillItem {
  label: string;
  href: string;
  active: boolean;
}

/** Status filters that wrap onto a second line instead of scrolling out of view. */
export function FilterPills({ label, items }: { label: string; items: FilterPillItem[] }) {
  return (
    <nav aria-label={label} className="flex flex-wrap items-center gap-1.5">
      {items.map((item) => (
        <Link
          key={item.label}
          href={item.href}
          aria-current={item.active ? 'page' : undefined}
          className={`inline-flex h-8 items-center whitespace-nowrap rounded-lg border px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50 ${
            item.active
              ? 'border-brand/30 bg-brand/10 text-brand-ink'
              : 'border-transparent text-ink-muted hover:bg-surface-hover hover:text-ink'
          }`}
        >
          {item.label}
        </Link>
      ))}
    </nav>
  );
}

/** Search box that submits as a GET request (Enter to search). */
export function SearchBox({
  action,
  query,
  placeholder,
  label = 'Search',
  hidden = {},
  className = '',
}: {
  action: string;
  query?: string;
  placeholder: string;
  label?: string;
  hidden?: Record<string, string | undefined>;
  className?: string;
}) {
  return (
    <form method="get" action={action} role="search" className={`relative ${className}`}>
      {Object.entries(hidden).map(([k, v]) => (v ? <input key={k} type="hidden" name={k} value={v} /> : null))}
      <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-subtle" />
      <input
        type="search"
        name="q"
        defaultValue={query ?? ''}
        placeholder={placeholder}
        aria-label={label}
        maxLength={100}
        className={twMerge(`${fieldBaseClass} ${fieldStateClass.normal} h-9 pl-9 pr-3 sm:text-sm`)}
      />
    </form>
  );
}

/** Build `path?key=value…`, dropping empty values. */
export function hrefWith(path: string, params: Record<string, string | undefined>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) sp.set(k, v);
  const qs = sp.toString();
  return qs ? `${path}?${qs}` : path;
}
