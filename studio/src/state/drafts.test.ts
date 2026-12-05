import { beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient } from '@tanstack/react-query'
import { handleSSEPayload } from '../api/sse'
import {
  installBeforeUnloadGuard,
  isDraftDirty,
  makeFileKey,
  useDraftsStore,
} from './drafts'
import { useUIStore } from './ui'

describe('state/drafts & SSE conflict handling', () => {
  beforeEach(() => {
    useDraftsStore.getState().reset()
    useUIStore.getState().clearToasts()
  })

  it('preserves dirty draft when reopening the same file with unchanged server ETag', () => {
    const store = useDraftsStore.getState()
    const entry = store.openDraft({
      repo: 'official',
      pkg: 'image',
      id: 'realtexture-beta',
      relPath: 'prompts/main.en.md',
      etag: '"sha256:v1"',
      content: '# Original\n{{subject}}\n',
    })

    store.updateDraft(entry.fileKey, '# Edited locally\n{{subject}}\n')
    expect(store.hasAnyDirty()).toBe(true)

    const reopened = store.openDraft({
      repo: 'official',
      pkg: 'image',
      id: 'realtexture-beta',
      relPath: 'prompts/main.en.md',
      etag: '"sha256:v1"',
      content: '# Original\n{{subject}}\n',
    })

    expect(reopened.text).toBe('# Edited locally\n{{subject}}\n')
    expect(isDraftDirty(reopened)).toBe(true)
    expect(reopened.conflict).toBeUndefined()
  })

  it('flags conflict without losing draft when SSE solution.changed arrives for a dirty file', () => {
    const qc = new QueryClient()
    const invalidateSpy = vi.spyOn(qc, 'invalidateQueries')

    const store = useDraftsStore.getState()
    const fileKey = makeFileKey('official', 'image', 'realtexture-beta', 'prompts/main.en.md')
    store.openDraft({
      repo: 'official',
      pkg: 'image',
      id: 'realtexture-beta',
      relPath: 'prompts/main.en.md',
      etag: '"sha256:v1"',
      content: 'v1 text',
    })
    store.updateDraft(fileKey, 'local unsaved edits')

    handleSSEPayload(
      'solution.changed',
      JSON.stringify({
        repo: 'official',
        key: { repo: 'official', package: 'image', id: 'realtexture-beta' },
        revision: 'rev:merkle2',
        rel_paths: ['prompts/main.en.md'],
        origin: 'external',
      }),
      qc,
    )

    const current = useDraftsStore.getState().drafts[fileKey]
    expect(current.text).toBe('local unsaved edits')
    expect(current.conflict).toBeDefined()
    expect(current.conflict?.serverRevision).toBe('rev:merkle2')
    expect(current.conflict?.origin).toBe('external')

    // Should NOT invalidate the file query for dirty draft (prevents overwriting editor).
    const invalidatedKeys = invalidateSpy.mock.calls.map((c) => c[0]?.queryKey)
    expect(invalidatedKeys).not.toContainEqual([
      'file',
      'official',
      'image',
      'realtexture-beta',
    ])
  })

  it('clears dirty state on markSaved and installs beforeunload guard', () => {
    const store = useDraftsStore.getState()
    const entry = store.openDraft({
      repo: 'official',
      pkg: 'image',
      id: 'demo-beta',
      relPath: 'prompts/main.en.md',
      etag: '"sha256:1"',
      content: 'hello',
    })
    store.updateDraft(entry.fileKey, 'hello world')

    const uninstall = installBeforeUnloadGuard()
    const event = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(true)

    store.markSaved(entry.fileKey, '"sha256:2"', 'hello world')
    expect(useDraftsStore.getState().hasAnyDirty()).toBe(false)

    const cleanEvent = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(cleanEvent)
    expect(cleanEvent.defaultPrevented).toBe(false)
    uninstall()
  })

  it('cleans up toast timers cleanly and persists preview variables independently of draft saves', () => {
    vi.useFakeTimers()
    const ui = useUIStore.getState()
    const id = ui.pushToast({ tone: 'info', title: 'Test toast' }, 3000)
    expect(useUIStore.getState().toasts).toHaveLength(1)

    ui.dismissToast(id)
    expect(useUIStore.getState().toasts).toHaveLength(0)

    ui.setPreviewVar('official/image/demo/main/en', 'subject', 'portrait study')
    expect(useUIStore.getState().previewVars['official/image/demo/main/en'].subject).toBe(
      'portrait study',
    )
    vi.useRealTimers()
  })
})
