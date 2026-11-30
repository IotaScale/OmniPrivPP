'use server';

import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { Prisma, UserRole } from '@prisma/client';
import { revalidatePath } from 'next/cache';
import { prisma } from '@/lib/db';
import { requireAdminSession, requireStaffSession } from '@/lib/auth/session';
import { hashPassword } from '@/lib/auth/password';
import { createPasswordToken } from '@/lib/auth/password-token';
import { buildPasswordLink } from '@/lib/auth/password-flows';
import { getAppBaseUrl, renderBrandedEmail, sendEmail } from '@/lib/email/mailer';
import {
  ASSIGNMENT_STATUS_LABELS,
  decideAffiliationAction,
  decideAssignmentAction,
  type AssignmentAction,
  type StaffActor,
} from '@/lib/hierarchy/approval-rules';
import { approvedDistributorsInCountry } from '@/lib/hierarchy/registration';
import {
  emailOrganizationOwners,
  notifyCountryManagers,
  notifyGlobalAdmins,
  notifyOrganization,
} from '@/lib/notifications';

export type HierarchyActionResult = { success?: boolean; error?: string; message?: string; inviteUrl?: string };

class ActionError extends Error {}

function revalidateConsole(...paths: string[]) {
  for (const p of ['/channel-admin', '/channel-admin/approvals', '/channel-admin/distributors', ...paths]) {
    revalidatePath(p);
  }
}

function failure(err: unknown, fallback: string): HierarchyActionResult {
  if (err instanceof ActionError) return { error: err.message };
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
    return { error: 'That record already exists.' };
  }
  console.error('[HIERARCHY_ADMIN_ERROR]', err);
  return { error: fallback };
}

// ---------------------------------------------------------------------------
// Countries (Global Admin)
// ---------------------------------------------------------------------------

export async function setCountryActiveAction(formData: FormData): Promise<HierarchyActionResult> {
  const session = await requireAdminSession();
  const countryId = String(formData.get('countryId') || '');
  const active = formData.get('active') === 'true';
  if (!countryId) return { error: 'Country is required.' };

  try {
    await prisma.$transaction(async (tx) => {
      const country = await tx.country.findUnique({ where: { id: countryId } });
      if (!country) throw new ActionError('Country not found.');
      if (country.is_active === active) return;
      await tx.country.update({ where: { id: countryId }, data: { is_active: active } });
      await tx.auditEvent.create({
        data: {
          actor_user_id: session.userId,
          country_id: countryId,
          entity_type: 'country',
          entity_id: countryId,
          event_type: active ? 'country.activated' : 'country.deactivated',
          before_data: { is_active: country.is_active },
          after_data: { is_active: active },
          metadata: { country: country.name, iso_code: country.iso_code },
        },
      });
    });
    revalidateConsole('/channel-admin/countries', `/channel-admin/countries/${countryId}`);
    return { success: true };
  } catch (err) {
    return failure(err, 'Failed to update the country.');
  }
}

// ---------------------------------------------------------------------------
// Country managers (Global Admin)
// ---------------------------------------------------------------------------

/** Upper bound on list inputs, checked before validation (oversized-input DoS guard). */
const MAX_COUNTRY_SELECTION = 300;

const CountryManagerSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name is required').max(120),
  email: z.string().trim().email('A valid work email is required'),
  jobTitle: z.string().trim().max(120).optional(),
  countryIds: z.array(z.string().min(1).max(64)).min(1, 'Assign at least one country').max(MAX_COUNTRY_SELECTION, 'Too many countries selected'),
});

async function validCountryIds(tx: Prisma.TransactionClient, ids: string[]): Promise<{ id: string; name: string }[]> {
  const unique = [...new Set(ids)];
  const countries = await tx.country.findMany({ where: { id: { in: unique } }, select: { id: true, name: true } });
  if (countries.length !== unique.length) throw new ActionError('One of the selected countries does not exist.');
  return countries;
}

async function sendCountryManagerInvite(user: { id: string; email: string; full_name: string; password_hash: string }, countries: string[], inviterName: string) {
  const token = await createPasswordToken({ userId: user.id, purpose: 'invite', passwordHash: user.password_hash });
  const inviteUrl = buildPasswordLink(token, 'invite');
  const { html, text } = renderBrandedEmail({
    preheader: 'Set your password to open the OmniPriv administration console.',
    heading: 'You have been made an OmniPriv Country Manager',
    paragraphs: [
      `Hi ${user.full_name},`,
      `${inviterName} created a Country Manager account for you on the OmniPriv Partner Portal.`,
      'You will review distributor registrations and monitor distributors, partners, leads and deal registrations in your countries.',
      'Set your password to activate the account. After that, sign in at the console login page.',
    ],
    details: [
      { label: 'Role', value: 'Country Manager' },
      { label: 'Countries', value: countries.join(', ') },
      { label: 'Invitation expires', value: 'In 7 days (single use)' },
    ],
    cta: { label: 'Set your password', url: inviteUrl },
    footnote: `Console: ${new URL('/channel-admin/login', getAppBaseUrl()).toString()}`,
  });
  const res = await sendEmail({ to: user.email, subject: 'Your OmniPriv Country Manager account', text, html });
  return { inviteUrl, sent: res.sent };
}

