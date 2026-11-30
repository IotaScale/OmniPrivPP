import 'server-only';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';

type Db = Prisma.TransactionClient | typeof prisma;

export interface RegistrationCountry {
  id: string;
  name: string;
  iso_code: string;
}

export interface RegistrationDistributor {
  id: string;
  name: string;
}

/**
 * Distributors a partner may register under in a country: active distributor
 * organizations whose assignment for that (active) country is approved.
 * Used both to render the public form and to re-validate the submission.
 */
export async function approvedDistributorsInCountry(db: Db, countryId: string): Promise<RegistrationDistributor[]> {
  const rows = await db.distributorCountry.findMany({
    where: {
      country_id: countryId,
      status: 'approved',
      country: { is_active: true },
      distributor: { status: 'active', organization_type: 'distributor' },
    },
    select: { distributor: { select: { id: true, display_name: true } } },
    orderBy: { distributor: { display_name: 'asc' } },
  });
  return rows.map((r) => ({ id: r.distributor.id, name: r.distributor.display_name }));
}

/** Options for the public registration wizard (only public-safe fields). */
export async function loadRegistrationOptions(): Promise<{
  countries: RegistrationCountry[];
  distributorsByCountry: Record<string, RegistrationDistributor[]>;
}> {
  const [countries, approvedRows] = await Promise.all([
    prisma.country.findMany({
      where: { is_active: true },
      select: { id: true, name: true, iso_code: true },
      orderBy: { name: 'asc' },
    }),
    prisma.distributorCountry.findMany({
      where: {
        status: 'approved',
        country: { is_active: true },
        distributor: { status: 'active', organization_type: 'distributor' },
      },
      select: { country_id: true, distributor: { select: { id: true, display_name: true } } },
      orderBy: { distributor: { display_name: 'asc' } },
    }),
  ]);

  const distributorsByCountry: Record<string, RegistrationDistributor[]> = {};
  for (const row of approvedRows) {
    (distributorsByCountry[row.country_id] ??= []).push({ id: row.distributor.id, name: row.distributor.display_name });
  }
  return { countries, distributorsByCountry };
}
