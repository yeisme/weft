import { QueryClientProvider, useQuery } from '@tanstack/react-query'
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { acpQueryKeys } from '../../api/endpoints/acp'
import { createStudioQueryClient } from '../../state/queryClient'
import { AgentRunCaption } from './AgentExecutionCaption'

afterEach(cleanup)

it('shows the saved executor without preventing a second turn from refreshing the thread', async () => {
  const client = createStudioQueryClient()
  const queryKey = acpQueryKeys.session('s')
  client.setQueryData(queryKey, { messages: [{ role: 'user', content_markdown: 'First' }] })
  const queryFn = vi.fn(async () => ({
    messages: [
      { role: 'user', content_markdown: 'First' },
      { role: 'user', content_markdown: 'Second' },
      { role: 'assistant', content_markdown: 'Answer', run_id: 'r', model: 'model-b' },
    ],
  }))
  function Thread() {
    const { data } = useQuery({ queryKey, queryFn, staleTime: Infinity })
    return <div>{data?.messages.filter(item => item.role === 'user').map(item => item.content_markdown).join(' / ')}</div>
  }
  render(<QueryClientProvider client={client}>
    <Thread />
    <AgentRunCaption run={{ sessionId: 's', runId: 'r', goal: 'Check', agentName: 'Editor', agentId: 'agent',
      phase: 'done', startedAt: 0, updatedAt: 1, steps: [], artifacts: [] }} />
  </QueryClientProvider>)
  expect(screen.getByText('First')).toBeInTheDocument()
  await act(async () => { await client.invalidateQueries({ queryKey }) })
  expect(queryFn).toHaveBeenCalledOnce()
  expect(await screen.findByText('First / Second')).toBeInTheDocument()
  expect(screen.getByTestId('agent-run-executor')).toHaveTextContent('Editor · model-b')
})
