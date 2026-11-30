import React from 'react';
import { getSession } from '@/lib/auth/session';
import { homePathForRole } from '@/lib/auth/roles';
import { redirect } from 'next/navigation';
import { PartnerSignupWizard } from '@/app/sign-up/partner-signup-wizard';
import { loadRegistrationOptions } from '@/lib/hierarchy/registration';

export const dynamic = 'force-dynamic';

export default async function PartnersRegisterPage() {
  const session = await getSession();

  if (session) {
    redirect(homePathForRole(session.role));
  }

  return <PartnerSignupWizard options={await loadRegistrationOptions()} />;
}
