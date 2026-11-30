-- Country-based distribution hierarchy (Global Admin -> Country Managers -> Distributors -> Partners / Leads).
-- Same result as prisma/migrations/20261130120000_country_distribution_hierarchy, written to be
-- idempotent so it is safe to re-run against a database built with `prisma db push`.
-- Additive only: new enums, tables, nullable columns, indexes and constraints. No existing row is
-- modified, re-assigned or deleted. The UserRole value 'channel_admin' is unchanged (Prisma maps it
-- to UserRole.global_admin), so the customer-support app keeps working.
--
-- Note: ALTER TYPE ... ADD VALUE cannot run inside an explicit transaction block on some setups;
-- run this file with psql (autocommit) or the Supabase SQL editor, not wrapped in BEGIN/COMMIT.

ALTER TYPE "UserRole" ADD VALUE IF NOT EXISTS 'country_manager';

DO $$ BEGIN CREATE TYPE "OrganizationType" AS ENUM ('partner', 'distributor');
EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN CREATE TYPE "CountryAssignmentStatus" AS ENUM ('pending', 'under_review', 'awaiting_global_admin_approval', 'approved', 'rejected', 'suspended', 'revoked');
EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN CREATE TYPE "ApprovalStepStatus" AS ENUM ('pending', 'approved', 'rejected', 'not_required');
EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN CREATE TYPE "PartnerAffiliationStatus" AS ENUM ('pending', 'approved', 'rejected', 'suspended');
EXCEPTION WHEN duplicate_object THEN null; END $$;

