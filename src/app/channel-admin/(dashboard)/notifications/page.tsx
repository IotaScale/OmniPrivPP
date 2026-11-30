import React from 'react';
import { requireStaffSession } from '@/lib/auth/session';
import { prisma } from '@/lib/db';
import { staffNotificationWhere } from '@/lib/notifications';
import { NotificationList } from '@/components/hierarchy/notification-list';

export const dynamic = 'force-dynamic';

export default async function ConsoleNotificationsPage() {
  const staff = await requireStaffSession();
  const where = staffNotificationWhere(staff.session.userId, staff.isGlobalAdmin);
  const [notifications, unreadCount] = await Promise.all([
    prisma.notification.findMany({ where, orderBy: { created_at: 'desc' }, take: 100 }),
    prisma.notification.count({ where: { AND: [where, { is_read: false }] } }),
  ]);
  return (
    <NotificationList
      notifications={notifications}
      unreadCount={unreadCount}
      description={
        staff.isGlobalAdmin
          ? 'Approval requests, decisions and channel events that need a Global Admin.'
          : 'Distributor requests and decisions in your countries.'
      }
    />
  );
}
