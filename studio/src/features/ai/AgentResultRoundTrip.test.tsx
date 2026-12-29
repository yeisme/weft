
import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { AgentMessageDTO } from '../../api/endpoints/acp'
import { WeftMarkdown } from '../../components/markdown/WeftMarkdown'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { ShareMarkdown } from '../../viewer/markdown'
import { threadMessages, type StreamTurn } from './agentStream'
import { AgentThreadBubble } from './AgentThreadBubble'
import { threadPages } from './threadLayout'

const intro = '先核对出血和颜色。'
const check = [
  '<Checklist title="印前确认">',
  '  <Item label="校对" checked="false" />',
  '  <Item label="校对" checked />',
  '</Checklist>',
]
const choices = [
  '```mdx-ui',
  '<SelectList title="纸张">',
  '  <Option label="棉纸" value="one" selected />',
  '  <Option label="铜版纸" value="two" description="用于照片" selected="false" />',
  '</SelectList>',
  '```',
]
const compare = [
  '```weft-ui',
  JSON.stringify({
    type: 'asset-compare', title: '封面',
    items: ['雾', '雨', '风'].map((title, i) => ({
      id: `ast_${i}`, title, tags: ['版画'], media: 'image', stage: 'spark', rating: i,
    })),
  }),
  '```',
]
const literal = '````tsx\n<Checklist title="示例" />\n```\n````'
const body = [intro, ...check, ...choices, ...compare, literal].join('\n')
const row = (role: string, id: string, text: string, run = 'r'): AgentMessageDTO =>
  ({ id, role, run_id: run, session_id: 's', content_markdown: text, created_at: '' })
const question = row('user', 'q', '核对印前准备')
const settled = row('assistant', 'final', body)
const active: StreamTurn = {
  runId: 'r', status: 'running', text: '', startedWithHistory: true, steps: [], proposals: [],
}

beforeEach(() => setStudioLocale('zh-CN'))
afterEach(() => { cleanup(); vi.restoreAllMocks() })

function thread() {
  const qc = createStudioQueryClient()
  const onSaveToCanvas = vi.fn<(msg: AgentMessageDTO) => void>()
  const onInsertToDoc = vi.fn<(msg: AgentMessageDTO) => void>()
  const onCopy = vi.fn<(msg: AgentMessageDTO) => void>()
  const view = (messages: AgentMessageDTO[], live?: StreamTurn) => (
    <QueryClientProvider client={qc}>
      {threadPages(threadMessages(messages, live ? [live] : [], 's', live?.status === 'running'), 's').map(page => (
        <section key={page.key}>
          {page.rows.map(({ msg, key, turn }) => (
            <AgentThreadBubble key={key} msg={msg} turn={turn} onCopy={onCopy}
              onSaveToCanvas={onSaveToCanvas} onInsertToDoc={onInsertToDoc} copied={false}
              applyingId={null} daemonReadonly={false} onApplyProposal={vi.fn()} />
          ))}
        </section>
      ))}
    </QueryClientProvider>
  )
  return { view, onSaveToCanvas, onCopy, onInsertToDoc }
}

it('groups tool rows by run, keeps order, and assigns a stable place to the pending answer', () => {
  const messages = [question, settled, row('user', 'q2', '还有吗？', 'r2'), row('tool', 't', '纸张', 'r')]
  const pages = threadPages(threadMessages(messages, [{ ...active, runId: 'r2', afterMessageId: 'q2' }], 's', true), 's')
  expect(pages.map(p => p.rows.map(r => r.msg.role))).toEqual([['user', 'assistant', 'tool'], ['user', 'assistant']])
  expect(pages[1].rows[1].key).toBe('assistant-0')
  expect(new Set(pages.map(p => p.key)).size).toBe(2)
})

