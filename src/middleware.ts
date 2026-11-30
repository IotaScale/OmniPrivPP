import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { jwtVerify } from 'jose';
import { SUPPORT_SSO_PATH } from '@/lib/auth/support-sso-path';
import { countryManagerCanOpen, homePathForRole, isStaffRole, normalizeRole } from '@/lib/auth/roles';
import { buildContentSecurityPolicy } from '@/lib/security/csp';

const SESSION_COOKIE_NAME = 'omnipriv_pp_session';

function getSecretKey(): Uint8Array {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) {
    // Never sign or accept sessions with a guessable key in production.
    if (process.env.NODE_ENV === 'production') {
      throw new Error('SESSION_SECRET must be set to at least 32 characters.');
    }
    return new TextEncoder().encode('omnipriv-fallback-development-secret-minimum-32-chars');
  }
  return new TextEncoder().encode(secret);
}

/**
 * Let the request through with a per-request CSP nonce. Next.js reads the
 * nonce from the request's Content-Security-Policy header and applies it to
 * its own scripts; the root layout applies it to the theme script.
 */
function nextWithSecurityHeaders(request: NextRequest): NextResponse {
  const nonce = btoa(crypto.randomUUID());
  const csp = buildContentSecurityPolicy(nonce, process.env.NODE_ENV !== 'production');
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('Content-Security-Policy', csp);
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set('Content-Security-Policy', csp);
  return response;
}

/*
 * First line of defence only: it routes by the role in the signed token.
 * Every page and server action re-checks the user, role, organization and
 * country assignments against the database.
 */
export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;

  let sessionPayload: Record<string, unknown> | null = null;

  if (token) {
    try {
      const secret = getSecretKey();
      const { payload } = await jwtVerify(token, secret, { algorithms: ['HS256'] });
      sessionPayload = payload;
    } catch {
      // Invalid/expired token
      sessionPayload = null;
    }
  }

  // Tokens issued before the Global Admin rename carry 'channel_admin'.
  const role = sessionPayload ? normalizeRole(sessionPayload.role) : null;
  const isStaff = isStaffRole(role);

  // 1. Internal console boundary (Global Admins and Country Managers)
  if (pathname.startsWith('/channel-admin')) {
    // Allow public access to login and 403 screen
    if (
      pathname === '/channel-admin/login' ||
      pathname === '/channel-admin/access-denied'
    ) {
      if (isStaff && pathname === '/channel-admin/login') {
        return NextResponse.redirect(new URL('/channel-admin', request.url));
      }
      return nextWithSecurityHeaders(request);
    }

    if (!role) {
      return NextResponse.redirect(new URL('/channel-admin/login', request.url));
    }

    if (!isStaff) {
      return NextResponse.redirect(new URL('/channel-admin/access-denied', request.url));
    }

    // Country managers only see their sections; the rest is Global Admin only.
    if (role === 'country_manager' && !countryManagerCanOpen(pathname)) {
      return NextResponse.redirect(new URL('/channel-admin/access-denied', request.url));
    }

    return nextWithSecurityHeaders(request);
  }

  // 2. Partner Portal routes boundary (partners and distributors)
  if (pathname.startsWith('/partner-portal')) {
    if (!role) {
      return NextResponse.redirect(new URL('/sign-in', request.url));
    }

    if (isStaff) {
      return NextResponse.redirect(new URL('/channel-admin', request.url));
    }

    return nextWithSecurityHeaders(request);
  }

  // 3. Auth pages (sign-in, sign-up) for already logged-in users
  if (pathname === '/sign-in' || pathname === '/sign-up') {
    if (role) {
      const next = request.nextUrl.searchParams.get('next');
      if (
        role === 'partner_user' &&
        next &&
        (next === SUPPORT_SSO_PATH || next.startsWith(`${SUPPORT_SSO_PATH}?`))
      ) {
        return NextResponse.redirect(new URL(next, request.url));
      }
      return NextResponse.redirect(new URL(homePathForRole(role), request.url));
    }
  }

  // 4. Root path redirect
  if (pathname === '/') {
    if (role) {
      return NextResponse.redirect(new URL(homePathForRole(role), request.url));
    }
    return NextResponse.redirect(new URL('/sign-in', request.url));
  }

  return nextWithSecurityHeaders(request);
}

export const config = {
  matcher: [
    /*
     * Every page (so each one gets a CSP nonce), except API routes, Next.js
     * static assets, files with an extension, and link prefetches.
     */
    {
      source: '/((?!api|_next/static|_next/image|favicon\\.ico|.*\\.[a-zA-Z0-9]+$).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
};
