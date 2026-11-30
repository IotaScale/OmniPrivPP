import React from 'react';
import Link from 'next/link';
import { BarChart3 } from 'lucide-react';
import type { PerformanceRow } from '@/lib/hierarchy/analytics';
import { DataTable, EmptyState, formatMoney, tdClass, thClass } from './ui';

/** Country-wise / distributor-wise / partner-wise performance table (live figures). */
export function PerformanceTable({
  rows,
  entityLabel,
  hrefFor,
  showDistributors = false,
  showPartners = true,
  emptyText,
  limit,
}: {
  rows: PerformanceRow[];
  entityLabel: string;
  hrefFor?: (row: PerformanceRow) => string;
  showDistributors?: boolean;
  showPartners?: boolean;
  emptyText: string;
  limit?: number;
}) {
  if (rows.length === 0) {
    return <EmptyState icon={BarChart3} title="No activity yet" description={emptyText} />;
  }
  const visible = limit ? rows.slice(0, limit) : rows;
  return (
    <DataTable
      head={
        <>
          <th className={thClass}>{entityLabel}</th>
          {showDistributors && <th className={`${thClass} text-right`}>Distributors</th>}
          {showPartners && <th className={`${thClass} text-right`}>Partners</th>}
          <th className={`${thClass} text-right`}>Leads</th>
          <th className={`${thClass} text-right`}>Deals</th>
          <th className={`${thClass} text-right`}>Open pipeline</th>
          <th className={`${thClass} text-right`}>Won</th>
        </>
      }
    >
      {visible.map((r) => (
        <tr key={r.id} className="hover:bg-slate-800/40 transition-colors">
          <td className={`${tdClass} font-semibold text-slate-100`}>
            {hrefFor ? (
              <Link href={hrefFor(r)} className="hover:text-cyan-400 hover:underline underline-offset-2">
                {r.name}
              </Link>
            ) : (
              r.name
            )}
          </td>
          {showDistributors && <td className={`${tdClass} text-right tabular-nums`}>{r.distributors ?? 0}</td>}
          {showPartners && <td className={`${tdClass} text-right tabular-nums`}>{r.partners}</td>}
          <td className={`${tdClass} text-right tabular-nums`}>{r.leads}</td>
          <td className={`${tdClass} text-right tabular-nums`}>{r.deals}</td>
          <td className={`${tdClass} text-right tabular-nums`}>{formatMoney(r.pipelineValue)}</td>
          <td className={`${tdClass} text-right tabular-nums`}>
            {formatMoney(r.wonValue)}
            {r.wonDeals > 0 && <span className="text-slate-500"> ({r.wonDeals})</span>}
          </td>
        </tr>
      ))}
    </DataTable>
  );
}
