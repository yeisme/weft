import { describe, expect, it } from 'vitest'
import { extractNoteTitle, replyHeadline } from './canvasNoteHelper'
import { stripFencedBlocks } from './replyBlockExtractor'

const fence = (code: string, lang = 'weft-ui') => ['```' + lang, code, '```'].join('\n')
const callout = fence(JSON.stringify({ kind: 'metrics', title: 'Launch checklist', items: [{ label: 'Ready', value: '3/5' }] }))
const brokenCard = fence('{ "kind": "asset-compare", ')

describe('stripFencedBlocks', () => {
  it('only trims text without fences', () => {
    expect(stripFencedBlocks('  hello\nworld \n')).toBe('hello\nworld')
  })

  it('removes the card with its markers and keeps the surrounding prose', () => {
    const md = `Intro line\n\n${callout}\n\nAfter the card`
    expect(stripFencedBlocks(md)).toBe('Intro line\n\n\nAfter the card')
    expect(stripFencedBlocks(callout)).toBe('')
  })

  it('handles tilde fences, indented fences and longer outer fences', () => {
    const md = [
      '~~~json', '# not a heading', '~~~',
      'keep one',
      '  ```bash', '  # install', '  ```',
      'keep two',
      '````md', '```', 'inner', '```', '````',
      'keep three',
    ].join('\n')
    expect(stripFencedBlocks(md).split('\n').filter(Boolean)).toEqual(['keep one', 'keep two', 'keep three'])
  })

  it('lets an unterminated block swallow the rest, as a streaming reply renders', () => {
    expect(stripFencedBlocks('Before\n```weft-ui\n{"kind":"callout"')).toBe('Before')
  })

  it('keeps a line of inline code out of the prose without opening a fence', () => {
    expect(stripFencedBlocks('```x``` stray\nnext line')).toBe('next line')
  })
})

describe('replyHeadline', () => {
  it('uses the leading card title instead of the fence marker', () => {
    expect(replyHeadline(`${callout}\n\nSome prose`, 'Agent Prototype')).toBe('Launch checklist')
  })

  it('joins the first two items of a leading comparison card', () => {
    const compare = fence(JSON.stringify({
      kind: 'asset-compare', title: 'Compare',
      items: ['alpha', 'beta', 'gamma'].map(id => ({ id, title: id, media: 'image', stage: 'spark', rating: 4, tags: [] })),
    }))
    expect(replyHeadline(compare, 'Agent Prototype')).toBe('alpha / beta')
  })

  it('skips a card it cannot read and takes the first prose line', () => {
    expect(replyHeadline(`${brokenCard}\n\n## Checkout redesign\nBody`, 'Agent Prototype')).toBe('Checkout redesign')
  })

  it('falls back when the reply is nothing but fenced blocks', () => {
    expect(replyHeadline(brokenCard, 'Agent Prototype')).toBe('Agent Prototype')
    expect(replyHeadline('   \n\n', 'Agent Pattern')).toBe('Agent Pattern')
  })

  it('removes heading, quote, list and wrapping emphasis marks but keeps inner punctuation', () => {
    expect(replyHeadline('## **Checkout redesign**', 'x')).toBe('Checkout redesign')
    expect(replyHeadline('> - Next-gen_plan v2', 'x')).toBe('Next-gen_plan v2')
    expect(replyHeadline('1. First step', 'x')).toBe('First step')
  })

  it('caps the heading at 60 characters with an ellipsis', () => {
    const long = '长'.repeat(75)
    expect(replyHeadline(long, 'x')).toBe(`${'长'.repeat(60)}…`)
    expect(replyHeadline('a'.repeat(60), 'x')).toBe('a'.repeat(60))
  })
})

describe('extractNoteTitle', () => {
  it('no longer titles a note by the marker of a fenced block it cannot parse', () => {
    expect(extractNoteTitle(`${brokenCard}\n\nHello world`, 'fallback')).toBe('Hello world')
    expect(extractNoteTitle(fence('console.log(1)', 'js'), 'fallback')).toBe('fallback')
  })

  it('keeps titling plain prose by its first line', () => {
    expect(extractNoteTitle('## Weekly review\nBody', 'fallback')).toBe('Weekly review')
  })
})