it('retains live choices through partial markup, permanent IDs, source switches, copy, document and canvas snapshots', async () => {
  const user = userEvent.setup()
  const { view, onSaveToCanvas, onCopy, onInsertToDoc } = thread()
  const partial = [intro, ...check.slice(0, 2), '<Item label="校'].join('\n')
  const { rerender, unmount } = render(view([question], { ...active, text: partial }))
  const first = screen.getByRole('checkbox')
  expect(first).not.toBeChecked()
  await user.click(first)
  expect(first).toBeChecked()
  expect(screen.queryByTestId('thread-more-stream-s-0')).toBeNull()
  rerender(view([question], { ...active, text: body }))
  rerender(view([question, settled]))
  const checks = () => within(screen.getByTestId('weft-ui-checklist')).getAllByRole('checkbox')
  expect(checks()[0]).toBeChecked()
  expect(checks()[1]).toBeChecked()
  await user.click(checks()[1])
  await user.click(screen.getAllByTestId('mdx-ui-toggle-source')[0])
  expect(screen.getByTestId('mdx-ui-source')).toHaveTextContent('checked="false"')
  await user.click(screen.getAllByTestId('mdx-ui-toggle-source')[0])
  expect(checks()[0]).toBeChecked()
  expect(checks()[1]).not.toBeChecked()
  // Two choices are both in sight: an arrow key moves from the one to the other.
  screen.getByRole('radio', { name: /棉纸/ }).focus()
  await user.keyboard('{ArrowDown}')
  expect(screen.getByRole('radio', { name: /铜版纸/ })).toHaveFocus()
  expect(screen.getByRole('radio', { name: /铜版纸/ })).toBeChecked()
  expect(screen.getByTestId('weft-ui-select-detail')).toHaveTextContent('用于照片')
  const pair = screen.getByRole('combobox', { name: '素材 A' })
  pair.focus()
  await user.keyboard('{Enter}{End}{Enter}')
  await user.click(within(screen.getByTestId('weft-ui-asset-compare')).getByRole('checkbox'))
  await user.click(screen.getByTestId('thread-copy-final'))
  const readable = onCopy.mock.calls[0][0].content_markdown!
  expect(readable).toContain('[x] 校对\n[ ] 校对')
  expect(readable).toContain('铜版纸 — 用于照片')
  expect(readable).toContain('风 | 雨')
  expect(readable).not.toMatch(/棉纸|ast_0|<Option|<Item|weft-ui/)
  expect(readable).toContain(literal)
  await user.click(screen.getByTestId('thread-more-final'))
  await user.keyboard('{Escape}')
  expect(screen.getByTestId('thread-more-final')).toHaveFocus()
  await user.click(screen.getByTestId('thread-more-final'))
  await user.click(screen.getByTestId('thread-copy-original-final'))
  expect(onCopy.mock.calls[1][0].content_markdown).toBe(body)
  await user.click(screen.getByTestId('thread-save-canvas-final'))
  await user.click(screen.getByTestId('thread-more-final'))
  await user.click(screen.getByTestId('thread-insert-doc-final'))
  const saved = onSaveToCanvas.mock.calls[0][0].content_markdown!
  expect(onInsertToDoc.mock.calls[0][0].content_markdown).toBe(saved)
  expect(saved).toContain(literal)
  expect(saved).toContain('棉纸')
  expect(saved).toContain('ast_0')
  expect(saved.startsWith(intro)).toBe(true)
  expect(settled.content_markdown).toBe(body)
  unmount()

  const doc = render(<WeftMarkdown content={saved} />)
  expect(checks()[0]).toBeChecked()
  expect(checks()[1]).not.toBeChecked()
  expect(screen.getByRole('combobox', { name: '素材 A' })).toHaveTextContent('风')
  expect(screen.getByRole('combobox', { name: '素材 B' })).toHaveTextContent('雨')
  expect(screen.getByRole('radio', { name: /铜版纸/ })).toBeChecked()
  expect(within(screen.getByTestId('weft-ui-asset-compare')).getByRole('checkbox')).toBeChecked()
  doc.unmount()

  const offline = render(<ShareMarkdown content={saved} />)
  expect(offline.container.textContent).toContain('铜版纸')
  expect(offline.container.textContent).not.toMatch(/棉纸|ast_0|<Item|weft-ui|版画/)
  // A result has nothing to press or follow. The code sample beside it may be copied, as it may in a document.
  expect(offline.container.querySelector('script,iframe,[data-result-kind] input,[data-result-kind] select,[data-result-kind] button,[data-result-kind] a')).toBeNull()
  expect(screen.getByRole('img', { name: '已完成' })).toBeVisible()
  expect(screen.getByRole('img', { name: '待办' })).toBeVisible()
})

it.each(['cancelled', 'failed'])('exposes unfinished source and a visible %s receipt without a stuck loading state', status => {
  const { view } = thread()
  render(view([question], { ...active, status, text: '```mdx\n<SelectList title="纸', error: 'interrupted' }))
  expect(screen.queryByTestId('mdx-ui-streaming')).toBeNull()
  expect(screen.getByTestId('mdx-ui-source')).toBeVisible()
  expect(screen.getByTestId('mdx-ui-invalid')).toBeVisible()
  if (status === 'failed') expect(screen.getByRole('alert')).toBeVisible()
  fireEvent.click(screen.getByTestId('thread-more-stream-s-0'))
  expect(screen.getByTestId('thread-copy-original-stream-s-0')).toBeVisible()
})

it('distinguishes repeated option values without rewriting the domain values in a snapshot', async () => {
  const user = userEvent.setup()
  const { view, onSaveToCanvas, onCopy } = thread()
  const doc = [
    '<SelectList title="装订" description="选一种">',
    '  <Option label="骑马钉" value="bind" selected />',
    '  <Option label="锁线" value="bind" badge="推荐" description="可摊平" />',
    '</SelectList>',
  ].join('\n')
  const { unmount } = render(view([question, row('assistant', 'bound', doc)]))
  await user.click(screen.getAllByRole('radio')[1])
  expect(screen.getAllByRole('radio')[1]).toBeChecked()
  expect(screen.getAllByRole('radio')[0]).not.toBeChecked()
  await user.click(screen.getByTestId('thread-copy-bound'))
  expect(onCopy.mock.calls[0][0].content_markdown).toBe('装订\n选一种\n锁线 [推荐] — 可摊平')
  await user.click(screen.getByTestId('thread-save-canvas-bound'))
  const snapshot = onSaveToCanvas.mock.calls[0][0].content_markdown!
  expect(JSON.parse(snapshot.split('\n')[1]).options).toMatchObject([
    { label: '骑马钉', value: 'bind', selected: false },
    { label: '锁线', value: 'bind', selected: true },
  ])
  unmount()
  render(<ShareMarkdown content={snapshot} />)
  expect(screen.getByTestId('read-only-results')).toHaveTextContent('锁线')
  expect(screen.getByTestId('read-only-results')).not.toHaveTextContent('骑马钉')
})
