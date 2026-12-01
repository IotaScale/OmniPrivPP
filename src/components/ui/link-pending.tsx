'use client';

import React from 'react';
import { useLinkStatus } from 'next/link';

/**
 * Feedback shown inside a <Link> while its navigation is in flight, so a click
 * on a menu item or tab responds at once. Must be rendered inside the Link.
 * The fade-in is delayed so quick navigations don't flash it.
 *
 * - `spinner`: a small inline spinner (always takes its space, so no layout shift).
 * - `bar`: an animated underline along the bottom edge; the Link needs `relative`.
 */
export function LinkPendingIndicator({
  variant = 'spinner',
  className = '',
}: {
  variant?: 'spinner' | 'bar';
  className?: string;
}) {
  const { pending } = useLinkStatus();
  const visibility = pending ? 'opacity-100 delay-100 duration-200' : 'opacity-0 duration-0';

  if (variant === 'bar') {
    // No pulse animation on the bar: it animates opacity and would override opacity-0.
    return (
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute inset-x-1 -bottom-0.5 h-0.5 rounded-full bg-brand transition-opacity ${visibility} ${className}`}
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      className={`inline-block h-3.5 w-3.5 shrink-0 rounded-full border-2 border-current border-r-transparent transition-opacity motion-safe:animate-spin ${visibility} ${className}`}
    />
  );
}