export async function createCountryManagerAction(formData: FormData): Promise<HierarchyActionResult> {
  const session = await requireAdminSession();
  if (formData.getAll('countryIds').length > MAX_COUNTRY_SELECTION) return { error: 'Too many countries selected.' };
  const parsed = CountryManagerSchema.safeParse({
    fullName: formData.get('fullName'),
    email: formData.get('email'),
    jobTitle: formData.get('jobTitle') || undefined,
    countryIds: formData.getAll('countryIds').map(String),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message || 'Invalid country manager details.' };
  const { fullName, jobTitle, countryIds } = parsed.data;
  const email = parsed.data.email.toLowerCase();

  try {
    const passwordHash = await hashPassword(randomBytes(32).toString('base64url'));
    const created = await prisma.$transaction(async (tx) => {
      const existing = await tx.user.findUnique({ where: { email }, select: { id: true } });
      if (existing) throw new ActionError('An account with this email already exists. Country managers need their own staff account.');
      const countries = await validCountryIds(tx, countryIds);

      const user = await tx.user.create({
        data: {
          email,
          full_name: fullName,
          job_title: jobTitle || null,
          password_hash: passwordHash,
          role: UserRole.country_manager,
          is_active: true,
          email_verified_at: new Date(),
        },
      });
      await tx.countryManagerAssignment.createMany({
        data: countries.map((c) => ({ user_id: user.id, country_id: c.id, assigned_by_user_id: session.userId })),
      });
      await tx.auditEvent.create({
        data: {
          actor_user_id: session.userId,
          entity_type: 'user',
          entity_id: user.id,
          event_type: 'country_manager.created',
          after_data: { email, full_name: fullName, role: 'country_manager', countries: countries.map((c) => c.name) },
        },
      });
      for (const c of countries) {
        await tx.auditEvent.create({
          data: {
            actor_user_id: session.userId,
            country_id: c.id,
            entity_type: 'country_manager_assignment',
            entity_id: user.id,
            event_type: 'country_manager.country_assigned',
            metadata: { country: c.name, user_email: email },
          },
        });
      }
      return { user, countries };
    });

    const invite = await sendCountryManagerInvite(created.user, created.countries.map((c) => c.name), session.fullName);
    revalidateConsole('/channel-admin/country-managers');
    return invite.sent
      ? { success: true, message: `Invitation sent to ${email}.` }
      : {
          success: true,
          message: 'Account created, but the invitation email could not be sent. Share this single-use link with the country manager:',
          inviteUrl: invite.inviteUrl,
        };
  } catch (err) {
    return failure(err, 'Failed to create the country manager.');
  }
}

export async function updateCountryManagerAction(formData: FormData): Promise<HierarchyActionResult> {
  const session = await requireAdminSession();
  const userId = String(formData.get('userId') || '');
  if (formData.getAll('countryIds').length > MAX_COUNTRY_SELECTION) return { error: 'Too many countries selected.' };
  const parsed = CountryManagerSchema.omit({ email: true }).safeParse({
    fullName: formData.get('fullName'),
    jobTitle: formData.get('jobTitle') || undefined,
    countryIds: formData.getAll('countryIds').map(String),
  });
  if (!userId) return { error: 'Country manager is required.' };
  if (!parsed.success) return { error: parsed.error.issues[0]?.message || 'Invalid country manager details.' };

  try {
    await prisma.$transaction(async (tx) => {
      const user = await tx.user.findUnique({
        where: { id: userId },
        include: { country_manager_assignments: { include: { country: { select: { name: true } } } } },
      });
      if (!user || user.role !== UserRole.country_manager) throw new ActionError('Country manager not found.');
      const countries = await validCountryIds(tx, parsed.data.countryIds);

      const before = user.country_manager_assignments.map((a) => a.country_id);
      const after = countries.map((c) => c.id);
      const added = countries.filter((c) => !before.includes(c.id));
      const removed = user.country_manager_assignments.filter((a) => !after.includes(a.country_id));

      await tx.user.update({
        where: { id: userId },
        data: { full_name: parsed.data.fullName, job_title: parsed.data.jobTitle || null },
      });
      if (removed.length) {
        await tx.countryManagerAssignment.deleteMany({ where: { user_id: userId, country_id: { in: removed.map((r) => r.country_id) } } });
      }
      if (added.length) {
        await tx.countryManagerAssignment.createMany({
          data: added.map((c) => ({ user_id: userId, country_id: c.id, assigned_by_user_id: session.userId })),
        });
      }

      await tx.auditEvent.create({
        data: {
          actor_user_id: session.userId,
          entity_type: 'user',
          entity_id: userId,
          event_type: 'country_manager.updated',
          before_data: {
            full_name: user.full_name,
            job_title: user.job_title,
            countries: user.country_manager_assignments.map((a) => a.country.name),
          },
          after_data: {
            full_name: parsed.data.fullName,
            job_title: parsed.data.jobTitle || null,
            countries: countries.map((c) => c.name),
          },
        },
      });
      for (const c of added) {
        await tx.auditEvent.create({
          data: {
            actor_user_id: session.userId,
            country_id: c.id,
            entity_type: 'country_manager_assignment',
            entity_id: userId,
            event_type: 'country_manager.country_assigned',
            metadata: { country: c.name, user_email: user.email },
          },
        });
      }
      for (const r of removed) {
        await tx.auditEvent.create({
          data: {
            actor_user_id: session.userId,
            country_id: r.country_id,
            entity_type: 'country_manager_assignment',
            entity_id: userId,
            event_type: 'country_manager.country_removed',
            metadata: { country: r.country.name, user_email: user.email },
          },
        });
      }
    });
    revalidateConsole('/channel-admin/country-managers');
    return { success: true };
  } catch (err) {
    return failure(err, 'Failed to update the country manager.');
  }
}

export async function setCountryManagerActiveAction(formData: FormData): Promise<HierarchyActionResult> {
  const session = await requireAdminSession();
  const userId = String(formData.get('userId') || '');
  const active = formData.get('active') === 'true';
  if (!userId) return { error: 'Country manager is required.' };

  try {
    await prisma.$transaction(async (tx) => {
      const user = await tx.user.findUnique({ where: { id: userId } });
      if (!user || user.role !== UserRole.country_manager) throw new ActionError('Country manager not found.');
      if (user.is_active === active) return;
      await tx.user.update({ where: { id: userId }, data: { is_active: active } });
      await tx.auditEvent.create({
        data: {
          actor_user_id: session.userId,
          entity_type: 'user',
          entity_id: userId,
          event_type: active ? 'country_manager.activated' : 'country_manager.deactivated',
          before_data: { is_active: user.is_active },
          after_data: { is_active: active },
          metadata: { email: user.email },
        },
      });
    });
    revalidateConsole('/channel-admin/country-managers');
    return { success: true };
  } catch (err) {
    return failure(err, 'Failed to update the country manager.');
  }
}

export async function resendCountryManagerInviteAction(formData: FormData): Promise<HierarchyActionResult> {
  const session = await requireAdminSession();
  const userId = String(formData.get('userId') || '');
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { country_manager_assignments: { include: { country: { select: { name: true } } } } },
  });
  if (!user || user.role !== UserRole.country_manager || !user.is_active) {
    return { error: 'Only active country managers can be re-invited.' };
  }
  const invite = await sendCountryManagerInvite(user, user.country_manager_assignments.map((a) => a.country.name), session.fullName);
  await prisma.auditEvent.create({
    data: {
      actor_user_id: session.userId,
      entity_type: 'user',
      entity_id: user.id,
      event_type: 'country_manager.invite_resent',
      metadata: { email: user.email, delivered: invite.sent },
    },
  });
  return invite.sent
    ? { success: true, message: `Invitation re-sent to ${user.email}.` }
    : { success: true, message: 'The email could not be sent. Share this single-use link:', inviteUrl: invite.inviteUrl };
}

