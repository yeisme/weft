import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CanvasNodeDTO } from '../../api/endpoints/canvas'
import { setStudioLocale } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { useUndoStore } from '../../state/undoStore'
import { useCanvasBatchActions } from './useCanvasBatchActions'

const NODES: CanvasNodeDTO[] = [
  {
    id: 'node-a', board_id: 'default', kind: 'note', ref_id: '', title: 'A', body_md: '',
    x: 0, y: 0, w: 240, h: 160, color: 'cream', collapsed: false, z_index: 1,
    created_at: '2026-12-08T00:00:00Z', updated_at: '2026-12-08T00:00:00Z',
  },
  {
    id: 'node-b', board_id: 'default', kind: 'note', ref_id: '', title: 'B', body_md: '',
    x: 300, y: 0, w: 240, h: 160, color: 'sage', collapsed: false, z_index: 2,
    created_at: '2026-12-08T00:00:00Z', updated_at: '2026-12-08T00:00:00Z',
  },
]

describe('useCanvasBatchActions request feedback', () => {
  beforeEach(() => {
    setStudioLocale('en')
    useUndoStore.getState().clear()
    useUIStore.setState({ toasts: [], daemonReadonly: false })
  })

  afterEach(() => cleanup())

  it('reports partial recolor failure and does not register a successful undo step', async () => {
    const patchNode = vi.fn()
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false)
    const { result } = renderHook(() =>
      useCanvasBatchActions({
        nodes: NODES,
        selectedIds: new Set(NODES.map((node) => node.id)),
        readOnly: false,
        setSelectedIds: vi.fn(),
        applyLocalNodes: vi.fn(),
        commitGeometryMove: vi.fn(),
        patchNode,
        duplicateNode: vi.fn(),
        removeNodes: vi.fn(),
      }),
    )

    await act(async () => {
      await result.current.handleBatchColor('sage')
    })

    expect(patchNode).toHaveBeenCalledTimes(2)
    expect(useUndoStore.getState().past).toHaveLength(0)
    expect(useUIStore.getState().toasts.at(-1)).toMatchObject({
      tone: 'warning',
      title: 'Could not recolour 1 of them. Please try again.',
    })
  })

  it('does not report arrange success when layout persistence fails', async () => {
    const { result } = renderHook(() =>
      useCanvasBatchActions({
        nodes: NODES,
        selectedIds: new Set(NODES.map((node) => node.id)),
        readOnly: false,
        setSelectedIds: vi.fn(),
        applyLocalNodes: vi.fn(),
        commitGeometryMove: vi.fn().mockResolvedValue(false),
        patchNode: vi.fn().mockResolvedValue(true),
        duplicateNode: vi.fn(),
        removeNodes: vi.fn(),
      }),
    )

    await act(async () => {
      await result.current.handleArrangeMode('row-flow')
    })

    expect(useUIStore.getState().toasts).toHaveLength(0)
  })

  it('reports duplicate failures instead of claiming every selected card was copied', async () => {
    const duplicateNode = vi.fn()
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false)
    const { result } = renderHook(() =>
      useCanvasBatchActions({
        nodes: NODES,
        selectedIds: new Set(NODES.map((node) => node.id)),
        readOnly: false,
        setSelectedIds: vi.fn(),
        applyLocalNodes: vi.fn(),
        commitGeometryMove: vi.fn().mockResolvedValue(true),
        patchNode: vi.fn().mockResolvedValue(true),
        duplicateNode,
        removeNodes: vi.fn().mockResolvedValue(true),
      }),
    )

    await act(async () => {
      await result.current.handleBatchDuplicate()
    })

    expect(duplicateNode).toHaveBeenCalledTimes(2)
    expect(useUIStore.getState().toasts.at(-1)).toMatchObject({
      tone: 'warning',
      title: 'Could not copy 1 of them. Please try again.',
    })
  })
})
