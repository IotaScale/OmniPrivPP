/**
 * Prints the idempotent INSERT for the ISO 3166 reference rows used by the
 * country_distribution_hierarchy migration. Reference data only.
 *   npx tsx scripts/print-country-seed-sql.ts
 */
import { ISO_3166_COUNTRIES, countryIdForIso } from '../src/lib/countries/iso-3166';

const q = (s: string) => `'${s.replace(/'/g, "''")}'`;
const rows = ISO_3166_COUNTRIES.map(
  ([code, name]) => `  (${q(countryIdForIso(code))}, ${q(code)}, ${q(name)}, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`
);
console.log(
  `INSERT INTO "countries" ("id", "iso_code", "name", "is_active", "created_at", "updated_at") VALUES\n${rows.join(',\n')}\nON CONFLICT ("iso_code") DO NOTHING;`
);
