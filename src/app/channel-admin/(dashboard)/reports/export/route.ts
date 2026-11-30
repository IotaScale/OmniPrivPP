import { NextRequest, NextResponse } from 'next/server';
import { requireStaffSession } from '@/lib/auth/session';
import { logAuditEvent } from '@/lib/audit';
import { countryPerformance, distributorPerformance, toCsv } from '@/lib/hierarchy/analytics';
import { narrowToCountry } from '@/lib/hierarchy/scope';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /channel-admin/reports/export?type=countries|distributors[&country=]
 * CSV export of the same scoped figures the Reports page shows. The scope
 * comes from the staff session; the country parameter can only narrow it.
 */
export async function GET(request: NextRequest) {
  const staff = await requireStaffSession();
  const type = request.nextUrl.searchParams.get('type');
  const country = request.nextUrl.searchParams.get('country');
  if (type !== 'countries' && type !== 'distributors') {
    return NextResponse.json({ error: 'Unknown export type.' }, { status: 400 });
  }
  const scope = narrowToCountry(staff.scope, country);
  const rows = type === 'countries' ? await countryPerformance(scope) : await distributorPerformance(scope);

  const header =
    type === 'countries'
      ? ['Country', 'Distributors', 'Partners', 'Leads', 'Deals', 'Open pipeline (USD)', 'Won (USD)', 'Won deals']
      : ['Distributor', 'Partners', 'Leads', 'Deals', 'Open pipeline (USD)', 'Won (USD)', 'Won deals'];
  const body = rows.map((r) =>
    type === 'countries'
      ? [r.name, r.distributors ?? 0, r.partners, r.leads, r.deals, r.pipelineValue, r.wonValue, r.wonDeals]
      : [r.name, r.partners, r.leads, r.deals, r.pipelineValue, r.wonValue, r.wonDeals]
  );

  await logAuditEvent({
    actorUserId: staff.session.userId,
    entityType: 'report',
    entityId: type,
    eventType: 'report.exported',
    countryId: country && scope.kind === 'country' && scope.countryIds.length === 1 ? scope.countryIds[0] : null,
    metadata: { type, rows: rows.length, scope: staff.isGlobalAdmin ? 'global' : 'country' },
  });

  const date = new Date().toISOString().slice(0, 10);
  return new NextResponse(toCsv(header, body), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="omnipriv-${type}-${date}.csv"`,
      'Cache-Control': 'no-store',
    },
  });
}
