import { act, render, screen } from '@testing-library/react'
import { QueryClient } from '@tanstack/react-query'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { handleSSEPayload } from '../../api/sse'
import { useUIStore } from '../../state/ui'
import { LiveEventFeedCard } from './LiveEventFeedCard'

afterEach(() => vi.unstubAllGlobals())

describe('the live list of what happens', () => {
  it('shows what the stream of the page brings, without one of its own', () => {
    const opened = vi.fn()
    vi.stubGlobal('EventSource', class { constructor(url: string) { opened(url) } })
    const qc = new QueryClient()
    const { unmount } = render(<LiveEventFeedCard />)
    act(() => {
      handleSSEPayload('vault.asset', JSON.stringify({ data: { title: 'Blue poster', duration_ms: 12 } }), qc)
      handleSSEPayload('canvas.updated', '{}', qc)
    })
    expect(screen.getByText('Blue poster · 12 毫秒')).toBeInTheDocument()
    expect(opened).not.toHaveBeenCalled()
    unmount()
    handleSSEPayload('vault.asset', '{}', qc) // nobody listens any more
  })

  it('says nothing when the page has to load everything again', () => {
    const qc = new QueryClient()
    const again = vi.spyOn(qc, 'invalidateQueries')
    const before = useUIStore.getState().toasts.length
    handleSSEPayload('resync', JSON.stringify({ data: { reason: 'event_buffer_overflow' } }), qc)
    expect(again).toHaveBeenCalledWith()
    expect(useUIStore.getState().toasts).toHaveLength(before)
  })
})
