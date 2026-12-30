import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SkillProposalDTO } from '../../api/types.gen'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { useUndoStore } from '../../state/undoStore'
import { ProposalBatchGroup } from './ProposalDiffCard'
import { StrictMode } from 'react'
import * as ai from '../../api/endpoints/ai'
import * as changes from '../../api/endpoints/changes'
import { useProposals } from './layer/useProposals'
import { bindProposalUndo, useProposalState } from './proposalState'

/** As the daemon's gate writes them: an English title, and stand-ins where it has no text of the thing as it was. */
const gate = (id: string, over: Partial<SkillProposalDTO>): SkillProposalDTO => ({
  id, kind: 'tag_batch', title: 'Batch update tags/stage for 2 asset(s)', summary: 'Proposed by Agent via review gate',
  before_text: 'current tags', after_text: 'proposed tags/stage', applied: false,
  patch_payload: { asset_ids: ['a', 'b'], add_tags: ['warm'], remove_tags: ['draft'], stage: 'curated' }, ...over,
})

function mount(proposals: SkillProposalDTO[], onApplyBatch = vi.fn()) {
  const qc = createStudioQueryClient()
  const view = (items: SkillProposalDTO[]) => (
    <QueryClientProvider client={qc}>
      <ProposalBatchGroup proposals={items} daemonReadonly={false} applyingId={null} onApplyBatch={onApplyBatch} />
    </QueryClientProvider>
  )
  const { rerender } = render(view(proposals))
  return { onApplyBatch, show: (items: SkillProposalDTO[]) => rerender(view(items)) }
}

