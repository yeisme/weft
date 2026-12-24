import { act, cleanup, render } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { pendingPreviews, submitPreview } from '../api/endpoints/vault'
import type { AssetDTO } from '../api/types.gen'
import { drawSpecimen, usePreviewPainter } from './previewPainter'

vi.mock('../api/endpoints/vault', () => ({
  pendingPreviews: vi.fn(),
  submitPreview: vi.fn(),
}))

function Shell() {
  usePreviewPainter()
  return null
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

it('only paints while visible, seeks to ten percent and skips a failed file', async () => {
  vi.useFakeTimers()
  let visible = false
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visible ? 'visible' : 'hidden')
  const video = document.createElement('video')
  Object.defineProperties(video, {
    duration: { value: 20 }, videoWidth: { value: 1280 }, videoHeight: { value: 720 },
    load: { value: vi.fn() },
  })
  const drawImage = vi.fn()
  const create = document.createElement.bind(document)
  vi.spyOn(document, 'createElement').mockImplementation((name: string) => name === 'video' ? video : create(name))
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage } as unknown as CanvasRenderingContext2D)
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(fn => fn(new Blob(['frame'])))
  const asset = { id: 'film', content_url: '/clip', blob_sha256: 'film', blob: { media_kind: 'video' } } as AssetDTO
  vi.mocked(pendingPreviews).mockResolvedValue({ items: [asset] })
  vi.mocked(submitPreview).mockRejectedValue(new Error('unavailable'))
  render(<Shell />)
  await vi.advanceTimersByTimeAsync(3000)
  expect(pendingPreviews).not.toHaveBeenCalled()
  visible = true
  act(() => { document.dispatchEvent(new Event('visibilitychange')) })
  await vi.advanceTimersByTimeAsync(2200)
  video.dispatchEvent(new Event('loadedmetadata'))
  await vi.advanceTimersByTimeAsync(0)
  expect(video.currentTime).toBe(2)
  video.dispatchEvent(new Event('seeked'))
  await vi.advanceTimersByTimeAsync(3000)
  expect(drawImage).toHaveBeenCalledWith(video, 0, 0, 1024, 576)
  expect(submitPreview).toHaveBeenCalledTimes(1)
  expect(pendingPreviews).toHaveBeenCalledTimes(2)
})

it('fits WOFF2 ink to the native specimen boxes on opaque paper', () => {
  const ctx = {
    canvas: {}, fillStyle: '', fillRect: vi.fn(), fillText: vi.fn(),
    translate: vi.fn(), scale: vi.fn(), save: vi.fn(), restore: vi.fn(),
    measureText: () => ({ actualBoundingBoxLeft: 0, actualBoundingBoxRight: 200, actualBoundingBoxAscent: 80, actualBoundingBoxDescent: 20 }),
  }
  ctx.fillRect.mockImplementation(() => expect(ctx.fillStyle).toBe('#faf9f5'))
  drawSpecimen(ctx as unknown as CanvasRenderingContext2D, 'Test Family')
  expect(ctx.canvas).toEqual({ width: 1200, height: 800 })
  expect(ctx.fillRect).toHaveBeenCalledWith(0, 0, 1200, 800)
  expect(ctx.fillStyle).toBe('#161615')
  expect(ctx.fillText.mock.calls.map(c => c[0])).toEqual(['Aa', 'Hamburgefonstiv', 'Test Family'])
  expect(ctx.translate.mock.calls).toEqual([[600, 269], [600, 590.5], [600, 723]])
  expect(ctx.scale.mock.calls).toEqual([[4.1, 4.1], [1.11, 1.11], [0.3, 0.3]])
})
