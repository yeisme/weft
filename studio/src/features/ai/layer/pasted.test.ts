import { describe, expect, it } from 'vitest'
import { LONG_TEXT, colorsIn, longText, readPaste, sameAddress, splitLinks, tableFromTabs } from './pasted'

describe('pasted content', () => {
  it('treats tracking parameters and a trailing slash as the same address', () => {
    expect(sameAddress('https://www.example.com/docs?utm_source=mail&id=7')).toBe('https://www.example.com/docs?id=7')
    const result = splitLinks('https://example.com/docs?utm_medium=mail https://example.com/docs')
    expect(result.links).toHaveLength(1)
    expect(result.rest).toBe('')
    expect(sameAddress('https://example.com/docs/')).toBe(sameAddress('https://example.com/docs'))
  })

  it('keeps punctuation outside an address', () => {
    const result = splitLinks('Read (https://example.com/page), then.')
    expect(result.links[0]?.url).toBe('https://example.com/page')
    expect(result.rest).toBe('Read (), then.')
  })

  it('finds addresses in the middle of Chinese text', () => {
    const result = splitLinks('请看https://example.cn/文章，然后告诉我')
    expect(result.links[0]).toMatchObject({ host: 'example.cn', label: 'example.cn/文章' })
    expect(result.rest).toBe('请看，然后告诉我')
  })

  it('turns spreadsheet tabs into a markdown table', () => {
    expect(tableFromTabs('Name\tScore\nAda\t10\nLin\t9')).toBe('| Name | Score |\n| --- | --- |\n| Ada | 10 |\n| Lin | 9 |')
    expect(readPaste('Name\tScore\nAda\t10')).toEqual({ insert: '| Name | Score |\n| --- | --- |\n| Ada | 10 |' })
  })

  it('recognizes a paste containing only colours', () => {
    expect(colorsIn('#fff, rgb(0 0 0), oklch(70% 0.2 40)')).toEqual(['#fff', 'rgb(0 0 0)', 'oklch(70% 0.2 40)'])
    expect(readPaste('#fff, rgb(0 0 0)')).toMatchObject({ piece: { kind: 'colors', text: '#fff\nrgb(0 0 0)' } })
  })

  it('folds long text and classifies code', () => {
    const words = 'a'.repeat(LONG_TEXT + 1)
    expect(readPaste(words)).toMatchObject({ piece: { kind: 'text', text: words } })
    const code = ['const one = 1', 'function two() {', '  return one', '}', 'const three = 3'].join('\n')
    expect(longText(code)).toMatchObject({ kind: 'code', text: code })
  })
})
