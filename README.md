# OmniPriv Channel Partner Portal

A production-quality B2B Channel Partner Portal inspired by enterprise operational models (such as the Kaspersky Partner Portal). 

This portal enables authorized partner companies to register customer opportunities for OmniPriv PAM, track deal approvals and protection status, work inbound leads assigned by OmniPriv, and manage commercial renewals and enablement resources—with strict tenant isolation and zero exposure of PAM customer secrets or infrastructure.

OmniPriv Channel Administrators operate through a dedicated, isolated management console at `/channel-admin` to review deals, detect and resolve domain conflicts, grant 90-day deal protections, route leads, and monitor channel operations.

---

## Tech Stack

- **Framework**: [Next.js 16](https://nextjs.org/) (App Router, React 19, Server Components & Server Actions)
- **Language**: TypeScript (strict mode)
- **Database**: PostgreSQL (v16+)
- **ORM**: [Prisma ORM](https://www.prisma.io/) with migrations
- **Authentication**: Secure HTTP-only cookie sessions with AES-256-GCM / Jose signed tokens and Argon2id password hashing
- **Styling**: Tailwind CSS (dark navy/graphite palette, subtle cyan/blue accents)
- **Validation**: Zod + React Hook Form
- **Testing**: Vitest for unit tests, Playwright for end-to-end flows

---

## Getting Started

### 1. Prerequisites

- **Node.js**: v20 or v22+
- **PostgreSQL**: v16+ (running locally or via Docker Compose)
- **npm** or **pnpm**

### 2. Environment Setup

Copy `.env.example` to `.env`:

```bash
cp .env.example .env
```

Ensure your PostgreSQL connection string and Channel Admin seed variables are configured:

```env
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/omnipriv_partner?schema=public"
SESSION_SECRET="generate-a-strong-32-byte-secret-for-omnipriv-portal"
CHANNEL_ADMIN_EMAIL="admin@omnipriv.internal"
CHANNEL_ADMIN_PASSWORD="YourSecurePasswordHere!"
CHANNEL_ADMIN_NAME="OmniPriv Channel Operations"
```

### 3. Database Migration & Seed

Run the migrations and initialize the idempotent seed:

```bash
npx prisma db push
npm run db:seed
```

The seed script idempotently creates the initial Global Admin account (formerly "Channel Admin") from the environment variables without hardcoded credentials, and adds the ISO 3166 country reference rows.

**Upgrading an existing database** (built with `db push`, like production): apply the additive, idempotent script once, then deploy the code:

```bash
psql "$DIRECT_URL" -f scripts/sql/country_distribution_hierarchy.sql
```

It matches `prisma/migrations/20261130120000_country_distribution_hierarchy` (new enums, tables and nullable columns, country reference rows; no existing row is changed). Run it with autocommit (not inside `BEGIN … COMMIT`) because it adds an enum value.

### 4. Running the Development Server

```bash
npm run dev
```

The portal will be accessible at:
- **Partner Portal**: [http://localhost:3000/sign-in](http://localhost:3000/sign-in) or [http://localhost:3000/sign-up](http://localhost:3000/sign-up)
- **Admin Console** (Global Admins and Country Managers): [http://localhost:3000/channel-admin/login](http://localhost:3000/channel-admin/login)

---

## Offline Licenses for OmniPrive

OmniPrive organizations can use **Online** validation (the `LIC-…` key, checked
through `POST /api/licenses/verify`) or **Offline** validation, for customer
servers without internet access.

For offline organizations, **Generate** in `/channel-admin/licenses` also shows
an *offline license*: a JWT signed (ES256) with `OFFLINE_LICENSE_SIGNING_KEY`.
The **Offline** button on an active license copies it again, for example after
a renewal. Paste it into OmniPrive's *Assign License* dialog (or the server
configuration). OmniPrive verifies it locally with the matching public key, so
the customer can check the license but cannot create or edit one.

- Only Global Admins can issue offline licenses; each issue is audited
  (`PRODUCT_LICENSE_OFFLINE_ISSUED`) without the token itself.
- When `OFFLINE_LICENSE_SIGNING_KEY` is empty, license generation behaves
  exactly as before.

## Distribution Hierarchy

```
Global Admin ─┬─ Country Managers (one or more countries each)
              └─ Distributors (one account, many countries, each country approved separately)
                    ├─ Partners (register under an approved distributor in their country)
                    └─ Leads / deal registrations (stamped with country + distributor)
```

| Role | Where | Sees |
|------|-------|------|
| Global Admin (`users.role = 'channel_admin'`, `UserRole.global_admin` in code) | `/channel-admin/*` | Everything; creates country managers, manages countries, final say on multi-country distributors, overrides, audit log |
| Country Manager (`country_manager`) | `/channel-admin` (dashboard, distributors, partners, approvals, leads, deals, reports, notifications) | Only assigned countries |
| Distributor (organization type `distributor`) | `/partner-portal` with a country selector | Its own records and its partners' records in the selected approved country |
| Partner | `/partner-portal` | Its own records; workspace opens after its distributor approves it |

Approval flow for a distributor's country: `pending → (under review) → approved` by the country manager; additional countries go `pending → awaiting Global Admin approval → approved`. Suspending, rejecting or revoking one country never affects the others. Records created before the hierarchy are listed at `/channel-admin/assignments` for a Global Admin to assign; nothing is assigned automatically.

---

## Security Model & Tenant Isolation

1. **Automatic Partner Provisioning**: When a new partner registers via `/sign-up`, a database transaction creates their `partner_organization`, owner `user`, `partner_membership` (`partner_owner`), assigns the `Registered` tier, and creates an audit event before signing them in. Partners registered under a distributor see an "awaiting approval" page until that distributor approves them; distributors work only in approved countries; partners in a country without a distributor keep the direct, immediate workspace.
2. **Strict Server-Side Derivation**: Scope is never inferred from request bodies or URL parameters; queries filter on the server-authenticated organization, and on country / distributor scopes re-read from the database (`src/lib/hierarchy/scope.ts`).
3. **Admin Isolation**: Admin console routes (`/channel-admin/*`) are protected by server-side middleware and layout guards. Any partner attempting to access `/channel-admin` is served a customized in-app 403 screen.
4. **90-Day Deal Protection**: Deal registrations submit into `awaiting_approval`. Approval grants a strict 90-day protection window (`protection_starts_at` to `protection_expires_at`).
5. **Domain Conflict Detection**: Customer domains are normalized server-side to detect existing active or protected deals across the channel.
6. **Immutable Audit Events**: All state transitions (deal submission, approval, decline, lead assignment, lead conversion) record an immutable `AuditEvent`.

---

## Running Tests

Run Vitest unit tests:

```bash
npm test
```

The database integration suites are opt-in and must point at a disposable **local** database (the hierarchy suite refuses any non-localhost `DATABASE_URL` and removes the records it creates):

```bash
RUN_DB_INTEGRATION_TESTS=1 DATABASE_URL=postgresql://postgres@localhost:5432/omnipriv_test DIRECT_URL=postgresql://postgres@localhost:5432/omnipriv_test npx vitest run src/tests/integration/hierarchy-workflow.test.ts
```
