'use client';

import React, { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { UserPlus } from 'lucide-react';
import { registerLeadAction } from '@/lib/actions/distributor';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/toast';
import { fieldBaseClass, fieldLabelClass, fieldStateClass } from '@/components/ui/field-styles';

export function RegisterLeadForm({
  members,
  currentUserId,
  partners,
  defaultCountry,
}: {
  members: { id: string; name: string }[];
  currentUserId: string;
  /** Distributors only: approved partners in the active country the lead can be routed to. */
  partners: { id: string; name: string }[] | null;
  defaultCountry: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setError(null);
    start(async () => {
      const res = await registerLeadAction(fd);
      if (!res.success) {
        setError(res.error || 'The lead could not be registered.');
        toast.error('Lead not registered', res.error);
        return;
      }
      toast.success('Lead registered');
      router.push(res.leadId ? `/partner-portal/leads/registered/${res.leadId}` : '/partner-portal/leads?view=registered');
    });
  };

  return (
    <form onSubmit={onSubmit} className="space-y-6" noValidate={false}>
      {error && (
        <div role="alert" className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-sm">
          {error}
        </div>
      )}
      <Card>
        <CardHeader>
          <CardTitle>Company &amp; contact</CardTitle>
          <CardDescription>The prospect you sourced.</CardDescription>
        </CardHeader>
        <CardContent className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Input label="Company" name="company" required maxLength={200} />
          <Input label="Company domain" name="customerDomain" placeholder="example.com" maxLength={200} />
          <Input label="Contact first name" name="contactFirstName" required maxLength={100} />
          <Input label="Contact last name" name="contactLastName" required maxLength={100} />
          <Input label="Work email" name="contactEmail" type="email" required />
          <Input label="Phone" name="contactPhone" type="tel" maxLength={50} />
          <Input label="Customer country" name="customerCountry" required defaultValue={defaultCountry} maxLength={100} />
          <Input label="Region / city" name="region" maxLength={100} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Opportunity</CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Input label="Industry" name="industry" maxLength={100} />
          <Input label="Product interest" name="productInterest" placeholder="OmniPriv AI-PAM" maxLength={200} />
          <Input label="Estimated seats / nodes" name="estimatedSeatCount" type="number" min={1} />
          <Select label="Lead owner" name="assignedToUserId" defaultValue={currentUserId}>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </Select>
          <div className="sm:col-span-2 flex flex-col gap-1.5">
            <label htmlFor="customerComment" className={fieldLabelClass}>
              Notes
            </label>
            <textarea
              id="customerComment"
              name="customerComment"
              rows={4}
              maxLength={4000}
              className={`${fieldBaseClass} ${fieldStateClass.normal} px-3.5 py-2.5 resize-none`}
            />
          </div>
        </CardContent>
      </Card>

      {partners && (
        <Card>
          <CardHeader>
            <CardTitle>Route to a partner (optional)</CardTitle>
            <CardDescription>The partner gets the lead with the standard 7-day acceptance SLA.</CardDescription>
          </CardHeader>
          <CardContent>
            <Select
              label="Partner"
              name="assignToPartnerId"
              defaultValue=""
              helperText={partners.length === 0 ? 'No approved partners in this country yet.' : undefined}
            >
              <option value="">Keep the lead with my organization</option>
              {partners.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </CardContent>
        </Card>
      )}

      <div className="flex justify-end">
        <Button type="submit" size="lg" isLoading={pending}>
          {!pending && <UserPlus className="h-4 w-4" />}
          <span>Register lead</span>
        </Button>
      </div>
    </form>
  );
}
