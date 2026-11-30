'use client';

import React, { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Check, CheckCheck } from 'lucide-react';
import { markAllNotificationsReadAction, markNotificationReadAction } from '@/lib/actions/notifications';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/toast';

export function MarkReadButton({ id }: { id: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      isLoading={pending}
      onClick={() =>
        start(async () => {
          const fd = new FormData();
          fd.set('notificationId', id);
          const res = await markNotificationReadAction(fd);
          if (res.error) toast.error('Not updated', res.error);
          router.refresh();
        })
      }
    >
      {!pending && <Check className="h-3.5 w-3.5" />}
      <span>Mark read</span>
    </Button>
  );
}

export function MarkAllReadButton({ disabled }: { disabled?: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      disabled={disabled}
      isLoading={pending}
      onClick={() =>
        start(async () => {
          const res = await markAllNotificationsReadAction();
          toast.success('All caught up', `${res.count ?? 0} notification(s) marked as read.`);
          router.refresh();
        })
      }
    >
      {!pending && <CheckCheck className="h-3.5 w-3.5" />}
      <span>Mark all as read</span>
    </Button>
  );
}
