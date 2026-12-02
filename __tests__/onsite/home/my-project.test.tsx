/**
 * @jest-environment node
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import React from 'react';
import { AppState, Text } from 'react-native';
import { act } from 'react-test-renderer';
import { AppError } from '~/core/errors';
import { UserRole } from '~/types/user';
import { SessionStatus } from '../../../src/onsite/auth/auth-service';
import type { AuthState } from '../../../src/onsite/auth/auth-service';
import { OnsiteStorageKey } from '../../../src/onsite/auth/profile-cache';
import {
  createMyProjectCache,
  fetchMyProject,
  theProjectIn,
} from '../../../src/onsite/home/my-project';
import {
  HomeHold,
  MyProjectProvider,
  PROJECT_READ_DEADLINE_MS,
  PROJECT_RETRY_FIRST_MS,
  useCaptureUnderWay,
  useHeldWhileReporting,
  useMyProject,
  useProjectHold,
} from '../../../src/onsite/home/use-my-project';
import type { OnsiteApi } from '../../../src/onsite/net/api';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import {
  flush,
  PHONE,
  render,
  rerender,
  textsOf,
} from '../../../test-support/screen';

jest.mock('~/core/logger', () => ({ logger: { error: jest.fn() } }));

const PROJECT = { id: 'p1', code: '0054', name: 'Magangué Occidente' };

let mockState: AuthState = { status: SessionStatus.SIGNED_OUT, profile: null };
const mockRequest = jest.fn();
const mockApi: OnsiteApi = { request: (...args) => mockRequest(...args) };
let mockProvisional = false;
/** The session's epoch: every sign-in and sign-out moves it; the restore's own «try later» does not. */
let mockEpoch = 0;
const mockEpochOf = () => mockEpoch;
jest.mock('../../../src/onsite/auth/SessionProvider', () => ({
  useSession: () => ({
    state: mockState,
    api: mockApi,
    provisional: mockProvisional,
    epoch: mockEpochOf,
  }),
}));
let mockRegained: () => void = () => undefined;
jest.mock('../../../src/platform/net-state', () => ({
  onConnectivityRegained: (listener: () => void) => {
    mockRegained = listener;
    return () => undefined;
  },
}));
const mockAppState: Array<(state: string) => void> = [];

function signedIn(role: UserRole, reportScreen: boolean, id = 'u1'): AuthState {
  return {
    status: SessionStatus.SIGNED_IN,
    profile: {
      user: {
        id,
        email: 'ana@example.com',
        name: 'Ana',
        role,
        created_at: '2026-01-01T00:00:00.000Z',
        updated_at: '2026-01-01T00:00:00.000Z',
      },
      client: { reportScreen, minVersion: null },
      savedAt: '2026-12-01T12:00:00.000Z',
    },
  };
}

const tapped: { holdNow: () => void } = { holdNow: () => undefined };

function Probe(props: { held?: boolean }): React.JSX.Element {
  const { project, status, problem } = useMyProject();
  tapped.holdNow = useProjectHold(
    props.held === true ? HomeHold.REPORT : HomeHold.NONE,
  );
  return (
    <Text>{`${status}:${project?.code ?? 'none'}${
      problem ? `:${problem}` : ''
    }`}</Text>
  );
}

function tree(state: AuthState, held = false) {
  mockState = state;
  return (
    <MyProjectProvider>
      <Probe held={held} />
    </MyProjectProvider>
  );
}

function open(state: AuthState, held = false) {
  return render(tree(state, held));
}

/** The home's role as the room shows it, over a home that holds (or not) a report. */
function RoleProbe(props: {
  role: UserRole;
  held: boolean;
}): React.JSX.Element {
  const shown = useHeldWhileReporting(props.role);
  return (
    <>
      <Text>{shown}</Text>
      <HoldingHome held={props.held} />
    </>
  );
}

function HoldingHome(props: { held: boolean }): null {
  tapped.holdNow = useProjectHold(
    props.held ? HomeHold.REPORT : HomeHold.NONE,
  );
  return null;
}

/** Whether the provider says a capture is under way, over a home that holds at `level`. */
function CaptureProbe(props: { level: HomeHold }): React.JSX.Element {
  const capturing = useCaptureUnderWay();
  tapped.holdNow = useProjectHold(props.level);
  return <Text>{capturing ? 'capturing' : 'not capturing'}</Text>;
}

