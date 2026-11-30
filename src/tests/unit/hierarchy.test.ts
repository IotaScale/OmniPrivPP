import { describe, it, expect } from 'vitest';
import {
  countryManagerCanOpen,
  homePathForRole,
  isGlobalAdminRole,
  isStaffRole,
  normalizeRole,
} from '@/lib/auth/roles';
import {
  assignmentGrantsAccess,
  canReRequestCountry,
  decideAffiliationAction,
  decideAssignmentAction,
  initialAssignmentState,
  type AssignmentState,
  type StaffActor,
} from '@/lib/hierarchy/approval-rules';
import {
  countryScopeWhere,
  dealScopeWhere,
  distributorCountryScopeWhere,
  distributorOrgScopeWhere,
  leadScopeWhere,
  narrowToCountry,
  partnerOrgScopeWhere,
  pickActiveCountryId,
  scopeCoversCountry,
} from '@/lib/hierarchy/scope';
import { evaluatePartnerAccess } from '@/lib/auth/partner-access';
import { countryIdForIso, ISO_3166_COUNTRIES, suggestIsoCode } from '@/lib/countries/iso-3166';
import { toCsv } from '@/lib/utils/csv';

const GA: StaffActor = { role: 'global_admin', userId: 'ga-1' };
const CM_PK: StaffActor = { role: 'country_manager', userId: 'cm-pk', countryIds: ['ctry_pk'] };

function state(overrides: Partial<AssignmentState> = {}): AssignmentState {
  return { country_id: 'ctry_pk', ...initialAssignmentState(true), ...overrides };
}

describe('Global Admin rename and staff roles', () => {
  it('treats the stored / legacy channel_admin value as Global Admin', () => {
    expect(normalizeRole('channel_admin')).toBe('global_admin');
    expect(normalizeRole('global_admin')).toBe('global_admin');
    expect(isGlobalAdminRole('channel_admin')).toBe(true);
  });

  it('recognizes country managers as staff but not as Global Admins', () => {
    expect(normalizeRole('country_manager')).toBe('country_manager');
    expect(isStaffRole('country_manager')).toBe(true);
    expect(isGlobalAdminRole('country_manager')).toBe(false);
    expect(homePathForRole('country_manager')).toBe('/channel-admin');
  });

  it('rejects unknown roles and keeps partners out of the console', () => {
    expect(normalizeRole('admin')).toBeNull();
    expect(normalizeRole(undefined)).toBeNull();
    expect(isStaffRole('partner_user')).toBe(false);
    expect(homePathForRole('partner_user')).toBe('/partner-portal');
  });

  it('limits country managers to their console sections', () => {
    for (const p of ['/channel-admin', '/channel-admin/approvals', '/channel-admin/distributors/abc', '/channel-admin/reports/export']) {
      expect(countryManagerCanOpen(p)).toBe(true);
    }
    for (const p of ['/channel-admin/countries', '/channel-admin/country-managers', '/channel-admin/audit-log', '/channel-admin/licenses', '/channel-admin/assignments', '/channel-admin/approvalsX']) {
      expect(countryManagerCanOpen(p)).toBe(false);
    }
  });
});

