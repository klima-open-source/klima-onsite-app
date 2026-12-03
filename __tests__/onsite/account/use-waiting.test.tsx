/**
 * @jest-environment node
 */
import React from 'react';
import { AppState } from 'react-native';
import { act } from 'react-test-renderer';
import { AppError } from '~/core/errors';
import { AccountStatus } from '~/features/people/types';
import type {
  WaitingController,
  WaitingDeps,
} from '../../../src/onsite/account/use-waiting';
import {
  useWaiting,
  WaitingMessage,
} from '../../../src/onsite/account/use-waiting';
import { flush, render } from '../../../test-support/screen';

jest.mock('~/core/logger', () => ({ logger: { error: jest.fn() } }));

function setup(
  status: jest.Mock = jest.fn(async () => AccountStatus.PENDING),
  asksByItself = true,
) {
  let regained: () => void = () => undefined;
  const deps: WaitingDeps = {
    gateway: {
      submit: jest.fn(),
      cancel: jest.fn(async () => undefined),
      status,
    },
    session: {
      noteAccount: jest.fn(async () => undefined),
      renewSession: jest.fn(async () => undefined),
      signOut: jest.fn(async () => undefined),
    },
    onConnectivityRegained: jest.fn(cb => {
      regained = cb;
      return () => undefined;
    }),
  };
  const seen: { current: WaitingController | null } = { current: null };
  function Harness() {
    seen.current = useWaiting(deps, asksByItself);
    return null;
  }
  render(<Harness />);
  return {
    deps,
    ctl: () => seen.current as WaitingController,
    regain: () => regained(),
  };
}

describe('useWaiting', () => {
  it('asks by itself when it opens, without a word if the claim still waits, and without spending the refresh token', async () => {
    const t = setup();
    await flush();
    expect(t.deps.gateway.status).toHaveBeenCalledTimes(1);
    expect(t.ctl().message).toBeNull();
    expect(t.deps.session.renewSession).not.toHaveBeenCalled();
  });

  it('a rejected or deactivated account has nothing to ask about: it stays quiet', async () => {
    const t = setup(undefined, false);
    await flush();
    expect(t.deps.gateway.status).not.toHaveBeenCalled();
    expect(t.deps.onConnectivityRegained).not.toHaveBeenCalled();
  });

  it('the person’s own question says «todavía no» when it still waits', async () => {
    const t = setup();
    await flush();
    await act(async () => t.ctl().askAgain());
    expect(t.ctl().message).toBe(WaitingMessage.NOT_YET);
  });

  it('an approved answer renews the session once, for the role, after writing the state down', async () => {
    const t = setup(jest.fn(async () => AccountStatus.ACTIVE));
    await flush();
    expect(t.deps.session.noteAccount).toHaveBeenCalledWith(
      AccountStatus.ACTIVE,
    );
    expect(t.deps.session.renewSession).toHaveBeenCalledTimes(1);
  });

  it.each([
    AccountStatus.REJECTED,
    AccountStatus.DEACTIVATED,
    AccountStatus.UNCLAIMED,
  ])(
    'an answer of «%s» is written down, so the shell moves the person',
    async account => {
      const t = setup(jest.fn(async () => account));
      await flush();
      expect(t.deps.session.noteAccount).toHaveBeenCalledWith(account);
      expect(t.deps.session.renewSession).not.toHaveBeenCalled();
    },
  );

  it('without signal it says it will ask when the signal returns, and does ask then', async () => {
    const status = jest
      .fn()
      .mockRejectedValueOnce(new AppError('NETWORK'))
      .mockResolvedValue(AccountStatus.PENDING);
    const t = setup(status);
    await flush();
    expect(t.ctl().message).toBe(WaitingMessage.OFFLINE);
    await act(async () => t.regain());
    await flush();
    expect(status).toHaveBeenCalledTimes(2);
    expect(t.ctl().message).toBeNull();
  });

  it('asks again each time the app comes back to the front', async () => {
    let listener: (state: string) => void = () => undefined;
    jest.spyOn(AppState, 'addEventListener').mockImplementation(((
      _: string,
      cb: (s: string) => void,
    ) => {
      listener = cb;
      return { remove: () => undefined };
    }) as unknown as typeof AppState.addEventListener);
    const t = setup();
    await flush();
    await act(async () => listener('active'));
    await flush();
    expect(t.deps.gateway.status).toHaveBeenCalledTimes(2);
    jest.restoreAllMocks();
  });

  it('a failure that is not the signal is said only when the person asked', async () => {
    const status = jest.fn().mockRejectedValue(new AppError('SERVER_ERROR'));
    const t = setup(status);
    await flush();
    expect(t.ctl().message).toBeNull();
    await act(async () => t.ctl().askAgain());
    expect(t.ctl().message).toBe(WaitingMessage.ASK_FAILED);
  });

  it('cancelling withdraws the claim and writes «sin reclamar» down; without signal it says so and changes nothing', async () => {
    const t = setup();
    await flush();
    await act(async () => t.ctl().cancelRequest());
    expect(t.deps.gateway.cancel).toHaveBeenCalledTimes(1);
    expect(t.deps.session.noteAccount).toHaveBeenLastCalledWith(
      AccountStatus.UNCLAIMED,
    );

    const offline = setup();
    await flush();
    (offline.deps.gateway.cancel as jest.Mock).mockRejectedValue(
      new AppError('NETWORK'),
    );
    (offline.deps.session.noteAccount as jest.Mock).mockClear();
    await act(async () => offline.ctl().cancelRequest());
    expect(offline.ctl().message).toBe(WaitingMessage.CANCEL_OFFLINE);
    expect(offline.deps.session.noteAccount).not.toHaveBeenCalled();
  });

  it('leaving the account signs the phone’s own session out', async () => {
    const t = setup();
    await flush();
    await act(async () => t.ctl().leave());
    expect(t.deps.session.signOut).toHaveBeenCalledTimes(1);
  });
});
