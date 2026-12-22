import { useRef, useState } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { acpQueryKeys } from '../../api/endpoints/acp'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient, queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { AgentDraftProvider } from './AgentDraftProvider'
import { AgentThreadView } from './AgentThreadView'
import { FloatingAgentBar } from './FloatingAgentBar'
import { RichMentionComposer } from './RichMentionComposer'
import { AGENT_MENTION_QUERY_KEY } from './agentMentionData'
import {
  AGENT_MENTION_EXTRAS_KEY, assetIds, computeTriggerPortalPos, entityPrompt, findInlineMentionRanges, splitEntityText,
  resolveAtomicMentionDeletion, workspaceReferences, type AttachedEntity,
} from './agentEntities'

const asset = { kind: 'asset', title: '版面', id: 'a' } as const
const task = { kind: 'task', title: '版面', id: 'b' } as const
const folder = { kind: 'topic', title: 'High Rated', id: 'col_smart_high_rated', entityType: 'folder', status: 'smart' } as const
const byId = screen.getByTestId
const submit = vi.fn()
const initial = useUIStore.getState()

function Harness() {
  const [value, onChange] = useState('')
  const [entities, onEntities] = useState<AttachedEntity[]>([])
  const ref = useRef<HTMLTextAreaElement>(null)
  return <>
    <RichMentionComposer value={value} onChange={onChange} entities={entities} onEntities={onEntities}
      textareaRef={ref} testId="compose" onSelectSlash={vi.fn()} onSubmit={submit} hideInlineEntities />
    <output data-testid="out">{entityPrompt(value, entities)}</output>
  </>
}

function mount() {
  const qc = createStudioQueryClient()
  qc.setQueryData(AGENT_MENTION_QUERY_KEY, [asset, task, { kind: 'module', title: '底栏', id: 'm' }])
  qc.setQueryData(AGENT_MENTION_EXTRAS_KEY, { items: [folder] })
  render(<QueryClientProvider client={qc}><Harness /></QueryClientProvider>)
  const el = byId('compose') as HTMLTextAreaElement
  el.focus()
  const edit = (value: string, caret = value.length) =>
    fireEvent.change(el, { target: { value, selectionStart: caret, selectionEnd: caret } })
  return { el, edit }
}

beforeEach(() => {
  setStudioLocale('zh-CN')
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ items: [] })))
})
afterEach(() => {
  cleanup()
  submit.mockReset()
  useUIStore.setState(initial, true)
  vi.unstubAllGlobals()
})

