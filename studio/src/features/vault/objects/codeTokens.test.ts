import { describe, expect, it } from 'vitest'
import { codeTokens } from './codeTokens'

describe('code tokens', () => {
  it('recognises comments, strings, numbers, keywords, functions, and plain words', () => {
    expect(codeTokens('const answer = fn("ok", 42) // keep')).toEqual([
      ['const', 'k'], [' '], ['answer'], [' = '], ['fn', 'k'], ['('], ['"ok"', 's'], [', '], ['42', 'n'], [') '], ['// keep', 'c'],
    ])
  })

  it('keeps unknown words and hash strings intact', () => {
    expect(codeTokens('#fff color # comment')).toEqual([
      ['#'], ['fff'], [' '], ['color'], [' '], ['# comment', 'c'],
    ])
  })
})
