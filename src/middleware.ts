import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { jwtVerify } from 'jose';
import { SUPPORT_SSO_PATH } from '@/lib/auth/support-sso-path';
import { countryManagerCanOpen, homePathForRole, isStaffRole, normalizeRole } from '@/lib/auth/roles';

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
      return NextResponse.next();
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

    return NextResponse.next();
  }

  // 2. Partner Portal routes boundary (partners and distributors)
  if (pathname.startsWith('/partner-portal')) {
    if (!role) {
      return NextResponse.redirect(new URL('/sign-in', request.url));
    }

    if (isStaff) {
      return NextResponse.redirect(new URL('/channel-admin', request.url));
    }

    return NextResponse.next();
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

  return NextResponse.next();
}

export const config = {
  matcher: [
    '/',
    '/sign-in',
    '/sign-up',
    '/partner-portal/:path*',
    '/channel-admin/:path*',
  ],
};