describe('Distributor-country approval workflow', () => {
  it('starts primary countries at the country manager only, additional ones also at the Global Admin', () => {
    expect(initialAssignmentState(true)).toMatchObject({ status: 'pending', requires_global_admin_approval: false, global_admin_status: 'not_required' });
    expect(initialAssignmentState(false)).toMatchObject({ status: 'pending', requires_global_admin_approval: true, global_admin_status: 'pending' });
  });

  it('lets a country manager approve a primary country in their own country', () => {
    const d = decideAssignmentAction(CM_PK, state(), 'approve', null);
    expect(d.ok && d.change.status).toBe('approved');
    expect(d.ok && d.override).toBe(false);
  });

  it('never lets a country manager act on another country', () => {
    for (const action of ['review', 'approve', 'reject', 'suspend', 'reinstate'] as const) {
      const d = decideAssignmentAction(CM_PK, state({ country_id: 'ctry_my', status: action === 'reinstate' ? 'suspended' : action === 'suspend' ? 'approved' : 'pending' }), action, 'r');
      expect(d.ok).toBe(false);
    }
  });

  it('routes multi-country requests to the Global Admin after the country manager', () => {
    const extra = state({ ...initialAssignmentState(false) });
    const cm = decideAssignmentAction(CM_PK, extra, 'approve', null);
    expect(cm.ok && cm.change.status).toBe('awaiting_global_admin_approval');
    expect(assignmentGrantsAccess('awaiting_global_admin_approval')).toBe(false);

    const ga = decideAssignmentAction(GA, { ...extra, status: 'awaiting_global_admin_approval', country_manager_status: 'approved' }, 'approve', null);
    expect(ga.ok && ga.change.status).toBe('approved');
    expect(ga.ok && ga.override).toBe(false);
    expect(assignmentGrantsAccess('approved')).toBe(true);
  });

  it('does not let a country manager approve the Global Admin step', () => {
    const d = decideAssignmentAction(CM_PK, state({ status: 'awaiting_global_admin_approval', requires_global_admin_approval: true }), 'approve', null);
    expect(d.ok).toBe(false);
  });

  it('records a Global Admin decision at the country manager step as an override', () => {
    const approve = decideAssignmentAction(GA, state(), 'approve', null);
    expect(approve.ok && approve.override).toBe(true);
    const reverse = decideAssignmentAction(GA, state({ status: 'rejected' }), 'approve', null);
    expect(reverse.ok && reverse.override).toBe(true);
    const reject = decideAssignmentAction(GA, state(), 'reject', 'Incomplete');
    expect(reject.ok && reject.override).toBe(true);
  });

  it('requires a reason to reject, suspend or revoke', () => {
    expect(decideAssignmentAction(CM_PK, state(), 'reject', '  ').ok).toBe(false);
    expect(decideAssignmentAction(CM_PK, state({ status: 'approved' }), 'suspend', '').ok).toBe(false);
    expect(decideAssignmentAction(GA, state({ status: 'approved' }), 'revoke', undefined).ok).toBe(false);
  });

  it('suspends one country without touching the state of others, and reinstates it', () => {
    const s = decideAssignmentAction(CM_PK, state({ status: 'approved' }), 'suspend', 'Compliance check');
    expect(s.ok && s.change.status).toBe('suspended');
    expect(assignmentGrantsAccess('suspended')).toBe(false);
    const r = decideAssignmentAction(CM_PK, state({ status: 'suspended' }), 'reinstate', null);
    expect(r.ok && r.change.status).toBe('approved');
  });

  it('reserves revocation for Global Admins', () => {
    expect(decideAssignmentAction(CM_PK, state({ status: 'approved' }), 'revoke', 'x').ok).toBe(false);
    expect(decideAssignmentAction(GA, state({ status: 'approved' }), 'revoke', 'x').ok).toBe(true);
    expect(decideAssignmentAction(GA, state({ status: 'revoked' }), 'revoke', 'x').ok).toBe(false);
  });

  it('only lets rejected or revoked countries be requested again', () => {
    expect(canReRequestCountry('rejected')).toBe(true);
    expect(canReRequestCountry('revoked')).toBe(true);
    for (const s of ['pending', 'under_review', 'awaiting_global_admin_approval', 'approved', 'suspended'] as const) {
      expect(canReRequestCountry(s)).toBe(false);
    }
  });

  it('marks under review only from pending', () => {
    expect(decideAssignmentAction(CM_PK, state(), 'review', null).ok).toBe(true);
    expect(decideAssignmentAction(CM_PK, state({ status: 'approved' }), 'review', null).ok).toBe(false);
  });
});

