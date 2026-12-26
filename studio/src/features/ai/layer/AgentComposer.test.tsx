import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState, type RefObject } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { PastedLink, PastedText } from './pasted'
import { AgentComposer } from './AgentComposer'
import { ComposerQueue } from './ComposerPieces'
import type { AgentThread } from './useAgentThread'

interface ComposerInputProps {
  textareaRef: RefObject<HTMLTextAreaElement | null>
  value: string
  onChange: (value: string) => void
  onSubmit: () => void
  placeholder?: string
  testId: string
}

vi.mock('../AgentMarkdownComposer', () => ({
  AgentMarkdownComposer: ({ textareaRef, value, onChange, onSubmit, placeholder, testId }: ComposerInputProps) => (
    <textarea ref={textareaRef} className="weft-composer" data-testid={testId} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.metaKey) { e.preventDefault(); onSubmit() } }} />
  ),
}))
vi.mock('./AgentFigure', () => ({ AgentFigure: () => <span />, yarnOf: () => undefined }))
vi.mock('./ComposerPlusMenu', () => ({ ComposerPlusMenu: () => <button type="button" data-testid="agent-plus">+</button> }))
vi.mock('./PermissionMenu', () => ({ PermissionMenu: () => null }))
vi.mock('../ModelPicker', () => ({ ModelPicker: () => null }))
vi.mock('./ComposerPieces', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./ComposerPieces')>()
  return {
    ...actual,
    ComposerPieces: ({ thread }: { thread: AgentThread }) => (thread.draft.links.length || thread.draft.texts.length) ? <div data-testid="agent-pieces"><span>{thread.draft.links.map((link: PastedLink) => link.url).join('|')}</span><button type="button" onClick={() => thread.draft.setKeepLinks(true)}>Keep links as words</button></div> : null,
  }
})

function Harness({ running = false, messages = [] }: { running?: boolean; messages?: Array<{ role: string; content_markdown?: string }> }) {
  const [reply, setReply] = useState('')
  const [links, setLinks] = useState<PastedLink[]>([])
  const [texts, setTexts] = useState<PastedText[]>([])
  const [keepLinks, setKeepLinks] = useState(false)
  const [sent, setSent] = useState<string[]>([])
  const thread = {
    zh: false, sessionId: 'session', session: {}, messages, queued: 0, running, stopping: false, readonly: false,
    canSend: Boolean(reply || links.length || texts.length), agentsQuery: { isError: false }, picker: { current: { id: 'weft-byok' } },
    scope: { kind: null, off: false, label: '', thumbs: [], toggle: vi.fn() },
    draft: { reply, setReply, links, setLinks, texts, setTexts, entities: [], setEntities: vi.fn(), selectedSkillSlug: null, mode: 'chat', outputFormat: null, setSelectedSkillSlug: vi.fn(), setOutputFormat: vi.fn(), sending: false, keepLinks, setKeepLinks },
    send: vi.fn(async () => { setSent((items) => [...items, reply]); return true }), stop: vi.fn(), slash: vi.fn(), settings: undefined,
  } as unknown as AgentThread
  return <QueryClientProvider client={new QueryClient()}><AgentComposer thread={thread} now={running ? { state: 'reading', words: 'Working', busy: true, since: 0 } : null} slot={null} inputRef={{ current: null }} testId="composer-input" onFigure={vi.fn()} onSent={vi.fn()} onMenu={vi.fn()} /><output data-testid="sent">{sent.join('|')}</output></QueryClientProvider>
}

afterEach(() => vi.restoreAllMocks())

describe('AgentComposer', () => {
  it('queues Return during a run and redirects with Command-Return', async () => {
    const { rerender } = render(<Harness running />)
    const input = screen.getByTestId('composer-input')
    fireEvent.change(input, { target: { value: 'next question' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(await screen.findByTestId('sent')).toHaveTextContent('next question')
    rerender(<Harness running />)
    fireEvent.change(screen.getByTestId('composer-input'), { target: { value: 'take over' } })
    fireEvent.keyDown(screen.getByTestId('composer-input'), { key: 'Enter', metaKey: true })
    expect(screen.getByTestId('sent')).toHaveTextContent('take over')
  })

  it('restores the last words with ArrowUp in an empty box', () => {
    render(<Harness messages={[{ role: 'user', content_markdown: 'earlier words' }]} />)
    const input = screen.getByTestId('composer-input')
    fireEvent.keyDown(input, { key: 'ArrowUp' })
    expect(input).toHaveValue('earlier words')
  })

  it('keeps pasted links unique and lets the person keep links as words', () => {
    render(<Harness />)
    const box = screen.getByTestId('agent-box')
    const clipboard = (text: string) => ({ clipboardData: { files: [], getData: () => text } })
    fireEvent.paste(box, clipboard('https://example.com/ https://example.com/?utm_source=x'))
    expect(screen.getByTestId('agent-pieces')).toHaveTextContent('https://example.com/')
    expect(screen.getByTestId('agent-pieces').textContent?.match(/https:\/\/example\.com/g)).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Keep links as words' }))
    expect(screen.getByRole('button', { name: 'Keep links as words' })).toBeInTheDocument()
  })

  it('removes the last pasted piece with Backspace in an empty box', () => {
    render(<Harness />)
    const box = screen.getByTestId('agent-box')
    fireEvent.paste(box, { clipboardData: { files: [], getData: () => 'a'.repeat(1501) } })
    expect(screen.getByTestId('agent-pieces')).toBeInTheDocument()
    fireEvent.keyDown(screen.getByTestId('composer-input'), { key: 'Backspace' })
    expect(screen.queryByTestId('agent-pieces')).toBeNull()
  })

  it('edits and removes queued messages', async () => {
    const queue = { items: [{ turn_id: 'turn-1', prompt: 'old words', asset_ids: [], created_at: '' }], paused: false }
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_input, init) => {
      if (init?.method === 'PATCH') return Response.json({ items: [{ ...queue.items[0], prompt: 'new words' }], paused: false })
      if (init?.method === 'DELETE') return Response.json({ items: [], paused: false })
      return Response.json(queue)
    })
    const thread = { zh: false, sessionId: 'session', queued: 1, running: true, readonly: false, fail: vi.fn(), stopAll: vi.fn() } as unknown as AgentThread
    render(<QueryClientProvider client={new QueryClient()}><ComposerQueue thread={thread} /></QueryClientProvider>)
    expect(await screen.findByText('old words')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Change this message' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Change this message' }), { target: { value: 'new words' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await screen.findByText('new words')
    fireEvent.click(screen.getByRole('button', { name: 'Do not send this' }))
    await waitFor(() => expect(screen.queryByText('new words')).toBeNull())
  })
})
