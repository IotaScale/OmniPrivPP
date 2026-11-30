import React from 'react';
import { requirePartnerSession } from '@/lib/auth/session';
import { prisma } from '@/lib/db';
import { NotificationList } from '@/components/hierarchy/notification-list';

export const dynamic = 'force-dynamic';

export default async function PortalNotificationsPage() {
  const session = await requirePartnerSession();
  const where = { partner_organization_id: session.partnerOrgId };
  const [notifications, unreadCount] = await Promise.all([
    prisma.notification.findMany({ where, orderBy: { created_at: 'desc' }, take: 100 }),
    prisma.notification.count({ where: { ...where, is_read: false } }),
  ]);
  return (
    <NotificationList
      notifications={notifications}
      unreadCount={unreadCount}
      description={
        session.organizationType === 'distributor'
          ? 'Country decisions, partner registrations and activity in your network.'
          : 'Approvals, lead assignments and updates for your organization.'
      }
    />
  );
}
