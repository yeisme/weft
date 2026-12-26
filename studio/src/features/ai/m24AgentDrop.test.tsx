import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, useInRouterContext } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setStudioLocale } from '../../i18n'
import { useAgentRunStore } from '../../state/agentRunStore'
import { createStudioQueryClient, queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { ASSET_ID_MIME, ASSET_IDS_MIME } from '../vault/dragPayload'
import { AGENT_MENTION_QUERY_KEY } from './agentMentionData'
import { AgentThreadView } from './AgentThreadView'
import { AgentLayer } from './layer/AgentLayer'

vi.mock('./layer/useStartResearch', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./layer/useStartResearch')>()
  return { ...actual, useResearchSettings: () => ({ data: { auto: false, limits: { max_pages: 10 } }, isError: false, isLoading: false }) }
})
import { WEFT_ENTITY_MIME } from './useComposerDropZone'

function mockDataTransfer(entries: Record<string, string>, files: File[] = []): DataTransfer {
  const types = [...Object.keys(entries), ...(files.length > 0 ? ['Files'] : [])]
  return {
    types,
    files: files as unknown as FileList,
    dropEffect: 'none',
    effectAllowed: 'all',
    getData: (mime: string) => entries[mime] ?? '',
    setData: () => undefined,
    clearData: () => undefined,
    setDragImage: () => undefined,
    items: [] as unknown as DataTransferItemList,
  } as DataTransfer
}

function FloatingAgentBar() {
  const inRouter = useInRouterContext()
  const layer = <AgentLayer stageRef={{ current: null }} />
  return inRouter ? layer : <MemoryRouter>{layer}</MemoryRouter>
}

beforeEach(() => {
  localStorage.clear()
  setStudioLocale('zh-CN')
  useAgentRunStore.getState().clearRun()
  useUIStore.setState({
    theme: 'light',
    rightDrawerMode: 'collapsed',
    rightDrawerPeeking: false,
    inspectorOpen: false,
    inspectorTab: 'details',
    aiDockTab: 'thread',
    floatingComposerOpen: false,
    agentContextPrompt: null,
    agentFocusNonce: 0,
    activeAgentId: 'weft-byok',
    activeSessionId: null,
    stagedDispatch: null,
    dispatchingTaskId: null,
    agentStreaming: false,
    selectedAssetId: null,
    activeBuildDocument: null,
    activePrototypeContext: null,
    activeCanvasBoardId: null,
    daemonReadonly: false,
    toasts: [],
  })
})

afterEach(() => {
  useAgentRunStore.getState().clearRun()
  cleanup()
  vi.restoreAllMocks()
})

