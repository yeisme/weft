import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { createStudioQueryClient } from '../../state/queryClient'
import { extractNoteTitle } from './canvasNoteHelper'
import { host } from '../../host'
import { AgentThreadBubble } from './AgentThreadBubble'
import { appendOutputFormatInstruction } from './OutputFormatChips'

afterEach(() => {
  vi.useRealTimers()
  cleanup()
  vi.restoreAllMocks()
})

const fence = (code: string, lang = 'weft-ui') => ['```' + lang, code, '```'].join('\n')
const comparison = fence(JSON.stringify({
  kind: 'asset-compare', title: '素材对比',
  items: ['a', 'b'].map(id => ({ id, title: id, media: 'image', stage: 'spark', rating: 4, tags: [] })),
}))

function renderReply(content: string, daemonReadonly = false) {
  const onSaveToCanvas = vi.fn()
  const msg = { id: 'm', session_id: 's', role: 'assistant', created_at: '', content_markdown: content }
  render(<QueryClientProvider client={createStudioQueryClient()}>
    <AgentThreadBubble msg={msg} daemonReadonly={daemonReadonly} applyingId={null} copied={false}
      onCopy={vi.fn()} onSaveToCanvas={onSaveToCanvas} onApplyProposal={vi.fn()} />
  </QueryClientProvider>)
  return { msg, onSaveToCanvas }
}

it('prioritizes the complete comparison for canvas while retaining source access', () => {
  const { msg, onSaveToCanvas } = renderReply(comparison)
  expect(screen.getByTestId('weft-ui-asset-compare')).toBeVisible()
  expect(screen.queryByTestId('reply-block-actions-m')).toBeNull()
  const button = screen.getByTestId('thread-save-canvas-m')
  expect(button).toHaveAccessibleName('存到画布')
  expect(button).toHaveAttribute('data-canvas-primary', 'true')
  fireEvent.click(button)
  expect(onSaveToCanvas).toHaveBeenCalledWith(msg)
  fireEvent.click(screen.getByTestId('weft-ui-toggle-source'))
  expect(screen.getByTestId('weft-ui-source')).toHaveTextContent('asset-compare')
})

it('counts and copies the first ordinary code after any drawable cards', () => {
  const copy = vi.spyOn(host, 'copyText').mockResolvedValue(undefined)
  renderReply([comparison, fence('{"kind":"metrics","items":[{"label":"Total","value":3}]}'), fence('let count = 3', 'js')].join('\n\n'))
  expect(screen.getByTestId('reply-block-actions-m')).toHaveTextContent('js · 1')
  expect(screen.getByTestId('thread-save-canvas-m')).not.toHaveAttribute('data-canvas-primary')
  fireEvent.click(screen.getByTestId('extract-copy-block-m'))
  expect(copy).toHaveBeenCalledWith('let count = 3')
})

it.each(['{bad}', '{"kind":"asset-compare","items":[]}', '{"kind":"cards","items":[]}'])(
  'keeps copy for invalid or empty cards in read-only mode (%s)', (code) => {
    const copy = vi.spyOn(host, 'copyText').mockResolvedValue(undefined)
    renderReply(fence(code), true)
    expect(screen.queryByTestId('thread-save-canvas-m')).toBeNull()
    fireEvent.click(screen.getByTestId('extract-copy-block-m'))
    expect(copy).toHaveBeenCalledWith(code)
  },
)

it('saves the displayed pair and filter on the canvas while retaining the complete source', () => {
  const { msg, onSaveToCanvas } = renderReply(comparison)
  fireEvent.click(screen.getAllByRole('combobox')[0])
  fireEvent.click(screen.getByRole('option', { name: 'b' }))
  fireEvent.click(screen.getByRole('checkbox'))
  fireEvent.click(screen.getByTestId('thread-save-canvas-m'))
  const saved = onSaveToCanvas.mock.calls[0][0].content_markdown
  expect(extractNoteTitle(saved, 'fallback')).toBe('b / a')
  expect(saved).toContain('"differencesOnly":true')
  expect(msg.content_markdown).toBe(comparison)
})

it('uses the native clipboard for a local CSV without triggering a WebKit navigation', async () => {
  const copy = vi.spyOn(host, 'copyText').mockResolvedValue(undefined)
  const previous = host.kind
  try {
    Object.assign(host, { kind: 'mygo' })
    renderReply(comparison)
    fireEvent.click(screen.getByRole('button', { name: '更多' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '复制 CSV' }))
    expect(copy).toHaveBeenCalledWith(expect.stringContaining('"ID","a","b"'))
  } finally {
    Object.assign(host, { kind: previous })
  }
})


it('hides orphan prototype and playbook buttons in comparisonOnly mode so only Save to Canvas and Copy appear', () => {
  renderReply(comparison)
  expect(screen.getByTestId('thread-save-canvas-m')).toHaveAttribute('data-canvas-primary', 'true')
  expect(screen.getByTestId('thread-copy-m')).toHaveAccessibleName('复制回复')
  expect(screen.queryByTestId('thread-save-proto-m')).toBeNull()
  expect(screen.queryByTestId('thread-distill-playbook-m')).toBeNull()
  expect(screen.queryByTestId('thread-insert-doc-m')).toBeNull()
})

