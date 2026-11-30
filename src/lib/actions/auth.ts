'use server';

import { z } from 'zod';
import { prisma } from '@/lib/db';
import { hashPassword, verifyPassword } from '@/lib/auth/password';
import { createSession, destroySession } from '@/lib/auth/session';
import { safePostSignInPath } from '@/lib/auth/support-sso';
import { pickSignInMembership } from '@/lib/auth/partner-access';
import { normalizeRole } from '@/lib/auth/roles';
import { logAuditEvent } from '@/lib/audit';
import { approvedDistributorsInCountry } from '@/lib/hierarchy/registration';
import { initialAssignmentState } from '@/lib/hierarchy/approval-rules';
import { notifyCountryManagers, notifyOrganization } from '@/lib/notifications';
import { MembershipRole, OrganizationType, PartnerTier, OrgStatus, UserRole } from '@prisma/client';
import { redirect } from 'next/navigation';
import { isThrottled, recordAttempt, THROTTLED_MESSAGE } from '@/lib/auth/throttle';
import { passwordProblem, passwordVersion } from '@/lib/auth/password-token';

/** A distributor may request at most this many countries when registering. */
const MAX_REGISTRATION_COUNTRIES = 25;

/**
 * An Argon2id hash of a throwaway value, verified against when an email has
 * no account, so failed sign-ins take the same time either way (no account
 * enumeration by timing).
 */
let dummyHashPromise: Promise<string> | null = null;
function timingDummyHash(): Promise<string> {
  dummyHashPromise ??= hashPassword('omnipriv-timing-equalizer-not-a-password');
  return dummyHashPromise;
}

// Every field is length-capped so oversized input is rejected before it reaches the database.
const SignUpSchema = z.object({
  registrationType: z.enum(['partner', 'distributor']).default('partner'),
  companyLegalName: z.string().trim().min(2, 'Company legal name is required').max(200, 'Company name is too long'),
  companyDisplayName: z.string().trim().max(200).optional(),
  website: z.string().trim().min(3, 'Valid company website domain is required').max(253, 'Website is too long'),
  countryId: z.string().min(1, 'Select your operating country').max(64),
  region: z.string().trim().max(120).optional(),
  distributorId: z.string().max(64).optional(),
  additionalCountryIds: z.string().max(2000).optional(),
  partnerType: z.string().trim().min(2, 'Partner type is required').max(60),
  primaryFocus: z.string().trim().max(200).optional(),
  companyDescription: z.string().trim().max(2000).optional(),
  fullName: z.string().trim().min(2, 'Contact full name is required').max(120, 'Name is too long'),
  email: z.string().trim().email('Valid work email is required').max(320),
  jobTitle: z.string().trim().max(120).optional(),
  phone: z.string().trim().max(40).optional(),
  password: z.string().superRefine((value, ctx) => {
    const problem = passwordProblem(value);
    if (problem) ctx.addIssue({ code: z.ZodIssueCode.custom, message: problem });
  }),
  termsAccepted: z.union([z.boolean(), z.string()]).refine(val => val === true || val === 'on' || val === 'true', {
    message: 'You must accept the OmniPriv Partner Agreement to continue',
  }),
});

export type ActionState = {
  success?: boolean;
  error?: string;
  fieldErrors?: Record<string, string[]>;
};

class RegistrationError extends Error {
  constructor(message: string, readonly field?: string) {
    super(message);
  }
}

/**
 * Atomic partner / distributor registration.
 *
 * - Partner: picks an operating country and an approved distributor in that
 *   country (re-validated here). The registration waits for that
 *   distributor's approval. In a country with no approved distributor the
 *   existing direct-to-OmniPriv registration applies (immediate workspace).
 * - Distributor: picks a primary country and optional additional countries.
 *   One `distributor_countries` request per country; each is approved
 *   independently by that country's manager (additional countries also by a
 *   Global Admin).
 *
 * Organization, owner user, membership, country requests, audit events and
 * notifications are written in one transaction.
 */