// ---------------------------------------------------------------------------
// Distributor-country approvals (Global Admin + Country Manager)
// ---------------------------------------------------------------------------

const ASSIGNMENT_ACTIONS: AssignmentAction[] = ['review', 'approve', 'reject', 'suspend', 'reinstate', 'revoke'];

const ASSIGNMENT_NOTICE: Partial<Record<string, { title: string; type: 'info' | 'success' | 'warning' | 'danger' }>> = {
  under_review: { title: 'Country request under review', type: 'info' },
  awaiting_global_admin_approval: { title: 'Country approved by the country manager', type: 'info' },
  approved: { title: 'Country authorization approved', type: 'success' },
  rejected: { title: 'Country authorization rejected', type: 'danger' },
  suspended: { title: 'Country authorization suspended', type: 'danger' },
  revoked: { title: 'Country authorization revoked', type: 'danger' },
};

export async function decideDistributorCountryAction(formData: FormData): Promise<HierarchyActionResult> {
  const staff = await requireStaffSession();
  const assignmentId = String(formData.get('assignmentId') || '');
  const action = String(formData.get('decision') || '') as AssignmentAction;
  const reason = String(formData.get('reason') || '').slice(0, 1000);
  if (!assignmentId || !ASSIGNMENT_ACTIONS.includes(action)) return { error: 'Invalid decision.' };

  const actor: StaffActor = staff.isGlobalAdmin
    ? { role: 'global_admin', userId: staff.session.userId }
    : { role: 'country_manager', userId: staff.session.userId, countryIds: staff.countryIds };

  let outcome: { status: string; distributorId: string; distributorName: string; countryName: string; countryId: string };
  try {
    outcome = await prisma.$transaction(async (tx) => {
      const assignment = await tx.distributorCountry.findUnique({
        where: { id: assignmentId },
        include: {
          country: { select: { id: true, name: true } },
          distributor: { select: { id: true, display_name: true, organization_type: true } },
        },
      });
      // A country manager gets the same answer for "missing" and "not yours" (no existence oracle).
      if (!assignment || (!staff.isGlobalAdmin && !staff.countryIds.includes(assignment.country_id))) {
        throw new ActionError('Approval request not found.');
      }

      const decision = decideAssignmentAction(actor, assignment, action, reason);
      if (!decision.ok) throw new ActionError(decision.error);

      // Optimistic concurrency: only apply if nobody decided in the meantime.
      const updated = await tx.distributorCountry.updateMany({
        where: { id: assignment.id, status: assignment.status },
        data: decision.change,
      });
      if (updated.count !== 1) throw new ActionError('This request was updated by someone else. Refresh and try again.');

      await tx.auditEvent.create({
        data: {
          actor_user_id: staff.session.userId,
          partner_organization_id: assignment.distributor_organization_id,
          country_id: assignment.country_id,
          entity_type: 'distributor_country',
          entity_id: assignment.id,
          event_type: decision.event,
          before_data: {
            status: assignment.status,
            country_manager_status: assignment.country_manager_status,
            global_admin_status: assignment.global_admin_status,
          },
          after_data: {
            status: decision.change.status,
            country_manager_status: decision.change.country_manager_status ?? assignment.country_manager_status,
            global_admin_status: decision.change.global_admin_status ?? assignment.global_admin_status,
          },
          metadata: {
            distributor: assignment.distributor.display_name,
            country: assignment.country.name,
            actor_role: actor.role,
            reason: reason || null,
            override: decision.override,
          },
        },
      });
      if (decision.override) {
        await tx.auditEvent.create({
          data: {
            actor_user_id: staff.session.userId,
            partner_organization_id: assignment.distributor_organization_id,
            country_id: assignment.country_id,
            entity_type: 'distributor_country',
            entity_id: assignment.id,
            event_type: 'global_admin.override',
            metadata: {
              decision: action,
              previous_status: assignment.status,
              new_status: decision.change.status,
              reason: reason || null,
            },
          },
        });
      }

      const notice = ASSIGNMENT_NOTICE[decision.change.status];
      if (notice) {
        const label = ASSIGNMENT_STATUS_LABELS[decision.change.status];
        await notifyOrganization(tx, assignment.distributor_organization_id, {
          title: notice.title,
          message: `${assignment.country.name}: ${label}${reason ? ` (${reason})` : ''}.${
            decision.change.status === 'awaiting_global_admin_approval'
              ? ' A Global Admin will make the final decision for this additional country.'
              : ''
          }`,
          link: '/partner-portal/countries',
          type: notice.type,
        });
      }
      if (decision.change.status === 'awaiting_global_admin_approval') {
        await notifyGlobalAdmins(tx, {
          title: 'Pending Global Admin approval',
          message: `${assignment.distributor.display_name} was approved for ${assignment.country.name} by the country manager and needs Global Admin approval (multi-country distributor).`,
          link: `/channel-admin/approvals?id=${assignment.id}`,
          type: 'warning',
        });
      }
      // Keep the country's managers informed of Global Admin decisions in their country.
      if (staff.isGlobalAdmin && ['approved', 'rejected', 'suspended', 'revoked'].includes(decision.change.status)) {
        await notifyCountryManagers(tx, assignment.country_id, {
          title: `Distributor ${ASSIGNMENT_STATUS_LABELS[decision.change.status].toLowerCase()} by a Global Admin`,
          message: `${assignment.distributor.display_name} in ${assignment.country.name}: ${ASSIGNMENT_STATUS_LABELS[decision.change.status]}.`,
          link: `/channel-admin/distributors/${assignment.distributor_organization_id}`,
          type: 'info',
        });
      }

      return {
        status: decision.change.status,
        distributorId: assignment.distributor.id,
        distributorName: assignment.distributor.display_name,
        countryName: assignment.country.name,
        countryId: assignment.country_id,
      };
    });
  } catch (err) {
    return failure(err, 'Failed to record the decision.');
  }

  if (['approved', 'rejected', 'suspended', 'revoked'].includes(outcome.status)) {
    const label = ASSIGNMENT_STATUS_LABELS[outcome.status as keyof typeof ASSIGNMENT_STATUS_LABELS];
    await emailOrganizationOwners(outcome.distributorId, {
      subject: `OmniPriv distributor authorization for ${outcome.countryName}: ${label}`,
      heading: `${outcome.countryName}: ${label}`,
      paragraphs: [
        `The authorization of ${outcome.distributorName} to operate in ${outcome.countryName} is now: ${label}.`,
        ...(reason ? [`Reason: ${reason}`] : []),
      ],
      ctaLabel: 'View your countries',
      ctaPath: '/partner-portal/countries',
    });
  }

  revalidateConsole(`/channel-admin/distributors/${outcome.distributorId}`);
  revalidatePath('/partner-portal', 'layout');
  return { success: true };
}

