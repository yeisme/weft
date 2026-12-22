import { describe, expect, it, vi } from 'vitest'
import { createHost, detectMygo, type HostEvent } from './index'

describe('HostAdapter browser fallback & MyGo IPC facade', () => {
  it('detects browser vs mygo scope safely based on mygo.call presence', () => {
    expect(detectMygo({})).toBe(false)
    expect(detectMygo({ mygo: null })).toBe(false)
    expect(detectMygo({ mygo: {} })).toBe(false)
    expect(detectMygo({ mygo: { call: vi.fn() } })).toBe(true)
  })

  it('creates browser fallback adapter with native capabilities disabled and graceful Wave 2 fallbacks', async () => {
    const adapter = createHost({})
    expect(adapter.kind).toBe('browser')
    expect(adapter.caps).toEqual({
      nativeDialogs: false,
      clipboardImage: false,
      dragOut: false,
      reveal: false,
      capsule: false,
      nativeCapture: false,
      screenEyedropper: false,
    })

    expect(await adapter.importFiles()).toBeNull()
    expect(await adapter.pasteToVault()).toBeNull()
    expect(await adapter.captureRegion!()).toEqual({
      cancelled: false,
      unsupported: true,
      asset: null,
    })
    expect(await adapter.startScreenEyedropper!()).toEqual({
      cancelled: false,
      unsupported: true,
    })
    expect(await adapter.inspectClipboard!()).toEqual({ kind: 'empty' })
    expect(await adapter.setCapsuleMode!('drop')).toEqual({
      mode: 'drop',
      pinned: false,
      visible: true,
    })
    expect(await adapter.setCapsulePinned!(true)).toBe(true)
    await expect(adapter.copyAsset('ast_123')).rejects.toThrow(/desktop host/i)

    const off = adapter.onHostEvent(() => {})
    expect(typeof off).toBe('function')
    off()
  })

  it('wires all MyGo Host.<Method> IPC calls including Wave 2 capture, eyedropper, clipboard, mode & pin', async () => {
    const listeners = new Map<string, Set<(payload: unknown) => void>>()
    const call = vi.fn(async (method: string, ...args: unknown[]) => {
      switch (method) {
        case 'Host.Capabilities':
          return {
            native_dialogs: true,
            clipboard_image: true,
            drag_out: false,
            reveal: true,
            capsule: true,
            native_capture: true,
            screen_eyedropper: true,
          }
        case 'Host.ImportFiles':
          return { imported: 2, asset_ids: ['ast_1', 'ast_2'] }
        case 'Host.PasteClipboardToVault':
          return {
            deduplicated: false,
            asset: {
              id: 'ast_clip_1',
              blob_sha256: 'a'.repeat(64),
              title: 'Clipboard Capture',
              stage: 'spark',
              rating: 0,
              source_type: 'local',
              rights: 'user-private',
              sensitivity: 'normal',
              qa_status: 'pending',
              revision: 1,
              created_at: '2026-12-07T00:00:00Z',
              updated_at: '2026-12-07T00:00:00Z',
            },
          }
        case 'Host.CaptureRegion':
          return {
            cancelled: false,
            asset: {
              deduplicated: false,
              asset: { id: 'ast_shot_1', title: 'Screenshot' },
            },
          }
        case 'Host.StartScreenEyedropper':
          return {
            cancelled: false,
            overlay_opened: true,
            data_url: 'data:image/png;base64,AA==',
            width: 1440,
            height: 900,
          }
        case 'Host.InspectClipboard':
          return {
            kind: 'color',
            color_hex: '#a8482a',
            color_raw: '#A8482A',
            preview: '#A8482A',
          }
        case 'Host.SetCapsuleMode':
          return { mode: args[0], pinned: false, visible: true }
        case 'Host.SetCapsulePinned':
          return Boolean(args[0])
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
    expect(caps.reveal).toBe(true)
    expect(caps.nativeCapture).toBe(true)
    expect(caps.screenEyedropper).toBe(true)

    await adapter.importFiles({ stage: 'spark', multiple: true })
    expect(call).toHaveBeenCalledWith('Host.ImportFiles', { stage: 'spark', multiple: true })

    const pasted = await adapter.pasteToVault()
    expect(call).toHaveBeenCalledWith('Host.PasteClipboardToVault')
    expect(pasted?.asset.id).toBe('ast_clip_1')

    const shot = await adapter.captureRegion!({ stage: 'spark', tags: ['ui'] })
    expect(call).toHaveBeenCalledWith('Host.CaptureRegion', { stage: 'spark', tags: ['ui'] })
    expect(shot.cancelled).toBe(false)
    expect(shot.asset?.asset.id).toBe('ast_shot_1')

    const freeze = await adapter.startScreenEyedropper!()
    expect(call).toHaveBeenCalledWith('Host.StartScreenEyedropper')
    expect(freeze.overlayOpened).toBe(true)
    expect(freeze.dataUrl).toBe('data:image/png;base64,AA==')

    const inspected = await adapter.inspectClipboard!()
    expect(call).toHaveBeenCalledWith('Host.InspectClipboard')
    expect(inspected).toEqual({
      kind: 'color',
      colorHex: '#a8482a',
      colorRaw: '#A8482A',
      preview: '#A8482A',
      content: undefined,
      url: undefined,
      language: undefined,
      fileCount: undefined,
      byteLength: undefined,
    })

    const modeState = await adapter.setCapsuleMode!('drop')
    expect(call).toHaveBeenCalledWith('Host.SetCapsuleMode', 'drop')
    expect(modeState.mode).toBe('drop')

    expect(await adapter.setCapsulePinned!(true)).toBe(true)
    expect(call).toHaveBeenCalledWith('Host.SetCapsulePinned', true)

    await adapter.copyText('weft://asset/ast_clip_1')
    expect(call).toHaveBeenCalledWith('Host.CopyText', 'weft://asset/ast_clip_1')

    await adapter.copyAsset('ast_clip_1')
    expect(call).toHaveBeenCalledWith('Host.CopyAsset', 'ast_clip_1')

    await adapter.dragAssetOut!('ast_clip_1')
    expect(call).toHaveBeenCalledWith('Host.DragAssetOut', 'ast_clip_1')

    await adapter.reveal!({ kind: 'asset', assetId: 'ast_clip_1' })
    expect(call).toHaveBeenCalledWith('Host.RevealAsset', 'ast_clip_1')

    await adapter.openExternal('https://sooty.app/help/search/')
    expect(call).toHaveBeenCalledWith('Host.OpenExternal', 'https://sooty.app/help/search/')
    await expect(adapter.openExternal('file:///etc/passwd')).rejects.toThrow(/http/i)

    expect(await adapter.toggleCapsule!()).toBe(true)
    expect(call).toHaveBeenCalledWith('Host.ToggleCapsule')

    await adapter.openMain!('/library?asset=ast_clip_1')
    expect(call).toHaveBeenCalledWith('Host.OpenMain', '/library?asset=ast_clip_1')
    await expect(adapter.openMain!('//evil.example/phish')).rejects.toThrow(/invalid/i)

    const received: HostEvent[] = []
    const off = adapter.onHostEvent((e) => received.push(e))
    listeners.get('CapsuleHandoff')?.forEach((fn) => fn({ route: '/library?q=stage:spark' }))
    listeners.get('CapsuleHandoff')?.forEach((fn) => fn({ route: '//evil.example/bad' }))
    listeners.get('HostState')?.forEach((fn) => fn({ online: false }))
    listeners.get('capsule.state')?.forEach((fn) => fn({ mode: 'drop', pinned: true, visible: true }))
    listeners
      .get('capsule.captured')
      ?.forEach((fn) => fn({ asset_id: 'ast_shot_1', source_label: 'screenshot' }))
    listeners
      .get('capsule.loupe_ready')
      ?.forEach((fn) => fn({ data_url: 'data:image/png;base64,BB==', width: 10, height: 10 }))
    listeners
      .get('capsule.deeplink_capture')
      ?.forEach((fn) => fn({ kind: 'thought', text: 'Warm paper', tags: ['ui'] }))

    expect(received).toEqual([
      { type: 'capsule.handoff', route: '/library?q=stage:spark' },
      { type: 'host.state', online: false },
      { type: 'capsule.state', state: { mode: 'drop', pinned: true, visible: true } },
      { type: 'capsule.captured', assetId: 'ast_shot_1', sourceLabel: 'screenshot' },
      {
        type: 'capsule.loupe_ready',
        frame: {
          cancelled: false,
          unsupported: false,
          overlayOpened: false,
          dataUrl: 'data:image/png;base64,BB==',
          width: 10,
          height: 10,
        },
      },
      {
        type: 'capsule.deeplink_capture',
        capture: {
          kind: 'thought',
          text: 'Warm paper',
          url: undefined,
          title: undefined,
          tags: ['ui'],
          collectionId: undefined,
        },
      },
    ])
    off()
  })

  it('enforces safe URL scheme in openExternal in browser mode', async () => {
    const adapter = createHost({})
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null)

    await expect(adapter.openExternal('javascript:alert(1)')).rejects.toThrow(/http/i)
    await expect(adapter.openExternal('file:///etc/passwd')).rejects.toThrow(/http/i)

    await adapter.openExternal('https://example.com/docs')
    expect(openSpy).toHaveBeenCalledWith('https://example.com/docs', '_blank', 'noopener,noreferrer')
  })
})
