import type { H3Event } from 'h3'
import { describe, expect, it, vi } from 'vitest'
import { getBearerToken } from './session'

// The one reader of `Authorization`. What it accepts is deliberately narrow: a
// header that is merely close to a bearer token is no token at all.

function withHeader(value: string | undefined): H3Event {
  vi.stubGlobal('getRequestHeader', (_event: unknown, name: string) =>
    name.toLowerCase() === 'authorization' ? value : undefined,
  )
  return {} as H3Event
}

describe('getBearerToken', () => {
  it('reads the token of a well-formed header', () => {
    expect(getBearerToken(withHeader('Bearer abc.DEF-1_2~3+4/5=='))).toBe('abc.DEF-1_2~3+4/5==')
  })

  it.each([
    ['absent', undefined],
    ['empty', ''],
    ['another scheme', 'Basic dXNlcjpwYXNz'],
    ['lowercase scheme', 'bearer abc'],
    ['no token', 'Bearer '],
    ['two tokens', 'Bearer abc def'],
    ['a forbidden character', 'Bearer abc;def'],
    ['a newline', 'Bearer abc\ndef'],
    ['more than 4096 characters', `Bearer ${'a'.repeat(4097)}`],
  ])('answers null for a header that is %s', (_name, header) => {
    expect(getBearerToken(withHeader(header))).toBeNull()
  })

  it('accepts a token of exactly 4096 characters', () => {
    expect(getBearerToken(withHeader(`Bearer ${'a'.repeat(4096)}`))).toBe('a'.repeat(4096))
  })
})
