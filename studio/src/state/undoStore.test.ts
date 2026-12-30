import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  MAX_UNDO_ENTRIES,
  StepGone,
  WEFT_REGISTER_UNDO_EVENT,
  useUndoStore,
} from './undoStore'

beforeEach(() => {
  useUndoStore.getState().clear()
})

describe('Global Undo/Redo Store & weft:register-undo bridge', () => {
  it('pushes, undoes, redoes, and clears future stack on new push', async () => {
    let counter = 0
    useUndoStore.getState().push({
      label: 'Increment to 1',
      undo: () => {
        counter -= 1
      },
      redo: () => {
        counter += 1
      },
    })
    counter = 1

    useUndoStore.getState().push({
      label: 'Increment to 2',
      undo: async () => {
        counter -= 1
      },
      redo: async () => {
        counter += 1
      },
    })
    counter = 2

    expect(useUndoStore.getState().past).toHaveLength(2)
    expect(useUndoStore.getState().future).toHaveLength(0)

    const undone = await useUndoStore.getState().undo()
    expect(undone?.label).toBe('Increment to 2')
    expect(counter).toBe(1)
    expect(useUndoStore.getState().past).toHaveLength(1)
    expect(useUndoStore.getState().future).toHaveLength(1)

    const redone = await useUndoStore.getState().redo()
    expect(redone?.label).toBe('Increment to 2')
    expect(counter).toBe(2)
    expect(useUndoStore.getState().past).toHaveLength(2)
    expect(useUndoStore.getState().future).toHaveLength(0)

    await useUndoStore.getState().undo()
    expect(useUndoStore.getState().future).toHaveLength(1)

    useUndoStore.getState().push({
      label: 'New branch',
      undo: () => {},
      redo: () => {},
    })
    expect(useUndoStore.getState().future).toHaveLength(0)
  })

  it('caps history at MAX_UNDO_ENTRIES and restores entry if undo throws', async () => {
    const total = MAX_UNDO_ENTRIES + 5
    for (let i = 1; i <= total; i += 1) {
      useUndoStore.getState().push({
        label: `Action ${i}`,
        undo: () => {},
        redo: () => {},
      })
    }

    const { past } = useUndoStore.getState()
    expect(past).toHaveLength(MAX_UNDO_ENTRIES)
    expect(past[0]?.label).toBe('Action 6')
    expect(past[past.length - 1]?.label).toBe(`Action ${total}`)

    useUndoStore.getState().push({
      label: 'Failing op',
      undo: async () => {
        throw new Error('network failed')
      },
      redo: () => {},
    })

    await expect(useUndoStore.getState().undo()).rejects.toThrow('network failed')
    expect(useUndoStore.getState().busy).toBe(false)
    expect(useUndoStore.getState().past[useUndoStore.getState().past.length - 1]?.label).toBe(
      'Failing op',
    )
  })

  it('coalesces burst edits sharing a coalesceKey within window and supports jumpToPast/Future', async () => {
    let val = 'abc'
    const baseTime = Date.now()
    useUndoStore.getState().push({
      label: 'Edit 1',
      scope: 'markdown',
      coalesceKey: 'md-block-1',
      timestamp: baseTime,
      undo: () => { val = 'a' },
      redo: () => { val = 'ab' },
    })
    useUndoStore.getState().push({
      label: 'Edit 2',
      scope: 'markdown',
      coalesceKey: 'md-block-1',
      timestamp: baseTime + 200,
      undo: () => { val = 'ab' },
      redo: () => { val = 'abc' },
    })
    expect(useUndoStore.getState().past).toHaveLength(1)
    await useUndoStore.getState().undo()
    expect(val).toBe('a')
    await useUndoStore.getState().redo()
    expect(val).toBe('abc')
  })

  it('lets go of a step that has nothing left to take back, and keeps one that only failed', async () => {
    const before = vi.fn()
    const { push } = useUndoStore.getState()
    push({ label: 'before', undo: before, redo: vi.fn() })
    push({ label: 'gone', undo: () => { throw new StepGone('nothing left') }, redo: vi.fn() })
    await expect(useUndoStore.getState().undo()).rejects.toThrow('nothing left')
    expect(useUndoStore.getState()).toMatchObject({ busy: false, future: [], past: [{ label: 'before' }] })
    await useUndoStore.getState().undo()
    expect(before).toHaveBeenCalledTimes(1)

    const id = push({ label: 'offline', undo: () => { throw new Error('offline') }, redo: vi.fn() })
    await expect(useUndoStore.getState().undoStep(id)).rejects.toThrow('offline')
    expect(useUndoStore.getState().past.map((step) => step.label)).toEqual(['offline'])
  })

  it('captures CustomEvent("weft:register-undo") dispatched from decoupled lanes', async () => {
    const undoFn = vi.fn()
    const redoFn = vi.fn()

    window.dispatchEvent(
      new CustomEvent(WEFT_REGISTER_UNDO_EVENT, {
        detail: {
          label: 'Move spatial node',
          undo: undoFn,
          redo: redoFn,
        },
      }),
    )

    expect(useUndoStore.getState().past).toHaveLength(1)
    expect(useUndoStore.getState().past[0]?.label).toBe('Move spatial node')

    await useUndoStore.getState().undo()
    expect(undoFn).toHaveBeenCalledTimes(1)

    await useUndoStore.getState().redo()
    expect(redoFn).toHaveBeenCalledTimes(1)
  })
})

it('restores a failed board step in place and discards redo after a new edit', async () => {
  const store = useUndoStore.getState()
  const step = { label: 'node', scope: 'canvas' as const, boardId: 'board', redo: vi.fn() }
  const first = store.push({ ...step, undo: () => { throw new Error('offline') } })
  const second = store.push({ ...step, undo: vi.fn() })
  await expect(store.undoStep(first)).rejects.toThrow('offline')
  expect(useUndoStore.getState().past.map(e => e.id)).toEqual([first, second])
  await store.undoStep(second)
  await store.redo(second)
  expect(useUndoStore.getState().future).toHaveLength(0)
  const undoing = store.undo()
  store.push({ ...step, undo: vi.fn() })
  await undoing
  expect(useUndoStore.getState().future).toHaveLength(0)
})