describe('Partner approval by its distributor', () => {
  const pending = { distributor_organization_id: 'dist-a', affiliation_status: 'pending' as const };

  it('lets the chosen distributor approve or reject', () => {
    expect(decideAffiliationAction({ kind: 'distributor', organizationId: 'dist-a' }, pending, 'approve', null)).toMatchObject({ ok: true, next: 'approved', override: false });
    expect(decideAffiliationAction({ kind: 'distributor', organizationId: 'dist-a' }, pending, 'reject', 'Not a fit')).toMatchObject({ ok: true, next: 'rejected' });
  });

  it('blocks competing distributors', () => {
    expect(decideAffiliationAction({ kind: 'distributor', organizationId: 'dist-b' }, pending, 'approve', null).ok).toBe(false);
  });

  it('marks Global Admin decisions as overrides', () => {
    expect(decideAffiliationAction({ kind: 'global_admin' }, pending, 'approve', null)).toMatchObject({ ok: true, override: true });
    expect(decideAffiliationAction({ kind: 'global_admin' }, { ...pending, affiliation_status: 'rejected' }, 'approve', null)).toMatchObject({ ok: true, override: true });
    expect(decideAffiliationAction({ kind: 'distributor', organizationId: 'dist-a' }, { ...pending, affiliation_status: 'rejected' }, 'approve', null).ok).toBe(false);
  });

  it('refuses decisions for direct partners', () => {
    expect(decideAffiliationAction({ kind: 'global_admin' }, { distributor_organization_id: null, affiliation_status: null }, 'approve', null).ok).toBe(false);
  });
});

describe('Workspace access for partners in the hierarchy', () => {
  const base = { orgStatus: 'active' as const, userActive: true };

  it('keeps legacy direct partners and distributors working', () => {
    expect(evaluatePartnerAccess(base)).toEqual({ allowed: true });
    expect(evaluatePartnerAccess({ ...base, organizationType: 'distributor' })).toEqual({ allowed: true });
  });

  it('gates partners registered under a distributor until approval', () => {
    expect(evaluatePartnerAccess({ ...base, hasDistributor: true, affiliationStatus: 'pending' })).toEqual({ allowed: false, reason: 'pending_approval' });
    expect(evaluatePartnerAccess({ ...base, hasDistributor: true, affiliationStatus: 'rejected' })).toEqual({ allowed: false, reason: 'approval_rejected' });
    expect(evaluatePartnerAccess({ ...base, hasDistributor: true, affiliationStatus: 'suspended' })).toEqual({ allowed: false, reason: 'affiliation_suspended' });
    expect(evaluatePartnerAccess({ ...base, hasDistributor: true, affiliationStatus: 'approved' })).toEqual({ allowed: true });
  });

  it('still lets account suspension win over an approved affiliation', () => {
    expect(evaluatePartnerAccess({ ...base, orgStatus: 'suspended', hasDistributor: true, affiliationStatus: 'approved' })).toEqual({ allowed: false, reason: 'suspended' });
  });
});

