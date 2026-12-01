import { logger } from '~/core/logger'

/**
 * A read that stops at its cap cuts the rest off without a word. Says so: a
 * list that reaches its cap is no longer all of what exists, and somebody has
 * to raise the cap before the screen lies.
 */
export function logIfCapped(rows: readonly unknown[], cap: number, what: string): void {
  if (rows.length >= cap) {
    logger.error('capacity', new Error(`${what} reached its cap of ${cap}: the rest is cut off`))
  }
}
