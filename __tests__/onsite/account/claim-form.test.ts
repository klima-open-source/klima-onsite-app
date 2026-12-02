/**
 * @jest-environment node
 */
import { normalizeCedula } from '~/features/auth/cedula';
import { ClaimableRole } from '~/features/people/types';
import { DeviceFailure } from '../../../src/onsite/auth/device-failure';
import { ClaimRefusal } from '../../../src/onsite/account/claim-gateway';
import {
  CLAIM_ROLES,
  claimProblems,
  claimRequestOf,
  ClaimStage,
  claimStageOf,
  deviceFailureLine,
  EMPTY_CLAIM_FORM,
  MAX_COMPANY_LENGTH,
  profileOf,
  refusalLine,
} from '../../../src/onsite/account/claim-form';
import type { ClaimForm } from '../../../src/onsite/account/claim-form';
import type { LinkIdentity } from '../../../src/onsite/account/link-identity';

const IDENTITY: LinkIdentity = {
  personaId: 7,
  name: 'Juan Pérez',
  cedula: '1.234.567.890',
  markedToday: true,
};
const FORM: ClaimForm = {
  company: '  Solé  ',
  role: ClaimableRole.STOREKEEPER,
  code: 'k7p-2qx',
  consent: true,
};

describe('the claim form', () => {
  it('offers the three roles a claim may ask for, each with a plain description', () => {
    expect(CLAIM_ROLES.map(item => item.role)).toEqual([
      ClaimableRole.RESIDENT,
      ClaimableRole.STOREKEEPER,
      ClaimableRole.SAFETY_OFFICER,
    ]);
    for (const item of CLAIM_ROLES) {
      expect(item.label.length).toBeGreaterThan(0);
      expect(item.description.length).toBeGreaterThan(10);
    }
  });

  it('names what is missing, field by field', () => {
    expect(Object.keys(claimProblems(EMPTY_CLAIM_FORM)).sort()).toEqual([
      'code',
      'company',
      'consent',
      'role',
    ]);
    expect(claimProblems(FORM)).toEqual({});
    expect(claimProblems({ ...FORM, code: ' - ' }).code).toBeDefined();
    expect(
      claimProblems({ ...FORM, company: 'x'.repeat(MAX_COMPANY_LENGTH + 1) })
        .company,
    ).toBeDefined();
    expect(claimProblems({ ...FORM, consent: false }).consent).toBeDefined();
  });

  it('builds the claim from the identity read now: the cédula as the server reads it, the name of the profile', () => {
    expect(claimRequestOf(IDENTITY, FORM, '2026-12-03')).toEqual({
      cedula: normalizeCedula('1.234.567.890'),
      name: 'Juan Pérez',
      company: 'Solé',
      role: ClaimableRole.STOREKEEPER,
      code: 'k7p-2qx',
      consentVersion: '2026-12-03',
    });
    expect(
      claimRequestOf(IDENTITY, { ...FORM, consent: false }, 'v'),
    ).toBeNull();
    expect(
      claimRequestOf({ ...IDENTITY, cedula: 'E1234567' }, FORM, 'v'),
    ).toBeNull();
  });

  it('a profile for the screen holds the last four digits, never the cédula', () => {
    const profile = profileOf(IDENTITY);
    expect(profile).toEqual({
      personaId: 7,
      name: 'Juan Pérez',
      cedulaLast4: '7890',
      markedToday: true,
    });
    expect(JSON.stringify(profile)).not.toContain('1234567890');
    expect(
      profileOf({ ...IDENTITY, cedula: 'E1234567' }).cedulaLast4,
    ).toBeNull();
    expect(profileOf({ ...IDENTITY, cedula: '0123456' }).cedulaLast4).toBe(
      '3456',
    );
  });
});

describe('what the claim screen shows first', () => {
  const ready = profileOf(IDENTITY);
  const stage = (state: Partial<Parameters<typeof claimStageOf>[0]>) =>
    claimStageOf({
      consentReady: true,
      profile: ready,
      online: true,
      ...state,
    });

  it('goes from reading to the form only when everything the link needs is there', () => {
    expect(stage({ profile: undefined })).toBe(ClaimStage.READING);
    expect(stage({ profile: null })).toBe(ClaimStage.NO_PROFILE);
    expect(stage({ profile: { ...ready, cedulaLast4: null } })).toBe(
      ClaimStage.BAD_CEDULA,
    );
    expect(stage({ profile: { ...ready, markedToday: false } })).toBe(
      ClaimStage.NEEDS_MARK,
    );
    expect(stage({ online: false })).toBe(ClaimStage.OFFLINE);
    expect(stage({})).toBe(ClaimStage.FORM);
  });

  it('claims the server says cannot be made come after everything the phone can check itself', () => {
    expect(stage({ claimsCanBeMade: false })).toBe(ClaimStage.CLOSED);
    expect(stage({ claimsCanBeMade: false, online: false })).toBe(
      ClaimStage.OFFLINE,
    );
    expect(
      stage({
        claimsCanBeMade: false,
        profile: { ...ready, markedToday: false },
      }),
    ).toBe(ClaimStage.NEEDS_MARK);
    expect(stage({ claimsCanBeMade: true })).toBe(ClaimStage.FORM);
    expect(stage({ claimsCanBeMade: undefined })).toBe(ClaimStage.FORM);
  });

  it('a phone that cannot tell whether it has signal tries, as the rest of the app does', () => {
    expect(stage({ online: null })).toBe(ClaimStage.FORM);
  });

  it('a text legal has not finished offers nothing to accept, before anything else', () => {
    expect(stage({ consentReady: false, profile: null })).toBe(
      ClaimStage.UNAVAILABLE,
    );
  });

  it('needing a mark comes before needing signal: the way to it is attendance, which works offline', () => {
    expect(
      stage({ profile: { ...ready, markedToday: false }, online: false }),
    ).toBe(ClaimStage.NEEDS_MARK);
  });
});

describe('the words of a refusal', () => {
  it('has a line for every refusal and every device failure, and none says a cédula', () => {
    for (const refusal of Object.values(ClaimRefusal)) {
      expect(refusalLine(refusal).length).toBeGreaterThan(5);
      expect(refusalLine(refusal).toLowerCase()).not.toContain('cédula');
    }
    for (const failure of Object.values(DeviceFailure)) {
      expect(deviceFailureLine(failure).length).toBeGreaterThan(5);
    }
  });
});
