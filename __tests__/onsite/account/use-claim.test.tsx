/**
 * @jest-environment node
 */
import React from 'react';
import { act } from 'react-test-renderer';
import { AppError } from '~/core/errors';
import { AccountStatus, ClaimableRole } from '~/features/people/types';
import { ClaimStage } from '../../../src/onsite/account/claim-form';
import { ClaimRefusal } from '../../../src/onsite/account/claim-gateway';
import type {
  ClaimDeps,
  ClaimController,
} from '../../../src/onsite/account/use-claim';
import { useClaim } from '../../../src/onsite/account/use-claim';
import type { LinkIdentity } from '../../../src/onsite/account/link-identity';
import { flush, render } from '../../../test-support/screen';

jest.mock('~/core/logger', () => ({ logger: { error: jest.fn() } }));

const IDENTITY: LinkIdentity = {
  personaId: 7,
  name: 'Juan Pérez',
  cedula: '1.234.567.890',
  markedToday: true,
};

function deviceRefusal(status: number, payload?: Record<string, unknown>) {
  return new AppError('BAD_REQUEST', undefined, {
    context: { method: 'POST', url: '/device', httpStatus: status, payload },
  });
}

function setup(
  overrides: Partial<ClaimDeps> = {},
  sessionOverrides: Partial<ClaimDeps['session']> = {},
) {
  const deps: ClaimDeps = {
    readIdentity: jest.fn(async () => IDENTITY),
    today: () => '2026-12-04',
    consent: { version: '2026-12-03', text: 'Autorizo el uso de mis datos.' },
    gateway: {
      submit: jest.fn(async () => ({ received: true as const })),
      cancel: jest.fn(),
      status: jest.fn(),
    },
    session: {
      hasDeviceSession: false,
      activateDevice: jest.fn(async () => undefined),
      noteAccount: jest.fn(async () => undefined),
      noteClaimant: jest.fn(async () => undefined),
      claimantPersonaId: null,
      ...sessionOverrides,
    },
    captcha: null,
    backoff: {
      remainingSeconds: jest.fn(async () => 0),
      hold: jest.fn(async () => undefined),
    },
    availability: {
      read: jest.fn(async () => ({ claimsOpen: true, consentPublished: true })),
    },
    isConnected: jest.fn(async () => true),
    onConnectivityRegained: jest.fn(() => () => undefined),
    ...overrides,
  };
  const onSent = jest.fn();
  const seen: { current: ClaimController | null } = { current: null };
  function Harness() {
    seen.current = useClaim(deps, onSent);
    return null;
  }
  render(<Harness />);
  return { deps, onSent, ctl: () => seen.current as ClaimController };
}

async function fill(
  t: ReturnType<typeof setup>,
  patch: {
    company?: string;
    role?: ClaimableRole;
    code?: string;
    consent?: boolean;
  } = {},
) {
  await act(async () => {
    t.ctl().setCompany(patch.company ?? 'Solé');
    t.ctl().setRole(patch.role ?? ClaimableRole.STOREKEEPER);
    t.ctl().setCode(patch.code ?? 'k7p-2qx');
    t.ctl().setConsent(patch.consent ?? true);
  });
}
async function send(t: ReturnType<typeof setup>) {
  await act(async () => {
    await t.ctl().submit();
  });
}