/**
 * Global Admin adds a country to a distributor directly. The Global Admin's
 * decision is final, so the assignment is approved immediately (both steps
 * recorded as decided by the Global Admin).
 */
export async function addDistributorCountryAction(formData: FormData): Promise<HierarchyActionResult> {
  const session = await requireAdminSession();
  const distributorId = String(formData.get('distributorId') || '');
  const countryId = String(formData.get('countryId') || '');
  if (!distributorId || !countryId) return { error: 'Distributor and country are required.' };

  try {
    await prisma.$transaction(async (tx) => {
      const [distributor, country] = await Promise.all([
        tx.partnerOrganization.findUnique({ where: { id: distributorId }, select: { id: true, display_name: true, organization_type: true } }),
        tx.country.findUnique({ where: { id: countryId }, select: { id: true, name: true, is_active: true } }),
      ]);
      if (!distributor || distributor.organization_type !== 'distributor') throw new ActionError('Distributor not found.');
      if (!country || !country.is_active) throw new ActionError('Select an active country.');

      const existing = await tx.distributorCountry.findUnique({
        where: { distributor_organization_id_country_id: { distributor_organization_id: distributorId, country_id: countryId } },
      });
      if (existing && !['rejected', 'revoked'].includes(existing.status)) {
        throw new ActionError(`${distributor.display_name} already has a ${ASSIGNMENT_STATUS_LABELS[existing.status].toLowerCase()} assignment for ${country.name}.`);
      }
      const hasPrimary = await tx.distributorCountry.count({ where: { distributor_organization_id: distributorId, is_primary: true } });
      const now = new Date();
      const data = {
        status: 'approved' as const,
        requires_global_admin_approval: true,
        country_manager_status: 'approved' as const,
        country_manager_decided_by_user_id: session.userId,
        country_manager_decided_at: now,
        global_admin_status: 'approved' as const,
        global_admin_decided_by_user_id: session.userId,
        global_admin_decided_at: now,
        approved_by_user_id: session.userId,
        approved_at: now,
        rejection_reason: null,
        status_reason: null,
        requested_by_user_id: session.userId,
      };
      const assignment = existing
        ? await tx.distributorCountry.update({ where: { id: existing.id }, data })
        : await tx.distributorCountry.create({
            data: { ...data, distributor_organization_id: distributorId, country_id: countryId, is_primary: hasPrimary === 0 },
          });

      await tx.auditEvent.create({
        data: {
          actor_user_id: session.userId,
          partner_organization_id: distributorId,
          country_id: countryId,
          entity_type: 'distributor_country',
          entity_id: assignment.id,
          event_type: 'distributor_country.added_by_global_admin',
          before_data: existing ? { status: existing.status } : Prisma.JsonNull,
          after_data: { status: 'approved' },
          metadata: { distributor: distributor.display_name, country: country.name },
        },
      });
      await notifyOrganization(tx, distributorId, {
        title: 'New country authorized',
        message: `OmniPriv authorized ${distributor.display_name} to operate in ${country.name}.`,
        link: '/partner-portal/countries',
        type: 'success',
      });
      await notifyCountryManagers(tx, countryId, {
        title: 'Distributor added to your country',
        message: `A Global Admin authorized ${distributor.display_name} in ${country.name}.`,
        link: `/channel-admin/distributors/${distributorId}`,
        type: 'info',
      });
    });
    revalidateConsole(`/channel-admin/distributors/${distributorId}`);
    revalidatePath('/partner-portal', 'layout');
    return { success: true };
  } catch (err) {
    return failure(err, 'Failed to add the country.');
  }
}

