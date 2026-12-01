'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ChevronDown } from 'lucide-react';
import { LinkPendingIndicator } from '@/components/ui/link-pending';

export interface AdminNavLink {
  label: string;
  href: string;
  icon: React.ReactNode;
  badge?: number;
  /** Plain anchor: leaves the app via a route handler (e.g. support SSO). */
  external?: boolean;
}

const GAP_PX = 4; // gap-1

const tabClass = (active: boolean) =>
  `group relative flex shrink-0 items-center gap-2 px-3 h-11 text-[0.8125rem] font-medium whitespace-nowrap border-b-2 transition-colors duration-200 focus-visible:outline-none focus-visible:bg-surface-hover ${
    active ? 'border-brand text-ink' : 'border-transparent text-ink-muted hover:text-ink hover:border-line-strong'
  }`;

function CountBadge({ value }: { value: number }) {
  return (
    <span className="min-w-5 h-5 px-1.5 inline-flex items-center justify-center rounded-full text-[0.6875rem] font-bold bg-amber-500/15 text-amber-400 border border-amber-500/30">
      {value}
    </span>
  );
}

function TabContent({ link, active }: { link: AdminNavLink; active: boolean }) {
  return (
    <>
      <span className={active ? 'text-brand-ink' : 'text-ink-subtle group-hover:text-ink-muted'}>{link.icon}</span>
      <span>{link.label}</span>
      {link.badge !== undefined && <CountBadge value={link.badge} />}
    </>
  );
}

/*
 * Console tabs with a brand underline on the active tab. Tabs that don't fit
 * the width move into a "More" menu (its badge totals the hidden badges), so
 * no section is ever hidden off-screen.
 */