beforeEach(() => {
  setStudioLocale('zh-CN')
  localStorage.clear()
  useProposalState.setState({ dismissed: [], undo: {} })
  useUndoStore.getState().clear()
  useUIStore.setState({ daemonReadonly: false, undoBanner: null })
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('a change an Agent proposes', () => {
  it('is said in a sentence with what goes and what comes, and can be turned down and looked at again', () => {
    mount([gate('p1', {})])
    const card = screen.getByTestId('proposal-card-p1')
    expect(card).toHaveTextContent('改 2 份素材的标签和阶段')
    expect(card).not.toHaveTextContent(/Batch update|review gate|current tags|proposed tags/)
    expect([...card.querySelectorAll('li')].map((row) => [row.getAttribute('data-kind'), row.textContent?.replace(/^[+−]/, '')])).toEqual([
      ['del', '删去：#draft'], ['add', '新增：#warm'], ['add', '新增：阶段：已整理'],
    ])

    fireEvent.click(screen.getByRole('button', { name: '不用' }))
    expect(screen.getByTestId('proposal-card-p1')).toHaveTextContent('没有改')
    expect(screen.queryByRole('list')).toBeNull()
    expect(screen.queryByRole('button', { name: '改成这样' })).toBeNull()
    expect(JSON.parse(localStorage.getItem('weft-dismissed-proposals') ?? '[]')).toEqual(['p1'])

    fireEvent.click(screen.getByRole('button', { name: '再看看' }))
    expect(screen.getByRole('button', { name: '改成这样' })).toBeEnabled()
  })

  it('becomes one line once applied, and takes back the step that applying it put on the undo list', async () => {
    const proposal = gate('p1', {})
    const view = mount([proposal])
    fireEvent.click(screen.getByRole('button', { name: '改成这样' }))
    expect(view.onApplyBatch).toHaveBeenCalledWith(['p1'])

    const undo = vi.fn()
    act(() => {
      useUndoStore.getState().push({ label: 'Saved a note', serverChangeId: 'chg_other', undo: vi.fn(), redo: vi.fn() })
      const step = useUndoStore.getState().push({ label: '任意文案', serverChangeId: 'chg_1', undo, redo: vi.fn() })
      bindProposalUndo(['p1'], step)
    })
    useUIStore.setState({ undoBanner: { changeId: 'chg_1', summary: 'done' } })
    view.show([{ ...proposal, applied: true }])
    expect(screen.getByTestId('proposal-card-p1')).toHaveTextContent('改好了')

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '撤销' })) })
    expect(undo).toHaveBeenCalledTimes(1)
    expect(screen.getByTestId('proposal-card-p1')).toHaveTextContent('撤销了')
    expect(screen.queryByRole('button', { name: '撤销' })).toBeNull()
    expect(useUIStore.getState().undoBanner).toBeNull()
    // The step that was not this one stays where it is.
    expect(useUndoStore.getState().past.map((step) => step.serverChangeId)).toEqual(['chg_other'])
  })

  it.each(['thread', 'dock'])('keeps partial A separate from successful B in %s', async (entry) => {
    const qc = createStudioQueryClient()
    const invalidate = vi.spyOn(qc, 'invalidateQueries')
    const onRun = vi.fn()
    const { result } = renderHook(() => useProposals(entry === 'dock' ? null : 'session', entry === 'dock' ? onRun : undefined), {
      wrapper: ({ children }) => <StrictMode><QueryClientProvider client={qc}>{children}</QueryClientProvider></StrictMode>,
    })
    vi.spyOn(ai, 'applySkillProposal').mockImplementation(async (run, id) => {
      if (id === '2') throw new Error('failed')
      return { run: { id: run }, applied_proposal_id: id, change_id: 'change' + id, message: 'same' } as Awaited<ReturnType<typeof ai.applySkillProposal>>
    })
    const undo = vi.spyOn(changes, 'undoChange').mockResolvedValue({ restored_count: 1 } as Awaited<ReturnType<typeof changes.undoChange>>)
    await act(() => result.current.apply('A', ['1', '2']))
    expect(invalidate).toHaveBeenCalled()
    if (entry === 'dock') expect(onRun).toHaveBeenCalledWith({ id: 'A' })
    expect(useProposalState.getState().undo['2']).toBeUndefined()
    await act(() => result.current.apply('B', ['3', '4']))
    mount([gate('1', { applied: true }), gate('3', { applied: true }), gate('4', { applied: true })])
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '撤销' })) })
    expect(undo.mock.calls).toEqual([['change1']])
    expect(useUIStore.getState().undoBanner?.changeId).toBe('change4')
    expect(screen.getByTestId('proposal-card-1')).toHaveTextContent('撤销了')
    expect(screen.getByTestId('proposal-card-3')).toHaveTextContent('撤销这一批')
    await act(async () => { await useUndoStore.getState().undo() })
    expect(undo.mock.calls).toEqual([['change1'], ['change4'], ['change3']])
  })

  it('resumes an interrupted undo without repeating a completed request', async () => {
    const qc = createStudioQueryClient()
    const { result } = renderHook(() => useProposals(null), {
      wrapper: ({ children }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>,
    })
    vi.spyOn(ai, 'applySkillProposal').mockImplementation(async (_, id) => ({
      applied_proposal_id: id, change_id: id === '2' ? undefined : 'c' + id, message: 'same',
    } as Awaited<ReturnType<typeof ai.applySkillProposal>>))
    await act(() => result.current.apply('A', ['1', '2', '3']))
    expect(useProposalState.getState().undo['2']).toBeUndefined()
    const ok = { restored_count: 1 } as Awaited<ReturnType<typeof changes.undoChange>>
    const undo = vi.spyOn(changes, 'undoChange').mockResolvedValue(ok).mockResolvedValueOnce(ok).mockRejectedValueOnce(new Error('retry'))
    await expect(useUndoStore.getState().undo()).rejects.toThrow('retry')
    await useUndoStore.getState().undo()
    expect(undo.mock.calls).toEqual([['c3'], ['c1'], ['c1']])
    const redo = vi.spyOn(changes, 'redoChange').mockResolvedValue({} as Awaited<ReturnType<typeof changes.redoChange>>)
    await useUndoStore.getState().redo()
    expect(redo.mock.calls).toEqual([['c1'], ['c3']])
  })

  it('offers no way back for what cannot be taken back', () => {
    mount([gate('p1', { applied: true, kind: 'asset_summary' })])
    expect(screen.getByTestId('proposal-card-p1')).toHaveTextContent('改好了')
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('names the document it adds to and shows the lines that would be added', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ id: 'prj_1', title: '发布清单', markdown_doc: '# 发布清单\n' }))
    mount([gate('p2', { kind: 'project_doc_patch', title: 'Update project Markdown blueprint', before_text: 'existing document', after_text: 'revised blueprint', patch_payload: { project_id: 'prj_1', append_md: '## 下一步\n\n- [ ] 核对封面' } })])
    expect(await screen.findByText('在「发布清单」末尾加一段')).toBeVisible()
    const card = screen.getByTestId('proposal-card-p2')
    expect([...card.querySelectorAll('li[data-kind="add"]')]).toHaveLength(2)
    expect(card).toHaveTextContent('核对封面')
    expect(card).not.toHaveTextContent(/existing document|revised blueprint/)
  })

  it('reads a link to an asset in the text by its name', () => {
    mount([{ id: 'p7', kind: 'project_doc_patch', title: '新建文档「作品计划」', summary: '', after_text: '# 作品计划\n\n- @[十二栏网格](weft://asset/ast_1)', applied: false, patch_payload: { project_id: '', title: '作品计划', markdown_doc: '# 作品计划\n\n- @[十二栏网格](weft://asset/ast_1)' } }])
    const card = screen.getByTestId('proposal-card-p7')
    expect(card).toHaveTextContent('@十二栏网格')
    expect(card).not.toHaveTextContent('weft://')
  })

  it('marks the lines a new version of a document takes away', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ id: 'prj_1', title: 'Launch', markdown_doc: 'keep\nold line\nkeep too' }))
    setStudioLocale('en')
    mount([gate('p3', { kind: 'project_doc_patch', patch_payload: { project_id: 'prj_1', markdown_doc: 'keep\nnew line\nkeep too' } })])
    expect(await screen.findByText('Change the text of “Launch”')).toBeVisible()
    const card = screen.getByTestId('proposal-card-p3')
    expect(card.querySelector('li[data-kind="del"]')).toHaveTextContent('old line')
    expect(card.querySelector('li[data-kind="add"]')).toHaveTextContent('new line')
  })

  it('shows what an outside tool would be sent before it is run', () => {
    mount([gate('p4', {
      kind: 'external_mcp_call' as SkillProposalDTO['kind'], title: 'Run external tool notes/add', summary: 'External MCP write action intercepted by Approve-Before-Apply review gate',
      before_text: 'notes/add', after_text: '{"text":"hi"}', patch_payload: { tool: 'ext__notes__add', server_id: 'notes', tool_name: 'add', arguments: { text: 'hi', pin: true } },
    })])
    const card = screen.getByTestId('proposal-card-p4')
    expect(card).toHaveTextContent('用「notes」的 add')
    expect(card).toHaveTextContent('text: hi')
    expect(card).toHaveTextContent('pin: true')
    expect(card).not.toHaveTextContent('review gate')
    expect(screen.getByRole('button', { name: '照这样做' })).toBeEnabled()
  })

  it('keeps a title written in the language being read, whatever the names in it are written in', () => {
    setStudioLocale('en')
    mount([{ id: 'p5', kind: 'smart_folder_create', title: 'Make a smart folder “灵感”', summary: '', after_text: 'stage:spark has:tag', applied: false, patch_payload: { name: '灵感', query_expr: 'stage:spark has:tag' } }])
    expect(screen.getByTestId('proposal-card-p5')).toHaveTextContent('Make a smart folder “灵感”')
    cleanup()
    mount([{ id: 'p6', kind: 'tag_batch', title: '给 1 份素材加上 #video', summary: '', applied: false, patch_payload: { asset_ids: ['a'], add_tags: ['video'] } }])
    expect(screen.getByTestId('proposal-card-p6')).toHaveTextContent('Change the tags of 1 asset')
  })

  it('turns down every waiting change at once', () => {
    mount([gate('p1', {}), gate('p2', {})])
    fireEvent.click(screen.getByRole('button', { name: '都不用' }))
    expect(screen.queryByTestId('proposal-batch-apply')).toBeNull()
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0)
    expect(screen.getAllByRole('button', { name: '再看看' })).toHaveLength(2)
  })
})
