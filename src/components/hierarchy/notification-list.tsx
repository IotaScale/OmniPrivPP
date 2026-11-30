import React from 'react';
import Link from 'next/link';
import { Bell, ArrowRight } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { EmptyState, PageHeader } from './ui';
import { MarkAllReadButton, MarkReadButton } from './notification-buttons';

export interface NotificationRow {
  id: string;
  title: string;
  message: string;
  link: string | null;
  type: string;
  is_read: boolean;
  created_at: Date;
}

const TONE: Record<string, string> = {
  success: 'bg-emerald-400',
  warning: 'bg-amber-400',
  danger: 'bg-rose-400',
  info: 'bg-cyan-400',
};

/** Only same-origin relative links are rendered (notifications are written by the server, but be strict). */
function safeLink(link: string | null): string | null {
  return link && link.startsWith('/') && !link.startsWith('//') ? link : null;
}

export function NotificationList({
  notifications,
  unreadCount,
  description,
}: {
  notifications: NotificationRow[];
  unreadCount: number;
  description: string;
}) {
  return (
    <div className="space-y-6">
      <PageHeader
        icon={Bell}
        title="Notifications"
        description={description}
        actions={<MarkAllReadButton disabled={unreadCount === 0} />}
      />
      <Card>
        <CardContent className="p-0">
          {notifications.length === 0 ? (
            <EmptyState icon={Bell} title="No notifications yet" description="Approval requests, decisions and assignments will appear here." />
          ) : (
            <ul className="divide-y divide-slate-800">
              {notifications.map((n) => {
                const href = safeLink(n.link);
                return (
                  <li key={n.id} className={`flex flex-col sm:flex-row sm:items-start gap-3 px-5 py-4 ${n.is_read ? '' : 'bg-cyan-500/[0.04]'}`}>
                    <span
                      aria-hidden="true"
                      className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${n.is_read ? 'bg-slate-700' : TONE[n.type] ?? TONE.info}`}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`text-sm ${n.is_read ? 'text-slate-300' : 'font-semibold text-slate-100'}`}>{n.title}</span>
                        {!n.is_read && <span className="sr-only">(unread)</span>}
                      </div>
                      <p className="text-xs text-slate-400 mt-0.5 break-words">{n.message}</p>
                      <p className="text-[11px] text-slate-500 mt-1">{new Date(n.created_at).toLocaleString('en-US')}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {href && (
                        <Link href={href} className="inline-flex items-center gap-1 text-xs font-semibold text-cyan-400 hover:underline underline-offset-2">
                          Open <ArrowRight className="h-3 w-3" />
                        </Link>
                      )}
                      {!n.is_read && <MarkReadButton id={n.id} />}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