describe('useClaim', () => {
  it('reads the profile when it opens and shows the form for a person who marked today, creating nothing', async () => {
    const t = setup();
    await flush();
    expect(t.deps.readIdentity).toHaveBeenCalledWith('2026-12-04');
    expect(t.ctl().stage).toBe(ClaimStage.FORM);
    expect(t.ctl().profile).toEqual({
      personaId: 7,
      name: 'Juan Pérez',
      cedulaLast4: '7890',
      markedToday: true,
    });
    expect(t.deps.session.activateDevice).not.toHaveBeenCalled();
    expect(t.deps.gateway.submit).not.toHaveBeenCalled();
  });

  it('asks to mark first when there is no mark of today, and for signal when there is none', async () => {
    const unmarked = setup({
      readIdentity: jest.fn(async () => ({ ...IDENTITY, markedToday: false })),
    });
    await flush();
    expect(unmarked.ctl().stage).toBe(ClaimStage.NEEDS_MARK);
    const offline = setup({ isConnected: jest.fn(async () => false) });
    await flush();
    expect(offline.ctl().stage).toBe(ClaimStage.OFFLINE);
    const none = setup({ readIdentity: jest.fn(async () => null) });
    await flush();
    expect(none.ctl().stage).toBe(ClaimStage.NO_PROFILE);
  });

  it('says what is missing and sends nothing, not even the account of the phone', async () => {
    const t = setup();
    await flush();
    await send(t);
    expect(Object.keys(t.ctl().problems).sort()).toEqual([
      'code',
      'company',
      'consent',
      'role',
    ]);
    expect(t.deps.session.activateDevice).not.toHaveBeenCalled();
    await fill(t, { consent: false });
    await send(t);
    expect(t.ctl().problems.consent).toBeDefined();
    expect(t.deps.session.activateDevice).not.toHaveBeenCalled();
  });

  it('on ENVIAR: creates the phone’s account, sends the claim with the cédula as digits and the consent version, notes «pendiente» and moves on', async () => {
    const t = setup({ captcha: { token: async () => 'captcha-answer' } });
    await flush();
    await fill(t);
    await send(t);
    expect(t.deps.session.activateDevice).toHaveBeenCalledWith(
      'captcha-answer',
    );
    expect(t.deps.gateway.submit).toHaveBeenCalledWith({
      cedula: '1234567890',
      name: 'Juan Pérez',
      company: 'Solé',
      role: ClaimableRole.STOREKEEPER,
      code: 'k7p-2qx',
      consentVersion: '2026-12-03',
    });
    expect(t.deps.session.noteAccount).toHaveBeenCalledWith(
      AccountStatus.PENDING,
    );
    expect(t.onSent).toHaveBeenCalledTimes(1);
  });

  it('does not ask for the phone’s account again when it already has one', async () => {
    const t = setup({}, { hasDeviceSession: true });
    await flush();
    await fill(t);
    await send(t);
    expect(t.deps.session.activateDevice).not.toHaveBeenCalled();
    expect(t.deps.gateway.submit).toHaveBeenCalledTimes(1);
  });

  it('a refusal is said in the screen’s words, keeps what was typed and does not note anything', async () => {
    const t = setup({
      gateway: {
        submit: jest.fn(async () => ({
          received: false as const,
          refusal: ClaimRefusal.UNKNOWN_CODE,
        })),
        cancel: jest.fn(),
        status: jest.fn(),
      },
    });
    await flush();
    await fill(t);
    await send(t);
    expect(t.ctl().notice).toBe(
      'Ese código no es de ninguna obra. Pídeselo a tu residente.',
    );
    expect(t.ctl().form.code).toBe('k7p-2qx');
    expect(t.deps.session.noteAccount).not.toHaveBeenCalled();
    expect(t.onSent).not.toHaveBeenCalled();
    // Typing again clears the line.
    await act(async () => t.ctl().setCode('k7p-2qy'));
    expect(t.ctl().notice).toBeNull();
  });

  it('an outdated authorization is unticked, so it must be accepted again', async () => {
    const t = setup({
      gateway: {
        submit: jest.fn(async () => ({
          received: false as const,
          refusal: ClaimRefusal.CONSENT_OUTDATED,
        })),
        cancel: jest.fn(),
        status: jest.fn(),
      },
    });
    await flush();
    await fill(t);
    await send(t);
    expect(t.ctl().form.consent).toBe(false);
  });

  const alreadyPending = {
    submit: jest.fn(async () => ({
      received: false as const,
      refusal: ClaimRefusal.ALREADY_PENDING,
    })),
    cancel: jest.fn(),
    status: jest.fn(),
  };

  it('«Ya tienes una solicitud» counts as received only for the profile that sent it', async () => {
    const mine = setup(
      { gateway: alreadyPending },
      { hasDeviceSession: true, claimantPersonaId: 7 },
    );
    await flush();
    await fill(mine);
    await send(mine);
    expect(mine.deps.session.noteAccount).toHaveBeenCalledWith(
      AccountStatus.PENDING,
    );
    expect(mine.onSent).toHaveBeenCalled();
  });

  it('...and for another profile, or none known, it is not: the phone is told the request is someone else’s and keeps its owner', async () => {
    for (const claimant of [null, 3]) {
      const other = setup(
        { gateway: alreadyPending },
        { hasDeviceSession: true, claimantPersonaId: claimant },
      );
      await flush();
      await fill(other);
      await send(other);
      expect(other.deps.session.noteAccount).not.toHaveBeenCalled();
      expect(other.onSent).not.toHaveBeenCalled();
      expect(other.ctl().notice).toContain('de otra persona');
      // It never keeps itself as the owner of a request that is not its own.
      expect(other.deps.session.noteClaimant).toHaveBeenLastCalledWith(
        claimant,
      );
    }
  });

  it('binds the account to the profile that claims before the claim leaves, and unbinds on a refusal that settles it', async () => {
    const order: string[] = [];
    const t = setup(
      {
        gateway: {
          submit: jest.fn(async () => {
            order.push('submit');
            return {
              received: false as const,
              refusal: ClaimRefusal.UNKNOWN_CODE,
            };
          }),
          cancel: jest.fn(),
          status: jest.fn(),
        },
      },
      {
        hasDeviceSession: true,
        noteClaimant: jest.fn(async (id: number | null) => {
          order.push(`claimant:${id}`);
        }),
      },
    );
    await flush();
    await fill(t);
    await send(t);
    expect(order).toEqual(['claimant:7', 'submit', 'claimant:null']);
  });

  it('keeps the binding when the answer may have been lost (no signal, a failure): a second try finds the same profile', async () => {
    for (const refusal of [ClaimRefusal.OFFLINE, ClaimRefusal.OTHER]) {
      const t = setup(
        {
          gateway: {
            submit: jest.fn(async () => ({
              received: false as const,
              refusal,
            })),
            cancel: jest.fn(),
            status: jest.fn(),
          },
        },
        { hasDeviceSession: true },
      );
      await flush();
      await fill(t);
      await send(t);
      expect(t.deps.session.noteClaimant).toHaveBeenCalledTimes(1);
      expect(t.deps.session.noteClaimant).toHaveBeenCalledWith(7);
    }
  });

  it('nothing is sent on an authorization that is not finished, whatever the view did', async () => {
    const t = setup({
      consent: { version: '2026-12-03', text: 'Escríbenos a {CORREO_DATOS}.' },
    });
    await flush();
    await fill(t);
    await send(t);
    expect(t.deps.session.activateDevice).not.toHaveBeenCalled();
    expect(t.deps.gateway.submit).not.toHaveBeenCalled();
  });

  it('a CAPTCHA that fails says «más tarde» once: no second call, no loop', async () => {
    const t = setup(
      {},
      {
        activateDevice: jest.fn(async () => {
          throw deviceRefusal(400);
        }),
      },
    );
    await flush();
    await fill(t);
    await send(t);
    expect(t.ctl().notice).toBe(
      'No pudimos activar tu cuenta ahora. Intenta más tarde.',
    );
    expect(t.deps.session.activateDevice).toHaveBeenCalledTimes(1);
    expect(t.deps.gateway.submit).not.toHaveBeenCalled();
    expect(t.deps.backoff.hold).not.toHaveBeenCalled();
  });

  it('a 429 holds the server’s wait, and until it passes the phone does not ask again', async () => {
    const t = setup(
      {},
      {
        activateDevice: jest.fn(async () => {
          throw deviceRefusal(429, { retryAfterSeconds: 90 });
        }),
      },
    );
    await flush();
    await fill(t);
    await send(t);
    expect(t.deps.backoff.hold).toHaveBeenCalledWith(90);
    expect(t.ctl().notice).toBe(
      'Hay muchos teléfonos activándose. Intenta en unos minutos.',
    );
    (t.deps.backoff.remainingSeconds as jest.Mock).mockResolvedValue(80);
    await send(t);
    expect(t.deps.session.activateDevice).toHaveBeenCalledTimes(1);
  });

  it('no signal while creating the account keeps everything typed and says so', async () => {
    const t = setup(
      {},
      {
        activateDevice: jest.fn(async () => {
          throw new AppError('NETWORK');
        }),
      },
    );
    await flush();
    await fill(t);
    await send(t);
    expect(t.ctl().notice).toContain('Sin señal');
    expect(t.ctl().form.company).toBe('Solé');
  });

  it('if the profile changed since the screen drew, nothing is sent and the screen reads again', async () => {
    const read = jest
      .fn<Promise<LinkIdentity | null>, []>()
      .mockResolvedValue(IDENTITY);
    const t = setup({ readIdentity: read }, { hasDeviceSession: true });
    await flush();
    await fill(t);
    read.mockResolvedValue({ ...IDENTITY, personaId: 8, name: 'Otra Persona' });
    await send(t);
    expect(t.deps.gateway.submit).not.toHaveBeenCalled();
    await flush();
    expect(t.ctl().profile?.name).toBe('Otra Persona');
  });

  it('one send at a time: a second press while it is going does nothing', async () => {
    let release: () => void = () => undefined;
    const t = setup(
      {
        gateway: {
          submit: jest.fn(
            () =>
              new Promise<{ received: true }>(resolve => {
                release = () => resolve({ received: true });
              }),
          ),
          cancel: jest.fn(),
          status: jest.fn(),
        },
      },
      { hasDeviceSession: true },
    );
    await flush();
    await fill(t);
    let first!: Promise<void>;
    await act(async () => {
      first = t.ctl().submit();
      await Promise.resolve();
    });
    await send(t);
    expect(t.deps.gateway.submit).toHaveBeenCalledTimes(1);
    await act(async () => {
      release();
      await first;
    });
  });

  it('keeps no cédula: the controller holds the name and four digits only', async () => {
    const t = setup({}, { hasDeviceSession: true });
    await flush();
    await fill(t);
    await send(t);
    const held = JSON.stringify({ ...t.ctl(), consent: undefined });
    expect(held).not.toContain('1234567890');
    expect(held).not.toContain('1.234.567.890');
  });

  describe('before any account is made', () => {
    const closed = { claimsOpen: false, consentPublished: true };

    it('claims that are closed (or a text not published) show the honest state, and ENVIAR creates nothing', async () => {
      for (const config of [
        closed,
        { claimsOpen: true, consentPublished: false },
      ]) {
        const t = setup({
          availability: { read: jest.fn(async () => config) },
        });
        await flush();
        expect(t.ctl().stage).toBe(ClaimStage.CLOSED);
        await fill(t);
        await send(t);
        expect(t.deps.session.activateDevice).not.toHaveBeenCalled();
        expect(t.deps.gateway.submit).not.toHaveBeenCalled();
        expect(t.ctl().notice).toBe(
          'Todavía no se reciben solicitudes. Intenta más adelante.',
        );
      }
    });

    it('is asked again at ENVIAR: claims that closed after the screen opened create nothing', async () => {
      const read = jest
        .fn()
        .mockResolvedValueOnce({ claimsOpen: true, consentPublished: true })
        .mockResolvedValue(closed);
      const t = setup({ availability: { read } });
      await flush();
      expect(t.ctl().stage).toBe(ClaimStage.FORM);
      await fill(t);
      await send(t);
      expect(t.deps.session.activateDevice).not.toHaveBeenCalled();
      expect(t.ctl().stage).toBe(ClaimStage.CLOSED);
    });

    it('without signal for this step it says so, keeps what was typed, and creates nothing', async () => {
      const t = setup({
        availability: {
          read: jest.fn(async () => {
            throw new AppError('NETWORK');
          }),
        },
      });
      await flush();
      expect(t.ctl().stage).toBe(ClaimStage.FORM);
      await fill(t);
      await send(t);
      expect(t.ctl().notice).toBe(
        'Para este paso necesitas señal. Lo que escribiste sigue aquí.',
      );
      expect(t.ctl().form.company).toBe('Solé');
      expect(t.deps.session.activateDevice).not.toHaveBeenCalled();
    });

    it('a config that cannot be read for another reason leaves the decision to the server', async () => {
      const t = setup({
        availability: {
          read: jest.fn(async () => {
            throw new AppError('SERVER_ERROR');
          }),
        },
      });
      await flush();
      expect(t.ctl().stage).toBe(ClaimStage.FORM);
      await fill(t);
      await send(t);
      expect(t.deps.session.activateDevice).toHaveBeenCalledTimes(1);
    });

    it('a phone that already has its account does not ask', async () => {
      const t = setup({}, { hasDeviceSession: true });
      await flush();
      expect(t.deps.availability.read).not.toHaveBeenCalled();
    });

    it('/device answering «Todavía no se reciben solicitudes» (503) closes the screen, once, with no retry', async () => {
      const refusal = new AppError(
        'SERVER_ERROR',
        'Todavía no se reciben solicitudes. Intenta más adelante.',
        {
          context: { method: 'POST', url: '/device', httpStatus: 503 },
        },
      );
      const t = setup(
        {},
        {
          activateDevice: jest.fn(async () => {
            throw refusal;
          }),
        },
      );
      await flush();
      await fill(t);
      await send(t);
      expect(t.ctl().notice).toBe(
        'Todavía no se reciben solicitudes. Intenta más adelante.',
      );
      expect(t.ctl().stage).toBe(ClaimStage.CLOSED);
      expect(t.deps.session.activateDevice).toHaveBeenCalledTimes(1);
      expect(t.deps.gateway.submit).not.toHaveBeenCalled();
    });
  });
});
