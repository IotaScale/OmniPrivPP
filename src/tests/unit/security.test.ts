import { describe, it, expect, vi } from 'vitest';
import { buildContentSecurityPolicy, STATIC_SECURITY_HEADERS, HSTS_HEADER } from '@/lib/security/csp';
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH, passwordProblem } from '@/lib/auth/password-token';
import { publicErrorMessage } from '@/lib/utils/errors';

describe('Content Security Policy', () => {
  const prod = buildContentSecurityPolicy('abc123', false);
  const dev = buildContentSecurityPolicy('abc123', true);

  it('only runs scripts from this origin or with the per-request nonce', () => {
    expect(prod).toContain("script-src 'self' 'nonce-abc123' 'strict-dynamic'");
    expect(prod).not.toContain("'unsafe-eval'");
    expect(prod).not.toMatch(/script-src[^;]*'unsafe-inline'/);
  });

  it('blocks framing, plugins, base hijacking and foreign form posts', () => {
    for (const d of ["frame-ancestors 'none'", "object-src 'none'", "base-uri 'self'", "form-action 'self'", "default-src 'self'"]) {
      expect(prod).toContain(d);
    }
    expect(prod).toContain('upgrade-insecure-requests');
  });

  it('allows eval and hot-reload sockets only in development', () => {
    expect(dev).toContain("'unsafe-eval'");
    expect(dev).toContain('ws:');
    expect(dev).not.toContain('upgrade-insecure-requests');
  });

  it('sends anti-clickjacking, sniffing and privacy headers', () => {
    const keys = STATIC_SECURITY_HEADERS.map((h) => h.key);
    expect(keys).toEqual(expect.arrayContaining(['X-Frame-Options', 'X-Content-Type-Options', 'Referrer-Policy', 'Permissions-Policy', 'Cross-Origin-Opener-Policy']));
    expect(STATIC_SECURITY_HEADERS.find((h) => h.key === 'X-Frame-Options')?.value).toBe('DENY');
    expect(HSTS_HEADER.value).toContain('max-age=63072000');
  });
});

describe('Password policy for new passwords', () => {
  it('requires length, a letter and a number', () => {
    expect(MIN_PASSWORD_LENGTH).toBe(10);
    expect(passwordProblem('short1')).toMatch(/at least 10/);
    expect(passwordProblem('onlyletterspassword')).toMatch(/letter and one number/);
    expect(passwordProblem('1234567890123')).toMatch(/letter and one number/);
    expect(passwordProblem('aaaaaaaaaaaa')).not.toBeNull();
    expect(passwordProblem('x'.repeat(MAX_PASSWORD_LENGTH) + '1')).toBe('Password is too long.');
    expect(passwordProblem(undefined)).not.toBeNull();
  });

  it('accepts reasonable passwords', () => {
    expect(passwordProblem('Channel-Partner-2026')).toBeNull();
    expect(passwordProblem('correcthorse9battery')).toBeNull();
  });
});

describe('Error messages shown to users', () => {
  it('passes through our own messages but hides library / database errors', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(publicErrorMessage(new Error('This user is already a member.'), 'Failed.')).toBe('This user is already a member.');
    class PrismaClientKnownRequestError extends Error {}
    expect(publicErrorMessage(new PrismaClientKnownRequestError('Unique constraint failed on the fields: (`email`)'), 'Failed.')).toBe('Failed.');
    expect(publicErrorMessage(new TypeError('x is undefined'), 'Failed.')).toBe('Failed.');
    expect(publicErrorMessage('boom', 'Failed.')).toBe('Failed.');
    spy.mockRestore();
  });
});
