'use server';

import { z } from 'zod';
import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { LeadAcceptanceStatus, LeadStatus, Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { requirePartnerSession } from '@/lib/auth/session';
import {
  ACTIVE_COUNTRY_COOKIE,
  channelStampForOrganization,
  requireDistributorSession,
} from '@/lib/hierarchy/portal-context';
import {
  AFFILIATION_STATUS_LABELS,
  assignmentGrantsAccess,
  canReRequestCountry,
  decideAffiliationAction,
  initialAssignmentState,
} from '@/lib/hierarchy/approval-rules';
import { calculateLeadDeadline } from '@/lib/utils/sla';
import { generateLeadReference } from '@/lib/utils/reference';
import { emailOrganizationOwners, notifyCountryManagers, notifyOrganization } from '@/lib/notifications';

export type PortalActionResult = { success?: boolean; error?: string; message?: string; leadId?: string };

class ActionError extends Error {}

function failure(err: unknown, fallback: string): PortalActionResult {
  if (err instanceof ActionError) return { error: err.message };
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
    return { error: 'That request already exists.' };
  }
  console.error('[PORTAL_HIERARCHY_ERROR]', err);
  return { error: fallback };
}

// ---------------------------------------------------------------------------
// Distributor: country selector and country requests
// ---------------------------------------------------------------------------

/** Switch the distributor's active country. Only approved countries are accepted. */
export async function setActiveCountryAction(formData: FormData): Promise<PortalActionResult> {
  const ctx = await requireDistributorSession({ allowNoCountry: true });
  const countryId = String(formData.get('countryId') || '');
  if (!ctx.approvedCountries.some((c) => c.id === countryId)) {
    return { error: 'You are not approved to operate in that country.' };
  }
  const cookieStore = await cookies();
  cookieStore.set(ACTIVE_COUNTRY_COOKIE, countryId, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 60 * 24 * 180,
  });
  revalidatePath('/partner-portal', 'layout');
  return { success: true };
}

/** Distributor owner asks to operate in an additional country (multi-country: country manager + Global Admin). */
export async function requestCountryAction(formData: FormData): Promise<PortalActionResult> {
  const ctx = await requireDistributorSession({ allowNoCountry: true });
  if (ctx.session.membershipRole !== 'partner_owner') {
    return { error: 'Only owners of your organization can request new countries.' };
  }
  const countryId = String(formData.get('countryId') || '');
  if (!countryId) return { error: 'Select a country.' };
  const orgId = ctx.session.partnerOrgId;

  try {
    await prisma.$transaction(async (tx) => {
      const country = await tx.country.findUnique({ where: { id: countryId }, select: { id: true, name: true, is_active: true } });
      if (!country || !country.is_active) throw new ActionError('That country is not available.');

      const existing = await tx.distributorCountry.findUnique({
        where: { distributor_organization_id_country_id: { distributor_organization_id: orgId, country_id: countryId } },
      });
      if (existing && !canReRequestCountry(existing.status)) {
        throw new ActionError(`You already have a request or authorization for ${country.name}.`);
      }
      const hasPrimary = await tx.distributorCountry.count({ where: { distributor_organization_id: orgId, is_primary: true } });
      const isPrimary = existing ? existing.is_primary : hasPrimary === 0;
      const reset = {
        ...initialAssignmentState(isPrimary),
        country_manager_decided_by_user_id: null,
        country_manager_decided_at: null,
        global_admin_decided_by_user_id: null,
        global_admin_decided_at: null,
        approved_by_user_id: null,
        approved_at: null,
        rejection_reason: null,
        status_reason: null,
        requested_by_user_id: ctx.session.userId,
      };
      const assignment = existing
        ? await tx.distributorCountry.update({ where: { id: existing.id }, data: reset })
        : await tx.distributorCountry.create({
            data: { ...reset, distributor_organization_id: orgId, country_id: countryId, is_primary: isPrimary },
          });

      await tx.auditEvent.create({
        data: {
          actor_user_id: ctx.session.userId,
          partner_organization_id: orgId,
          country_id: countryId,
          entity_type: 'distributor_country',
          entity_id: assignment.id,
          event_type: existing ? 'distributor_country.re_requested' : 'distributor_country.requested',
          before_data: existing ? { status: existing.status } : Prisma.JsonNull,
          after_data: { status: assignment.status, is_primary: isPrimary },
          metadata: { distributor: ctx.session.partnerOrgName ?? null, country: country.name, source: 'expansion_request' },
        },
      });
      await notifyCountryManagers(tx, countryId, {
        title: 'Country expansion request',
        message: `${ctx.session.partnerOrgName} requests authorization to operate in ${country.name}${
          isPrimary ? '' : ' (multi-country distributor: Global Admin approval also required)'
        }.`,
        link: `/channel-admin/approvals?id=${assignment.id}`,
        type: 'warning',
      });
    });
    revalidatePath('/partner-portal/countries');
    revalidatePath('/partner-portal', 'layout');
    return { success: true, message: 'Request submitted. You will be notified when it is decided.' };
  } catch (err) {
    return failure(err, 'Failed to submit the request.');
  }
}

