/**
 * @jest-environment node
 */
import { UserRole } from '~/types/user';
import type { User } from '~/types/user';
import {
  isAskedForPhoto,
  mayCreatePoint,
  photoOwnerOf,
} from '../../../src/onsite/photo-day/use-photo-day';

jest.mock('~/core/logger', () => ({ logger: { error: jest.fn() } }));

// Whose the photos of the day are on a phone, and who is asked for them: the rule of the rest of the person's data
// (the PERSON the server says the account holds), and no card at all for an account with no owner or no role.

function user(changes: Partial<User>): User {
  return {
    id: 'cuenta-1',
    email: 'x@example.com',
    name: 'Pablo',
    role: UserRole.STOREKEEPER,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    ...changes,
  };
}

describe('whose photos they are', () => {
  it('the person, not the account: a new account of the same person has the same key', () => {
    expect(photoOwnerOf(user({ id: 'cuenta-1', personId: 'persona-p' }))).toBe('persona-p');
    expect(photoOwnerOf(user({ id: 'cuenta-2', personId: 'persona-p' }))).toBe('persona-p');
    expect(photoOwnerOf(user({ id: 'cuenta-3', personId: 'persona-q' }))).toBe('persona-q');
  });
});

describe('who is asked', () => {
  it('the three roles that report on an obra, and nobody else', () => {
    for (const role of [UserRole.RESIDENT, UserRole.SAFETY_OFFICER, UserRole.STOREKEEPER]) {
      expect(isAskedForPhoto({ role })).toBe(true);
    }
    for (const role of [UserRole.ADMIN, UserRole.COORDINATOR, UserRole.QUALITY, UserRole.REGIONAL_LEADER, UserRole.OM_TECHNICIAN]) {
      expect(isAskedForPhoto({ role })).toBe(false);
    }
  });

  it('nobody in a state with no role (an account that holds no person yet, or an unknown one)', () => {
    expect(isAskedForPhoto(null)).toBe(false);
    expect(isAskedForPhoto({ role: undefined as unknown as UserRole })).toBe(false);
    expect(isAskedForPhoto({ role: 'invitado' as unknown as UserRole })).toBe(false);
  });

  it('only the resident creates a point from the phone', () => {
    expect(mayCreatePoint({ role: UserRole.RESIDENT })).toBe(true);
    expect(mayCreatePoint({ role: UserRole.STOREKEEPER })).toBe(false);
    expect(mayCreatePoint({ role: UserRole.SAFETY_OFFICER })).toBe(false);
  });
});
