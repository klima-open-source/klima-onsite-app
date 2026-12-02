/**
 * @jest-environment node
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import React from 'react';
import { Text } from 'react-native';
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
  MyProjectProvider,
  PROJECT_READ_DEADLINE_MS,
  useMyProject,
} from '../../../src/onsite/home/use-my-project';
import type { OnsiteApi } from '../../../src/onsite/net/api';
import { flush, render, textsOf } from '../../../test-support/screen';

jest.mock('~/core/logger', () => ({ logger: { error: jest.fn() } }));

const PROJECT = { id: 'p1', code: '0054', name: 'Magangué Occidente' };

let mockState: AuthState = { status: SessionStatus.SIGNED_OUT, profile: null };
const mockRequest = jest.fn();
const mockApi: OnsiteApi = { request: (...args) => mockRequest(...args) };
jest.mock('../../../src/onsite/auth/SessionProvider', () => ({
  useSession: () => ({ state: mockState, api: mockApi }),
}));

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

function Probe(): React.JSX.Element {
  const { project, settled } = useMyProject();
  return (
    <Text>{`${settled ? 'settled' : 'reading'}:${
      project?.code ?? 'none'
    }`}</Text>
  );
}

function open(state: AuthState) {
  mockState = state;
  return render(
    <MyProjectProvider>
      <Probe />
    </MyProjectProvider>,
  );
}

beforeEach(async () => {
  jest.clearAllMocks();
  jest.useRealTimers();
  await AsyncStorage.clear();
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
  it('is read back only for the person it belongs to', async () => {
    const cache = createMyProjectCache(AsyncStorage);
    await cache.write('u1', PROJECT);
    await expect(cache.read('u1')).resolves.toEqual(PROJECT);
    await expect(cache.read('u2')).resolves.toBeNull();
  });

  it('a damaged copy is no copy', async () => {
    await AsyncStorage.setItem(OnsiteStorageKey.MY_PROJECT, '{nope');
    await expect(
      createMyProjectCache(AsyncStorage).read('u1'),
    ).resolves.toBeNull();
  });
});

describe('MyProjectProvider', () => {
  it('for whoever it does not decide the home of, reads and asks nothing, and is settled at once', async () => {
    for (const state of [
      { status: SessionStatus.SIGNED_OUT, profile: null } as AuthState,
      signedIn(UserRole.RESIDENT, false),
      signedIn(UserRole.COORDINATOR, true),
    ]) {
      const renderer = open(state);
      expect(textsOf(renderer)).toEqual(['settled:none']);
      await flush();
    }
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('a pilot resident: the copy on the phone first, then the server, which is kept for next time', async () => {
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
    expect(textsOf(renderer)).toEqual(['settled:0054']);

    answer([{ ...PROJECT, code: '0099' }]);
    await flush();
    expect(textsOf(renderer)).toEqual(['settled:0099']);
    await expect(
      createMyProjectCache(AsyncStorage).read('u1'),
    ).resolves.toMatchObject({ code: '0099' });
  });

  it('without signal the copy stays', async () => {
    await createMyProjectCache(AsyncStorage).write('u1', PROJECT);
    mockRequest.mockRejectedValue(new AppError('NETWORK'));
    const renderer = open(signedIn(UserRole.RESIDENT, true));
    await flush();
    expect(textsOf(renderer)).toEqual(['settled:0054']);
  });

  it('the server saying «none» ends a stale copy', async () => {
    await createMyProjectCache(AsyncStorage).write('u1', PROJECT);
    mockRequest.mockResolvedValue([]);
    const renderer = open(signedIn(UserRole.RESIDENT, true));
    await flush();
    expect(textsOf(renderer)).toEqual(['settled:none']);
  });

  it('a copy that belongs to someone else is never shown', async () => {
    await createMyProjectCache(AsyncStorage).write('u2', PROJECT);
    mockRequest.mockReturnValue(new Promise(() => undefined));
    const renderer = open(signedIn(UserRole.RESIDENT, true, 'u1'));
    await flush();
    expect(textsOf(renderer)).toEqual(['settled:none']);
  });

  it('a storage that never answers holds the home only for its bounded time', async () => {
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
    expect(textsOf(renderer)).toEqual(['settled:none']);
  });
});
