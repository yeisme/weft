import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AssetDTO, BlobDTO } from '../../api/types.gen'
import * as vaultApi from '../../api/endpoints/vault'
import { AssetDeckView } from './AssetDeckView'
import { AssetLedgerView, type StructuralAssetViewProps } from './AssetLedgerView'
import { AssetTimelineView } from './AssetTimelineView'
import {
  ASSET_ID_MIME,
  ASSET_IDS_MIME,
  WEFT_ENTITY_MIME,
  decodeAssetIdsPayload,
  isInternalDragActive,
  isInternalWeftDrag,
  markInternalDragEnd,
  markInternalDragStart,
} from './dragPayload'
import { useLibraryIngest } from './useLibraryIngest'

vi.mock('../../api/endpoints/vault', async (importOriginal) => {
  const actual = await importOriginal<typeof vaultApi>()
  return {
    ...actual,
    ingestAsset: vi.fn(),
  }
})

vi.mock('../ai/layer/useStartResearch', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../ai/layer/useStartResearch')>()),
  useTakeLinks: () => vi.fn(),
}))

const imageBlob: BlobDTO = {
  sha256: 'a'.repeat(64),
  size: 4096,
  mime: 'image/png',
  media_kind: 'image',
  width: 1200,
  height: 800,
  palette: ['#ab5a4a'],
  created_at: '2026-12-16T00:00:00Z',
}

const ASSET_A: AssetDTO = {
  id: 'ast_drag_a',
  blob_sha256: 'a'.repeat(64),
  title: 'Poster Alpha',
  stage: 'spark',
  rating: 4,
  source_type: 'local',
  rights: 'internal',
  sensitivity: 'normal',
  qa_status: 'approved',
  revision: 1,
  etag: 'W/"1"',
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
  blob: imageBlob,
  tags: [{ ns: 'tag', value: 'poster' }],
}

const ASSET_B: AssetDTO = {
  ...ASSET_A,
  id: 'ast_drag_b',
  title: 'Poster Beta',
}

function makeMockDataTransfer(opts?: {
  types?: string[]
  files?: File[]
  data?: Record<string, string>
}): { dt: DataTransfer; store: Record<string, string> } {
  const store: Record<string, string> = { ...(opts?.data ?? {}) }
  const types = [...(opts?.types ?? Object.keys(store))]
  const files = opts?.files ?? []
  const dt = {
    get types() {
      return Array.from(new Set([...types, ...Object.keys(store)]))
    },
    files,
    effectAllowed: 'none',
    setData: (mime: string, value: string) => {
      store[mime] = value
    },
    getData: (mime: string) => store[mime] ?? '',
  } as unknown as DataTransfer
  return { dt, store }
}

