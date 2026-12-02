/**
 * A farm that already operates and has nobody and nothing to say: the screens
 * that list works leave it out. Whoever lists projects asks here.
 */
export function isIdleOperatingFarm(operates: boolean, people: number, reports: number): boolean {
  return operates && people === 0 && reports === 0
}