// ---------------------------------------------------------------------------
// Distributor: partner approvals
// ---------------------------------------------------------------------------

const PARTNER_DECISIONS = ['approve', 'reject', 'suspend', 'reinstate'] as const;

export async function decidePartnerAction(formData: FormData): Promise<PortalActionResult> {
  const ctx = await requireDistributorSession({ allowNoCountry: true });
  if (ctx.session.membershipRole !== 'partner_owner') {
    return { error: 'Only owners of your organization can approve or reject partners.' };
  }
  const partnerId = String(formData.get('partnerId') || '');
  const action = String(formData.get('decision') || '') as (typeof PARTNER_DECISIONS)[number];
  const reason = String(formData.get('reason') || '').trim().slice(0, 1000);
  if (!partnerId || !PARTNER_DECISIONS.includes(action)) return { error: 'Invalid decision.' };

  let outcome: { partnerName: string; next: string; countryName: string };
  try {
    outcome = await prisma.$transaction(async (tx) => {
      // Scoped lookup: only partners registered under this distributor.
      const partner = await tx.partnerOrganization.findFirst({
        where: { id: partnerId, organization_type: 'partner', distributor_organization_id: ctx.session.partnerOrgId },
        include: { operating_country: { select: { id: true, name: true } } },
      });
      if (!partner || !partner.operating_country) throw new ActionError('Partner registration not found.');

      // The distributor must currently be approved in the partner's country.
      const assignment = ctx.assignments.find((a) => a.country.id === partner.country_id);
      if (!assignment || !assignmentGrantsAccess(assignment.status) || !assignment.country.is_active) {
        throw new ActionError(`Your organization is not currently approved in ${partner.operating_country.name}.`);
      }

      const decision = decideAffiliationAction(
        { kind: 'distributor', organizationId: ctx.session.partnerOrgId },
        partner,
        action,
        reason
      );
      if (!decision.ok) throw new ActionError(decision.error);

      const updated = await tx.partnerOrganization.updateMany({
        where: { id: partner.id, affiliation_status: partner.affiliation_status },
        data: {
          affiliation_status: decision.next,
          affiliation_decided_by_user_id: ctx.session.userId,
          affiliation_decided_at: new Date(),
          affiliation_rejection_reason: decision.next === 'rejected' || decision.next === 'suspended' ? reason : null,
        },
      });
      if (updated.count !== 1) throw new ActionError('This registration was updated by someone else. Refresh and try again.');

      await tx.auditEvent.create({
        data: {
          actor_user_id: ctx.session.userId,
          partner_organization_id: partner.id,
          country_id: partner.country_id,
          entity_type: 'partner_organization',
          entity_id: partner.id,
          event_type: decision.event,
          before_data: { affiliation_status: partner.affiliation_status },
          after_data: { affiliation_status: decision.next },
          metadata: {
            distributor_organization_id: ctx.session.partnerOrgId,
            distributor: ctx.session.partnerOrgName ?? null,
            reason: reason || null,
          },
        },
      });
      await notifyOrganization(tx, partner.id, {
        title:
          decision.next === 'approved'
            ? 'Your partner registration was approved'
            : `Your partner registration is ${AFFILIATION_STATUS_LABELS[decision.next].toLowerCase()}`,
        message: `${ctx.session.partnerOrgName} set your registration to ${AFFILIATION_STATUS_LABELS[decision.next]}${reason ? ` (${reason})` : ''}.`,
        link: '/partner-portal',
        type: decision.next === 'approved' ? 'success' : 'danger',
      });
      return { partnerName: partner.display_name, next: decision.next, countryName: partner.operating_country.name };
    });
  } catch (err) {
    return failure(err, 'Failed to record the decision.');
  }

  await emailOrganizationOwners(partnerId, {
    subject: `Your OmniPriv partner registration: ${AFFILIATION_STATUS_LABELS[outcome.next as keyof typeof AFFILIATION_STATUS_LABELS]}`,
    heading: `Registration ${AFFILIATION_STATUS_LABELS[outcome.next as keyof typeof AFFILIATION_STATUS_LABELS].toLowerCase()}`,
    paragraphs: [
      `${ctx.session.partnerOrgName} reviewed the registration of ${outcome.partnerName} (${outcome.countryName}).`,
      outcome.next === 'approved'
        ? 'You can now sign in and use the OmniPriv Partner Portal.'
        : `Status: ${AFFILIATION_STATUS_LABELS[outcome.next as keyof typeof AFFILIATION_STATUS_LABELS]}.${reason ? ` Reason: ${reason}` : ''}`,
    ],
    ctaLabel: 'Open the Partner Portal',
    ctaPath: '/sign-in',
  });

  revalidatePath('/partner-portal/approvals');
  revalidatePath('/partner-portal/network');
  revalidatePath('/partner-portal', 'layout');
  revalidatePath('/channel-admin/partners');
  return { success: true };
}