/**
 * Global Admin removes a country assignment. Blocked while partners are
 * registered under that distributor in that country (revoke instead) and
 * for the primary country.
 */
export async function removeDistributorCountryAction(formData: FormData): Promise<HierarchyActionResult> {
  const session = await requireAdminSession();
  const assignmentId = String(formData.get('assignmentId') || '');
  if (!assignmentId) return { error: 'Assignment is required.' };

  let distributorId = '';
  try {
    await prisma.$transaction(async (tx) => {
      const assignment = await tx.distributorCountry.findUnique({
        where: { id: assignmentId },
        include: { country: { select: { name: true } }, distributor: { select: { display_name: true } } },
      });
      if (!assignment) throw new ActionError('Assignment not found.');
      distributorId = assignment.distributor_organization_id;
      if (assignment.is_primary) {
        throw new ActionError('The primary country cannot be removed. Revoke it instead, or suspend the distributor account.');
      }
      const partners = await tx.partnerOrganization.count({
        where: { distributor_organization_id: assignment.distributor_organization_id, country_id: assignment.country_id },
      });
      if (partners > 0) {
        throw new ActionError(
          `${partners} partner${partners === 1 ? ' is' : 's are'} registered under this distributor in ${assignment.country.name}. Revoke the country instead so their history is kept.`
        );
      }
      await tx.distributorCountry.delete({ where: { id: assignment.id } });
      await tx.auditEvent.create({
        data: {
          actor_user_id: session.userId,
          partner_organization_id: assignment.distributor_organization_id,
          country_id: assignment.country_id,
          entity_type: 'distributor_country',
          entity_id: assignment.id,
          event_type: 'distributor_country.removed',
          before_data: { status: assignment.status, is_primary: assignment.is_primary },
          metadata: { distributor: assignment.distributor.display_name, country: assignment.country.name },
        },
      });
      await notifyOrganization(tx, assignment.distributor_organization_id, {
        title: 'Country assignment removed',
        message: `OmniPriv removed ${assignment.country.name} from your countries.`,
        link: '/partner-portal/countries',
        type: 'danger',
      });
    });
    revalidateConsole(`/channel-admin/distributors/${distributorId}`);
    revalidatePath('/partner-portal', 'layout');
    return { success: true };
  } catch (err) {
    return failure(err, 'Failed to remove the country.');
  }
}

