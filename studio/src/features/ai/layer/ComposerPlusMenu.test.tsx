import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { setStudioLocale } from '../../../i18n'
import { ComposerPlusMenu } from './ComposerPlusMenu'
import type { AgentThread } from './useAgentThread'

function renderMenu(outputFormat: string | null = null) {
  const draft = {
    reply: '', outputFormat, mode: 'chat',
    setReply: vi.fn(), setOutputFormat: vi.fn(),
  }
  const thread = { zh: false, draft } as unknown as AgentThread
  render(<QueryClientProvider client={new QueryClient()}><ComposerPlusMenu thread={thread} onFiles={vi.fn()} onTrigger={vi.fn()} onDone={vi.fn()} /></QueryClientProvider>)
  return draft
}

afterEach(() => {
  setStudioLocale('zh-CN')
  vi.restoreAllMocks()
})

describe('ComposerPlusMenu', () => {
  it('lets a person choose an answer shape and marks the selected format', () => {
    setStudioLocale('en')
    const draft = renderMenu()
    fireEvent.click(screen.getByTestId('agent-plus'))
    fireEvent.click(screen.getByRole('button', { name: /Shape of the answer/ }))
    expect(screen.getByTestId('agent-format-svg')).toHaveTextContent('SVG diagram')
    fireEvent.click(screen.getByTestId('agent-format-svg'))
    expect(draft.setOutputFormat).toHaveBeenCalledWith('svg')
  })

  it('keeps the add menu usable while showing the current answer shape', () => {
    setStudioLocale('en')
    renderMenu('card')
    fireEvent.click(screen.getByTestId('agent-plus'))
    expect(screen.getByRole('button', { name: /Shape of the answer/ })).toHaveTextContent('Metrics card')
  })
})