// ---------------------------------------------------------------------------
// Leads registered by partners and distributors
// ---------------------------------------------------------------------------

const RegisterLeadSchema = z.object({
  company: z.string().trim().min(2, 'Company name is required').max(200),
  customerDomain: z.string().trim().max(200).optional(),
  contactFirstName: z.string().trim().min(1, 'First name is required').max(100),
  contactLastName: z.string().trim().min(1, 'Last name is required').max(100),
  contactEmail: z.string().trim().email('Valid contact email is required'),
  contactPhone: z.string().trim().max(50).optional(),
  customerCountry: z.string().trim().min(2, 'Customer country is required').max(100),
  region: z.string().trim().max(100).optional(),
  industry: z.string().trim().max(100).optional(),
  productInterest: z.string().trim().max(200).optional(),
  estimatedSeatCount: z.coerce.number().int().positive().max(10_000_000).optional(),
  customerComment: z.string().trim().max(4000).optional(),
  assignedToUserId: z.string().optional(),
  assignToPartnerId: z.string().optional(),
});

/**
 * A partner or distributor registers its own lead. Country and distributor are
 * stamped from the organization's place in the hierarchy on the server.
 * Distributors may route the lead straight to one of their approved partners
 * in the active country (the existing assignment / SLA flow).
 */