export function AdminNav({ links, label = 'Admin console' }: { links: AdminNavLink[]; label?: string }) {
  const pathname = usePathname();
  const wrapRef = React.useRef<HTMLDivElement>(null);
  const measureRef = React.useRef<HTMLDivElement>(null);
  const moreButtonRef = React.useRef<HTMLButtonElement>(null);
  const panelId = React.useId();
  // Until the row is measured (server render, hydration), assume a laptop
  // width: a long list starts with six tabs plus "More" rather than a row
  // whose last tabs are cut off.
  const [visibleCount, setVisibleCount] = React.useState(() => (links.length <= 7 ? links.length : 6));
  // The menu is open for the page it was opened on, so navigating closes it.
  const [openOnPath, setOpenOnPath] = React.useState<string | null>(null);
  const open = openOnPath === pathname;
  const setOpen = React.useCallback(
    (next: boolean | ((prev: boolean) => boolean)) =>
      setOpenOnPath((current) => {
        const wasOpen = current === pathname;
        const value = typeof next === 'function' ? next(wasOpen) : next;
        return value ? pathname : null;
      }),
    [pathname]
  );

  const isActive = React.useCallback(
    (link: AdminNavLink) =>
      !link.external &&
      (link.href === '/channel-admin' ? pathname === link.href : pathname === link.href || pathname.startsWith(`${link.href}/`)),
    [pathname]
  );

  // Fit as many tabs as the row allows; the rest go into "More".
  React.useLayoutEffect(() => {
    const wrap = wrapRef.current;
    const measure = measureRef.current;
    if (!wrap || !measure) return;

    const compute = () => {
      const items = Array.from(measure.querySelectorAll<HTMLElement>('[data-measure="tab"]'));
      const moreWidth = measure.querySelector<HTMLElement>('[data-measure="more"]')?.offsetWidth ?? 96;
      const available = wrap.clientWidth;
      const widths = items.map((el) => el.offsetWidth);
      const total = widths.reduce((sum, w) => sum + w, 0) + GAP_PX * Math.max(0, widths.length - 1);
      if (total <= available) {
        setVisibleCount(widths.length);
        return;
      }
      let used = moreWidth;
      let count = 0;
      for (const w of widths) {
        if (used + w + GAP_PX > available) break;
        used += w + GAP_PX;
        count += 1;
      }
      setVisibleCount(Math.max(1, count));
    };

    compute();
    const observer = new ResizeObserver(compute);
    observer.observe(wrap);
    // Web fonts change tab widths once they load.
    document.fonts?.ready.then(compute).catch(() => undefined);
    return () => observer.disconnect();
  }, [links]);

  // Close on outside click and Escape.
  React.useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      const wrap = wrapRef.current;
      if (wrap && !wrap.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        moreButtonRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, setOpen]);

  const visible = links.slice(0, visibleCount);
  const overflow = links.slice(visibleCount);
  const overflowActive = overflow.some(isActive);
  const overflowBadge = overflow.reduce((sum, l) => sum + (l.badge ?? 0), 0);

  return (
    <div ref={wrapRef} className="relative -mb-px flex min-w-0">
      {/* Off-screen copy used only to measure tab widths. */}
      <div
        ref={measureRef}
        aria-hidden="true"
        inert
        className="pointer-events-none invisible absolute left-0 top-0 flex h-0 gap-1 overflow-hidden"
      >
        {links.map((link) => (
          <span key={link.href} data-measure="tab" className={tabClass(false)}>
            <TabContent link={link} active={false} />
          </span>
        ))}
        <span data-measure="more" className={tabClass(false)}>
          More
          <CountBadge value={88} />
          <ChevronDown className="h-3.5 w-3.5" />
        </span>
      </div>

      <nav aria-label={label} className="flex min-w-0 gap-1 overflow-hidden">
        {visible.map((link) => {
          const active = isActive(link);
          const className = tabClass(active);
          return link.external ? (
            <a key={link.href} href={link.href} className={className}>
              <TabContent link={link} active={false} />
            </a>
          ) : (
            <Link key={link.href} href={link.href} aria-current={active ? 'page' : undefined} className={className}>
              <TabContent link={link} active={active} />
              <LinkPendingIndicator variant="bar" />
            </Link>
          );
        })}

        {overflow.length > 0 && (
          <div className="relative shrink-0">
            <button
              ref={moreButtonRef}
              type="button"
              aria-expanded={open}
              aria-controls={panelId}
              onClick={() => setOpen((v) => !v)}
              className={`${tabClass(overflowActive)} ${open ? 'text-ink' : ''}`}
            >
              More
              {overflowBadge > 0 && <CountBadge value={overflowBadge} />}
              <ChevronDown className={`h-3.5 w-3.5 transition-transform duration-200 ${open ? 'rotate-180' : ''}`} />
            </button>
          </div>
        )}
      </nav>

      {overflow.length > 0 && open && (
        <div
          id={panelId}
          className="absolute right-0 top-full z-50 mt-1.5 w-64 max-w-[calc(100vw-1rem)] rounded-xl border border-line bg-surface p-1.5 shadow-[0_12px_32px_-12px_rgba(10,22,40,0.35)] op-pop-in"
        >
          <ul className="max-h-[min(70vh,28rem)] overflow-y-auto">
            {overflow.map((link) => {
              const active = isActive(link);
              const itemClass = `flex items-center gap-2.5 rounded-lg px-3 py-2 text-[0.8125rem] font-medium transition-colors focus-visible:outline-none focus-visible:bg-surface-hover ${
                active ? 'bg-brand/10 text-ink' : 'text-ink-muted hover:bg-surface-hover hover:text-ink'
              }`;
              const content = (
                <>
                  <span className={active ? 'text-brand-ink' : 'text-ink-subtle'}>{link.icon}</span>
                  <span className="flex-1 truncate">{link.label}</span>
                  {link.badge !== undefined && <CountBadge value={link.badge} />}
                </>
              );
              return (
                <li key={link.href}>
                  {link.external ? (
                    <a href={link.href} className={itemClass}>
                      {content}
                    </a>
                  ) : (
                    <Link href={link.href} aria-current={active ? 'page' : undefined} className={itemClass}>
                      {content}
                      <LinkPendingIndicator />
                    </Link>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
