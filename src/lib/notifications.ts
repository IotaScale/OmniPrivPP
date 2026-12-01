import 'server-only';
import { after } from 'next/server';
import { Prisma, UserRole } from '@prisma/client';
import { prisma } from '@/lib/db';
import { getAppBaseUrl, isEmailConfigured, renderBrandedEmail, sendEmail } from '@/lib/email/mailer';

/**
 * In-app notifications for the distribution hierarchy, written into the
 * existing `notifications` table:
 * - staff (Global Admins, Country Managers) get one row per user (`user_id`);
 * - partner / distributor organizations get one row per organization
 *   (`partner_organization_id`), shown to every member.
 * Callers pass their transaction client so notifications commit atomically
 * with the decision they describe.
 */

type Db = Prisma.TransactionClient | typeof prisma;

export interface NotificationInput {
  title: string;
  message: string;
  link?: string | null;
  type?: 'info' | 'success' | 'warning' | 'danger';
}

export async function activeGlobalAdminIds(db: Db): Promise<string[]> {
  const admins = await db.user.findMany({
    where: { role: UserRole.global_admin, is_active: true },
    select: { id: true },
  });
  return admins.map((a) => a.id);
}

export async function activeCountryManagerIds(db: Db, countryId: string): Promise<string[]> {
  const rows = await db.countryManagerAssignment.findMany({
    where: { country_id: countryId, user: { role: UserRole.country_manager, is_active: true } },
    select: { user_id: true },
  });
  return [...new Set(rows.map((r) => r.user_id))];
}

export async function notifyUsers(db: Db, userIds: string[], input: NotificationInput): Promise<number> {
  const unique = [...new Set(userIds)];
  if (unique.length === 0) return 0;
  // Window for finding the committed rows (tolerates app / database clock skew).
  const since = new Date(Date.now() - 60_000);
  const title = input.title.slice(0, 200);
  const res = await db.notification.createMany({
    data: unique.map((user_id) => ({
      user_id,
      title,
      message: input.message.slice(0, 2000),
      link: input.link ?? null,
      type: input.type ?? 'info',
    })),
  });
  scheduleStaffNotificationEmail(unique, { ...input, title }, since);
  return res.count;
}

/**
 * Staff (Global Admins, Country Managers) also get each notification by email.
 * Callers are usually inside a transaction, so the email is sent after the
 * response (`after`) and only for notifications that were actually committed:
 * `after` also runs when the action failed and the transaction rolled back.
 */
function scheduleStaffNotificationEmail(userIds: string[], input: NotificationInput, since: Date) {
  if (!isEmailConfigured()) return;
  try {
    after(() => emailCommittedStaffNotification(userIds, input, since));
  } catch {
    // Outside a request (scripts, tests): in-app notification only.
  }
}

async function emailCommittedStaffNotification(userIds: string[], input: NotificationInput, since: Date) {
  try {
    const rows = await prisma.notification.findMany({
      where: { user_id: { in: userIds }, title: input.title, created_at: { gte: since } },
      select: { user: { select: { id: true, email: true, full_name: true, is_active: true } } },
    });
    const recipients = new Map<string, { email: string; full_name: string }>();
    for (const r of rows) if (r.user?.is_active) recipients.set(r.user.id, r.user);
    if (recipients.size === 0) return;

    const base = getAppBaseUrl();
    await Promise.all(
      [...recipients.values()].map((user) => {
        const { html, text } = renderBrandedEmail({
          preheader: input.message.slice(0, 140),
          heading: input.title,
          paragraphs: [`Hi ${user.full_name},`, input.message],
          cta: input.link ? { label: 'Open in the OmniPriv console', url: new URL(input.link, base).toString() } : undefined,
          footnote: 'You receive this because you are an OmniPriv Global Admin or Country Manager.',
        });
        return sendEmail({ to: user.email, subject: `OmniPriv: ${input.title}`, text, html });
      })
    );
  } catch (err) {
    console.error('[STAFF_NOTIFICATION_EMAIL_ERROR]', err);
  }
}

export async function notifyGlobalAdmins(db: Db, input: NotificationInput): Promise<number> {
  return notifyUsers(db, await activeGlobalAdminIds(db), input);
}

/**
 * Notify the country managers of a country. With no active country manager the
 * request would sit unseen, so it goes to the Global Admins instead.
 */
export async function notifyCountryManagers(
  db: Db,
  countryId: string,
  input: NotificationInput
): Promise<{ notified: number; escalatedToGlobalAdmins: boolean }> {
  const managers = await activeCountryManagerIds(db, countryId);
  if (managers.length > 0) {
    return { notified: await notifyUsers(db, managers, input), escalatedToGlobalAdmins: false };
  }
  const notified = await notifyGlobalAdmins(db, {
    ...input,
    message: `${input.message} (No country manager is assigned to this country.)`,
  });
  return { notified, escalatedToGlobalAdmins: true };
}

export async function notifyOrganization(db: Db, organizationId: string, input: NotificationInput) {
  return db.notification.create({
    data: {
      partner_organization_id: organizationId,
      title: input.title.slice(0, 200),
      message: input.message.slice(0, 2000),
      link: input.link ?? null,
      type: input.type ?? 'info',
    },
  });
}

/**
 * Best-effort email to an organization's owners about an approval decision.
 * Runs after the transaction commits; never throws (the in-app notification
 * is the record of truth).
 */
export async function emailOrganizationOwners(
  organizationId: string,
  email: { subject: string; heading: string; paragraphs: string[]; ctaLabel?: string; ctaPath?: string }
): Promise<void> {
  try {
    const owners = await prisma.partnerMembership.findMany({
      where: { partner_organization_id: organizationId, role: 'partner_owner', user: { is_active: true } },
      select: { user: { select: { email: true } } },
    });
    if (owners.length === 0) return;
    const { html, text } = renderBrandedEmail({
      heading: email.heading,
      paragraphs: email.paragraphs,
      cta: email.ctaPath
        ? { label: email.ctaLabel || 'Open the Partner Portal', url: new URL(email.ctaPath, getAppBaseUrl()).toString() }
        : undefined,
    });
    await Promise.all(owners.map((o) => sendEmail({ to: o.user.email, subject: email.subject, text, html })));
  } catch (err) {
    console.error('[HIERARCHY_EMAIL_ERROR]', err);
  }
}

/** Unread notifications visible to a staff user (their own rows plus legacy console broadcasts for Global Admins). */
export function staffNotificationWhere(userId: string, isGlobalAdmin: boolean): Prisma.NotificationWhereInput {
  return isGlobalAdmin
    ? { OR: [{ user_id: userId }, { user_id: null, partner_organization_id: null }] }
    : { user_id: userId };
}
