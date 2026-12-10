import 'server-only';
import { importPKCS8, SignJWT, type KeyLike } from 'jose';

/**
 * Offline license tokens for OmniPrive organizations that validate their
 * license without internet access.
 *
 * The Partner Portal signs a JWT (ES256) with its PRIVATE key. OmniPrive has
 * only the matching PUBLIC key, built into its code, so a customer can check
 * the license on their own server but can never create or edit one.
 *
 * Must stay in sync with OmniPrive's verifier:
 * apps/backend/src/domain/licenses/offline/OfflineLicenseToken.ts
 */
export const OFFLINE_LICENSE_ISSUER = 'omnipriv-partner-portal';
export const OFFLINE_LICENSE_AUDIENCE = 'omnipriv-offline-license';
const ALGORITHM = 'ES256';
const TOKEN_VERSION = 1;

export interface OfflineLicenseSigner {
  keyId: string;
  privateKey: KeyLike;
}

export interface OfflineLicenseSource {
  id: string;
  org_id: string;
  customer_name: string | null;
  starts_at: Date;
  expires_at: Date;
  /** When this version of the license was issued (renewal updates it). */
  updated_at: Date;
  max_assets: number | null;
  max_users: number | null;
  modules: string;
}

function seconds(date: Date): number {
  return Math.floor(new Date(date).getTime() / 1000);
}

/**
 * Load the signing key from server configuration. Returns null when offline
 * licensing is not configured. A key that is present but unusable is an
 * error, so a misconfiguration is never silently ignored.
 */
export async function loadOfflineLicenseSigner(): Promise<OfflineLicenseSigner | null> {
  const raw = process.env.OFFLINE_LICENSE_SIGNING_KEY?.trim();
  if (!raw) return null;
  const keyId = process.env.OFFLINE_LICENSE_KEY_ID?.trim();
  if (!keyId) {
    throw new Error('OFFLINE_LICENSE_KEY_ID must be set together with OFFLINE_LICENSE_SIGNING_KEY.');
  }
  const pem = raw.replace(/\\n/g, '\n');
  try {
    return { keyId, privateKey: await importPKCS8(pem, ALGORITHM) };
  } catch {
    throw new Error(
      'OFFLINE_LICENSE_SIGNING_KEY is not a valid P-256 private key (PKCS#8 PEM). Offline license signing key could not be loaded.'
    );
  }
}

/** Sign the offline license for one Partner Portal license row. */
export async function signOfflineLicense(
  license: OfflineLicenseSource,
  signer: OfflineLicenseSigner
): Promise<string> {
  return new SignJWT({
    ver: TOKEN_VERSION,
    customer: license.customer_name ?? null,
    max_assets: license.max_assets ?? null,
    max_users: license.max_users ?? null,
    modules: license.modules,
  })
    .setProtectedHeader({ alg: ALGORITHM, kid: signer.keyId, typ: 'JWT' })
    .setIssuer(OFFLINE_LICENSE_ISSUER)
    .setAudience(OFFLINE_LICENSE_AUDIENCE)
    .setSubject(license.org_id)
    .setJti(license.id)
    .setIssuedAt(seconds(license.updated_at))
    .setNotBefore(seconds(license.starts_at))
    .setExpirationTime(seconds(license.expires_at))
    .sign(signer.privateKey);
}