describe('M24 Universal Drag-and-Drop onto AI Composers', () => {
  it('says where a drag will land without flickering, and attaches asset cards and stacks rather than their plain text', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url === '/api/v1/vault/assets/ast_2') {
        return new Response(
          JSON.stringify({
            id: 'ast_2',
            title: '极简网格规范',
            summary: '12 栏栅格',
            source_type: 'note',
            blob: { sha256: 'b2', size: 120, mime: 'text/markdown', media_kind: 'document', created_at: '2026-12-08T00:00:00Z' },
            stage: 'spark',
            rating: 0,
            rights: 'internal',
            sensitivity: 'normal',
            qa_status: 'pass',
            revision: 1,
            created_at: '2026-12-08T00:00:00Z',
            updated_at: '2026-12-08T00:00:00Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response(JSON.stringify({ items: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })

    const qc = createStudioQueryClient()
    qc.setQueryData(queryKeys.vaultAsset('ast_1'), {
      id: 'ast_1',
      title: '缓存主视觉',
      source_type: 'local',
      blob: { sha256: 'b1', size: 2048, mime: 'image/png', media_kind: 'image', created_at: '2026-12-08T00:00:00Z' },
    })

    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/library']}>
          <FloatingAgentBar />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    const bar = screen.getByTestId('agent-box')
    const textarea = screen.getByTestId('floating-agent-input')
    expect(bar).toBeInTheDocument()

    const dt = mockDataTransfer({
      [ASSET_ID_MIME]: 'ast_1',
      [ASSET_IDS_MIME]: JSON.stringify(['ast_1', 'ast_2']),
      'text/plain': 'weft://asset/ast_1\nweft://asset/ast_2',
    })

    // Over the box it says what letting go will do.
    fireEvent.dragEnter(bar, { dataTransfer: dt })
    expect(bar).toHaveAttribute('data-drag-over', 'true')
    expect(screen.getByTestId('agent-drop-overlay')).toHaveTextContent('松手，带上它')

    // Entering & leaving nested textarea does not clear isDragOver (depth counter prevents flicker)
    fireEvent.dragEnter(textarea, { dataTransfer: dt })
    fireEvent.dragLeave(bar, { dataTransfer: dt })
    expect(screen.getByTestId('agent-drop-overlay')).toBeInTheDocument()

    // Each dropped asset appears once, and nothing is written into the words.
    fireEvent.drop(bar, { dataTransfer: dt })
    await waitFor(() => {
      expect(screen.getByText('缓存主视觉')).toBeInTheDocument()
      expect(screen.getByText('极简网格规范')).toBeInTheDocument()
    })
    expect(textarea).toHaveValue('')
    expect((textarea as HTMLTextAreaElement).value).not.toContain('weft://asset/')
    expect(fetchSpy.mock.calls.some(([u]) => String(u) === '/api/v1/vault/assets/ast_1')).toBe(false)
    expect(fetchSpy.mock.calls.some(([u]) => String(u) === '/api/v1/vault/assets/ast_2')).toBe(true)
  })

  it('uploads dropped OS local files via vault ingest when enabled and blocks upload in readonly mode', async () => {
    const ingestCalls: FormData[] = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      if (url === '/api/v1/vault/assets:ingest' && init?.method === 'POST') {
        ingestCalls.push(init.body as FormData)
        return new Response(
          JSON.stringify({
            asset: {
              id: 'ast_up_1',
              title: 'field-recording',
              source_type: 'local',
              blob: { sha256: 'u1', size: 1024, mime: 'audio/wav', media_kind: 'audio', created_at: '2026-12-08T00:00:00Z' },
              stage: 'spark',
              rating: 0,
              rights: 'internal',
              sensitivity: 'normal',
              qa_status: 'pass',
              revision: 1,
              created_at: '2026-12-08T00:00:00Z',
              updated_at: '2026-12-08T00:00:00Z',
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response(JSON.stringify({ items: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })

    const qc = createStudioQueryClient()
    const invalidateSpy = vi.spyOn(qc, 'invalidateQueries')
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <AgentThreadView selectedAssetId={null} />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    const card = screen.getByTestId('agent-box')
    const file = new File(['audio-bytes'], 'field-recording.wav', { type: 'audio/wav' })
    const dt = mockDataTransfer({}, [file])

    fireEvent.dragEnter(card, { dataTransfer: dt })
    expect(screen.getByTestId('agent-drop-overlay')).toHaveTextContent('松手，存进库里并带上')
    fireEvent.drop(card, { dataTransfer: dt })

    await waitFor(() => {
      expect(ingestCalls).toHaveLength(1)
      expect(screen.getByText('field-recording')).toBeInTheDocument()
    })
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.vaultAssetsAll })
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: AGENT_MENTION_QUERY_KEY })
    expect(useUIStore.getState().toasts.some((item) => item.tone === 'success')).toBe(true)

    // Readonly mode blocks OS file upload
    act(() => {
      useUIStore.setState({ daemonReadonly: true })
    })
    fireEvent.drop(card, { dataTransfer: dt })
    expect(ingestCalls).toHaveLength(1)
  })

  it('attaches structured application/x-weft-entity payloads and quotes sectionMarkdown + plain text drops', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ items: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )

    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/library']}>
          <FloatingAgentBar />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    const bar = screen.getByTestId('agent-box')
    const textarea = screen.getByTestId('floating-agent-input') as HTMLTextAreaElement

    // 1. Structured entity pill (task)
    fireEvent.drop(bar, {
      dataTransfer: mockDataTransfer({
        [WEFT_ENTITY_MIME]: JSON.stringify({
          kind: 'task',
          id: 'tsk_42',
          title: '整理音色库',
          subtitle: '优先标注采样率',
        }),
      }),
    })
    expect(screen.getByText('整理音色库')).toBeInTheDocument()

    // 2. Structured section entity with markdown excerpt
    fireEvent.drop(bar, {
      dataTransfer: mockDataTransfer({
        [WEFT_ENTITY_MIME]: JSON.stringify({
          kind: 'section',
          id: 'sec_1',
          title: '设计原则',
          sectionMarkdown: '保持 4.5:1 对比度\n简洁优先',
        }),
      }),
    })
    expect(textarea.value).toContain('> **设计原则**')
    expect(textarea.value).toContain('> 保持 4.5:1 对比度')
    expect(textarea.value).toContain('> 简洁优先')

    // 3. Plain text drop appends blockquote lines
    fireEvent.change(textarea, { target: { value: '请帮我分析：' } })
    fireEvent.drop(bar, {
      dataTransfer: mockDataTransfer({
        'text/plain': '第一行内容  \n第二行内容',
      }),
    })
    expect(textarea.value).toBe('请帮我分析：\n> 第一行内容\n> 第二行内容')
  })

  it('keeps the open document beside dropped assets, folders and prototypes, each of them once', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ items: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )
    useUIStore.setState({
      activeBuildDocument: {
        projectId: 'prj_live',
        title: 'Live Co-Edit Doc',
        frontmatterEntries: [],
        linkedAssetsCount: 2,
      },
    })

    const qc = createStudioQueryClient()
    qc.setQueryData(queryKeys.vaultAsset('ast_drop_1'), {
      id: 'ast_drop_1',
      title: '配色参考图',
      source_type: 'local',
      blob: { sha256: 'd1', size: 1024, mime: 'image/png', media_kind: 'image', created_at: '2026-12-08T00:00:00Z' },
    })

    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/build/prj_live']}>
          <FloatingAgentBar />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    const bar = screen.getByTestId('agent-box')
    const openDocument = () => screen.getByTestId('agent-scope')
    expect(openDocument()).toHaveTextContent('Live Co-Edit Doc')

    await act(async () => {
      fireEvent.drop(bar, { dataTransfer: mockDataTransfer({ [ASSET_ID_MIME]: 'ast_drop_1' }) })
      await Promise.resolve()
    })
    fireEvent.drop(bar, {
      dataTransfer: mockDataTransfer({
        [WEFT_ENTITY_MIME]: JSON.stringify([
          { kind: 'folder', id: 'col_7', title: '品牌文件夹' },
          { kind: 'prototype', id: 'proto_3', title: '首页原型' },
        ]),
      }),
    })

    expect(screen.getByTestId('entity-pill-asset-ast_drop_1')).toBeInTheDocument()
    expect(screen.getByTestId('entity-pill-folder-col_7')).toBeInTheDocument()
    expect(screen.getByTestId('entity-pill-prototype-proto_3')).toBeInTheDocument()
    expect(bar).toContainElement(screen.getByTestId('entity-pill-asset-ast_drop_1'))
    expect(openDocument()).toHaveTextContent('Live Co-Edit Doc')

    // Dropping the same asset again never duplicates
    await act(async () => {
      fireEvent.drop(bar, { dataTransfer: mockDataTransfer({ [ASSET_ID_MIME]: 'ast_drop_1' }) })
      await Promise.resolve()
    })
    expect(screen.getAllByTestId('entity-pill-asset-ast_drop_1')).toHaveLength(1)

    // Taking pieces off leaves the rest, and the document, where they were.
    fireEvent.click(screen.getByRole('button', { name: '移除 品牌文件夹' }))
    fireEvent.click(screen.getByRole('button', { name: '移除 首页原型' }))
    expect(screen.queryByTestId('entity-pill-folder-col_7')).toBeNull()
    expect(screen.queryByTestId('entity-pill-prototype-proto_3')).toBeNull()
    expect(screen.getByTestId('entity-pill-asset-ast_drop_1')).toBeInTheDocument()
    expect(openDocument()).toHaveTextContent('Live Co-Edit Doc')
    expect(openDocument()).toHaveAttribute('aria-pressed', 'true')
  })
})
