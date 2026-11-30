import 'server-only';
import { createHmac } from 'node:crypto';
import { headers } from 'next/headers';
import { prisma } from '@/lib/db';

/**
 * Brute-force protection for the public auth flows, stored in `audit_events`
 * so it works across serverless instances without extra infrastructure.
 *
 * Attempts are keyed by an HMAC of the email / client IP (never the raw
 * value), so the audit log does not collect addresses or IPs, and the keys
 * cannot be reversed without the server secret.
 */

export type ThrottleKind = 'login' | 'signup' | 'reset';

interface Rule {
  windowMs: number;
  perIdentity: number;
  perIp: number;
}

const RULES: Record<ThrottleKind, Rule> = {
  // Failed sign-ins: 5 per account and 30 per network address per 15 minutes.
  login: { windowMs: 15 * 60 * 1000, perIdentity: 5, perIp: 30 },
  // Registrations: 5 per network address per hour.
  signup: { windowMs: 60 * 60 * 1000, perIdentity: Number.POSITIVE_INFINITY, perIp: 5 },
  // Password reset requests: 10 per network address per hour (per account is limited separately).
  reset: { windowMs: 60 * 60 * 1000, perIdentity: Number.POSITIVE_INFINITY, perIp: 10 },
};

const ENTITY_TYPE = 'auth_throttle';

function key(kind: ThrottleKind, scope: 'id' | 'ip', value: string): string {
  const secret = process.env.SESSION_SECRET || 'omnipriv-fallback-development-secret-minimum-32-chars';
  return createHmac('sha256', secret).update(`${kind}:${scope}:${value.trim().toLowerCase()}`).digest('hex').slice(0, 40);
}

/** Best-effort client address (Vercel sets x-forwarded-for / x-real-ip). */
export async function clientIp(): Promise<string> {
  const h = await headers();
  const forwarded = h.get('x-forwarded-for')?.split(',')[0]?.trim();
  return forwarded || h.get('x-real-ip')?.trim() || 'unknown';
}

async function countSince(kind: ThrottleKind, entityId: string, since: Date): Promise<number> {
  return prisma.auditEvent.count({
    where: { entity_type: ENTITY_TYPE, event_type: `auth.${kind}_attempt`, entity_id: entityId, created_at: { gte: since } },
  });
}

/** True when the caller has used up the allowance for this action. */
export async function isThrottled(kind: ThrottleKind, identity?: string | null): Promise<boolean> {
  const rule = RULES[kind];
  const since = new Date(Date.now() - rule.windowMs);
  const ip = await clientIp();
  const [byIp, byIdentity] = await Promise.all([
    countSince(kind, key(kind, 'ip', ip), since),
    identity && Number.isFinite(rule.perIdentity) ? countSince(kind, key(kind, 'id', identity), since) : Promise.resolve(0),
  ]);
  return byIp >= rule.perIp || byIdentity >= rule.perIdentity;
}

/**
 * Record one counted attempt (a failed sign-in, a registration, a reset
 * request). Never throws: throttling must not break the flow it protects.
 */
export async function recordAttempt(kind: ThrottleKind, identity?: string | null): Promise<void> {
  try {
    const ip = await clientIp();
    const rows = [{ entity_id: key(kind, 'ip', ip), scope: 'ip' }];
    if (identity) rows.push({ entity_id: key(kind, 'id', identity), scope: 'identity' });
    await prisma.auditEvent.createMany({
      data: rows.map((r) => ({
        entity_type: ENTITY_TYPE,
        entity_id: r.entity_id,
        event_type: `auth.${kind}_attempt`,
        metadata: { scope: r.scope },
      })),
    });
  } catch (err) {
    console.error('[AUTH_THROTTLE_ERROR]', err instanceof Error ? err.message : err);
  }
}

export const THROTTLED_MESSAGE = 'Too many attempts. Please wait a few minutes and try again.';
