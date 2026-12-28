import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AssetDTO, CollectionDTO, CreatorProjectDTO } from '../api/types.gen'
import { formatTranslation, setStudioLocale } from '../i18n'
import { createStudioQueryClient } from '../state/queryClient'
import { useUIStore } from '../state/ui'
import { CommandPalette } from './CommandPalette'
import { buildCommandItems, type CommandActs, type CommandSources } from './commandPaletteItems'

const asset = { id: 'ast_1', title: '任务清单海报', tags: ['tag:海报'], source_type: 'local', created_at: '2026-12-20T08:00:00Z', blob: { media_kind: 'image', mime: 'image/png', format: 'png', family: 'photo', preview: 'ready', width: 1200, height: 800 } } as unknown as AssetDTO
const project = (id: string, title: string, day: string) => ({ id, title, slug: id, stage: 'building', summary: '', markdown_doc: '# 开头\n正文', updated_at: `2026-12-${day}T08:00:00Z` }) as unknown as CreatorProjectDTO
const smart = { id: 'col_1', name: '四星以上', kind: 'smart', query_expr: 'rating:>=4' } as unknown as CollectionDTO

const acts = (): CommandActs => ({ navigate: vi.fn(), selectAsset: vi.fn(), play: vi.fn(), writeNote: vi.fn(), askAgent: vi.fn(), make: vi.fn(), setTheme: vi.fn(), toggleLocale: vi.fn() })
const list = (search: string, more: Partial<CommandSources> = {}, act = acts()) =>
  buildCommandItems({ search, asked: search, assets: [], hits: [], tracks: [], projects: [], collections: [], zh: true, platform: 'mac', readOnly: false, t: (key, params) => formatTranslation('zh-CN', key, params), ...more }, act)

describe('what the palette offers', () => {
  it('begins with the last three documents, the pages and what can be made', () => {
    const items = list('', { projects: [project('a', '旧的', '01'), project('b', '新的', '20'), project('c', '中间', '10'), project('d', '最旧', '00')] })
    expect(items.slice(0, 3).map(({ label }) => label)).toEqual(['新的', '中间', '旧的'])
    expect(items.map(({ id }) => id)).toEqual(expect.arrayContaining(['all', 'build', 'tasks', 'topics', 'playbook', 'prototypes', 'share', 'music', 'insights', 'settings', 'new-local', 'new-task']))
    expect(items.some(({ id }) => id.startsWith('theme-'))).toBe(false)
  })

  it('puts the page before the things when its name is typed, and the things first otherwise', () => {
    const things = { assets: [asset] }
    expect(list('任务', things)[0].id).toBe('tasks')
    expect(list('tasks', things)[0].id).toBe('tasks')
    expect(list('清单', things)[0].id).toBe('asset:ast_1')
  })

  it('says what a thing is in words, never by its address or a query', () => {
    const hints = [...list('四星', { collections: [smart] }), ...list('')].flatMap(({ hint }) => (hint ? [hint] : []))
    expect(hints).toContain('智能文件夹')
    expect(hints.filter((hint) => /^\/|:/.test(hint))).toEqual([])
  })

  it('finds tasks, topics and prototypes through the search of the server, and leaves out what has a list of its own', () => {
    const act = acts()
    const items = list('封面', { hits: [
      { entity_kind: 'task', id: 'tsk_1', title: '换封面', snippet: '竖版', route: '/tasks?task=tsk_1' },
      { entity_kind: 'asset', id: 'ast_9', title: '封面', snippet: '', route: '/library?asset=ast_9' },
    ] }, act)
    expect(items.map(({ id }) => id)).toEqual(['task:tsk_1', 'everywhere'])
    items[0].run()
    expect(act.navigate).toHaveBeenCalledWith('/tasks?task=tsk_1')
  })

  it('forgives a slip of the finger only when nothing fits', () => {
    expect(list('setings').some(({ id }) => id === 'settings')).toBe(true)
    expect(list('zz').map(({ id }) => id)).toEqual(['everywhere'])
  })

  it('makes nothing new in a library that can only be read', () => {
    expect(list('', { readOnly: true }).some(({ id }) => id.startsWith('new-'))).toBe(false)
  })
})

describe('the palette', () => {
  beforeEach(() => {
    setStudioLocale('zh-CN')
    useUIStore.setState({ commandPaletteOpen: true })
  })
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })
  const Where = () => <output data-testid="where">{useLocation().pathname}</output>
  const open = () => render(<QueryClientProvider client={createStudioQueryClient()}><MemoryRouter initialEntries={['/library']}><CommandPalette /><Where /></MemoryRouter></QueryClientProvider>)

  it('keeps the pages when a part of the search is down, and tries again', async () => {
    const ask = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify({ error: 'down' }), { status: 503 }))
    open()
    expect(await screen.findByTestId('command-palette-query-error')).toHaveTextContent('有一部分现在找不了')
    expect(screen.getByTestId('palette-item-all')).toBeInTheDocument()
    const before = ask.mock.calls.length
    fireEvent.click(screen.getByRole('button', { name: '再试一次' }))
    await waitFor(() => expect(ask.mock.calls.length).toBeGreaterThan(before))
  })

  it('is walked through with the arrow keys and opened with Enter, but not by the Enter of an input method', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify({ items: [], tracks: [], tags: [], hits: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } }))
    open()
    const field = screen.getByTestId('command-palette-input')
    const chosen = () => screen.getAllByRole('option').find((option) => option.getAttribute('aria-selected') === 'true')
    expect(chosen()).toHaveTextContent('素材库')
    fireEvent.keyDown(field, { key: 'ArrowDown' })
    expect(chosen()).toHaveTextContent('落地')
    expect(field).toHaveAttribute('aria-activedescendant', chosen()!.id)
    fireEvent.keyDown(field, { key: 'ArrowUp' })
    fireEvent.keyDown(field, { key: 'ArrowUp' })
    expect(chosen()).toBe(screen.getAllByRole('option').at(-1))

    fireEvent.change(field, { target: { value: '任务' } })
    fireEvent.keyDown(field, { key: 'Enter', isComposing: true })
    expect(screen.getByTestId('where')).toHaveTextContent('/library')
    fireEvent.keyDown(field, { key: 'Enter' })
    expect(screen.getByTestId('where')).toHaveTextContent('/tasks')
    expect(screen.queryByTestId('command-palette')).not.toBeInTheDocument()
  })
})