CREATE TABLE IF NOT EXISTS "countries" (
    "id" TEXT NOT NULL,
    "iso_code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "countries_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "country_manager_assignments" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "country_id" TEXT NOT NULL,
    "assigned_by_user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "country_manager_assignments_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "distributor_countries" (
    "id" TEXT NOT NULL,
    "distributor_organization_id" TEXT NOT NULL,
    "country_id" TEXT NOT NULL,
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "status" "CountryAssignmentStatus" NOT NULL DEFAULT 'pending',
    "requires_global_admin_approval" BOOLEAN NOT NULL DEFAULT false,
    "country_manager_status" "ApprovalStepStatus" NOT NULL DEFAULT 'pending',
    "country_manager_decided_by_user_id" TEXT,
    "country_manager_decided_at" TIMESTAMP(3),
    "global_admin_status" "ApprovalStepStatus" NOT NULL DEFAULT 'not_required',
    "global_admin_decided_by_user_id" TEXT,
    "global_admin_decided_at" TIMESTAMP(3),
    "approved_by_user_id" TEXT,
    "approved_at" TIMESTAMP(3),
    "rejection_reason" TEXT,
    "status_reason" TEXT,
    "requested_by_user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "distributor_countries_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "partner_organizations"
    ADD COLUMN IF NOT EXISTS "organization_type" "OrganizationType" NOT NULL DEFAULT 'partner',
    ADD COLUMN IF NOT EXISTS "country_id" TEXT,
    ADD COLUMN IF NOT EXISTS "distributor_organization_id" TEXT,
    ADD COLUMN IF NOT EXISTS "affiliation_status" "PartnerAffiliationStatus",
    ADD COLUMN IF NOT EXISTS "affiliation_requested_at" TIMESTAMP(3),
    ADD COLUMN IF NOT EXISTS "affiliation_decided_by_user_id" TEXT,
    ADD COLUMN IF NOT EXISTS "affiliation_decided_at" TIMESTAMP(3),
    ADD COLUMN IF NOT EXISTS "affiliation_rejection_reason" TEXT;

ALTER TABLE "deal_registrations"
    ADD COLUMN IF NOT EXISTS "country_id" TEXT,
    ADD COLUMN IF NOT EXISTS "distributor_organization_id" TEXT;

ALTER TABLE "leads"
    ADD COLUMN IF NOT EXISTS "country_id" TEXT,
    ADD COLUMN IF NOT EXISTS "distributor_organization_id" TEXT,
    ADD COLUMN IF NOT EXISTS "owner_organization_id" TEXT,
    ADD COLUMN IF NOT EXISTS "created_by_user_id" TEXT,
    ADD COLUMN IF NOT EXISTS "assigned_to_user_id" TEXT;

ALTER TABLE "audit_events" ADD COLUMN IF NOT EXISTS "country_id" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "countries_iso_code_key" ON "countries"("iso_code");
CREATE UNIQUE INDEX IF NOT EXISTS "countries_name_key" ON "countries"("name");
CREATE INDEX IF NOT EXISTS "countries_is_active_idx" ON "countries"("is_active");
CREATE INDEX IF NOT EXISTS "country_manager_assignments_country_id_idx" ON "country_manager_assignments"("country_id");
CREATE UNIQUE INDEX IF NOT EXISTS "country_manager_assignments_user_id_country_id_key" ON "country_manager_assignments"("user_id", "country_id");
CREATE INDEX IF NOT EXISTS "distributor_countries_country_id_status_idx" ON "distributor_countries"("country_id", "status");
CREATE INDEX IF NOT EXISTS "distributor_countries_status_idx" ON "distributor_countries"("status");
CREATE UNIQUE INDEX IF NOT EXISTS "distributor_countries_distributor_organization_id_country_i_key" ON "distributor_countries"("distributor_organization_id", "country_id");
CREATE INDEX IF NOT EXISTS "users_role_idx" ON "users"("role");
CREATE INDEX IF NOT EXISTS "partner_organizations_organization_type_idx" ON "partner_organizations"("organization_type");
CREATE INDEX IF NOT EXISTS "partner_organizations_country_id_idx" ON "partner_organizations"("country_id");
CREATE INDEX IF NOT EXISTS "partner_organizations_distributor_organization_id_country_i_idx" ON "partner_organizations"("distributor_organization_id", "country_id");
CREATE INDEX IF NOT EXISTS "partner_organizations_affiliation_status_idx" ON "partner_organizations"("affiliation_status");
CREATE INDEX IF NOT EXISTS "deal_registrations_country_id_idx" ON "deal_registrations"("country_id");
CREATE INDEX IF NOT EXISTS "deal_registrations_distributor_organization_id_idx" ON "deal_registrations"("distributor_organization_id");
CREATE INDEX IF NOT EXISTS "leads_country_id_idx" ON "leads"("country_id");
CREATE INDEX IF NOT EXISTS "leads_distributor_organization_id_idx" ON "leads"("distributor_organization_id");
CREATE INDEX IF NOT EXISTS "leads_owner_organization_id_idx" ON "leads"("owner_organization_id");
CREATE INDEX IF NOT EXISTS "audit_events_country_id_idx" ON "audit_events"("country_id");

DO $$ BEGIN ALTER TABLE "country_manager_assignments" ADD CONSTRAINT "country_manager_assignments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN ALTER TABLE "country_manager_assignments" ADD CONSTRAINT "country_manager_assignments_country_id_fkey" FOREIGN KEY ("country_id") REFERENCES "countries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN ALTER TABLE "country_manager_assignments" ADD CONSTRAINT "country_manager_assignments_assigned_by_user_id_fkey" FOREIGN KEY ("assigned_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN ALTER TABLE "distributor_countries" ADD CONSTRAINT "distributor_countries_distributor_organization_id_fkey" FOREIGN KEY ("distributor_organization_id") REFERENCES "partner_organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN ALTER TABLE "distributor_countries" ADD CONSTRAINT "distributor_countries_country_id_fkey" FOREIGN KEY ("country_id") REFERENCES "countries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN ALTER TABLE "distributor_countries" ADD CONSTRAINT "distributor_countries_country_manager_decided_by_user_id_fkey" FOREIGN KEY ("country_manager_decided_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN ALTER TABLE "distributor_countries" ADD CONSTRAINT "distributor_countries_global_admin_decided_by_user_id_fkey" FOREIGN KEY ("global_admin_decided_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN ALTER TABLE "distributor_countries" ADD CONSTRAINT "distributor_countries_approved_by_user_id_fkey" FOREIGN KEY ("approved_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN ALTER TABLE "distributor_countries" ADD CONSTRAINT "distributor_countries_requested_by_user_id_fkey" FOREIGN KEY ("requested_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN ALTER TABLE "partner_organizations" ADD CONSTRAINT "partner_organizations_country_id_fkey" FOREIGN KEY ("country_id") REFERENCES "countries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN ALTER TABLE "partner_organizations" ADD CONSTRAINT "partner_organizations_distributor_organization_id_fkey" FOREIGN KEY ("distributor_organization_id") REFERENCES "partner_organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN ALTER TABLE "partner_organizations" ADD CONSTRAINT "partner_organizations_distributor_organization_id_country__fkey" FOREIGN KEY ("distributor_organization_id", "country_id") REFERENCES "distributor_countries"("distributor_organization_id", "country_id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN ALTER TABLE "partner_organizations" ADD CONSTRAINT "partner_organizations_affiliation_decided_by_user_id_fkey" FOREIGN KEY ("affiliation_decided_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN ALTER TABLE "deal_registrations" ADD CONSTRAINT "deal_registrations_country_id_fkey" FOREIGN KEY ("country_id") REFERENCES "countries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN ALTER TABLE "deal_registrations" ADD CONSTRAINT "deal_registrations_distributor_organization_id_fkey" FOREIGN KEY ("distributor_organization_id") REFERENCES "partner_organizations"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN ALTER TABLE "leads" ADD CONSTRAINT "leads_country_id_fkey" FOREIGN KEY ("country_id") REFERENCES "countries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN ALTER TABLE "leads" ADD CONSTRAINT "leads_distributor_organization_id_fkey" FOREIGN KEY ("distributor_organization_id") REFERENCES "partner_organizations"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN ALTER TABLE "leads" ADD CONSTRAINT "leads_owner_organization_id_fkey" FOREIGN KEY ("owner_organization_id") REFERENCES "partner_organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN ALTER TABLE "leads" ADD CONSTRAINT "leads_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN ALTER TABLE "leads" ADD CONSTRAINT "leads_assigned_to_user_id_fkey" FOREIGN KEY ("assigned_to_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_country_id_fkey" FOREIGN KEY ("country_id") REFERENCES "countries"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN ALTER TABLE "partner_organizations" ADD CONSTRAINT "partner_organizations_distributor_requires_country_chk" CHECK ("distributor_organization_id" IS NULL OR "country_id" IS NOT NULL);
EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN ALTER TABLE "partner_organizations" ADD CONSTRAINT "partner_organizations_not_own_distributor_chk" CHECK ("distributor_organization_id" IS NULL OR "distributor_organization_id" <> "id");
EXCEPTION WHEN duplicate_object THEN null; END $$;

-- ISO 3166-1 reference rows (generated by scripts/print-country-seed-sql.ts).
INSERT INTO "countries" ("id", "iso_code", "name", "is_active", "created_at", "updated_at") VALUES
  ('ctry_ad', 'AD', 'Andorra', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_ae', 'AE', 'United Arab Emirates', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_af', 'AF', 'Afghanistan', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_ag', 'AG', 'Antigua and Barbuda', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_ai', 'AI', 'Anguilla', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_al', 'AL', 'Albania', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_am', 'AM', 'Armenia', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_ao', 'AO', 'Angola', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_aq', 'AQ', 'Antarctica', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_ar', 'AR', 'Argentina', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_as', 'AS', 'American Samoa', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_at', 'AT', 'Austria', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_au', 'AU', 'Australia', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_aw', 'AW', 'Aruba', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_ax', 'AX', 'Åland Islands', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_az', 'AZ', 'Azerbaijan', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_ba', 'BA', 'Bosnia and Herzegovina', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_bb', 'BB', 'Barbados', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_bd', 'BD', 'Bangladesh', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_be', 'BE', 'Belgium', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_bf', 'BF', 'Burkina Faso', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_bg', 'BG', 'Bulgaria', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_bh', 'BH', 'Bahrain', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_bi', 'BI', 'Burundi', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_bj', 'BJ', 'Benin', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_bl', 'BL', 'Saint Barthélemy', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_bm', 'BM', 'Bermuda', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_bn', 'BN', 'Brunei Darussalam', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_bo', 'BO', 'Bolivia', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_bq', 'BQ', 'Bonaire, Sint Eustatius and Saba', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_br', 'BR', 'Brazil', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_bs', 'BS', 'Bahamas', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_bt', 'BT', 'Bhutan', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_bv', 'BV', 'Bouvet Island', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_bw', 'BW', 'Botswana', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_by', 'BY', 'Belarus', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_bz', 'BZ', 'Belize', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_ca', 'CA', 'Canada', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_cc', 'CC', 'Cocos (Keeling) Islands', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_cd', 'CD', 'Congo, Democratic Republic of the', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_cf', 'CF', 'Central African Republic', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_cg', 'CG', 'Congo', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_ch', 'CH', 'Switzerland', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_ci', 'CI', 'Côte d''Ivoire', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_ck', 'CK', 'Cook Islands', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_cl', 'CL', 'Chile', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_cm', 'CM', 'Cameroon', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_cn', 'CN', 'China', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_co', 'CO', 'Colombia', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_cr', 'CR', 'Costa Rica', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_cu', 'CU', 'Cuba', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_cv', 'CV', 'Cabo Verde', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_cw', 'CW', 'Curaçao', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_cx', 'CX', 'Christmas Island', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_cy', 'CY', 'Cyprus', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_cz', 'CZ', 'Czechia', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_de', 'DE', 'Germany', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_dj', 'DJ', 'Djibouti', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_dk', 'DK', 'Denmark', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_dm', 'DM', 'Dominica', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_do', 'DO', 'Dominican Republic', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_dz', 'DZ', 'Algeria', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_ec', 'EC', 'Ecuador', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_ee', 'EE', 'Estonia', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_eg', 'EG', 'Egypt', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_eh', 'EH', 'Western Sahara', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_er', 'ER', 'Eritrea', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_es', 'ES', 'Spain', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_et', 'ET', 'Ethiopia', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_fi', 'FI', 'Finland', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_fj', 'FJ', 'Fiji', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_fk', 'FK', 'Falkland Islands (Malvinas)', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_fm', 'FM', 'Micronesia', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_fo', 'FO', 'Faroe Islands', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_fr', 'FR', 'France', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_ga', 'GA', 'Gabon', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_gb', 'GB', 'United Kingdom', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_gd', 'GD', 'Grenada', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_ge', 'GE', 'Georgia', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_gf', 'GF', 'French Guiana', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_gg', 'GG', 'Guernsey', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_gh', 'GH', 'Ghana', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_gi', 'GI', 'Gibraltar', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_gl', 'GL', 'Greenland', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_gm', 'GM', 'Gambia', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_gn', 'GN', 'Guinea', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_gp', 'GP', 'Guadeloupe', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_gq', 'GQ', 'Equatorial Guinea', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_gr', 'GR', 'Greece', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_gs', 'GS', 'South Georgia and the South Sandwich Islands', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_gt', 'GT', 'Guatemala', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_gu', 'GU', 'Guam', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_gw', 'GW', 'Guinea-Bissau', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_gy', 'GY', 'Guyana', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_hk', 'HK', 'Hong Kong', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_hm', 'HM', 'Heard Island and McDonald Islands', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_hn', 'HN', 'Honduras', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_hr', 'HR', 'Croatia', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_ht', 'HT', 'Haiti', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_hu', 'HU', 'Hungary', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_id', 'ID', 'Indonesia', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_ie', 'IE', 'Ireland', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_il', 'IL', 'Israel', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_im', 'IM', 'Isle of Man', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_in', 'IN', 'India', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_io', 'IO', 'British Indian Ocean Territory', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_iq', 'IQ', 'Iraq', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_ir', 'IR', 'Iran', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_is', 'IS', 'Iceland', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_it', 'IT', 'Italy', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_je', 'JE', 'Jersey', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_jm', 'JM', 'Jamaica', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_jo', 'JO', 'Jordan', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_jp', 'JP', 'Japan', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_ke', 'KE', 'Kenya', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_kg', 'KG', 'Kyrgyzstan', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_kh', 'KH', 'Cambodia', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_ki', 'KI', 'Kiribati', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_km', 'KM', 'Comoros', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_kn', 'KN', 'Saint Kitts and Nevis', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_kp', 'KP', 'Korea, Democratic People''s Republic of', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_kr', 'KR', 'Korea, Republic of', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_kw', 'KW', 'Kuwait', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_ky', 'KY', 'Cayman Islands', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_kz', 'KZ', 'Kazakhstan', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_la', 'LA', 'Lao People''s Democratic Republic', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_lb', 'LB', 'Lebanon', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_lc', 'LC', 'Saint Lucia', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_li', 'LI', 'Liechtenstein', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_lk', 'LK', 'Sri Lanka', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_lr', 'LR', 'Liberia', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_ls', 'LS', 'Lesotho', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_lt', 'LT', 'Lithuania', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_lu', 'LU', 'Luxembourg', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_lv', 'LV', 'Latvia', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_ly', 'LY', 'Libya', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_ma', 'MA', 'Morocco', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_mc', 'MC', 'Monaco', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_md', 'MD', 'Moldova', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_me', 'ME', 'Montenegro', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_mf', 'MF', 'Saint Martin (French part)', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_mg', 'MG', 'Madagascar', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_mh', 'MH', 'Marshall Islands', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_mk', 'MK', 'North Macedonia', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_ml', 'ML', 'Mali', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_mm', 'MM', 'Myanmar', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_mn', 'MN', 'Mongolia', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_mo', 'MO', 'Macao', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_mp', 'MP', 'Northern Mariana Islands', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_mq', 'MQ', 'Martinique', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_mr', 'MR', 'Mauritania', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_ms', 'MS', 'Montserrat', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_mt', 'MT', 'Malta', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_mu', 'MU', 'Mauritius', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_mv', 'MV', 'Maldives', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_mw', 'MW', 'Malawi', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_mx', 'MX', 'Mexico', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_my', 'MY', 'Malaysia', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_mz', 'MZ', 'Mozambique', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_na', 'NA', 'Namibia', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_nc', 'NC', 'New Caledonia', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_ne', 'NE', 'Niger', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_nf', 'NF', 'Norfolk Island', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_ng', 'NG', 'Nigeria', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_ni', 'NI', 'Nicaragua', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_nl', 'NL', 'Netherlands', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_no', 'NO', 'Norway', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_np', 'NP', 'Nepal', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_nr', 'NR', 'Nauru', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_nu', 'NU', 'Niue', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_nz', 'NZ', 'New Zealand', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_om', 'OM', 'Oman', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_pa', 'PA', 'Panama', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_pe', 'PE', 'Peru', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_pf', 'PF', 'French Polynesia', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_pg', 'PG', 'Papua New Guinea', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_ph', 'PH', 'Philippines', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_pk', 'PK', 'Pakistan', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_pl', 'PL', 'Poland', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_pm', 'PM', 'Saint Pierre and Miquelon', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_pn', 'PN', 'Pitcairn', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_pr', 'PR', 'Puerto Rico', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_ps', 'PS', 'Palestine, State of', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_pt', 'PT', 'Portugal', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_pw', 'PW', 'Palau', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_py', 'PY', 'Paraguay', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_qa', 'QA', 'Qatar', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_re', 'RE', 'Réunion', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_ro', 'RO', 'Romania', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_rs', 'RS', 'Serbia', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_ru', 'RU', 'Russian Federation', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_rw', 'RW', 'Rwanda', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_sa', 'SA', 'Saudi Arabia', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_sb', 'SB', 'Solomon Islands', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_sc', 'SC', 'Seychelles', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_sd', 'SD', 'Sudan', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_se', 'SE', 'Sweden', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_sg', 'SG', 'Singapore', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_sh', 'SH', 'Saint Helena, Ascension and Tristan da Cunha', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_si', 'SI', 'Slovenia', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_sj', 'SJ', 'Svalbard and Jan Mayen', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_sk', 'SK', 'Slovakia', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_sl', 'SL', 'Sierra Leone', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_sm', 'SM', 'San Marino', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_sn', 'SN', 'Senegal', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_so', 'SO', 'Somalia', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_sr', 'SR', 'Suriname', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_ss', 'SS', 'South Sudan', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_st', 'ST', 'Sao Tome and Principe', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_sv', 'SV', 'El Salvador', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_sx', 'SX', 'Sint Maarten (Dutch part)', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_sy', 'SY', 'Syrian Arab Republic', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_sz', 'SZ', 'Eswatini', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_tc', 'TC', 'Turks and Caicos Islands', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_td', 'TD', 'Chad', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_tf', 'TF', 'French Southern Territories', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_tg', 'TG', 'Togo', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_th', 'TH', 'Thailand', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_tj', 'TJ', 'Tajikistan', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_tk', 'TK', 'Tokelau', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_tl', 'TL', 'Timor-Leste', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_tm', 'TM', 'Turkmenistan', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_tn', 'TN', 'Tunisia', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_to', 'TO', 'Tonga', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_tr', 'TR', 'Türkiye', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_tt', 'TT', 'Trinidad and Tobago', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_tv', 'TV', 'Tuvalu', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_tw', 'TW', 'Taiwan', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_tz', 'TZ', 'Tanzania', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_ua', 'UA', 'Ukraine', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_ug', 'UG', 'Uganda', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_um', 'UM', 'United States Minor Outlying Islands', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_us', 'US', 'United States', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_uy', 'UY', 'Uruguay', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_uz', 'UZ', 'Uzbekistan', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_va', 'VA', 'Holy See (Vatican City State)', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_vc', 'VC', 'Saint Vincent and the Grenadines', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_ve', 'VE', 'Venezuela', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_vg', 'VG', 'Virgin Islands (British)', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_vi', 'VI', 'Virgin Islands (U.S.)', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_vn', 'VN', 'Viet Nam', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_vu', 'VU', 'Vanuatu', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_wf', 'WF', 'Wallis and Futuna', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_ws', 'WS', 'Samoa', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_ye', 'YE', 'Yemen', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_yt', 'YT', 'Mayotte', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_za', 'ZA', 'South Africa', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_zm', 'ZM', 'Zambia', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ctry_zw', 'ZW', 'Zimbabwe', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("iso_code") DO NOTHING;