describe('Agent composer editing', () => {
  it.each(['@', '＠', '/', '／'])('does not send a dismissed standalone %s trigger', (trigger) => {
    const { el, edit } = mount()
    edit(trigger)
    fireEvent.keyDown(el, { key: 'Escape' })
    fireEvent.keyDown(el, { key: 'Enter' })
    expect(submit).not.toHaveBeenCalled()
    edit('正常消息')
    fireEvent.keyDown(el, { key: 'Enter' })
    expect(submit).toHaveBeenCalledTimes(1)
  })

  it('fits the visual viewport and narrow anchor, including a raised mobile keyboard', () => {
    const anchor = document.createElement('div')
    anchor.getBoundingClientRect = () => new DOMRect(850, 420, 268, 60)
    vi.stubGlobal('visualViewport', { offsetLeft: 40, offsetTop: 80, width: 940, height: 420 })
    for (const mode of ['slash', 'mention'] as const) {
      expect(computeTriggerPortalPos(anchor, mode, 'top')).toMatchObject({
        width: 268, left: 704, maxHeight: 324, resolvedPlacement: 'top',
      })
    }
    vi.stubGlobal('visualViewport', { offsetLeft: 40, offsetTop: 80, width: 240, height: 420 })
    expect(computeTriggerPortalPos(anchor, 'slash', 'top')).toMatchObject({ width: 224, left: 48 })
  })

  it('shows command names once, keeps recent choices first and hides narrow previews', () => {
    const { el, edit } = mount()
    edit('/')
    expect(screen.queryByTestId('slash-command-preview')).toBeNull()
    const tag = byId('agent-slash-option-tag')
    expect(tag.textContent?.match(/\/tag/g)).toHaveLength(1)
    fireEvent.click(tag)
    edit('/')
    expect(screen.getAllByRole('option')[0]).toBe(byId('agent-slash-option-tag'))
    expect(byId('agent-slash-option-tag')).toHaveAttribute('data-recent', 'true')
    fireEvent.keyDown(el, { key: 'Escape' })
    el.getBoundingClientRect = () => new DOMRect(20, 500, 530, 60)
    edit('/chart')
    expect(byId('slash-command-preview')).toBeInTheDocument()
  })

  it('sends only canonical linked references and round-trips encoded tag names', () => {
    const tag = { kind: 'tag', id: 'tag:raw', title: '#画面 / UI', tagValue: '#画面 / UI' } as const
    const prompt = entityPrompt('', [tag])
    expect(prompt).toBe('@[#画面 / UI](weft://tag/%E7%94%BB%E9%9D%A2%20%2F%20UI)')
    expect(workspaceReferences([tag, task], prompt)).toEqual([{ kind: 'tag', id: '画面 / UI' }])
    expect(workspaceReferences([tag, task], '#画面 / UI weft://task/b @[版面](weft://task/bb)')).toEqual([])
    expect(entityPrompt('', [splitEntityText(prompt)[1] as AttachedEntity])).toBe(prompt)
  })

  it('selects across filters and inserts once into the middle without losing same-name identities', () => {
    const { el, edit } = mount()
    edit('对照＠ 校验', 3)
    fireEvent.click(byId('mention-multi'))
    fireEvent.click(byId('agent-mention-option-asset-a'))
    fireEvent.click(byId('mention-filter-task'))
    fireEvent.keyDown(el, { key: 'Enter' })
    fireEvent.click(byId('mention-filter-more'))
    fireEvent.click(byId('mention-filter-folder'))
    expect(screen.getByRole('listbox')).toHaveTextContent('高分精选')
    expect(screen.getByRole('listbox')).toHaveTextContent('智能文件夹')
    fireEvent.click(screen.getByRole('option'))
    expect(byId('mention-commit')).toHaveTextContent('插入 3 项')
    expect(el.value).toBe('对照＠ 校验')
    fireEvent.keyDown(el, { key: 'Enter', metaKey: true })
    expect(el.value).toBe('对照@版面 @任务·版面 @高分精选 校验')
    expect(byId('out').textContent).toBe('对照@[版面](weft://asset/a) @[版面](weft://task/b) @[高分精选](weft://collection/col_smart_high_rated) 校验')
    expect(submit).not.toHaveBeenCalled()
    el.setSelectionRange(4, 5)
    fireEvent.keyDown(el, { key: 'Delete' })
    expect(byId('out').textContent).not.toContain('asset/a')
    expect(byId('out').textContent).toContain('task/b')
    fireEvent.keyDown(el, { key: 'z', ctrlKey: true })
    expect(byId('out').textContent).toContain('asset/a')
  })

  it('keeps newline, text selection and IME keys native and skips intermediate input in undo', () => {
    const { el, edit } = mount()
    edit('@')
    for (const key of ['Enter', 'Tab', 'ArrowRight']) {
      expect(fireEvent.keyDown(el, { key, shiftKey: true })).toBe(true)
    }
    fireEvent.compositionStart(el)
    edit('@ban')
    edit('@版')
    fireEvent.keyDown(el, { key: 'Enter' })
    fireEvent.compositionEnd(el)
    expect(el.value).toBe('@版')
    fireEvent.keyDown(el, { key: 'z', metaKey: true })
    expect(el.value).toBe('@')
    expect(submit).not.toHaveBeenCalled()
  })

  it('resets the highlighted row on a new search and links the textarea to the active option', () => {
    const { el, edit } = mount()
    edit('@')
    const list = screen.getByRole('listbox')
    expect(el).toHaveAttribute('aria-controls', list.id)
    fireEvent.keyDown(el, { key: 'ArrowDown' })
    expect(byId('agent-mention-option-task-b').id).toBe(el.getAttribute('aria-activedescendant'))
    edit('@版')
    expect(byId('agent-mention-option-asset-a').id).toBe(el.getAttribute('aria-activedescendant'))
    fireEvent.keyDown(el, { key: 'Escape' })
    expect(el).not.toHaveAttribute('aria-controls')
    edit('')
    edit('@版')
    expect(within(screen.getByRole('listbox')).getAllByRole('option')).toHaveLength(2)
    fireEvent.keyDown(el, { key: 'Tab' })
    el.setSelectionRange(2, 2)
    fireEvent.click(el)
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it('keeps a detached asset out of the floating draft, and requires attachment while locked', () => {
    useUIStore.setState({ selectedAssetId: 'a', activeSessionId: null, agentLocked: false, agentContextPrompt: null,
      inspectorTab: 'details', rightDrawerMode: 'collapsed', rightDrawerPeeking: false, stagedDispatch: null, daemonReadonly: false })
    const qc = createStudioQueryClient()
    qc.setQueryData(queryKeys.vaultAsset('a'), { ...asset, sensitivity: 'normal' })
    const view = (drawer: boolean) => <QueryClientProvider client={qc}><AgentDraftProvider>
      {drawer ? <AgentThreadView selectedAssetId="a" /> : <FloatingAgentBar />}
    </AgentDraftProvider></QueryClientProvider>
    const { rerender } = render(view(true))
    const action = () => within(byId('drawer-asset-context')).getByRole('button')
    expect(action()).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(action())
    rerender(view(false))
    expect(screen.queryByTestId('floating-context-pill')).toBeNull()
    rerender(view(true))
    act(() => useUIStore.setState({ agentLocked: true, activeSessionId: 'another' }))
    expect(action()).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(action())
    expect(screen.queryByTestId('drawer-asset-context')).toBeNull()
    fireEvent.click(byId('agent-starter-compare'))
    expect(useUIStore.getState().comparisonChoices).toEqual([{ id: 'a', title: '版面' }])
    qc.clear()
  })

  it('shares the same draft between surfaces and isolates session undo', () => {
    useUIStore.setState({ activeSessionId: null, selectedAssetId: null, agentContextPrompt: null, daemonReadonly: false,
      inspectorTab: 'details', rightDrawerMode: 'collapsed', rightDrawerPeeking: false, stagedDispatch: null })
    const qc = createStudioQueryClient()
    qc.setQueryData(AGENT_MENTION_QUERY_KEY, [asset])
    const view = (drawer: boolean) => <QueryClientProvider client={qc}><AgentDraftProvider>
      {drawer ? <AgentThreadView selectedAssetId={null} /> : <FloatingAgentBar />}
    </AgentDraftProvider></QueryClientProvider>
    const { rerender } = render(view(false))
    fireEvent.change(byId('floating-agent-input'), { target: { value: '检查@' } })
    fireEvent.click(byId('agent-mention-option-asset-a'))
    rerender(view(true))
    expect(byId('drawer-thread-input')).toHaveValue('检查@版面 ')
    expect(byId('composer-inline-mention')).toBeVisible()
    act(() => useUIStore.getState().setActiveSessionId('another'))
    fireEvent.keyDown(byId('drawer-thread-input'), { key: 'z', ctrlKey: true })
    expect(byId('drawer-thread-input')).toHaveValue('')
    act(() => useUIStore.getState().setActiveSessionId(null))
    expect(byId('drawer-thread-input')).toHaveValue('检查@版面 ')
  })

  it('displays the actual executor of an existing session and keeps the new-session preference', () => {
    const qc = createStudioQueryClient()
    useUIStore.setState({ activeSessionId: 'history', activeAgentId: 'primary', stagedDispatch: null })
    qc.setQueryData(acpQueryKeys.agents, { items: [
      { id: 'primary', slug: 'primary', name: 'Default', enabled: true, kind: 'byok' },
      { id: 'editor', slug: 'editor', name: '交付审校', enabled: true, kind: 'headless_cli' },
    ] })
    qc.setQueryData(acpQueryKeys.session('history'), { id: 'history', agent_id: 'editor', agent_slug: 'editor', messages: [
      { id: 'late', role: 'assistant', status: 'failed', content_markdown: 'Agent execution failed: context deadline exceeded' },
      { id: 'partial', role: 'assistant', status: 'cancelled', content_markdown: '保留部分结果' },
    ] })
    render(<QueryClientProvider client={qc}><AgentThreadView selectedAssetId={null} /></QueryClientProvider>)
    expect(byId('bound-session-agent')).toHaveTextContent('交付审校')
    expect(byId('agent-turn-receipt')).toHaveTextContent('等待回复超时')
    expect(screen.queryByTestId('thread-save-canvas-late')).toBeNull()
    expect(screen.getByText('保留部分结果')).toBeVisible()
    fireEvent.click(byId('agent-session-new'))
    expect(screen.queryByTestId('bound-session-agent')).toBeNull()
    expect(useUIStore.getState().activeAgentId).toBe('primary')
  })

  it('finds assets beyond the initial page, waits for settled input and ignores stale results', async () => {
    const qc = createStudioQueryClient()
    qc.setQueryData(AGENT_MENTION_QUERY_KEY, Array.from({ length: 60 }, (_, i) => ({ ...asset, id: String(i) })))
    qc.setQueryData(AGENT_MENTION_EXTRAS_KEY, { items: [] })
    const fetch = vi.fn(async () => Response.json({ items: [{ id: 'archive', title: '春季目录' }] }))
    vi.stubGlobal('fetch', fetch)
    render(<QueryClientProvider client={qc}><Harness /></QueryClientProvider>)
    const input = byId('compose')
    fireEvent.change(input, { target: { value: '@春' } })
    fireEvent.change(input, { target: { value: '@春季' } })
    expect(fetch).not.toHaveBeenCalled()
    await waitFor(() => expect(byId('agent-mention-option-asset-archive')).toBeVisible())
    expect(fetch).toHaveBeenCalledTimes(1)
    fireEvent.change(input, { target: { value: '@秋季' } })
    expect(screen.queryByTestId('agent-mention-option-asset-archive')).toBeNull()
  })

  it('detaches a replaced inline reference when the browser edits without a keydown', () => {
    const { el, edit } = mount()
    edit('@')
    fireEvent.click(byId('agent-mention-option-asset-a'))
    fireEvent.input(el, { target: { value: '新说明' }, inputType: 'insertFromPaste' })
    expect(byId('out').textContent).toBe('新说明')
  })

  it('keeps repeated references, skips emails and separates asset IDs from metadata', () => {
    const text = '@版面 @版面 mail@版面'
    expect(findInlineMentionRanges(text, [asset])).toHaveLength(2)
    expect(resolveAtomicMentionDeletion(text, [asset], 'Delete', 0, 0)?.nextEntities).toEqual([asset])
    expect(workspaceReferences([asset, task, task, folder], entityPrompt(text, [asset, task, folder]))).toEqual([{ kind: 'task', id: 'b' }, { kind: 'folder', id: folder.id }])
    expect(assetIds([asset, task, asset, folder])).toEqual(['a'])
  })
})
