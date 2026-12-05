import { describe, expect, it, vi } from 'vitest'
import { defaultTagsForCategory } from '../features/library/NewSolutionModal'
import { createHost, detectMygo, type HostEvent } from './index'

describe('HostAdapter browser fallback, MyGo IPC facade & NewSolutionModal policy', () => {
  it('detects browser vs mygo scope safely based on mygo.call presence', () => {
    expect(detectMygo({})).toBe(false)
    expect(detectMygo({ mygo: null })).toBe(false)
    expect(detectMygo({ mygo: {} })).toBe(false)
    expect(detectMygo({ mygo: { call: vi.fn() } })).toBe(true)
  })

  it('creates browser fallback adapter with native capabilities disabled', async () => {
    const adapter = createHost({})
    expect(adapter.kind).toBe('browser')
    expect(adapter.caps).toEqual({
      nativeDialogs: false,
      clipboardImage: false,
      dragOut: false,
      reveal: false,
      capsule: false,
    })

    expect(await adapter.pickRepository()).toBeNull()
    expect(await adapter.importFiles()).toBeNull()
    expect(await adapter.pasteToVault()).toBeNull()
    await expect(adapter.copyAsset('ast_123')).rejects.toThrow(/desktop host/i)

    const off = adapter.onHostEvent(() => {})
    expect(typeof off).toBe('function')
    off()
  })

  it('wires all 11 MyGo Host.<Method> IPC calls and enforces caps.dragOut=false on WebView', async () => {
    const listeners = new Map<string, Set<(payload: unknown) => void>>()
    const call = vi.fn(async (method: string) => {
      switch (method) {
        case 'Host.Capabilities':
          return {
            native_dialogs: true,
            clipboard_image: true,
            drag_out: false,
            reveal: true,
            capsule: true,
          }
        case 'Host.PickRepository':
          return { repo_id: 'official', display_label: 'Official Templates' }
        case 'Host.ImportFiles':
          return { id: 'job_imp_1', kind: 'vault_ingest', state: 'running', progress: 0.2, created_at: '2026-01-01T00:00:00Z' }
        case 'Host.PasteClipboardToVault':
          return {
            dedupe_hit: false,
            asset: {
              id: 'ast_clip_1',
              blob_sha256: 'a'.repeat(64),
              kind: 'reference',
              title: 'Clipboard Capture',
              rights: 'user-private',
              sensitivity: 'normal',
              qa_status: 'pending',
              revision: 1,
              etag: 'W/"1"',
              created_at: '2026-01-01T00:00:00Z',
              updated_at: '2026-01-01T00:00:00Z',
            },
          }
        case 'Host.ToggleCapsule':
          return true
        default:
          return undefined
      }
    })

    const on = vi.fn((eventName: string, fn: (payload: unknown) => void) => {
      let set = listeners.get(eventName)
      if (!set) {
        set = new Set()
        listeners.set(eventName, set)
      }
      set.add(fn)
      return () => set?.delete(fn)
    })

    const adapter = createHost({ mygo: { call, on } })
    expect(adapter.kind).toBe('mygo')
    expect(adapter.caps.dragOut).toBe(false)

    const caps = await adapter.refreshCapabilities!()
    expect(call).toHaveBeenCalledWith('Host.Capabilities')
    expect(caps).toEqual({
      nativeDialogs: true,
      clipboardImage: true,
      dragOut: false,
      reveal: true,
      capsule: true,
    })

    expect(await adapter.pickRepository()).toEqual({
      repo_id: 'official',
      display_label: 'Official Templates',
    })
    expect(call).toHaveBeenCalledWith('Host.PickRepository')

    await adapter.importFiles({ slot: 'head_core', multiple: true })
    expect(call).toHaveBeenCalledWith('Host.ImportFiles', { slot: 'head_core', multiple: true })

    const pasted = await adapter.pasteToVault()
    expect(call).toHaveBeenCalledWith('Host.PasteClipboardToVault')
    expect(pasted?.asset.id).toBe('ast_clip_1')

    await adapter.copyText('promptrepo://official/image/demo@1.0.0')
    expect(call).toHaveBeenCalledWith('Host.CopyText', 'promptrepo://official/image/demo@1.0.0')

    await adapter.copyAsset('ast_clip_1')
    expect(call).toHaveBeenCalledWith('Host.CopyAsset', 'ast_clip_1')

    await adapter.dragAssetOut!('ast_clip_1')
    expect(call).toHaveBeenCalledWith('Host.DragAssetOut', 'ast_clip_1')

    await adapter.reveal!({ kind: 'asset', assetId: 'ast_clip_1' })
    expect(call).toHaveBeenCalledWith('Host.RevealAsset', 'ast_clip_1')

    await adapter.openExternal('https://weft.example/docs')
    expect(call).toHaveBeenCalledWith('Host.OpenExternal', 'https://weft.example/docs')
    await expect(adapter.openExternal('file:///etc/passwd')).rejects.toThrow(/http/i)

    expect(await adapter.toggleCapsule!()).toBe(true)
    expect(call).toHaveBeenCalledWith('Host.ToggleCapsule')

    await adapter.openMain!('/vault?asset=ast_clip_1')
    expect(call).toHaveBeenCalledWith('Host.OpenMain', '/vault?asset=ast_clip_1')
    await expect(adapter.openMain!('//evil.example/phish')).rejects.toThrow(/invalid/i)

    // Verify CapsuleHandoff event subscription and route sanitization
    const received: HostEvent[] = []
    const off = adapter.onHostEvent((e) => received.push(e))
    listeners.get('CapsuleHandoff')?.forEach((fn) => fn({ route: '/vault?view=slots' }))
    listeners.get('CapsuleHandoff')?.forEach((fn) => fn({ route: '//evil.example/bad' }))
    listeners.get('HostState')?.forEach((fn) => fn({ online: false }))

    expect(received).toEqual([
      { type: 'capsule.handoff', route: '/vault?view=slots' },
      { type: 'host.state', online: false },
    ])
    off()
  })

  it('enforces safe URL scheme in openExternal and copies text cleanly in browser mode', async () => {
    const adapter = createHost({})
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null)

    await expect(adapter.openExternal('javascript:alert(1)')).rejects.toThrow(/http/i)
    await expect(adapter.openExternal('file:///etc/passwd')).rejects.toThrow(/http/i)

    await adapter.openExternal('https://example.com/docs')
    expect(openSpy).toHaveBeenCalledWith(
      'https://example.com/docs',
      '_blank',
      'noopener,noreferrer',
    )

    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    })
    await adapter.copyText('promptrepo://official/image/demo@1.0.0-beta.1')
    expect(writeText).toHaveBeenCalledWith('promptrepo://official/image/demo@1.0.0-beta.1')
  })

  it('never generates illegal modality tags for non-media categories like writing or engineering', () => {
    expect(defaultTagsForCategory('image')).toEqual([
      'category:image',
      'job:generate',
      'modality:image',
    ])
    expect(defaultTagsForCategory('writing')).toEqual(['category:writing', 'job:generate'])
    expect(defaultTagsForCategory('engineering')).toEqual(['category:engineering', 'job:generate'])
  })
})