describe('Data scopes', () => {
  const cm = { kind: 'country' as const, countryIds: ['ctry_pk'] };
  const dist = { kind: 'distributor' as const, organizationId: 'dist-a', countryId: 'ctry_pk' };
  const partner = { kind: 'partner' as const, organizationId: 'p-1' };

  it('scopes deals and leads by role', () => {
    expect(dealScopeWhere({ kind: 'global' })).toEqual({});
    expect(dealScopeWhere(cm)).toEqual({ country_id: { in: ['ctry_pk'] } });
    expect(dealScopeWhere(dist)).toEqual({ distributor_organization_id: 'dist-a', country_id: 'ctry_pk' });
    expect(dealScopeWhere(partner)).toEqual({ partner_organization_id: 'p-1' });
    expect(leadScopeWhere(partner)).toEqual({
      OR: [{ owner_organization_id: 'p-1' }, { assignments: { some: { partner_organization_id: 'p-1' } } }],
    });
  });

  it('scopes organizations, assignments and countries', () => {
    expect(partnerOrgScopeWhere(cm)).toEqual({ organization_type: 'partner', country_id: { in: ['ctry_pk'] } });
    expect(partnerOrgScopeWhere(dist)).toEqual({ organization_type: 'partner', distributor_organization_id: 'dist-a', country_id: 'ctry_pk' });
    expect(distributorOrgScopeWhere(cm)).toEqual({ organization_type: 'distributor', distributor_countries: { some: { country_id: { in: ['ctry_pk'] } } } });
    expect(distributorCountryScopeWhere(cm)).toEqual({ country_id: { in: ['ctry_pk'] } });
    expect(countryScopeWhere(dist)).toEqual({ id: 'ctry_pk' });
  });

  it('fails closed for a country manager without countries and for partners on staff data', () => {
    expect(dealScopeWhere({ kind: 'country', countryIds: [] })).toEqual({ country_id: { in: [] } });
    expect(distributorOrgScopeWhere(partner)).toEqual({ id: { in: [] } });
    expect(countryScopeWhere(partner)).toEqual({ id: { in: [] } });
  });

  it('only narrows a scope with a client-supplied country, never widens it', () => {
    expect(narrowToCountry({ kind: 'global' }, 'ctry_my')).toEqual({ kind: 'country', countryIds: ['ctry_my'] });
    expect(narrowToCountry(cm, 'ctry_pk')).toEqual({ kind: 'country', countryIds: ['ctry_pk'] });
    expect(narrowToCountry(cm, 'ctry_my')).toEqual({ kind: 'country', countryIds: [] });
    expect(narrowToCountry(dist, 'ctry_my')).toEqual(dist);
    expect(narrowToCountry(cm, undefined)).toEqual(cm);
  });

  it('checks country coverage', () => {
    expect(scopeCoversCountry(cm, 'ctry_pk')).toBe(true);
    expect(scopeCoversCountry(cm, 'ctry_my')).toBe(false);
    expect(scopeCoversCountry(cm, null)).toBe(false);
    expect(scopeCoversCountry({ kind: 'global' }, null)).toBe(true);
  });

  it('picks the distributor active country from approved countries only', () => {
    expect(pickActiveCountryId([], 'ctry_pk', 'ctry_pk')).toBeNull();
    expect(pickActiveCountryId(['ctry_pk', 'ctry_my'], 'ctry_my', 'ctry_pk')).toBe('ctry_my');
    expect(pickActiveCountryId(['ctry_pk', 'ctry_my'], 'ctry_sa', 'ctry_pk')).toBe('ctry_pk');
    expect(pickActiveCountryId(['ctry_my'], 'ctry_sa', 'ctry_pk')).toBe('ctry_my');
  });
});

describe('Country reference data and legacy suggestions', () => {
  it('contains unique ISO codes and deterministic ids', () => {
    const codes = ISO_3166_COUNTRIES.map(([c]) => c);
    expect(new Set(codes).size).toBe(codes.length);
    expect(codes.length).toBeGreaterThanOrEqual(249);
    expect(countryIdForIso('PK')).toBe('ctry_pk');
  });

  it('suggests only exact names, codes and well-known aliases', () => {
    expect(suggestIsoCode('Pakistan')).toBe('PK');
    expect(suggestIsoCode('  malaysia ')).toBe('MY');
    expect(suggestIsoCode('UAE')).toBe('AE');
    expect(suggestIsoCode('KSA')).toBe('SA');
    expect(suggestIsoCode('sa')).toBe('SA');
    expect(suggestIsoCode('United States, Germany')).toBeNull();
    expect(suggestIsoCode('Atlantis')).toBeNull();
    expect(suggestIsoCode('')).toBeNull();
  });
});

describe('CSV export encoding', () => {
  it('quotes separators and neutralizes spreadsheet formulas', () => {
    const csv = toCsv(['Name', 'Value'], [['=HYPERLINK("x")', 5], ['Acme, Inc.', -3], ['@cmd', null]]);
    const lines = csv.split('\r\n');
    expect(lines[0]).toBe('Name,Value');
    expect(lines[1]).toBe(`"'=HYPERLINK(""x"")",5`);
    expect(lines[2]).toBe('"Acme, Inc.",-3');
    expect(lines[3]).toBe("'@cmd,");
  });
});