/** Global Admin suspends or reactivates a whole distributor (or partner) account. */
export async function setOrganizationAccountStatusAction(formData: FormData): Promise<HierarchyActionResult> {
  const session = await requireAdminSession();
  const organizationId = String(formData.get('organizationId') || '');
  const status = String(formData.get('status') || '');
  const reason = String(formData.get('reason') || '').trim().slice(0, 1000);
  if (!organizationId || !['active', 'suspended'].includes(status)) return { error: 'Invalid request.' };
  if (status === 'suspended' && !reason) return { error: 'A reason is required to suspend an account.' };

  try {
    await prisma.$transaction(async (tx) => {
      const org = await tx.partnerOrganization.findUnique({ where: { id: organizationId } });
      if (!org) throw new ActionError('Organization not found.');
      if (org.status === status) return;
      await tx.partnerOrganization.update({ where: { id: organizationId }, data: { status: status as 'active' | 'suspended' } });
      await tx.auditEvent.create({
        data: {
          actor_user_id: session.userId,
          partner_organization_id: org.id,
          country_id: org.country_id,
          entity_type: 'partner_organization',
          entity_id: org.id,
          event_type: status === 'suspended' ? 'organization.account_suspended' : 'organization.account_reactivated',
          before_data: { status: org.status },
          after_data: { status },
          metadata: { organization_type: org.organization_type, reason: reason || null },
        },
      });
      await notifyOrganization(tx, org.id, {
        title: status === 'suspended' ? 'Account suspended' : 'Account reactivated',
        message:
          status === 'suspended'
            ? `OmniPriv suspended the ${org.display_name} account. Reason: ${reason}`
            : `OmniPriv reactivated the ${org.display_name} account.`,
        link: '/partner-portal',
        type: status === 'suspended' ? 'danger' : 'success',
      });
    });
    revalidateConsole(`/channel-admin/distributors/${organizationId}`, '/channel-admin/partners', `/channel-admin/partners/${organizationId}`);
    return { success: true };
  } catch (err) {
    return failure(err, 'Failed to update the account status.');
  }
}

// ---------------------------------------------------------------------------
// Partner approvals: Global Admin override of a distributor's decision
// ---------------------------------------------------------------------------

export async function overridePartnerAffiliationAction(formData: FormData): Promise<HierarchyActionResult> {
  const session = await requireAdminSession();
  const partnerId = String(formData.get('partnerId') || '');
  const action = String(formData.get('decision') || '') as 'approve' | 'reject' | 'suspend' | 'reinstate';
  const reason = String(formData.get('reason') || '').trim().slice(0, 1000);

  try {
    await prisma.$transaction(async (tx) => {
      const partner = await tx.partnerOrganization.findUnique({
        where: { id: partnerId },
        include: { distributor: { select: { display_name: true } }, operating_country: { select: { name: true } } },
      });
      if (!partner) throw new ActionError('Partner not found.');
      const decision = decideAffiliationAction({ kind: 'global_admin' }, partner, action, reason);
      if (!decision.ok) throw new ActionError(decision.error);

      const updated = await tx.partnerOrganization.updateMany({
        where: { id: partner.id, affiliation_status: partner.affiliation_status },
        data: {
          affiliation_status: decision.next,
          affiliation_decided_by_user_id: session.userId,
          affiliation_decided_at: new Date(),
          affiliation_rejection_reason: decision.next === 'rejected' || decision.next === 'suspended' ? reason : null,
        },
      });
      if (updated.count !== 1) throw new ActionError('This partner was updated by someone else. Refresh and try again.');

      for (const eventType of [decision.event, 'global_admin.override']) {
        await tx.auditEvent.create({
          data: {
            actor_user_id: session.userId,
            partner_organization_id: partner.id,
            country_id: partner.country_id,
            entity_type: 'partner_organization',
            entity_id: partner.id,
            event_type: eventType,
            before_data: { affiliation_status: partner.affiliation_status },
            after_data: { affiliation_status: decision.next },
            metadata: { distributor: partner.distributor?.display_name ?? null, reason: reason || null, override: true },
          },
        });
      }
      await notifyOrganization(tx, partner.id, {
        title: decision.next === 'approved' ? 'Partner registration approved' : `Partner registration ${decision.next}`,
        message: `OmniPriv set your registration under ${partner.distributor?.display_name ?? 'your distributor'} to ${decision.next}${reason ? ` (${reason})` : ''}.`,
        link: '/partner-portal',
        type: decision.next === 'approved' ? 'success' : 'danger',
      });
      if (partner.distributor_organization_id) {
        await notifyOrganization(tx, partner.distributor_organization_id, {
          title: 'Partner decision changed by OmniPriv',
          message: `A Global Admin set ${partner.display_name} to ${decision.next}.`,
          link: '/partner-portal/network',
          type: 'info',
        });
      }
    });
    revalidateConsole('/channel-admin/partners', `/channel-admin/partners/${partnerId}`);
    revalidatePath('/partner-portal', 'layout');
    return { success: true };
  } catch (err) {
    return failure(err, 'Failed to update the partner.');
  }
}

