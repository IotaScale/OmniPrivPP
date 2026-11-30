'use client';

import React, { useId, useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import { fieldBaseClass, fieldLabelClass, fieldStateClass } from '@/components/ui/field-styles';

export interface CountryOption {
  id: string;
  name: string;
  iso_code?: string;
}

/**
 * Searchable checkbox list of countries. Each checked country is submitted as
 * a `name` form value (multiple values with the same name). The server
 * validates every id; this control only collects the selection.
 */
export function CountryMultiSelect({
  countries,
  name = 'countryIds',
  label = 'Countries',
  defaultSelected = [],
  excludeIds = [],
  required = false,
  helperText,
  onChange,
  emitHiddenInputs = true,
}: {
  countries: CountryOption[];
  name?: string;
  label?: string;
  defaultSelected?: string[];
  excludeIds?: string[];
  required?: boolean;
  helperText?: string;
  /** Called with the selected ids whenever the selection changes. */
  onChange?: (ids: string[]) => void;
  /** Set false when the parent submits the selection itself. */
  emitHiddenInputs?: boolean;
}) {
  const [query, setQuery] = useState('');
  const [selected, setSelectedState] = useState<string[]>(defaultSelected);
  // Notify the parent outside the state updater (updaters run during render).
  const setSelected = (update: (prev: string[]) => string[]) => {
    const next = update(selected);
    setSelectedState(next);
    onChange?.(next);
  };
  const searchId = useId();

  const options = useMemo(() => countries.filter((c) => !excludeIds.includes(c.id)), [countries, excludeIds]);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((c) => c.name.toLowerCase().includes(q) || c.iso_code?.toLowerCase() === q);
  }, [options, query]);
  const byId = useMemo(() => new Map(countries.map((c) => [c.id, c])), [countries]);

  const toggle = (id: string) =>
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  return (
    <fieldset className="space-y-2">
      <legend className={fieldLabelClass}>
        {label}
        {required && <span className="text-brand-ink ml-1">*</span>}
      </legend>

      {selected.length > 0 && (
        <div className="flex flex-wrap gap-1.5" aria-live="polite">
          {selected.map((id) => (
            <span key={id} className="inline-flex items-center gap-1 rounded-full border border-brand/30 bg-brand/10 px-2 py-0.5 text-[0.75rem] font-semibold text-brand-ink">
              {byId.get(id)?.name ?? id}
              <button type="button" onClick={() => toggle(id)} aria-label={`Remove ${byId.get(id)?.name ?? id}`} className="rounded-full hover:bg-brand/20">
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      )}

      <div className="relative">
        <label htmlFor={searchId} className="sr-only">Search countries</label>
        <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-ink-subtle" />
        <input
          id={searchId}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search countries"
          className={`${fieldBaseClass} ${fieldStateClass.normal} h-10 pl-9 pr-3 text-sm`}
        />
      </div>

      <div className="max-h-48 overflow-y-auto rounded-xl border border-line bg-surface-muted divide-y divide-line">
        {filtered.length === 0 ? (
          <p className="px-3 py-3 text-xs text-ink-subtle">No countries match “{query}”.</p>
        ) : (
          filtered.map((c) => (
            <label key={c.id} className="flex items-center gap-2.5 px-3 py-2 text-[0.8125rem] text-ink-soft cursor-pointer hover:bg-surface-hover">
              <input
                type="checkbox"
                checked={selected.includes(c.id)}
                onChange={() => toggle(c.id)}
                className="h-4 w-4 shrink-0 rounded accent-[#00B8DB] cursor-pointer"
              />
              <span className="flex-1">{c.name}</span>
              {c.iso_code && <span className="font-mono text-[0.6875rem] text-ink-subtle">{c.iso_code}</span>}
            </label>
          ))
        )}
      </div>

      {emitHiddenInputs && selected.map((id) => <input key={id} type="hidden" name={name} value={id} />)}
      {helperText && <p className="text-[0.75rem] text-ink-subtle">{helperText}</p>}
    </fieldset>
  );
}
