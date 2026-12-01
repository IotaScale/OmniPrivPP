import { describe, it, expect } from 'vitest';
import { auditEventLabel, formatRelativeTime } from '@/lib/utils/audit-labels';
import { humanizeStatus } from '@/components/ui/badge';

describe('auditEventLabel', () => {
  it('uses plain-language labels for known events', () => {
    expect(auditEventLabel('channel_admin.authenticated')).toBe('Global Admin signed in');
    expect(auditEventLabel('auth.login_attempt')).toBe('Failed sign-in');
    expect(auditEventLabel('deal.submitted')).toBe('Deal registered');
  });

  it('turns unknown codes into words', () => {
    expect(auditEventLabel('widget.config_changed')).toBe('Widget config changed');
    expect(auditEventLabel('')).toBe('Event');
  });
});

describe('formatRelativeTime', () => {
  const now = new Date('2026-12-01T12:00:00Z');
  const ago = (ms: number) => new Date(now.getTime() - ms);

  it('describes recent times relatively', () => {
    expect(formatRelativeTime(ago(10_000), now)).toBe('just now');
    expect(formatRelativeTime(ago(5 * 60_000), now)).toBe('5 min ago');
    expect(formatRelativeTime(ago(3 * 3_600_000), now)).toBe('3 hours ago');
    expect(formatRelativeTime(ago(26 * 3_600_000), now)).toBe('yesterday');
  });

  it('falls back to a short date after a week', () => {
    expect(formatRelativeTime(ago(10 * 86_400_000), now)).toBe('Nov 21');
    expect(formatRelativeTime(new Date('2025-06-03T12:00:00Z'), now)).toBe('Jun 3, 2025');
  });
});

describe('humanizeStatus', () => {
  it('turns status codes into sentence-case words', () => {
    expect(humanizeStatus('closed_won')).toBe('Closed won');
    expect(humanizeStatus('new')).toBe('New');
  });
});