// ---------------------------------------------------------------------------
// Controlled assignment of legacy records (Global Admin)
// ---------------------------------------------------------------------------

/**
 * Assign an existing partner organization to a country (and optionally to a
 * distributor approved in that country). Optionally applies the same
 * country / distributor to that partner's deals and leads that have none yet.
 * The partner keeps its access: a Global Admin assignment counts as approved.
 */
export async function assignPartnerHierarchyAction(formData: FormData): Promise<HierarchyActionResult> {
  const session = await requireAdminSession();
  const organizationId = String(formData.get('organizationId') || '');
  const countryId = String(formData.get('countryId') || '');
  const distributorId = String(formData.get('distributorId') || '') || null;
  const cascade = formData.get('cascade') === 'on' || formData.get('cascade') === 'true';
  if (!organizationId || !countryId) return { error: 'Organization and country are required.' };

  let counts = { deals: 0, leads: 0 };
  try {
    await prisma.$transaction(async (tx) => {
      const org = await tx.partnerOrganization.findUnique({
        where: { id: organizationId },
        include: { operating_country: { select: { name: true } }, distributor: { select: { display_name: true } } },
      });
      if (!org) throw new ActionError('Organization not found.');
      if (org.organization_type !== 'partner') {
        throw new ActionError('Distributors are assigned to countries from their distributor page.');
      }
      const country = await tx.country.findUnique({ where: { id: countryId }, select: { id: true, name: true, is_active: true } });
      if (!country || !country.is_active) throw new ActionError('Select an active country.');

      let distributorName: string | null = null;
      if (distributorId) {
        if (distributorId === org.id) throw new ActionError('An organization cannot be its own distributor.');
        const available = await approvedDistributorsInCountry(tx, country.id);
        const match = available.find((d) => d.id === distributorId);
        if (!match) throw new ActionError(`That distributor is not approved in ${country.name}.`);
        distributorName = match.name;
      }

      const now = new Date();
      await tx.partnerOrganization.update({
        where: { id: org.id },
        data: {
          country_id: country.id,
          country: country.name,
          distributor_organization_id: distributorId,
          affiliation_status: distributorId ? 'approved' : null,
          affiliation_requested_at: distributorId ? org.affiliation_requested_at ?? now : null,
          affiliation_decided_by_user_id: distributorId ? session.userId : null,
          affiliation_decided_at: distributorId ? now : null,
          affiliation_rejection_reason: null,
        },
      });

      if (cascade) {
        const deals = await tx.dealRegistration.updateMany({
          where: { partner_organization_id: org.id, country_id: null },
          data: { country_id: country.id, distributor_organization_id: distributorId },
        });
        const leads = await tx.lead.updateMany({
          where: {
            country_id: null,
            OR: [{ owner_organization_id: org.id }, { assignments: { some: { partner_organization_id: org.id } } }],
          },
          data: { country_id: country.id, distributor_organization_id: distributorId },
        });
        counts = { deals: deals.count, leads: leads.count };
      }

      await tx.auditEvent.create({
        data: {
          actor_user_id: session.userId,
          partner_organization_id: org.id,
          country_id: country.id,
          entity_type: 'partner_organization',
          entity_id: org.id,
          event_type: 'hierarchy.partner_assigned',
          before_data: {
            country_id: org.country_id,
            country: org.operating_country?.name ?? org.country,
            distributor_organization_id: org.distributor_organization_id,
            distributor: org.distributor?.display_name ?? null,
            affiliation_status: org.affiliation_status,
          },
          after_data: {
            country_id: country.id,
            country: country.name,
            distributor_organization_id: distributorId,
            distributor: distributorName,
            affiliation_status: distributorId ? 'approved' : null,
          },
          metadata: { cascade, deals_updated: counts.deals, leads_updated: counts.leads },
        },
      });
      if (distributorId) {
        await notifyOrganization(tx, distributorId, {
          title: 'Partner assigned to your organization',
          message: `OmniPriv assigned ${org.display_name} (${country.name}) to your partner network.`,
          link: '/partner-portal/network',
          type: 'info',
        });
      }
    });
    revalidateConsole('/channel-admin/assignments', '/channel-admin/partners', `/channel-admin/partners/${organizationId}`);
    return {
      success: true,
      message: cascade ? `Assigned. ${counts.deals} deal(s) and ${counts.leads} lead(s) updated.` : 'Assigned.',
    };
  } catch (err) {
    return failure(err, 'Failed to assign the organization.');
  }
}

/**
 * Convert an existing (legacy) partner organization into a distributor with
 * an approved primary country. Only for organizations that are not attached
 * to a distributor themselves.
 */
