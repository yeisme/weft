import { QueryClient } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'vitest'
import { handleSSEPayload, subscribeShareProgressSSE } from './sse'

describe('share progress SSE', () => {
  it('dispatches progress payloads without invalidating unrelated queries', () => {
    const listener = vi.fn()
    const off = subscribeShareProgressSSE(listener)
    const qc = new QueryClient()
    const invalidate = vi.spyOn(qc, 'invalidateQueries')
    handleSSEPayload('share.progress', JSON.stringify({ operation: 'export', phase: 'packed', series_id: 'shs_1', bytes: 42 }), qc)
    expect(listener).toHaveBeenCalledWith({ operation: 'export', phase: 'packed', series_id: 'shs_1', bytes: 42 })
    expect(invalidate).not.toHaveBeenCalled()
    off()
    handleSSEPayload('share.progress', JSON.stringify({ operation: 'export', phase: 'completed' }), qc)
    expect(listener).toHaveBeenCalledTimes(1)
  })
})