function captureTree(level: HomeHold) {
  mockState = signedIn(UserRole.RESIDENT, true);
  return (
    <MyProjectProvider>
      <CaptureProbe level={level} />
    </MyProjectProvider>
  );
}

function roleTree(role: UserRole, held: boolean) {
  mockState = signedIn(role, true);
  return (
    <MyProjectProvider>
      <RoleProbe role={role} held={held} />
    </MyProjectProvider>
  );
}

beforeEach(async () => {
  jest.clearAllMocks();
  mockProvisional = false;
  mockEpoch = 0;
  jest.useRealTimers();
  mockAppState.length = 0;
  jest
    .spyOn(AppState, 'addEventListener')
    .mockImplementation((_type, handler) => {
      mockAppState.push(handler as (state: string) => void);
      return { remove: () => undefined };
    });
  await AsyncStorage.clear();
});
afterEach(() => {
  jest.restoreAllMocks();
});

describe('theProjectIn: the web’s rule, a list of exactly one', () => {
  it('one project is the answer; none or several is no project', () => {
    expect(theProjectIn([{ ...PROJECT, region: null }])).toEqual(PROJECT);
    expect(theProjectIn([])).toBeNull();
    expect(theProjectIn([PROJECT, { ...PROJECT, id: 'p2' }])).toBeNull();
  });

  it('a list that cannot be read is not an answer', () => {
    expect(theProjectIn({ projects: [] })).toBeUndefined();
    expect(theProjectIn([{ id: 'p1' }])).toBeUndefined();
    expect(theProjectIn([{ ...PROJECT, id: '' }])).toBeUndefined();
  });
});

describe('fetchMyProject', () => {
  it('asks GET /api/projects as the person and only as them', async () => {
    mockRequest.mockResolvedValue([PROJECT]);
    await expect(fetchMyProject(mockApi, 'u1')).resolves.toEqual(PROJECT);
    expect(mockRequest).toHaveBeenCalledWith(
      '/api/projects',
      expect.objectContaining({ sentAs: 'u1' }),
    );
  });

  it('an unreadable answer is an error, never «no project»', async () => {
    mockRequest.mockResolvedValue({ nope: true });
    await expect(fetchMyProject(mockApi, 'u1')).rejects.toBeInstanceOf(
      AppError,
    );
  });
});

describe('the copy on the phone', () => {
  it('is read back only for the person it belongs to; someone else’s goes', async () => {
    const cache = createMyProjectCache(AsyncStorage);
    await cache.write('u1', PROJECT);
    await expect(cache.read('u1')).resolves.toEqual(PROJECT);
    await expect(cache.read('u2')).resolves.toBeUndefined();
    await expect(
      AsyncStorage.getItem(OnsiteStorageKey.MY_PROJECT),
    ).resolves.toBeNull();
  });

  it('tells «the server said none» apart from «no copy»', async () => {
    const cache = createMyProjectCache(AsyncStorage);
    await expect(cache.read('u1')).resolves.toBeUndefined();
    await cache.write('u1', null);
    await expect(cache.read('u1')).resolves.toBeNull();
  });

  it('a damaged copy is no copy, and goes', async () => {
    await AsyncStorage.setItem(OnsiteStorageKey.MY_PROJECT, '{nope');
    await expect(
      createMyProjectCache(AsyncStorage).read('u1'),
    ).resolves.toBeUndefined();
    await expect(
      AsyncStorage.getItem(OnsiteStorageKey.MY_PROJECT),
    ).resolves.toBeNull();
  });
});

