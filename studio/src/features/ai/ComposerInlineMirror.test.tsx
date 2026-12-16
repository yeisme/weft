import { useRef, useState } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { setStudioLocale, useI18n } from '../../i18n'
import { createStudioQueryClient, queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { ASSET_ID_MIME } from '../vault/dragPayload'
import { ComposerInlineMirror, hasInlineHighlights, tokenizeComposerInline } from './ComposerInlineMirror'
import { FloatingAgentBar } from './FloatingAgentBar'
import { RichMentionComposer } from './RichMentionComposer'
import { useComposerDropZone } from './useComposerDropZone'
import type { AttachedEntity } from './agentEntities'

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

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const sampleEntity: AttachedEntity = {
  kind: 'asset',
  id: 'ast_1',
  title: 'Swiss Hero Shot',
  subtitle: 'image',
}

describe('Codex-style inline @ / composer', () => {
  it('tokenizes leading /command and inline @Title mentions', () => {
    const segs = tokenizeComposerInline('/distill Compare @Swiss Hero Shot with layout', [sampleEntity])
    expect(segs).toEqual([
      { kind: 'slash', text: '/distill' },
      { kind: 'text', text: ' Compare ' },
      { kind: 'mention', text: '@Swiss Hero Shot' },
      { kind: 'text', text: ' with layout' },
    ])
    expect(hasInlineHighlights('Review @Swiss Hero Shot', [sampleEntity])).toBe(true)
    expect(hasInlineHighlights('plain prompt', [sampleEntity])).toBe(false)
  })

  it('renders inline mirror pills and deletes @Title atomically on Backspace', () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    function Harness() {
      const ref = useRef<HTMLTextAreaElement>(null)
      const [val, setVal] = useState('Analyze @Swiss Hero Shot ')
      const [ents, setEnts] = useState<AttachedEntity[]>([sampleEntity])
      return (
        <QueryClientProvider client={qc}>
          <RichMentionComposer
            value={val}
            onChange={setVal}
            entities={ents}
            onEntities={setEnts}
            textareaRef={ref}
            onSubmit={vi.fn()}
            onSelectSlash={vi.fn()}
            testId="inline-test-input"
          />
          <div data-testid="ent-count">{ents.length}</div>
        </QueryClientProvider>
      )
    }

    render(<Harness />)
    expect(screen.getByTestId('composer-inline-mirror')).toBeInTheDocument()
    expect(screen.getByTestId('composer-inline-mention')).toHaveTextContent('@Swiss Hero Shot')

    const input = screen.getByTestId('inline-test-input') as HTMLTextAreaElement
    input.setSelectionRange(input.value.length, input.value.length)
    fireEvent.keyDown(input, { key: 'Backspace' })

    expect(input.value).toBe('Analyze ')
    expect(screen.getByTestId('ent-count')).toHaveTextContent('0')
  })

  it('renders slash highlight in ComposerInlineMirror', () => {
    render(<ComposerInlineMirror value="/prototype hero" entities={[]} scrollTop={0} />)
    expect(screen.getByTestId('composer-inline-slash')).toHaveTextContent('/prototype')
  })

  it('inserts @Title inline on internal vault asset drop without calling ingestAsset and deletes atomically on Backspace', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ items: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )
    const qc = createStudioQueryClient()
    qc.setQueryData(queryKeys.vaultAsset('ast_1'), {
      id: 'ast_1',
      title: 'Swiss Hero Shot',
      source_type: 'local',
      blob: { sha256: 'h1', size: 1024, mime: 'image/png', media_kind: 'image', created_at: '2026-12-08T00:00:00Z' },
    })

    function DropHarness() {
      const { t } = useI18n()
      const ref = useRef<HTMLTextAreaElement>(null)
      const [val, setVal] = useState('')
      const [ents, setEnts] = useState<AttachedEntity[]>([])
      const drop = useComposerDropZone({
        enabled: true,
        qc,
        textareaRef: ref,
        value: val,
        onChangeValue: setVal,
        entities: ents,
        onChangeEntities: setEnts,
        pushToast: vi.fn(),
        t,
      })
      return (
        <div
          data-testid="drop-zone-wrap"
          data-drop-kind={drop.dropKind ?? ''}
          {...drop.dropHandlers}
        >
          <RichMentionComposer
            value={val}
            onChange={setVal}
            entities={ents}
            onEntities={setEnts}
            textareaRef={ref}
            onSubmit={vi.fn()}
            onSelectSlash={vi.fn()}
            testId="drop-composer-input"
          />
          <div data-testid="drop-ent-count">{ents.length}</div>
        </div>
      )
    }

    render(
      <QueryClientProvider client={qc}>
        <DropHarness />
      </QueryClientProvider>,
    )

    const wrap = screen.getByTestId('drop-zone-wrap')
    const input = screen.getByTestId('drop-composer-input') as HTMLTextAreaElement
    const dt = mockDataTransfer({ [ASSET_ID_MIME]: 'ast_1' })

    fireEvent.dragEnter(wrap, { dataTransfer: dt })
    expect(wrap).toHaveAttribute('data-drop-kind', 'mention')

    fireEvent.drop(wrap, { dataTransfer: dt })
    await waitFor(() => {
      expect(input.value).toBe('@Swiss Hero Shot ')
      expect(screen.getByTestId('drop-ent-count')).toHaveTextContent('1')
      expect(screen.getByTestId('composer-inline-mention')).toHaveTextContent('@Swiss Hero Shot')
    })

    // Dropping the same asset again must not duplicate @Swiss Hero Shot
    fireEvent.drop(wrap, { dataTransfer: dt })
    await waitFor(() => {
      expect(input.value).toBe('@Swiss Hero Shot ')
      expect(screen.getByTestId('drop-ent-count')).toHaveTextContent('1')
    })

    // Must never call ingestAsset
    expect(fetchSpy.mock.calls.some(([url]) => String(url).includes(':ingest'))).toBe(false)

    // Backspace deletes the dragged-in inline @Title atomically
    input.setSelectionRange(input.value.length, input.value.length)
    fireEvent.keyDown(input, { key: 'Backspace' })
    expect(input.value).toBe('')
    expect(screen.getByTestId('drop-ent-count')).toHaveTextContent('0')
  })

  it('shows distinct FloatingAgentBar drop copy for internal assets vs external OS files', () => {
    setStudioLocale('zh-CN')
    useUIStore.setState({
      rightDrawerMode: 'collapsed',
      rightDrawerPeeking: false,
      inspectorOpen: false,
      inspectorTab: 'details',
      floatingComposerOpen: false,
      stagedDispatch: null,
      daemonReadonly: false,
    })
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

    const bar = screen.getByTestId('floating-agent-bar')
    const assetDt = mockDataTransfer({ [ASSET_ID_MIME]: 'ast_1' })
    fireEvent.dragEnter(bar, { dataTransfer: assetDt })
    expect(screen.getByTestId('floating-drop-overlay')).toHaveTextContent('松开以引用')
    expect(screen.getByTestId('floating-drop-overlay')).toHaveAttribute('data-drop-kind', 'mention')
    fireEvent.dragLeave(bar, { dataTransfer: assetDt })

    const fileDt = mockDataTransfer({}, [new File(['x'], 'ref.png', { type: 'image/png' })])
    fireEvent.dragEnter(bar, { dataTransfer: fileDt })
    expect(screen.getByTestId('floating-drop-overlay')).toHaveTextContent('松开上传并引用')
    expect(screen.getByTestId('floating-drop-overlay')).toHaveAttribute('data-drop-kind', 'file')
  })
})
