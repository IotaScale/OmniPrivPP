'use client';

import React, { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRightLeft } from 'lucide-react';
import { setActiveCountryAction } from '@/lib/actions/distributor';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/toast';

/** Makes an approved country the active one (same as the top-bar selector). */
export function SwitchCountryButton({ countryId, countryName }: { countryId: string; countryName: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      isLoading={pending}
      onClick={() =>
        start(async () => {
          const fd = new FormData();
          fd.set('countryId', countryId);
          const res = await setActiveCountryAction(fd);
          if (res.error) {
            toast.error('Country not changed', res.error);
            return;
          }
          toast.success(`Now working in ${countryName}`);
          router.push('/partner-portal');
          router.refresh();
        })
      }
    >
      {!pending && <ArrowRightLeft className="h-3.5 w-3.5" />}
      <span>Work in {countryName}</span>
    </Button>
  );
}
