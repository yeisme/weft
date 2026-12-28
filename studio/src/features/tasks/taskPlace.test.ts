import { afterEach, describe, expect, it, vi } from 'vitest'
import { rememberView, resolveTasks } from './taskPlace'

const screen = (phone: boolean) => vi.stubGlobal('matchMedia', (query: string) => ({ matches: phone && query.includes('767px'), media: query, addEventListener() {}, removeEventListener() {} }))
const at = (search: string) => resolveTasks(new URLSearchParams(search))

afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.clear()
})

describe('Where the tasks page begins', () => {
  it('begins with the canvas on a desk and with the days on a phone', () => {
    screen(false)
    expect(at('')).toEqual({ place: { kind: 'board', id: 'default' }, view: 'canvas' })
    screen(true)
    expect(at('')).toEqual({ place: { kind: 'list', id: 'all' }, view: 'timeline' })
  })

  it('goes where the address says, and otherwise back to what was open the last time, on a phone as well', () => {
    screen(true)
    expect(at('view=canvas').view).toBe('canvas')
    expect(at('board=topic:top_1')).toEqual({ place: { kind: 'topic', id: 'top_1' }, view: 'canvas' })
    rememberView('canvas', '')
    expect(at('').view).toBe('canvas')
    rememberView('kanban', '')
    expect(at('')).toEqual({ place: { kind: 'list', id: 'all' }, view: 'kanban' })
  })
})
