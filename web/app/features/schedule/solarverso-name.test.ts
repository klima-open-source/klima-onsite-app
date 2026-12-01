import { describe, expect, it } from 'vitest'
import { splitProjectName } from '~~/server/utils/solarverso'

describe('splitProjectName', () => {
  it('takes the code out of the usual Solarverso name', () => {
    expect(splitProjectName('Minigranja 0054 - Magangué Occidente', 'COLBOLT8P1')).toEqual({
      code: '0054',
      name: 'Magangué Occidente',
    })
  })

  it('falls back to the base name when there is no code', () => {
    expect(splitProjectName('Pijiño del Carmen Norte 2', 'COLMAGT281P2_PIJINO')).toEqual({
      code: 'COLMAGT281P2_PIJINO',
      name: 'Pijiño del Carmen Norte 2',
    })
  })
})