export async function convertToDistributorAction(formData: FormData): Promise<HierarchyActionResult> {
  const session = await requireAdminSession();
  const organizationId = String(formData.get('organizationId') || '');
  const countryId = String(formData.get('countryId') || '');
  if (!organizationId || !countryId) return { error: 'Organization and primary country are required.' };

  try {
    await prisma.$transaction(async (tx) => {
      const org = await tx.partnerOrganization.findUnique({ where: { id: organizationId } });
      if (!org) throw new ActionError('Organization not found.');
      if (org.organization_type === 'distributor') throw new ActionError('This organization is already a distributor.');
      if (org.distributor_organization_id) {
        throw new ActionError('This partner is registered under a distributor. Remove that link first.');
      }
      const country = await tx.country.findUnique({ where: { id: countryId }, select: { id: true, name: true, is_active: true } });
      if (!country || !country.is_active) throw new ActionError('Select an active country.');

      const now = new Date();
      await tx.partnerOrganization.update({
        where: { id: org.id },
        data: { organization_type: 'distributor', country_id: country.id, country: country.name, partner_type: 'Distributor' },
      });
      const assignment = await tx.distributorCountry.create({
        data: {
          distributor_organization_id: org.id,
          country_id: country.id,
          is_primary: true,
          status: 'approved',
          requires_global_admin_approval: false,
          country_manager_status: 'approved',
          country_manager_decided_by_user_id: session.userId,
          country_manager_decided_at: now,
          global_admin_status: 'not_required',
          approved_by_user_id: session.userId,
          approved_at: now,
          requested_by_user_id: session.userId,
        },
      });
      await tx.dealRegistration.updateMany({
        where: { partner_organization_id: org.id, country_id: null },
        data: { country_id: country.id, distributor_organization_id: org.id },
      });
      await tx.auditEvent.create({
        data: {
          actor_user_id: session.userId,
          partner_organization_id: org.id,
          country_id: country.id,
          entity_type: 'partner_organization',
          entity_id: org.id,
          event_type: 'hierarchy.converted_to_distributor',
          before_data: { organization_type: org.organization_type, country_id: org.country_id },
          after_data: { organization_type: 'distributor', country_id: country.id, assignment_id: assignment.id },
        },
      });
      await notifyOrganization(tx, org.id, {
        title: 'Your organization is now a distributor',
        message: `OmniPriv set up ${org.display_name} as a distributor for ${country.name}.`,
        link: '/partner-portal/countries',
        type: 'success',
      });
    });
    revalidateConsole('/channel-admin/assignments', '/channel-admin/partners');
    return { success: true };
  } catch (err) {
    return failure(err, 'Failed to convert the organization.');
  }
}

/** Assign the channel country (and optionally distributor) of one unresolved deal or lead. */
export async function assignRecordCountryAction(formData: FormData): Promise<HierarchyActionResult> {
  const session = await requireAdminSession();
  const recordType = String(formData.get('recordType') || '');
  const recordId = String(formData.get('recordId') || '');
  const countryId = String(formData.get('countryId') || '');
  const distributorId = String(formData.get('distributorId') || '') || null;
  if (!['deal', 'lead'].includes(recordType) || !recordId || !countryId) return { error: 'Invalid request.' };

  try {
    await prisma.$transaction(async (tx) => {
      const country = await tx.country.findUnique({ where: { id: countryId }, select: { id: true, name: true, is_active: true } });
      if (!country || !country.is_active) throw new ActionError('Select an active country.');
      if (distributorId) {
        const available = await approvedDistributorsInCountry(tx, country.id);
        if (!available.some((d) => d.id === distributorId)) throw new ActionError(`That distributor is not approved in ${country.name}.`);
      }

      const before =
        recordType === 'deal'
          ? await tx.dealRegistration.findUnique({ where: { id: recordId }, select: { country_id: true, distributor_organization_id: true, public_reference: true } })
          : await tx.lead.findUnique({ where: { id: recordId }, select: { country_id: true, distributor_organization_id: true, public_reference: true } });
      if (!before) throw new ActionError('Record not found.');

      if (recordType === 'deal') {
        await tx.dealRegistration.update({ where: { id: recordId }, data: { country_id: country.id, distributor_organization_id: distributorId } });
      } else {
        await tx.lead.update({ where: { id: recordId }, data: { country_id: country.id, distributor_organization_id: distributorId } });
      }
      await tx.auditEvent.create({
        data: {
          actor_user_id: session.userId,
          country_id: country.id,
          entity_type: recordType === 'deal' ? 'deal_registration' : 'lead',
          entity_id: recordId,
          event_type: 'hierarchy.record_assigned',
          before_data: { country_id: before.country_id, distributor_organization_id: before.distributor_organization_id },
          after_data: { country_id: country.id, distributor_organization_id: distributorId },
          metadata: { public_reference: before.public_reference, country: country.name },
        },
      });
    });
    revalidateConsole('/channel-admin/assignments');
    return { success: true };
  } catch (err) {
    return failure(err, 'Failed to assign the record.');
  }
}
