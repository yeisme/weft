import { describe, expect, it } from 'vitest'
import { listEnd, listTree, readList } from './listSyntax'

function parse(source: string) {
  const lines = source.split('\n')
  const list = readList(lines, 0)
  expect(list).not.toBeNull()
  return list!
}

describe('Markdown list syntax', () => {
  it('keeps bullets inside numbers and numbers inside bullets as nested lists', () => {
    const numbered = parse('1. one\n   - child\n   - second')
    expect(numbered.ordered).toBe(true)
    expect(numbered.items.map((item) => item.text)).toEqual(['one', 'child', 'second'])
    expect(listTree(numbered.ordered, numbered.start, numbered.items)).toMatchObject({
      items: [{ item: { text: 'one' }, inner: [{ ordered: false }] }],
    })

    const bullets = parse('- one\n  1. child\n  2. second')
    expect(listTree(bullets.ordered, bullets.start, bullets.items)).toMatchObject({
      items: [{ item: { text: 'one' }, inner: [{ ordered: true, start: 1 }] }],
    })
  })

  it('supports three levels and returning two levels at once', () => {
    const list = parse('- one\n  - two\n    - three\n- back')
    const tree = listTree(list.ordered, list.start, list.items)
    expect(tree.items).toHaveLength(2)
    expect(tree.items[0]?.inner[0]?.items[0]?.inner[0]?.items[0]?.item.text).toBe('three')
    expect(tree.items[1]?.item.text).toBe('back')
  })

  it('counts tabs as indentation', () => {
    const list = parse('1. one\n\t- child\n\t\t- grandchild')
    const tree = listTree(list.ordered, list.start, list.items)
    expect(tree.items[0]?.inner[0]?.items[0]?.inner[0]?.items[0]?.item.text).toBe('grandchild')
  })

  it('starts a new list when the other kind appears at the same level', () => {
    const lines = ['- bullet', '1. number', '- next']
    expect(listEnd(lines, 0)).toBe(1)
    expect(readList(lines, 1)?.ordered).toBe(true)
  })

  it('keeps task text and its source line when a task is nested', () => {
    const list = parse('- parent\n  - [x] done\n  - [ ] todo')
    expect(list.items).toEqual([
      { text: 'parent', lineIndex: 0, depth: undefined, sign: undefined },
      { text: 'done', checked: true, lineIndex: 1, depth: 1, sign: 'bullet' },
      { text: 'todo', checked: false, lineIndex: 2, depth: 1, sign: 'bullet' },
    ])
  })

  it('preserves a numbered list that starts at 3', () => {
    const list = parse('3. third\n4. fourth')
    expect(list.ordered).toBe(true)
    expect(list.start).toBe(3)
    expect(list.items.map((item) => item.text)).toEqual(['third', 'fourth'])
  })
})