export async function registerLeadAction(formData: FormData): Promise<PortalActionResult> {
  const session = await requirePartnerSession();
  const parsed = RegisterLeadSchema.safeParse({
    company: formData.get('company'),
    customerDomain: formData.get('customerDomain') || undefined,
    contactFirstName: formData.get('contactFirstName'),
    contactLastName: formData.get('contactLastName'),
    contactEmail: formData.get('contactEmail'),
    contactPhone: formData.get('contactPhone') || undefined,
    customerCountry: formData.get('customerCountry'),
    region: formData.get('region') || undefined,
    industry: formData.get('industry') || undefined,
    productInterest: formData.get('productInterest') || undefined,
    estimatedSeatCount: formData.get('estimatedSeatCount') || undefined,
    customerComment: formData.get('customerComment') || undefined,
    assignedToUserId: formData.get('assignedToUserId') || undefined,
    assignToPartnerId: formData.get('assignToPartnerId') || undefined,
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message || 'Please correct the highlighted fields.' };
  const data = parsed.data;
  const orgId = session.partnerOrgId;
  const isDistributor = session.organizationType === 'distributor';

  const stamp = await channelStampForOrganization(session);
  if (isDistributor && !stamp.country_id) {
    return { error: 'Your organization has no approved country yet.' };
  }
  if (!isDistributor && data.assignToPartnerId) {
    return { error: 'Only distributors can route leads to partners.' };
  }

  const reference = await generateLeadReference();
  let leadId = '';
  try {
    await prisma.$transaction(async (tx) => {
      // The assignee must be an active member of this organization.
      let assignedTo = session.userId;
      if (data.assignedToUserId && data.assignedToUserId !== session.userId) {
        const member = await tx.partnerMembership.findFirst({
          where: { partner_organization_id: orgId, user_id: data.assignedToUserId, user: { is_active: true } },
          select: { user_id: true },
        });
        if (!member) throw new ActionError('The selected owner is not an active member of your organization.');
        assignedTo = member.user_id;
      }

      let partner: { id: string; display_name: string } | null = null;
      if (data.assignToPartnerId) {
        partner = await tx.partnerOrganization.findFirst({
          where: {
            id: data.assignToPartnerId,
            organization_type: 'partner',
            distributor_organization_id: orgId,
            country_id: stamp.country_id,
            affiliation_status: 'approved',
            status: 'active',
          },
          select: { id: true, display_name: true },
        });
        if (!partner) throw new ActionError('Select an approved partner in your active country.');
      }

      const lead = await tx.lead.create({
        data: {
          public_reference: reference,
          customer_name: `${data.contactFirstName} ${data.contactLastName}`,
          company: data.company,
          customer_domain: data.customerDomain?.toLowerCase() || null,
          contact_first_name: data.contactFirstName,
          contact_last_name: data.contactLastName,
          contact_email: data.contactEmail.toLowerCase(),
          contact_phone: data.contactPhone || null,
          country: data.customerCountry,
          region: data.region || null,
          industry: data.industry || null,
          lead_source: isDistributor ? 'Distributor registered' : 'Partner registered',
          product_interest: data.productInterest || null,
          estimated_seat_count: data.estimatedSeatCount || null,
          customer_comment: data.customerComment || null,
          status: partner ? LeadStatus.assigned : LeadStatus.new,
          country_id: stamp.country_id,
          distributor_organization_id: stamp.distributor_organization_id,
          owner_organization_id: orgId,
          created_by_user_id: session.userId,
          assigned_to_user_id: assignedTo,
        },
      });
      leadId = lead.id;

      await tx.auditEvent.create({
        data: {
          actor_user_id: session.userId,
          partner_organization_id: orgId,
          country_id: stamp.country_id,
          entity_type: 'lead',
          entity_id: lead.id,
          event_type: 'lead.registered',
          after_data: { status: lead.status, assigned_to_user_id: assignedTo },
          metadata: {
            public_reference: lead.public_reference,
            company: lead.company,
            organization_type: session.organizationType ?? 'partner',
            distributor_organization_id: stamp.distributor_organization_id,
          },
        },
      });

      if (partner) {
        const assignment = await tx.leadAssignment.create({
          data: {
            lead_id: lead.id,
            partner_organization_id: partner.id,
            assigned_by_user_id: session.userId,
            acceptance_deadline_at: calculateLeadDeadline(new Date(), 7),
            partner_acceptance_status: LeadAcceptanceStatus.pending,
            current_status: 'assigned',
          },
        });
        await tx.auditEvent.create({
          data: {
            actor_user_id: session.userId,
            partner_organization_id: partner.id,
            country_id: stamp.country_id,
            entity_type: 'lead_assignment',
            entity_id: assignment.id,
            event_type: 'lead.assigned',
            metadata: { lead_id: lead.id, public_reference: lead.public_reference, assigned_by_distributor: orgId },
          },
        });
        await notifyOrganization(tx, partner.id, {
          title: `New Lead Assigned: ${lead.public_reference}`,
          message: `${session.partnerOrgName} assigned prospect ${lead.company} to your company. Please accept within 7 days.`,
          link: `/partner-portal/leads/${assignment.id}`,
        });
      } else if (!isDistributor && stamp.distributor_organization_id) {
        await notifyOrganization(tx, stamp.distributor_organization_id, {
          title: `Partner lead registered: ${lead.public_reference}`,
          message: `${session.partnerOrgName} registered a lead for ${lead.company}.`,
          link: '/partner-portal/leads?view=network',
        });
      }
    });
  } catch (err) {
    return failure(err, 'Failed to register the lead.');
  }

  revalidatePath('/partner-portal/leads');
  revalidatePath('/partner-portal');
  return { success: true, leadId };
}

const LEAD_OWNER_STATUSES = ['new', 'working', 'qualified', 'disqualified', 'converted'] as const;

/** The registering organization updates the status of its own lead. */
export async function updateRegisteredLeadAction(formData: FormData): Promise<PortalActionResult> {
  const session = await requirePartnerSession();
  const leadId = String(formData.get('leadId') || '');
  const status = String(formData.get('status') || '') as (typeof LEAD_OWNER_STATUSES)[number];
  const assignedToUserId = String(formData.get('assignedToUserId') || '') || null;
  if (!leadId || !LEAD_OWNER_STATUSES.includes(status)) return { error: 'Invalid update.' };

  try {
    await prisma.$transaction(async (tx) => {
      const lead = await tx.lead.findFirst({ where: { id: leadId, owner_organization_id: session.partnerOrgId } });
      if (!lead) throw new ActionError('Lead not found.');
      if (lead.status === 'converted' && status !== 'converted') {
        throw new ActionError('Converted leads cannot be reopened.');
      }
      let assignee = lead.assigned_to_user_id;
      if (assignedToUserId && assignedToUserId !== lead.assigned_to_user_id) {
        const member = await tx.partnerMembership.findFirst({
          where: { partner_organization_id: session.partnerOrgId, user_id: assignedToUserId, user: { is_active: true } },
          select: { user_id: true },
        });
        if (!member) throw new ActionError('The selected owner is not an active member of your organization.');
        assignee = member.user_id;
      }
      await tx.lead.update({ where: { id: lead.id }, data: { status, assigned_to_user_id: assignee } });
      await tx.auditEvent.create({
        data: {
          actor_user_id: session.userId,
          partner_organization_id: session.partnerOrgId,
          country_id: lead.country_id,
          entity_type: 'lead',
          entity_id: lead.id,
          event_type: 'lead.updated',
          before_data: { status: lead.status, assigned_to_user_id: lead.assigned_to_user_id },
          after_data: { status, assigned_to_user_id: assignee },
          metadata: { public_reference: lead.public_reference },
        },
      });
    });
  } catch (err) {
    return failure(err, 'Failed to update the lead.');
  }
  revalidatePath('/partner-portal/leads');
  revalidatePath(`/partner-portal/leads/registered/${leadId}`);
  return { success: true };
}

/** A distributor routes one of its own unassigned leads to an approved partner in its active country. */
export async function assignLeadToPartnerAction(formData: FormData): Promise<PortalActionResult> {
  const ctx = await requireDistributorSession();
  const leadId = String(formData.get('leadId') || '');
  const partnerId = String(formData.get('partnerId') || '');
  if (!leadId || !partnerId) return { error: 'Lead and partner are required.' };

  try {
    await prisma.$transaction(async (tx) => {
      const lead = await tx.lead.findFirst({
        where: { id: leadId, owner_organization_id: ctx.session.partnerOrgId, country_id: ctx.activeCountry.id },
        include: { assignments: { select: { id: true, partner_acceptance_status: true } } },
      });
      if (!lead) throw new ActionError('Lead not found in your active country.');
      if (lead.assignments.some((a) => a.partner_acceptance_status !== 'declined')) {
        throw new ActionError('This lead is already assigned to a partner.');
      }
      const partner = await tx.partnerOrganization.findFirst({
        where: {
          id: partnerId,
          organization_type: 'partner',
          distributor_organization_id: ctx.session.partnerOrgId,
          country_id: ctx.activeCountry.id,
          affiliation_status: 'approved',
          status: 'active',
        },
        select: { id: true, display_name: true },
      });
      if (!partner) throw new ActionError('Select an approved partner in your active country.');

      const assignment = await tx.leadAssignment.create({
        data: {
          lead_id: lead.id,
          partner_organization_id: partner.id,
          assigned_by_user_id: ctx.session.userId,
          acceptance_deadline_at: calculateLeadDeadline(new Date(), 7),
          partner_acceptance_status: LeadAcceptanceStatus.pending,
          current_status: 'assigned',
        },
      });
      await tx.lead.update({ where: { id: lead.id }, data: { status: LeadStatus.assigned } });
      await tx.auditEvent.create({
        data: {
          actor_user_id: ctx.session.userId,
          partner_organization_id: partner.id,
          country_id: lead.country_id,
          entity_type: 'lead_assignment',
          entity_id: assignment.id,
          event_type: 'lead.assigned',
          metadata: { lead_id: lead.id, public_reference: lead.public_reference, assigned_by_distributor: ctx.session.partnerOrgId },
        },
      });
      await notifyOrganization(tx, partner.id, {
        title: `New Lead Assigned: ${lead.public_reference}`,
        message: `${ctx.session.partnerOrgName} assigned prospect ${lead.company} to your company. Please accept within 7 days.`,
        link: `/partner-portal/leads/${assignment.id}`,
      });
    });
  } catch (err) {
    return failure(err, 'Failed to assign the lead.');
  }
  revalidatePath('/partner-portal/leads');
  revalidatePath(`/partner-portal/leads/registered/${leadId}`);
  return { success: true };
}
