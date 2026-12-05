import { describe, expect, it, vi } from 'vitest'
import { defaultTagsForCategory } from '../features/library/NewSolutionModal'
import { createHost, detectMygo } from './index'

describe('HostAdapter browser fallback & NewSolutionModal policy', () => {
  it('detects browser vs mygo scope safely', () => {
    expect(detectMygo({})).toBe(false)
    expect(detectMygo({ mygo: null })).toBe(false)
    expect(detectMygo({ mygo: { invoke: () => {} } })).toBe(true)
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

  it('enforces safe URL scheme in openExternal and copies text cleanly', async () => {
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