describe('MyProjectProvider', () => {
  it('for whoever it does not decide the home of, reads and asks nothing', async () => {
    for (const state of [
      { status: SessionStatus.SIGNED_OUT, profile: null } as AuthState,
      signedIn(UserRole.RESIDENT, false),
      signedIn(UserRole.COORDINATOR, true),
    ]) {
      const renderer = open(state);
      expect(textsOf(renderer)).toEqual(['not_needed:none']);
      await flush();
    }
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('a copy on the phone: the home opens with it at once, and the server’s answer replaces it', async () => {
    await createMyProjectCache(AsyncStorage).write('u1', PROJECT);
    let answer: (value: unknown) => void = () => undefined;
    mockRequest.mockReturnValue(
      new Promise(resolve => {
        answer = resolve;
      }),
    );
    const renderer = open(signedIn(UserRole.RESIDENT, true));
    expect(textsOf(renderer)).toEqual(['reading:none']);
    await flush();
    expect(textsOf(renderer)).toEqual(['known:0054']);

    answer([{ ...PROJECT, id: 'p9', code: '0099' }]);
    await flush();
    expect(textsOf(renderer)).toEqual(['known:0099']);
    await expect(
      createMyProjectCache(AsyncStorage).read('u1'),
    ).resolves.toMatchObject({ code: '0099' });
  });

  it('a changed assignment waits while the home holds a report, and applies once it is let go', async () => {
    await createMyProjectCache(AsyncStorage).write('u1', PROJECT);
    let answer: (value: unknown) => void = () => undefined;
    mockRequest.mockReturnValue(
      new Promise(resolve => {
        answer = resolve;
      }),
    );
    const renderer = open(signedIn(UserRole.RESIDENT, true), true);
    await flush();
    answer([{ ...PROJECT, id: 'p9', code: '0099' }]);
    await flush();
    expect(textsOf(renderer)).toEqual(['known:0054']);

    rerender(renderer, tree(signedIn(UserRole.RESIDENT, true), false));
    await flush();
    expect(textsOf(renderer)).toEqual(['known:0099']);
  });

  it('a tap that starts a capture holds at once: an answer landing before the next render waits too', async () => {
    await createMyProjectCache(AsyncStorage).write('u1', PROJECT);
    let answer: (value: unknown) => void = () => undefined;
    mockRequest.mockReturnValue(
      new Promise(resolve => {
        answer = resolve;
      }),
    );
    const renderer = open(signedIn(UserRole.RESIDENT, true));
    await flush();
    // The tap, the answer landing, and the render where the capture has started — in one batch.
    await act(async () => {
      tapped.holdNow();
      answer([{ ...PROJECT, id: 'p9', code: '0099' }]);
      await Promise.resolve();
      renderer.update(
        <SafeAreaProvider initialMetrics={PHONE}>
          {tree(signedIn(UserRole.RESIDENT, true), true)}
        </SafeAreaProvider>,
      );
    });
    await flush();
    expect(textsOf(renderer)).toEqual(['known:0054']);

    rerender(renderer, tree(signedIn(UserRole.RESIDENT, true), false));
    await flush();
    expect(textsOf(renderer)).toEqual(['known:0099']);
  });

  it('a tap that held at once and started nothing lets go at the next render', async () => {
    await createMyProjectCache(AsyncStorage).write('u1', PROJECT);
    mockRequest.mockReturnValue(new Promise(() => undefined));
    const renderer = open(signedIn(UserRole.RESIDENT, true));
    await flush();
    await act(async () => {
      tapped.holdNow();
      await Promise.resolve();
    });
    rerender(renderer, tree(signedIn(UserRole.RESIDENT, true), false));
    await flush();
    expect(textsOf(renderer)).toEqual(['known:0054']);
  });

  it('a changed role waits while the home holds a report, and applies once it is let go', async () => {
    await createMyProjectCache(AsyncStorage).write('u1', PROJECT);
    mockRequest.mockReturnValue(new Promise(() => undefined));
    const renderer = render(roleTree(UserRole.RESIDENT, true));
    await flush();
    expect(textsOf(renderer)).toEqual([UserRole.RESIDENT]);

    rerender(renderer, roleTree(UserRole.SAFETY_OFFICER, true));
    await flush();
    expect(textsOf(renderer)).toEqual([UserRole.RESIDENT]);

    rerender(renderer, roleTree(UserRole.SAFETY_OFFICER, false));
    await flush();
    expect(textsOf(renderer)).toEqual([UserRole.SAFETY_OFFICER]);
  });

  it('a role changed while nothing is held applies at once', async () => {
    await createMyProjectCache(AsyncStorage).write('u1', PROJECT);
    mockRequest.mockReturnValue(new Promise(() => undefined));
    const renderer = render(roleTree(UserRole.RESIDENT, false));
    await flush();
    rerender(renderer, roleTree(UserRole.STOREKEEPER, false));
    await flush();
    expect(textsOf(renderer)).toEqual([UserRole.STOREKEEPER]);
  });

  it('the tap that starts a capture holds the role at once, too', async () => {
    await createMyProjectCache(AsyncStorage).write('u1', PROJECT);
    mockRequest.mockReturnValue(new Promise(() => undefined));
    const renderer = render(roleTree(UserRole.RESIDENT, false));
    await flush();
    await act(async () => {
      tapped.holdNow();
      await Promise.resolve();
      renderer.update(
        <SafeAreaProvider initialMetrics={PHONE}>
          {roleTree(UserRole.STOREKEEPER, true)}
        </SafeAreaProvider>,
      );
    });
    await flush();
    expect(textsOf(renderer)).toEqual([UserRole.RESIDENT]);
  });

  it('a capture under way is told apart from a report on screen', async () => {
    mockRequest.mockReturnValue(new Promise(() => undefined));
    const renderer = render(captureTree(HomeHold.NONE));
    await flush();
    expect(textsOf(renderer)).toEqual(['not capturing']);

    rerender(renderer, captureTree(HomeHold.REPORT));
    await flush();
    expect(textsOf(renderer)).toEqual(['not capturing']);

    rerender(renderer, captureTree(HomeHold.CAPTURE));
    await flush();
    expect(textsOf(renderer)).toEqual(['capturing']);

    // The audio is kept: the report is still on screen, the capture is over.
    rerender(renderer, captureTree(HomeHold.REPORT));
    await flush();
    expect(textsOf(renderer)).toEqual(['not capturing']);
  });

  it('a home that goes away lets go of a capture, too', async () => {
    mockRequest.mockReturnValue(new Promise(() => undefined));
    function Reader(): React.JSX.Element {
      return <Text>{useCaptureUnderWay() ? 'capturing' : 'not capturing'}</Text>;
    }
    function Holder(): null {
      useProjectHold(HomeHold.CAPTURE);
      return null;
    }
    const tree2 = (shown: boolean) => (
      <MyProjectProvider>
        <Reader />
        {shown ? <Holder /> : null}
      </MyProjectProvider>
    );
    mockState = signedIn(UserRole.RESIDENT, true);
    const renderer = render(tree2(true));
    await flush();
    expect(textsOf(renderer)).toEqual(['capturing']);
    rerender(renderer, tree2(false));
    await flush();
    expect(textsOf(renderer)).toEqual(['not capturing']);
  });

  it('no copy: it keeps looking — never «no project» — until the server answers', async () => {
    let answer: (value: unknown) => void = () => undefined;
    mockRequest.mockReturnValue(
      new Promise(resolve => {
        answer = resolve;
      }),
    );
    const renderer = open(signedIn(UserRole.RESIDENT, true));
    await flush();
    expect(textsOf(renderer)).toEqual(['looking:none']);
    answer([PROJECT]);
    await flush();
    expect(textsOf(renderer)).toEqual(['known:0054']);
  });

  it('no copy, and the server says there is none: then it is known that there is none', async () => {
    mockRequest.mockResolvedValue([]);
    const renderer = open(signedIn(UserRole.RESIDENT, true));
    await flush();
    expect(textsOf(renderer)).toEqual(['known:none']);
  });

  it('no copy and no signal: still looking, and it asks again by itself, when the network is back and in front', async () => {
    jest.useFakeTimers();
    mockRequest.mockRejectedValue(new AppError('NETWORK'));
    const renderer = open(signedIn(UserRole.RESIDENT, true));
    await flush();
    expect(textsOf(renderer)).toEqual(['looking:none:no_connection']);
    expect(mockRequest).toHaveBeenCalledTimes(1);

    await act(async () => {
      await jest.advanceTimersByTimeAsync(PROJECT_RETRY_FIRST_MS);
    });
    expect(mockRequest).toHaveBeenCalledTimes(2);

    await act(async () => {
      mockRegained();
      await Promise.resolve();
    });
    expect(mockRequest).toHaveBeenCalledTimes(3);

    mockRequest.mockResolvedValue([PROJECT]);
    await act(async () => {
      mockAppState.forEach(listener => listener('active'));
      await Promise.resolve();
    });
    await flush();
    expect(textsOf(renderer)).toEqual(['known:0054']);
  });

  it('a server that answers wrong is not «no connection»', async () => {
    mockRequest.mockRejectedValue(new AppError('SERVER_ERROR'));
    const renderer = open(signedIn(UserRole.RESIDENT, true));
    await flush();
    expect(textsOf(renderer)).toEqual(['looking:none:server']);
  });

  it('a copy and no signal: the copy stays', async () => {
    await createMyProjectCache(AsyncStorage).write('u1', PROJECT);
    mockRequest.mockRejectedValue(new AppError('NETWORK'));
    const renderer = open(signedIn(UserRole.RESIDENT, true));
    await flush();
    expect(textsOf(renderer)).toEqual(['known:0054:no_connection']);
  });

  it('the server saying «none» ends a stale copy', async () => {
    await createMyProjectCache(AsyncStorage).write('u1', PROJECT);
    mockRequest.mockResolvedValue([]);
    const renderer = open(signedIn(UserRole.RESIDENT, true));
    await flush();
    expect(textsOf(renderer)).toEqual(['known:none']);
  });

  it('a copy that belongs to someone else is never shown, and goes', async () => {
    await createMyProjectCache(AsyncStorage).write('u2', PROJECT);
    mockRequest.mockReturnValue(new Promise(() => undefined));
    const renderer = open(signedIn(UserRole.RESIDENT, true, 'u1'));
    await flush();
    expect(textsOf(renderer)).toEqual(['looking:none']);
    await expect(
      AsyncStorage.getItem(OnsiteStorageKey.MY_PROJECT),
    ).resolves.toBeNull();
  });

  it('a cold start that shows signed out while storage is slow keeps the copy for when the session is back', async () => {
    await createMyProjectCache(AsyncStorage).write('u1', PROJECT);
    mockProvisional = true;
    const renderer = open({ status: SessionStatus.SIGNED_OUT, profile: null });
    await flush();
    mockProvisional = false;
    mockRequest.mockRejectedValue(new AppError('NETWORK'));
    rerender(renderer, tree(signedIn(UserRole.RESIDENT, true)));
    await flush();
    expect(textsOf(renderer)).toEqual(['known:0054:no_connection']);
  });

  it('signing out removes the copy', async () => {
    await createMyProjectCache(AsyncStorage).write('u1', PROJECT);
    mockRequest.mockResolvedValue([PROJECT]);
    const renderer = open(signedIn(UserRole.RESIDENT, true));
    await flush();
    rerender(
      renderer,
      tree({ status: SessionStatus.SIGNED_OUT, profile: null }),
    );
    await flush();
    await expect(
      AsyncStorage.getItem(OnsiteStorageKey.MY_PROJECT),
    ).resolves.toBeNull();
  });

  it('signing out while the session shown is still the provisional one (the service never answered) removes the copy too (M-R2-1)', async () => {
    await createMyProjectCache(AsyncStorage).write('u1', PROJECT);
    mockRequest.mockReturnValue(new Promise(() => undefined));
    mockProvisional = true;
    const renderer = open(signedIn(UserRole.RESIDENT, true));
    await flush();
    expect(textsOf(renderer)).toEqual(['known:0054']);

    // The person signs out: the sign-out moves the epoch, and the service says SIGNED_OUT.
    mockEpoch = 2;
    mockProvisional = false;
    rerender(
      renderer,
      tree({ status: SessionStatus.SIGNED_OUT, profile: null }),
    );
    await flush();
    await expect(
      AsyncStorage.getItem(OnsiteStorageKey.MY_PROJECT),
    ).resolves.toBeNull();
  });

  it('the restore’s own «try later» after a provisional signed-in is not a sign-out: the copy stays', async () => {
    await createMyProjectCache(AsyncStorage).write('u1', PROJECT);
    mockRequest.mockReturnValue(new Promise(() => undefined));
    mockProvisional = true;
    const renderer = open(signedIn(UserRole.RESIDENT, true));
    await flush();
    mockProvisional = false;
    rerender(
      renderer,
      tree({ status: SessionStatus.SIGNED_OUT, profile: null }),
    );
    await flush();
    await expect(
      AsyncStorage.getItem(OnsiteStorageKey.MY_PROJECT),
    ).resolves.not.toBeNull();
  });

  it('a storage that never answers holds the neutral moment only for its bounded time', async () => {
    jest.useFakeTimers();
    jest
      .spyOn(AsyncStorage, 'getItem')
      .mockReturnValue(new Promise(() => undefined));
    mockRequest.mockReturnValue(new Promise(() => undefined));
    const renderer = open(signedIn(UserRole.RESIDENT, true));
    expect(textsOf(renderer)).toEqual(['reading:none']);
    act(() => {
      jest.advanceTimersByTime(PROJECT_READ_DEADLINE_MS);
    });
    expect(textsOf(renderer)).toEqual(['looking:none']);
  });
});
