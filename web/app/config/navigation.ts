import type { Component } from 'vue'
import type { Permission } from '~/config/permissions'
import {
  CalendarRangeIcon,
  ChartColumnIcon,
  ClipboardListIcon,
  FilmIcon,
  PackageIcon,
  LayoutGridIcon,
  MegaphoneIcon,
  TrophyIcon,
  UserCheckIcon,
  UsersIcon,
} from '@lucide/vue'

/**
 * The buckets the sidebar renders, in this order. A group with no visible items
 * is not rendered, so adding one costs an entry here and a label below.
 */
export enum NavigationGroup {
  Main = 'main',
}

export interface NavigationItem {
  title: string
  icon: Component
  to: string
  group: NavigationGroup
  /**
   * Hides the item when the user lacks it. Presentation only — the route
   * middleware is what enforces the page, and it looks the permission up in
   * AUTH_ROUTE_PERMISSIONS. Keep the two in agreement or the menu will offer a
   * link that 403s.
   */
  requiredPermission: Permission
}

// ─── Navigation items ─────────────────────────────────────────────────────────
// Add/remove items here. The sidebar and the site header derive from this list.
export const NAVIGATION_ITEMS: NavigationItem[] = [
  {
    title: 'Hoy',
    icon: ClipboardListIcon,
    to: '/',
    group: NavigationGroup.Main,
    // Only for people who report; whoever only follows the work lands on the board instead.
    requiredPermission: 'reports:create',
  },
  {
    title: 'Tablero',
    icon: LayoutGridIcon,
    to: '/tablero',
    group: NavigationGroup.Main,
    requiredPermission: 'board:read',
  },
  {
    title: 'Cronograma',
    icon: CalendarRangeIcon,
    to: '/cronograma',
    group: NavigationGroup.Main,
    requiredPermission: 'board:read',
  },
  {
    title: 'Avisos',
    icon: MegaphoneIcon,
    to: '/avisos',
    group: NavigationGroup.Main,
    requiredPermission: 'notices:send',
  },
  {
    title: 'Uso',
    icon: ChartColumnIcon,
    to: '/uso',
    group: NavigationGroup.Main,
    requiredPermission: 'usage:read',
  },
  {
    title: 'Asignaciones',
    icon: UsersIcon,
    to: '/asignaciones',
    group: NavigationGroup.Main,
    requiredPermission: 'assignments:manage',
  },
  {
    title: 'Personas',
    icon: UserCheckIcon,
    to: '/personas',
    group: NavigationGroup.Main,
    requiredPermission: 'people:register',
  },
  {
    title: 'Fotograma',
    icon: FilmIcon,
    to: '/fotograma',
    group: NavigationGroup.Main,
    requiredPermission: 'photos:watch',
  },
  {
    title: 'Inventario',
    icon: PackageIcon,
    to: '/inventario',
    group: NavigationGroup.Main,
    requiredPermission: 'inventory:sync',
  },
  {
    title: 'Ranking',
    icon: TrophyIcon,
    to: '/ranking',
    group: NavigationGroup.Main,
    requiredPermission: 'ranking:read',
  },
]

export const NAVIGATION_GROUP_LABELS: Record<NavigationGroup, string> = {
  [NavigationGroup.Main]: 'Obra',
}