export async function signUpPartnerAction(
  prevState: ActionState | undefined,
  formData: FormData
): Promise<ActionState> {
  const rawData = Object.fromEntries(formData.entries());
  const validated = SignUpSchema.safeParse(rawData);

  if (!validated.success) {
    return {
      error: 'Please review and complete all required registration fields.',
      fieldErrors: validated.error.flatten().fieldErrors,
    };
  }

  const {
    registrationType,
    companyLegalName,
    companyDisplayName,
    website,
    countryId,
    region,
    distributorId,
    additionalCountryIds,
    partnerType,
    primaryFocus,
    companyDescription,
    fullName,
    email,
    jobTitle,
    phone,
    password,
  } = validated.data;

  const cleanEmail = email.trim().toLowerCase();
  const isDistributor = registrationType === 'distributor';

  // Registrations per network address are capped (also limits probing which
  // emails already have an account through the message below).
  if (await isThrottled('signup')) {
    return { error: THROTTLED_MESSAGE };
  }
  await recordAttempt('signup');

  // Check if user already exists
  const existingUser = await prisma.user.findUnique({
    where: { email: cleanEmail },
  });

  if (existingUser) {
    return {
      error: 'An account with this email address already exists. Please sign in instead.',
    };
  }

  const extraCountryIds = isDistributor
    ? [
        ...new Set(
          (additionalCountryIds || '')
            .split(',')
            .map((id) => id.trim())
            .filter((id) => id && id !== countryId)
        ),
      ]
    : [];
  if (extraCountryIds.length + 1 > MAX_REGISTRATION_COUNTRIES) {
    return { error: `You can request at most ${MAX_REGISTRATION_COUNTRIES} countries when registering.` };
  }

  const passwordHash = await hashPassword(password);

  let result: { org: { id: string; display_name: string; tier: PartnerTier }; user: { id: string; email: string; full_name: string }; role: MembershipRole };
  try {
    result = await prisma.$transaction(async (tx) => {
      // Countries are validated against the database, never trusted from the form.
      const countries = await tx.country.findMany({
        where: { id: { in: [countryId, ...extraCountryIds] }, is_active: true },
        select: { id: true, name: true },
      });
      const primaryCountry = countries.find((c) => c.id === countryId);
      if (!primaryCountry) throw new RegistrationError('Select a valid operating country.', 'countryId');
      if (countries.length !== extraCountryIds.length + 1) {
        throw new RegistrationError('One of the selected countries is not available for registration.', 'additionalCountryIds');
      }

      // Partners: the distributor must be approved in that country right now.
      let distributor: { id: string; name: string } | null = null;
      if (!isDistributor) {
        const available = await approvedDistributorsInCountry(tx, primaryCountry.id);
        if (available.length > 0) {
          distributor = available.find((d) => d.id === distributorId) ?? null;
          if (!distributor) {
            throw new RegistrationError(`Select an authorized distributor in ${primaryCountry.name}.`, 'distributorId');
          }
        } else if (distributorId) {
          throw new RegistrationError(`There is no authorized distributor in ${primaryCountry.name} yet.`, 'distributorId');
        }
      }

      const now = new Date();
      const org = await tx.partnerOrganization.create({
        data: {
          legal_name: companyLegalName.trim(),
          display_name: (companyDisplayName || companyLegalName).trim(),
          website: website.trim().toLowerCase(),
          country: primaryCountry.name,
          region: (region || primaryCountry.name).trim(),
          partner_type: isDistributor ? 'Distributor' : partnerType.trim(),
          primary_focus: primaryFocus?.trim() || null,
          company_summary: companyDescription?.trim() || null,
          tier: PartnerTier.Registered,
          status: OrgStatus.active,
          organization_type: isDistributor ? OrganizationType.distributor : OrganizationType.partner,
          country_id: primaryCountry.id,
          distributor_organization_id: distributor?.id ?? null,
          affiliation_status: distributor ? 'pending' : null,
          affiliation_requested_at: distributor ? now : null,
        },
      });

      const user = await tx.user.create({
        data: {
          email: cleanEmail,
          password_hash: passwordHash,
          full_name: fullName.trim(),
          job_title: jobTitle?.trim() || null,
          phone: phone?.trim() || null,
          role: UserRole.partner_user,
          is_active: true,
          email_verified_at: now,
        },
      });

      const membership = await tx.partnerMembership.create({
        data: {
          user_id: user.id,
          partner_organization_id: org.id,
          role: MembershipRole.partner_owner,
        },
      });

      await tx.auditEvent.create({
        data: {
          actor_user_id: user.id,
          partner_organization_id: org.id,
          country_id: primaryCountry.id,
          entity_type: 'partner_organization',
          entity_id: org.id,
          event_type: 'partner.organization.created',
          metadata: {
            organization_id: org.id,
            legal_name: org.legal_name,
            organization_type: org.organization_type,
            country: primaryCountry.name,
            distributor_organization_id: distributor?.id ?? null,
            owner_user_id: user.id,
            owner_email: user.email,
            tier: org.tier,
          },
        },
      });

      if (isDistributor) {
        const requested = [
          { country: primaryCountry, isPrimary: true },
          ...countries.filter((c) => c.id !== primaryCountry.id).map((country) => ({ country, isPrimary: false })),
        ];
        for (const { country, isPrimary } of requested) {
          const assignment = await tx.distributorCountry.create({
            data: {
              distributor_organization_id: org.id,
              country_id: country.id,
              is_primary: isPrimary,
              requested_by_user_id: user.id,
              ...initialAssignmentState(isPrimary),
            },
          });
          await tx.auditEvent.create({
            data: {
              actor_user_id: user.id,
              partner_organization_id: org.id,
              country_id: country.id,
              entity_type: 'distributor_country',
              entity_id: assignment.id,
              event_type: 'distributor_country.requested',
              after_data: { status: assignment.status, is_primary: isPrimary },
              metadata: { distributor: org.display_name, country: country.name, source: 'registration' },
            },
          });
          await notifyCountryManagers(tx, country.id, {
            title: 'New distributor registration',
            message: `${org.display_name} registered as a distributor and requests authorization for ${country.name}${
              isPrimary ? '' : ' (additional country: Global Admin approval also required)'
            }.`,
            link: `/channel-admin/approvals?id=${assignment.id}`,
            type: 'warning',
          });
        }
      } else if (distributor) {
        await tx.auditEvent.create({
          data: {
            actor_user_id: user.id,
            partner_organization_id: org.id,
            country_id: primaryCountry.id,
            entity_type: 'partner_organization',
            entity_id: org.id,
            event_type: 'partner.affiliation_requested',
            after_data: { affiliation_status: 'pending', distributor_organization_id: distributor.id },
            metadata: { distributor: distributor.name, country: primaryCountry.name },
          },
        });
        await notifyOrganization(tx, distributor.id, {
          title: 'New partner registration',
          message: `${org.display_name} registered as a partner in ${primaryCountry.name} and is waiting for your approval.`,
          link: '/partner-portal/approvals',
          type: 'warning',
        });
      }

      return { org, user, role: membership.role };
    });
  } catch (err: unknown) {
    if (err instanceof RegistrationError) {
      return {
        error: err.message,
        fieldErrors: err.field ? { [err.field]: [err.message] } : undefined,
      };
    }
    console.error('[SIGN_UP_ERROR]', err);
    return {
      error: 'Failed to create partner account. Please check your details and try again.',
    };
  }

  // Establish secure session cookie. Partners waiting for their distributor
  // land on the account-status page until they are approved.
  await createSession({
    userId: result.user.id,
    email: result.user.email,
    fullName: result.user.full_name,
    role: 'partner_user',
    partnerOrgId: result.org.id,
    partnerOrgName: result.org.display_name,
    partnerTier: result.org.tier,
    membershipRole: result.role,
    pwv: passwordVersion(passwordHash),
  });

  redirect('/partner-portal');
}

