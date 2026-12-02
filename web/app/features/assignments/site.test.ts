import { describe, expect, it } from 'vitest'
import {
  assignableProjects,
  coversLine,
  leftBehindLine,
  siteMatesLine,
  siteSentLabel,
} from '~/features/assignments/site'

const ALONE = {
  code: '0054',
  name: 'Magangué Occidente',
  siteCodes: ['0054'],
  siteThreadCodes: ['0054'],
}
const TERRAIN = {
  code: '0054',
  name: 'Magangué Occidente',
  siteCodes: ['0054', '0055', '0056'],
  siteThreadCodes: ['0054', '0055', '0056'],
}
/** 0056 has no Discord thread: it is covered, and gets no post. */
const ONE_WITHOUT_THREAD = { ...TERRAIN, siteThreadCodes: ['0054', '0055'] }

describe('siteMatesLine', () => {
  it('names every other project of the terrain under the project', () => {
    expect(siteMatesLine(TERRAIN)).toBe('y 0055, 0056')
    expect(siteMatesLine({ ...TERRAIN, code: '0055' })).toBe('y 0054, 0056')
    // Covered all the same, thread or not.
    expect(siteMatesLine(ONE_WITHOUT_THREAD)).toBe('y 0055, 0056')
  })

  it('says nothing for a project alone, or a copy kept by the previous app', () => {
    expect(siteMatesLine(ALONE)).toBeNull()
    expect(siteMatesLine({ code: '0054', name: 'Magangué Occidente' })).toBeNull()
  })
})

describe('siteSentLabel', () => {
  it('is where a report went: only the threads it went to count', () => {
    expect(siteSentLabel(ALONE)).toBe('0054 · Magangué Occidente')
    expect(siteSentLabel(TERRAIN)).toBe('0054 · Magangué Occidente y 2 más')
    expect(siteSentLabel(ONE_WITHOUT_THREAD)).toBe('0054 · Magangué Occidente y 1 más')
    expect(siteSentLabel({ ...TERRAIN, siteThreadCodes: ['0054'] })).toBe(
      '0054 · Magangué Occidente',
    )
    expect(siteSentLabel({ code: '0054', name: 'Magangué Occidente' })).toBe(
      '0054 · Magangué Occidente',
    )
  })
})

describe('coversLine', () => {
  it("tells an admin where the person's reports will also go", () => {
    expect(coversLine(TERRAIN)).toBe('Cubre también 0055 y 0056: su reporte saldrá en esos hilos.')
    expect(
      coversLine({
        ...TERRAIN,
        code: '0056',
        siteCodes: ['0055', '0056'],
        siteThreadCodes: ['0055', '0056'],
      }),
    ).toBe('Cubre también 0055: su reporte saldrá en ese hilo.')
  })

  it('a project of the terrain without a thread is named apart: it gets no post', () => {
    expect(coversLine(ONE_WITHOUT_THREAD)).toBe(
      'Cubre también 0055: su reporte saldrá en ese hilo (0056 no tiene hilo de Discord).',
    )
    expect(coversLine({ ...TERRAIN, siteThreadCodes: ['0054'] })).toBe(
      'Cubre también 0055 y 0056 (no tienen hilo de Discord).',
    )
  })

  it('says nothing for a project alone', () => {
    expect(coversLine(ALONE)).toBeNull()
  })
})

describe('leftBehindLine', () => {
  const project = (code: string, siteCodes: string[]) => ({ code, name: code, siteCodes })

  it('says which projects of a terrain stay apart when only some of it is joined', () => {
    const terrain = ['0054', '0055', '0056']
    expect(leftBehindLine([project('0054', terrain), project('0055', terrain)])).toBe(
      '0056 queda en su terreno aparte.',
    )
    expect(leftBehindLine([project('0054', terrain), project('0099', ['0099'])])).toBe(
      '0055 y 0056 quedan en su terreno aparte.',
    )
  })

  it('says nothing when whole terrains, or projects alone, are joined', () => {
    const terrain = ['0054', '0055']
    expect(
      leftBehindLine([
        project('0054', terrain),
        project('0055', terrain),
        project('0099', ['0099']),
      ]),
    ).toBeNull()
    expect(leftBehindLine([project('0098', ['0098']), project('0099', ['0099'])])).toBeNull()
  })
})

describe('assignableProjects', () => {
  const work = { code: '0054', inOperation: false, underConstruction: true }
  const farm = { code: '0071', inOperation: true, underConstruction: false }
  const keptInWorks = { code: '0072', inOperation: true, underConstruction: true }

  it('leaves out the farms that already operate, and keeps the works and the ones kept in works', () => {
    expect(assignableProjects([work, farm, keptInWorks])).toEqual([work, keptInWorks])
  })
})
