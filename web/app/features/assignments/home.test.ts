import { describe, expect, it } from 'vitest'
import { hasPermission } from '~/core/permissions'
import { ROLE_PERMISSIONS } from '~/config/permissions'
import { homeFor } from '~/features/assignments/home'
import { HomeView } from '~/features/assignments/types'
import { UserRole } from '~/types/user'

// Where each person lands, from the real grant list: a change to a role's
// permissions that moves someone to another screen turns this red.

function homeOf(role: string, hasProject: boolean): HomeView {
  return homeFor({
    canReport: hasPermission(ROLE_PERMISSIONS, role, 'reports:create'),
    canReadBoard: hasPermission(ROLE_PERMISSIONS, role, 'board:read'),
    hasProject,
  })
}

describe('homeFor', () => {
  it('opens the report for a resident with a project', () => {
    expect(homeOf(UserRole.RESIDENT, true)).toBe(HomeView.REPORT)
  })

  it('asks a resident without a project which one is theirs', () => {
    expect(homeOf(UserRole.RESIDENT, false)).toBe(HomeView.CHOOSE_PROJECT)
  })

  it('sends a regional leader without a project to the board: an admin gives it', () => {
    expect(homeOf(UserRole.REGIONAL_LEADER, false)).toBe(HomeView.BOARD)
  })

  it('opens the report for a regional leader who also has a project', () => {
    expect(homeOf(UserRole.REGIONAL_LEADER, true)).toBe(HomeView.REPORT)
  })

  it('sends quality to the board, with or without a project', () => {
    expect(homeOf(UserRole.QUALITY, false)).toBe(HomeView.BOARD)
    expect(homeOf(UserRole.QUALITY, true)).toBe(HomeView.BOARD)
  })

  it('treats an admin like a regional leader: the report with a project, the board without', () => {
    expect(homeOf(UserRole.ADMIN, true)).toBe(HomeView.REPORT)
    expect(homeOf(UserRole.ADMIN, false)).toBe(HomeView.BOARD)
  })

  it('shows nothing to a role with no permissions', () => {
    expect(homeOf('viewer', false)).toBe(HomeView.NOTHING)
    expect(homeOf('viewer', true)).toBe(HomeView.NOTHING)
  })
})
