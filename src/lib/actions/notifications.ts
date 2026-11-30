'use server';

import { revalidatePath } from 'next/cache';
import { prisma } from '@/lib/db';
import { getSession, requirePartnerSessionAnyStatus, requireStaffSession } from '@/lib/auth/session';
import { staffNotificationWhere } from '@/lib/notifications';
import type { Prisma } from '@prisma/client';

/**
 * Notification read-state. The WHERE clause always comes from the session:
 * staff can only touch their own (and, for Global Admins, console-wide)
 * notifications; partner users only their organization's.
 */
async function ownedNotificationWhere(): Promise<{ where: Prisma.NotificationWhereInput; paths: string[] }> {
  const session = await getSession();
  if (session && session.role !== 'partner_user') {
    const staff = await requireStaffSession();
    return {
      where: staffNotificationWhere(staff.session.userId, staff.isGlobalAdmin),
      paths: ['/channel-admin', '/channel-admin/notifications'],
    };
  }
  const { session: partner } = await requirePartnerSessionAnyStatus();
  return {
    where: { partner_organization_id: partner.partnerOrgId },
    paths: ['/partner-portal', '/partner-portal/notifications'],
  };
}

export async function markNotificationReadAction(formData: FormData): Promise<{ success?: boolean; error?: string }> {
  const id = String(formData.get('notificationId') || '');
  if (!id) return { error: 'Notification is required.' };
  const { where, paths } = await ownedNotificationWhere();
  const res = await prisma.notification.updateMany({ where: { AND: [where, { id }] }, data: { is_read: true } });
  paths.forEach((p) => revalidatePath(p, 'layout'));
  return res.count === 1 ? { success: true } : { error: 'Notification not found.' };
}

export async function markAllNotificationsReadAction(): Promise<{ success?: boolean; count?: number }> {
  const { where, paths } = await ownedNotificationWhere();
  const res = await prisma.notification.updateMany({ where: { AND: [where, { is_read: false }] }, data: { is_read: true } });
  paths.forEach((p) => revalidatePath(p, 'layout'));
  return { success: true, count: res.count };
}
