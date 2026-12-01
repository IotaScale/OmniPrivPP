import React from 'react';

/**
 * Placeholder shown by `loading.tsx` while a portal or console page renders on
 * the server. The surrounding layout (navigation, header) stays interactive.
 */
export function PageSkeleton({ stats = 4, rows = 6 }: { stats?: number; rows?: number }) {
  return (
    <div role="status" aria-live="polite" className="space-y-6 animate-pulse motion-reduce:animate-none">
      <span className="sr-only">Loading page…</span>

      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-2.5">
          <div className="h-7 w-56 rounded-lg bg-line" />
          <div className="h-4 w-80 max-w-full rounded-md bg-line/60" />
        </div>
        <div className="h-9 w-36 rounded-[10px] bg-line" />
      </div>

      {stats > 0 && (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {Array.from({ length: stats }, (_, i) => (
            <div key={i} className="rounded-2xl border border-line bg-surface p-4">
              <div className="h-3 w-24 rounded bg-line" />
              <div className="mt-3 h-7 w-12 rounded-md bg-line" />
            </div>
          ))}
        </div>
      )}

      <div className="overflow-hidden rounded-2xl border border-line bg-surface">
        <div className="flex items-center gap-3 border-b border-line px-4 py-3">
          <div className="h-8 w-64 max-w-full rounded-[10px] bg-line" />
          <div className="ml-auto h-8 w-24 rounded-[10px] bg-line" />
        </div>
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="flex items-center gap-4 border-b border-line px-4 py-3.5 last:border-b-0">
            <div className="h-4 w-1/4 rounded bg-line" />
            <div className="h-4 w-1/5 rounded bg-line/60" />
            <div className="h-5 w-20 rounded-full bg-line" />
            <div className="ml-auto h-4 w-16 rounded bg-line/60" />
          </div>
        ))}
      </div>
    </div>
  );
}
