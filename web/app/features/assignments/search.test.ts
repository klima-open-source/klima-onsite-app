import type { ProjectOption } from '~/features/assignments/types'
import { describe, expect, it } from 'vitest'
import { matchProjects } from '~/features/assignments/search'

const MAGANGUE: ProjectOption = { id: 'p1', code: '0054', name: 'Magangué Occidente' }
const GIRON: ProjectOption = { id: 'p2', code: '0063', name: 'Girón Occidente' }
const MALAMBO: ProjectOption = { id: 'p3', code: '0071', name: 'Malambo Caracolí' }
const ALL = [MAGANGUE, GIRON, MALAMBO]

describe('matchProjects', () => {
  it('finds a project by part of its name', () => {
    expect(matchProjects(ALL, 'maga')).toEqual([MAGANGUE])
  })

  it('finds it by its code', () => {
    expect(matchProjects(ALL, '0054')).toEqual([MAGANGUE])
  })

  it('returns everything for an empty search, in the order given', () => {
    expect(matchProjects(ALL, '')).toEqual(ALL)
    expect(matchProjects(ALL, '   ')).toEqual(ALL)
  })

  it('ignores accents and capitals, on both sides', () => {
    expect(matchProjects(ALL, 'GIRON')).toEqual([GIRON])
    expect(matchProjects(ALL, 'girón')).toEqual([GIRON])
    expect(matchProjects(ALL, 'caracoli')).toEqual([MALAMBO])
  })

  it('keeps every project that matches', () => {
    expect(matchProjects(ALL, 'ma')).toEqual([MAGANGUE, MALAMBO])
  })

  it('finds nothing for a search that matches nothing', () => {
    expect(matchProjects(ALL, 'bogotá')).toEqual([])
  })

  it('finds a terrain by the code of any of its projects', () => {
    const terrain = { ...MAGANGUE, siteCodes: ['0054', '0055', '0056'] }
    const alone = { ...GIRON, siteCodes: ['0063'] }

    expect(matchProjects([terrain, alone], '0056')).toEqual([terrain])
    expect(matchProjects([terrain, alone], '0063')).toEqual([alone])
  })
})
