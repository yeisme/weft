import { QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createStudioQueryClient } from '../../state/queryClient'
import { useTasksPageData } from './useTasksPageData'
import { useTopicsPageData } from '../topics/useTopicsPageData'

function response(body: unknown, status = 200) {
  return Response.json(body, { status })
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('page data partial recovery', () => {
  it('keeps Tasks data usable and exposes only the primary error as blocking', async () => {
    let topicAttempts = 0
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url === '/api/v1/tasks') return response({ items: [{ id: 'task-1' }] })
      if (url === '/api/v1/topics') {
        topicAttempts += 1
        return topicAttempts === 1 ? response({ error: 'topics unavailable' }, 503) : response({ items: [] })
      }
      if (url === '/api/v1/canvas/boards') return response({ boards: [] })
      if (url.startsWith('/api/v1/projects')) return response({ items: [] })
      if (url === '/api/v1/acp/agents') return response({ items: [] })
      if (url.startsWith('/api/v1/vault/assets')) return response({ items: [] })
      if (url.startsWith('/api/v1/research/digests')) return response({ digests: [] })
      throw new Error(`unexpected request ${url}`)
    })

    const queryClient = createStudioQueryClient()
    const { result } = renderHook(() => useTasksPageData(), {
      wrapper: ({ children }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>,
    })

    await waitFor(() => expect(result.current.isPartialError).toBe(true))
    expect(result.current.allTasks).toHaveLength(1)
    expect(result.current.isError).toBe(false)
    expect(result.current.error).toBeNull()

    act(() => result.current.refetch())
    await waitFor(() => expect(result.current.isPartialError).toBe(false))
    expect(topicAttempts).toBe(2)
  })

  it('keeps Topics data usable and exposes only the primary error as blocking', async () => {
    let taskAttempts = 0
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url === '/api/v1/topics') return response({ items: [{ id: 'topic-1', modules: [] }] })
      if (url === '/api/v1/tasks') {
        taskAttempts += 1
        return taskAttempts === 1 ? response({ error: 'tasks unavailable' }, 503) : response({ items: [] })
      }
      if (url.startsWith('/api/v1/projects')) return response({ items: [] })
      if (url.startsWith('/api/v1/vault/assets')) return response({ items: [] })
      if (url.startsWith('/api/v1/research/watches')) return response({ items: [] })
      throw new Error(`unexpected request ${url}`)
    })

    const queryClient = createStudioQueryClient()
    const { result } = renderHook(() => useTopicsPageData(new URLSearchParams()), {
      wrapper: ({ children }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>,
    })

    await waitFor(() => expect(result.current.isPartialError).toBe(true))
    expect(result.current.topics).toHaveLength(1)
    expect(result.current.isError).toBe(false)
    expect(result.current.error).toBeNull()

    act(() => result.current.refetch())
    await waitFor(() => expect(result.current.isPartialError).toBe(false))
    expect(taskAttempts).toBe(2)
  })
})
