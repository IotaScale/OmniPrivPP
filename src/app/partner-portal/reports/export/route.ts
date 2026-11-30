import { NextResponse } from 'next/server';
import { requireDistributorSession } from '@/lib/hierarchy/portal-context';
import { partnerPerformance, toCsv } from '@/lib/hierarchy/analytics';
import { logAuditEvent } from '@/lib/audit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /partner-portal/reports/export: the distributor's partner performance in its active country. */
export async function GET() {
  const ctx = await requireDistributorSession();
  const scope = ctx.scope as Extract<typeof ctx.scope, { kind: 'distributor' }>;
  const rows = await partnerPerformance(scope);

  await logAuditEvent({
    actorUserId: ctx.session.userId,
    partnerOrgId: ctx.session.partnerOrgId,
    countryId: ctx.activeCountry.id,
    entityType: 'report',
    entityId: 'partner_performance',
    eventType: 'report.exported',
    metadata: { rows: rows.length },
  });

  const csv = toCsv(
    ['Partner', 'Leads', 'Deals', 'Open pipeline (USD)', 'Won (USD)', 'Won deals'],
    rows.map((r) => [r.name, r.leads, r.deals, r.pipelineValue, r.wonValue, r.wonDeals])
  );
  const date = new Date().toISOString().slice(0, 10);
  return new NextResponse(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="omnipriv-partners-${ctx.activeCountry.iso_code}-${date}.csv"`,
      'Cache-Control': 'no-store',
    },
  });
}
