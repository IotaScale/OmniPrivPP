'use client';

import React, { useState } from 'react';
import { Select } from '@/components/ui/select';

export interface PickerCountry {
  id: string;
  name: string;
}
export interface PickerDistributor {
  id: string;
  name: string;
}

/**
 * Country select plus a distributor select limited to distributors approved
 * in the chosen country. Submits `countryId` and `distributorId`. The server
 * re-checks that the distributor is approved in that country.
 */
export function CountryDistributorPicker({
  countries,
  distributorsByCountry,
  defaultCountryId,
  allowNoDistributor = true,
  excludeDistributorId,
}: {
  countries: PickerCountry[];
  distributorsByCountry: Record<string, PickerDistributor[]>;
  defaultCountryId?: string | null;
  allowNoDistributor?: boolean;
  excludeDistributorId?: string;
}) {
  const [countryId, setCountryId] = useState(defaultCountryId ?? '');
  const distributors = (distributorsByCountry[countryId] ?? []).filter((d) => d.id !== excludeDistributorId);

  return (
    <div className="space-y-3">
      <Select label="Country" name="countryId" required value={countryId} onChange={(e) => setCountryId(e.target.value)}>
        <option value="" disabled>
          Select a country
        </option>
        {countries.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </Select>
      <Select
        label="Distributor"
        name="distributorId"
        defaultValue=""
        key={countryId}
        disabled={!countryId}
        helperText={
          countryId && distributors.length === 0
            ? 'No approved distributor in this country: the record stays a direct OmniPriv record.'
            : 'Only distributors approved in the selected country are listed.'
        }
      >
        {allowNoDistributor && <option value="">No distributor (direct OmniPriv)</option>}
        {distributors.map((d) => (
          <option key={d.id} value={d.id}>
            {d.name}
          </option>
        ))}
      </Select>
    </div>
  );
}
