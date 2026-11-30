import { NextRequest, NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/auth/session-expired[?to=console]
 * Ends a session that no longer matches its account (for example after a
 * password reset) and sends the user to the right sign-in page. Page guards
 * redirect here because only a route handler can delete the cookie.
 */
export async function GET(request: NextRequest) {
  const target = request.nextUrl.searchParams.get('to') === 'console' ? '/channel-admin/login' : '/sign-in';
  const response = NextResponse.redirect(new URL(`${target}?expired=1`, request.url), 303);
  response.cookies.delete('omnipriv_pp_session');
  response.cookies.delete('omnipriv_pp_country');
  response.headers.set('Cache-Control', 'no-store');
  return response;
}