it('saves a reply that opens with a card to a prototype and a pattern by prose, never by the fence marker', async () => {
  const bodies: Record<string, Record<string, unknown>> = {}
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input)
    if (init?.method === 'POST' && (url.includes('/prototypes') || url.includes('/playbook'))) {
      bodies[url.includes('/prototypes') ? 'prototype' : 'pattern'] = JSON.parse(String(init.body))
      return Response.json({ id: 'x_1', title: 'Saved' }, { status: 201 })
    }
    return Response.json({ items: [] })
  })
  const reply = [
    fence(JSON.stringify({ kind: 'metrics', title: 'Launch checklist', items: [{ label: 'Ready', value: '3/5' }] })),
    '',
    'A calm two-step checkout for indie packs.',
  ].join('\n')
  renderReply(reply)

  await act(async () => {
    fireEvent.click(screen.getByTestId('thread-save-proto-m'))
    fireEvent.click(screen.getByTestId('thread-distill-playbook-m'))
    await new Promise((resolve) => setTimeout(resolve, 0))
  })

  expect(bodies.prototype.title).toBe('Launch checklist')
  expect(bodies.prototype.summary).toBe('A calm two-step checkout for indie packs.')
  expect(String(bodies.prototype.title) + String(bodies.prototype.summary)).not.toMatch(/```|weft-ui/)
  expect(bodies.prototype.prompt).toBe(reply)
  expect(bodies.pattern.title).toBe('Launch checklist')
  expect(bodies.pattern.summary).toBe('A calm two-step checkout for indie packs.')
  expect(bodies.pattern.layout_notes_md).toBe(reply)
})

it('auto-resets savedProto and savedPlaybook indicators after 1800ms and cleans timers on unmount', async () => {
  vi.useFakeTimers()
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = String(input)
    if (url.includes('/prototypes')) return Response.json({ id: 'prt_1', title: 'Draft Proto' }, { status: 201 })
    if (url.includes('/playbook')) return Response.json({ id: 'pat_1', title: 'Pattern' }, { status: 201 })
    return Response.json({ items: [] })
  })

  const msg = { id: 'm-regular', session_id: 's', role: 'assistant', created_at: '', content_markdown: 'Regular design suggestion' }
  const { unmount } = render(
    <QueryClientProvider client={createStudioQueryClient()}>
      <AgentThreadBubble
        msg={msg}
        daemonReadonly={false}
        applyingId={null}
        copied={false}
        onCopy={vi.fn()}
        onSaveToCanvas={vi.fn()}
        onApplyProposal={vi.fn()}
      />
    </QueryClientProvider>,
  )

  const protoBtn = screen.getByTestId('thread-save-proto-m-regular')
  const playbookBtn = screen.getByTestId('thread-distill-playbook-m-regular')
  await act(async () => {
    fireEvent.click(protoBtn)
    fireEvent.click(playbookBtn)
    await vi.advanceTimersByTimeAsync(1)
  })

  expect(protoBtn).toHaveAttribute('data-saved', 'true')
  expect(playbookBtn).toHaveAttribute('data-saved', 'true')
  expect(protoBtn.querySelector('[data-saved-dot="true"]')).not.toBeNull()
  expect(playbookBtn.querySelector('[data-saved-dot="true"]')).not.toBeNull()

  act(() => {
    vi.advanceTimersByTime(1850)
  })
  expect(protoBtn).not.toHaveAttribute('data-saved')
  expect(playbookBtn).not.toHaveAttribute('data-saved')

  // Trigger again then unmount before timer fires to ensure cleanup clears pending timeout
  const clearSpy = vi.spyOn(globalThis, 'clearTimeout')
  await act(async () => {
    fireEvent.click(protoBtn)
    await vi.advanceTimersByTimeAsync(1)
  })
  unmount()
  expect(clearSpy).toHaveBeenCalled()
  act(() => {
    vi.advanceTimersByTime(2000)
  })
})

it('renders user messages with hidden output-format instructions as clean user text plus a quiet format badge', () => {
  const persisted = appendOutputFormatInstruction('画一张登录架构图', 'svg', 'zh-CN')
  const msg = { id: 'u1', session_id: 's', role: 'user', created_at: '', content_markdown: persisted }
  render(
    <QueryClientProvider client={createStudioQueryClient()}>
      <AgentThreadBubble
        msg={msg}
        daemonReadonly={false}
        applyingId={null}
        copied={false}
        onCopy={vi.fn()}
        onApplyProposal={vi.fn()}
      />
    </QueryClientProvider>,
  )

  const bubble = screen.getByTestId('agent-user-message')
  expect(bubble).toHaveTextContent('画一张登录架构图')
  expect(bubble.textContent).not.toContain('```svg')
  expect(screen.getByTestId('user-msg-format-svg')).toHaveTextContent('格式：SVG 图解')
})