function dispatchWindowDrag(type: 'dragenter' | 'dragover' | 'dragleave' | 'drop', dt: DataTransfer) {
  const event = new Event(type, { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'dataTransfer', { value: dt, configurable: true })
  window.dispatchEvent(event)
  return event
}

function baseViewProps(overrides?: Partial<StructuralAssetViewProps>): StructuralAssetViewProps {
  return {
    items: [ASSET_A, ASSET_B],
    selectedAssetId: ASSET_A.id,
    selectedAssetIds: [],
    readOnly: false,
    onSelectAsset: vi.fn(),
    onOpenAsset: vi.fn(),
    onToggleCheck: vi.fn(),
    onQuickRate: vi.fn(),
    onAdvanceStage: vi.fn(),
    onContextMenuAsset: vi.fn(),
    ...overrides,
  }
}

describe('dragPayload internal drag isolation', () => {
  beforeEach(() => {
    markInternalDragEnd()
    vi.clearAllMocks()
  })

  afterEach(() => {
    markInternalDragEnd()
    cleanup()
  })

  it('detects internal drags via active flag, Weft MIME types, and internal asset URIs', () => {
    const externalFileDt = makeMockDataTransfer({ types: ['Files'] }).dt
    expect(isInternalWeftDrag(externalFileDt)).toBe(false)

    markInternalDragStart()
    expect(isInternalDragActive()).toBe(true)
    expect(isInternalWeftDrag(externalFileDt)).toBe(true)

    markInternalDragEnd()
    expect(isInternalDragActive()).toBe(false)
    expect(isInternalWeftDrag(externalFileDt)).toBe(false)

    expect(isInternalWeftDrag(makeMockDataTransfer({ types: ['Files', ASSET_ID_MIME] }).dt)).toBe(true)
    expect(isInternalWeftDrag(makeMockDataTransfer({ types: [ASSET_IDS_MIME] }).dt)).toBe(true)
    expect(isInternalWeftDrag(makeMockDataTransfer({ types: [WEFT_ENTITY_MIME] }).dt)).toBe(true)

    const localhostUriDt = makeMockDataTransfer({
      types: ['Files', 'text/uri-list'],
      data: { 'text/uri-list': 'http://localhost:8080/api/v1/vault/assets/ast_drag_a/media?variant=thumb256' },
    }).dt
    expect(isInternalWeftDrag(localhostUriDt)).toBe(true)

    const externalUriDt = makeMockDataTransfer({
      types: ['text/uri-list'],
      data: { 'text/uri-list': 'https://example.com/image.png' },
    }).dt
    expect(isInternalWeftDrag(externalUriDt)).toBe(false)
  })

  it('resets internal drag flag via global window dragend and drop safety listeners', async () => {
    markInternalDragStart()
    expect(isInternalDragActive()).toBe(true)
    window.dispatchEvent(new Event('dragend'))
    expect(isInternalDragActive()).toBe(false)

    markInternalDragStart()
    expect(isInternalDragActive()).toBe(true)
    window.dispatchEvent(new Event('drop'))
    // Flag remains active synchronously during drop so drop listeners can inspect it,
    // then resets on microtask so it never gets stuck.
    expect(isInternalDragActive()).toBe(true)
    await Promise.resolve()
    expect(isInternalDragActive()).toBe(false)
  })
})

describe('useLibraryIngest drag isolation', () => {
  beforeEach(() => {
    markInternalDragEnd()
    vi.clearAllMocks()
    vi.mocked(vaultApi.ingestAsset).mockResolvedValue({
      asset: ASSET_A,
      deduplicated: false,
    })
  })

  afterEach(() => {
    markInternalDragEnd()
    cleanup()
  })

  it('ignores internal asset drag even when DataTransfer also carries Files, never showing overlay or ingesting', async () => {
    const onIngested = vi.fn()
    const { result } = renderHook(() =>
      useLibraryIngest({ writeDisabled: false, onIngested }),
    )

    const file = new File(['img-bytes'], 'thumb.png', { type: 'image/png' })
    const { dt } = makeMockDataTransfer({
      types: ['Files', ASSET_ID_MIME],
      files: [file],
      data: { [ASSET_ID_MIME]: ASSET_A.id },
    })

    act(() => {
      markInternalDragStart()
      dispatchWindowDrag('dragenter', dt)
      dispatchWindowDrag('dragover', dt)
    })

    expect(result.current.draggingOver).toBe(false)

    act(() => {
      dispatchWindowDrag('drop', dt)
    })

    await Promise.resolve()
    expect(result.current.draggingOver).toBe(false)
    expect(vaultApi.ingestAsset).not.toHaveBeenCalled()
    expect(onIngested).not.toHaveBeenCalled()
  })

  it('ignores internal drag carrying only Files when internal drag tracker is active', async () => {
    const onIngested = vi.fn()
    const { result } = renderHook(() =>
      useLibraryIngest({ writeDisabled: false, onIngested }),
    )

    const file = new File(['img-bytes'], 'card.png', { type: 'image/png' })
    const { dt } = makeMockDataTransfer({
      types: ['Files'],
      files: [file],
    })

    act(() => {
      markInternalDragStart()
      dispatchWindowDrag('dragenter', dt)
      dispatchWindowDrag('dragover', dt)
      dispatchWindowDrag('drop', dt)
    })

    await Promise.resolve()
    expect(result.current.draggingOver).toBe(false)
    expect(vaultApi.ingestAsset).not.toHaveBeenCalled()
  })

  it('triggers draggingOver and ingestAsset for a real external OS file drop', async () => {
    const onIngested = vi.fn()
    const { result } = renderHook(() =>
      useLibraryIngest({ writeDisabled: false, onIngested }),
    )

    const file = new File(['hello'], 'external-photo.png', { type: 'image/png' })
    const { dt } = makeMockDataTransfer({
      types: ['Files'],
      files: [file],
    })

    act(() => {
      dispatchWindowDrag('dragenter', dt)
    })
    expect(result.current.draggingOver).toBe(true)

    act(() => {
      dispatchWindowDrag('drop', dt)
    })

    await waitFor(() => {
      expect(vaultApi.ingestAsset).toHaveBeenCalledTimes(1)
    })
    expect(result.current.draggingOver).toBe(false)
    expect(onIngested).toHaveBeenCalledWith(ASSET_A)
  })
})

describe('Deck, Ledger, and Timeline first-class drag support', () => {
  beforeEach(() => {
    markInternalDragEnd()
    vi.clearAllMocks()
  })

  afterEach(() => {
    markInternalDragEnd()
    cleanup()
  })

  const viewCases = [
    {
      name: 'AssetDeckView',
      Component: AssetDeckView,
      rowTestId: (id: string) => `deck-card-${id}`,
    },
    {
      name: 'AssetLedgerView',
      Component: AssetLedgerView,
      rowTestId: (id: string) => `ledger-row-${id}`,
    },
    {
      name: 'AssetTimelineView',
      Component: AssetTimelineView,
      rowTestId: (id: string) => `timeline-row-${id}`,
    },
  ] as const

  for (const { name, Component, rowTestId } of viewCases) {
    it(`${name} emits ASSET_ID_MIME & ASSET_IDS_MIME (single + multi-select) and keeps <img> draggable={false}`, () => {
      const { rerender, container } = render(
        <Component {...baseViewProps({ selectedAssetIds: [ASSET_A.id, ASSET_B.id] })} />,
      )

      // Every rendered <img> must have draggable={false} to prevent native image-file drag
      const imgs = Array.from(container.querySelectorAll('img'))
      expect(imgs.length).toBeGreaterThan(0)
      for (const img of imgs) {
        expect(img.draggable).toBe(false)
        expect(img.getAttribute('draggable')).toBe('false')
      }

      // Multi-select drag when asset is in selectedAssetIds
      const rowA = screen.getByTestId(rowTestId(ASSET_A.id))
      expect(rowA.getAttribute('draggable')).toBe('true')
      const { dt: multiDt, store: multiStore } = makeMockDataTransfer()
      fireEvent.dragStart(rowA, { dataTransfer: multiDt })
      expect(isInternalDragActive()).toBe(true)
      expect(multiStore[ASSET_ID_MIME]).toBe(ASSET_A.id)
      expect(decodeAssetIdsPayload(multiStore[ASSET_IDS_MIME])).toEqual([ASSET_A.id, ASSET_B.id])

      fireEvent.dragEnd(rowA)
      expect(isInternalDragActive()).toBe(false)

      // Single-asset drag when dragged asset is not in selectedAssetIds
      rerender(<Component {...baseViewProps({ selectedAssetIds: [ASSET_B.id] })} />)
      const rowASingle = screen.getByTestId(rowTestId(ASSET_A.id))
      const { dt: singleDt, store: singleStore } = makeMockDataTransfer()
      fireEvent.dragStart(rowASingle, { dataTransfer: singleDt })
      expect(singleStore[ASSET_ID_MIME]).toBe(ASSET_A.id)
      expect(decodeAssetIdsPayload(singleStore[ASSET_IDS_MIME])).toEqual([ASSET_A.id])
      fireEvent.dragEnd(rowASingle)

      // Read-only mode disables dragging
      rerender(<Component {...baseViewProps({ readOnly: true })} />)
      expect(screen.getByTestId(rowTestId(ASSET_A.id)).getAttribute('draggable')).toBe('false')
    })
  }
})
