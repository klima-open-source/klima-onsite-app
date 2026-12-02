/**
 * @jest-environment node
 */
import React from 'react';
import { BackHandler, Text } from 'react-native';
import { act } from 'react-test-renderer';
import {
  PREPARE_SIGN_OUT_MS,
  SignOutProvider,
  useBeforeSignOut,
  useSignOutState,
} from '../../../src/onsite/home/sign-out';
import { SIGN_OUT_SCREEN_DEADLINE_MS } from '../../../src/onsite/home/use-sign-out';
import { render, textsOf } from '../../../test-support/screen';

jest.mock('~/core/logger', () => ({ logger: { error: jest.fn() } }));

const runner: { run: () => Promise<void> } = { run: async () => undefined };

function Probe(props: { prepare?: () => Promise<void> }): React.JSX.Element {
  const state = useSignOutState(async () => undefined);
  runner.run = state.run;
  useBeforeSignOut(props.prepare ?? (async () => undefined));
  return <Text>{state.signingOut ? 'saliendo' : 'quieto'}</Text>;
}

beforeEach(() => {
  jest.useFakeTimers();
  jest
    .spyOn(BackHandler, 'addEventListener')
    .mockImplementation(() => ({ remove: () => undefined }));
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('signing out for all of Klima', () => {
  it('the band holds while what is finished first takes its 10 s and the sign-out its own time', async () => {
    // A recording whose stop never ends (held to the 10 s cap), then a sign-out of 15 s.
    const signOut = jest.fn(
      () => new Promise<void>(resolve => setTimeout(resolve, 15_000)),
    );
    const renderer = render(
      <SignOutProvider signOut={signOut}>
        <Probe prepare={() => new Promise(() => undefined)} />
      </SignOutProvider>,
    );
    let done: Promise<void> = Promise.resolve();
    act(() => {
      done = runner.run();
    });
    expect(textsOf(renderer)).toEqual(['saliendo']);

    await act(async () => {
      await jest.advanceTimersByTimeAsync(SIGN_OUT_SCREEN_DEADLINE_MS + 1_000);
    });
    // 21 s in: the old 20 s net would have lifted the band before the sign-out ended.
    expect(textsOf(renderer)).toEqual(['saliendo']);
    expect(signOut).toHaveBeenCalledTimes(1);

    await act(async () => {
      await jest.advanceTimersByTimeAsync(PREPARE_SIGN_OUT_MS);
      await done;
    });
    expect(textsOf(renderer)).toEqual(['quieto']);
  });

  it('what must be finished first is finished before the sign-out starts', async () => {
    const order: string[] = [];
    const signOut = jest.fn(async () => {
      order.push('signOut');
    });
    render(
      <SignOutProvider signOut={signOut}>
        <Probe
          prepare={async () => {
            order.push('prepare');
          }}
        />
      </SignOutProvider>,
    );
    await act(async () => {
      await runner.run();
    });
    expect(order).toEqual(['prepare', 'signOut']);
  });
});