const SignInSchema = z.object({
  email: z.string().email('Please enter a valid email address'),
  password: z.string().min(1, 'Password is required'),
});

async function signInStaff(user: { id: string; email: string; full_name: string; role: UserRole; password_hash: string }) {
  const role = normalizeRole(user.role);
  if (role !== 'global_admin' && role !== 'country_manager') return;
  await createSession({
    userId: user.id,
    email: user.email,
    fullName: user.full_name,
    role,
    pwv: passwordVersion(user.password_hash),
  });
  await logAuditEvent({
    actorUserId: user.id,
    entityType: 'user',
    entityId: user.id,
    // Kept for Global Admins so earlier history and the invite checks still match.
    eventType: role === 'global_admin' ? 'channel_admin.authenticated' : 'country_manager.authenticated',
  });
}

/**
 * Authenticates a partner / distributor user, or sends OmniPriv staff (Global
 * Admins and Country Managers) to the console.
 */
export async function signInAction(
  prevState: ActionState | undefined,
  formData: FormData
): Promise<ActionState> {
  const rawData = Object.fromEntries(formData.entries());
  const validated = SignInSchema.safeParse(rawData);

  if (!validated.success) {
    return {
      error: 'Please enter valid credentials.',
      fieldErrors: validated.error.flatten().fieldErrors,
    };
  }

  const { email, password } = validated.data;
  const cleanEmail = email.trim().toLowerCase();
  const nextPath = safePostSignInPath(formData.get('next'));

  if (await isThrottled('login', cleanEmail)) {
    return { error: THROTTLED_MESSAGE };
  }

  const user = await prisma.user.findUnique({
    where: { email: cleanEmail },
    include: {
      memberships: {
        include: {
          organization: true,
        },
      },
    },
  });

  // Same work (and same answer) whether or not the account exists.
  const isValidPassword = await verifyPassword(password, user?.password_hash ?? (await timingDummyHash()));
  if (!user || !user.is_active || !isValidPassword) {
    await recordAttempt('login', cleanEmail);
    return { error: 'Invalid email or password.' };
  }

  // OmniPriv staff signing in from the main screen
  if (user.role === UserRole.global_admin || user.role === UserRole.country_manager) {
    await signInStaff(user);
    redirect('/channel-admin');
  }

  // Handle Partner User
  const activeMembership = pickSignInMembership(user.memberships);

  if (!activeMembership) {
    return {
      error: 'Your partner organization account is inactive or suspended. Please contact OmniPriv Channel Support.',
    };
  }

  await createSession({
    userId: user.id,
    email: user.email,
    fullName: user.full_name,
    role: 'partner_user',
    partnerOrgId: activeMembership.organization.id,
    partnerOrgName: activeMembership.organization.display_name,
    partnerTier: activeMembership.organization.tier,
    membershipRole: activeMembership.role,
    pwv: passwordVersion(user.password_hash),
  });

  await logAuditEvent({
    actorUserId: user.id,
    partnerOrgId: activeMembership.organization.id,
    entityType: 'user',
    entityId: user.id,
    eventType: 'user.authenticated',
    metadata: { method: 'password' },
  });

  redirect(nextPath ?? '/partner-portal');
}

