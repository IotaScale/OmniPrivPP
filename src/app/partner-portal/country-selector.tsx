'use client';

import React, { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Globe2 } from 'lucide-react';
import { setActiveCountryAction } from '@/lib/actions/distributor';
import { toast } from '@/components/ui/toast';

/**
 * Distributor country selector. Lists only approved countries; the server
 * re-validates the choice and every page re-derives its scope from it.
 */
export function CountrySelector({
  countries,
  activeCountryId,
  fullWidth = false,
}: {
  countries: { id: string; name: string }[];
  activeCountryId: string | null;
  /** Stretch to the container (used in the mobile navigation drawer). */
  fullWidth?: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();

  if (countries.length === 0) return null;

  return (
    <label className={`relative items-center ${fullWidth ? 'flex w-full' : 'inline-flex'}`}>
      <span className="sr-only">Active country</span>
      <Globe2 className="pointer-events-none absolute left-2.5 h-4 w-4 text-ink-subtle" aria-hidden="true" />
      <select
        value={activeCountryId ?? ''}
        disabled={pending || countries.length < 2}
        onChange={(e) => {
          const fd = new FormData();
          fd.set('countryId', e.target.value);
          start(async () => {
            const res = await setActiveCountryAction(fd);
            if (res.error) toast.error('Country not changed', res.error);
            router.refresh();
          });
        }}
        className={`h-9 ${fullWidth ? 'w-full' : 'max-w-[11rem]'} appearance-none rounded-[10px] border border-line-strong bg-surface pl-8 pr-3 text-[0.8125rem] font-semibold text-ink hover:border-brand/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50 disabled:opacity-100 disabled:cursor-default cursor-pointer`}
        title={countries.length < 2 ? 'Your organization is approved in one country' : 'Switch country'}
      >
        {countries.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
    </label>
  );
}