/**
 * Console login for OmniPriv staff: Global Admins and Country Managers.
 */
export async function signInAdminAction(
  prevState: ActionState | undefined,
  formData: FormData
): Promise<ActionState> {
  const rawData = Object.fromEntries(formData.entries());
  const validated = SignInSchema.safeParse(rawData);

  if (!validated.success) {
    return {
      error: 'Please enter valid credentials.',
      fieldErrors: validated.error.flatten().fieldErrors,
    };
  }

  const { email, password } = validated.data;
  const cleanEmail = email.trim().toLowerCase();

  if (await isThrottled('login', cleanEmail)) {
    return { error: THROTTLED_MESSAGE };
  }

  const user = await prisma.user.findUnique({
    where: { email: cleanEmail },
  });

  // Check the password before revealing anything about the account (role,
  // existence), and do the same work when the account does not exist.
  const isValidPassword = await verifyPassword(password, user?.password_hash ?? (await timingDummyHash()));
  if (!user || !user.is_active || !isValidPassword) {
    await recordAttempt('login', cleanEmail);
    return { error: 'Invalid administrator credentials.' };
  }

  if (user.role !== UserRole.global_admin && user.role !== UserRole.country_manager) {
    return {
      error: 'This account is not authorized for the OmniPriv administration console. Partners sign in at the Partner Portal.',
    };
  }

  await signInStaff(user);
  redirect('/channel-admin');
}

/**
 * Sign out and destroy session.
 */
export async function signOutAction(): Promise<void> {
  await destroySession();
  redirect('/sign-in');
}
