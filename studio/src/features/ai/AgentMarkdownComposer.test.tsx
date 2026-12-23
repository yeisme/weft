import { useRef, useState } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import type { AttachedEntity } from './agentEntities'
import {
  decorateMentionsForPreview, hasRichMarkdown, insertMarkdownBlockAt,
  resolveChatEnter, toggleInlineFormat,
} from './agentComposerBlocks'
import { AgentMarkdownComposer } from './AgentMarkdownComposer'
import { FloatingAgentBar } from './FloatingAgentBar'
import { appendOutputFormatInstruction, splitUserPromptOutputFormat, type AgentOutputFormat } from './OutputFormatChips'

const initialUi = useUIStore.getState()

beforeEach(() => {
  setStudioLocale('zh-CN')
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ items: [] })))
})

afterEach(() => {
  cleanup()
  useUIStore.setState(initialUi, true)
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function ComposerHarness({
  initialValue = '',
  initialFormat = null,
  onSubmit = vi.fn(),
  onSelectSlash = vi.fn(),
}: {
  initialValue?: string
  initialFormat?: AgentOutputFormat | null
  onSubmit?: () => void
  onSelectSlash?: () => void
}) {
  const [value, setValue] = useState(initialValue)
  const [entities, setEntities] = useState<AttachedEntity[]>([])
  const [format, setFormat] = useState<AgentOutputFormat | null>(initialFormat)
  const ref = useRef<HTMLTextAreaElement>(null)
  return (
    <>
      <AgentMarkdownComposer
        value={value}
        onChange={setValue}
        entities={entities}
        onEntities={setEntities}
        textareaRef={ref}
        testId="md-composer-input"
        onSubmit={onSubmit}
        onSelectSlash={onSelectSlash}
        outputFormat={format}
        onClearOutputFormat={() => setFormat(null)}
        placeholder="输入 Markdown"
      />
      <output data-testid="raw-markdown-out">{value}</output>
    </>
  )
}

describe('agentComposerBlocks pure helpers', () => {
  it('detects rich Markdown while keeping plain text and bare @mentions lightweight', () => {
    expect(hasRichMarkdown('')).toBe(false)
    expect(hasRichMarkdown('帮我总结 @瑞士海报参考 ')).toBe(false)
    expect(hasRichMarkdown('# 设计评审')).toBe(true)
    expect(hasRichMarkdown('包含 **粗体** 文本')).toBe(true)
    expect(hasRichMarkdown('包含 ==高亮== 文本')).toBe(true)
    expect(hasRichMarkdown('- [ ] 检查对比度')).toBe(true)
    expect(hasRichMarkdown('> 引用段落')).toBe(true)
    expect(hasRichMarkdown('```ts\nconst x = 1\n```')).toBe(true)
    expect(hasRichMarkdown('| A | B |\n| --- | --- |\n| 1 | 2 |')).toBe(true)
    expect(hasRichMarkdown('$$\nE = mc^2\n$$')).toBe(true)
  })

  it('implements chat-native Enter for code blocks, lists, empty list exit, math, tables, and paragraphs', () => {
    // Plain paragraph -> submit
    expect(resolveChatEnter('普通问题', 4, 4)).toEqual({ type: 'submit' })

    // Inside fenced code block -> newline preserving indentation
    const code = '```ts\n  const x = 1\n```'
    const codeEnter = resolveChatEnter(code, 19, 19)
    expect(codeEnter).toMatchObject({ type: 'edit', nextValue: '```ts\n  const x = 1\n  \n```' })

    // Non-empty checklist -> continues checklist
    const todo = '- [ ] 检查配色'
    expect(resolveChatEnter(todo, todo.length, todo.length)).toEqual({
      type: 'edit',
      nextValue: '- [ ] 检查配色\n- [ ] ',
      nextCaret: todo.length + 7,
    })

    // Empty checklist item -> exits list
    expect(resolveChatEnter('- [ ] ', 6, 6)).toEqual({
      type: 'edit',
      nextValue: '',
      nextCaret: 0,
    })

    // Ordered list continues incrementing and exits on empty
    expect(resolveChatEnter('1. 第一条', 6, 6)).toEqual({
      type: 'edit',
      nextValue: '1. 第一条\n2. ',
      nextCaret: 10,
    })
    expect(resolveChatEnter('2. ', 3, 3)).toEqual({
      type: 'edit',
      nextValue: '',
      nextCaret: 0,
    })

    // Inside display math -> newline
    expect(resolveChatEnter('$$\nx^2\n$$', 6, 6)).toMatchObject({
      type: 'edit',
      nextValue: '$$\nx^2\n\n$$',
    })
  })

  it('toggles bold (**), italic (*) and inserts Markdown block templates cleanly', () => {
    expect(toggleInlineFormat('hello world', 6, 11, '**')).toEqual({
      nextValue: 'hello **world**',
      selectionStart: 8,
      selectionEnd: 13,
    })
    expect(toggleInlineFormat('hello **world**', 8, 13, '**')).toEqual({
      nextValue: 'hello world',
      selectionStart: 6,
      selectionEnd: 11,
    })
    expect(toggleInlineFormat('note', 4, 4, '*')).toEqual({
      nextValue: 'note**',
      selectionStart: 5,
      selectionEnd: 5,
    })

    const codeInsert = insertMarkdownBlockAt('评审 /code', 3, 8, 'code', 'zh-CN')
    expect(codeInsert.nextValue).toBe('评审\n\n```ts\n\n```')

    const preview = decorateMentionsForPreview('对比 @主视觉 与 `@主视觉`', [
      { kind: 'asset', id: 'ast_1', title: '主视觉' },
    ])
    expect(preview).toBe('对比 @[主视觉](weft://asset/ast_1) 与 `@主视觉`')
  })

  it('appends and cleanly splits structured output-format instructions without duplication', () => {
    const sent = appendOutputFormatInstruction('画一张架构图', 'svg', 'zh-CN')
    expect(sent).toContain('画一张架构图')
    expect(sent).toContain('```svg')
    expect(splitUserPromptOutputFormat(sent)).toEqual({ body: '画一张架构图', format: 'svg' })
    expect(appendOutputFormatInstruction(sent, 'svg', 'zh-CN')).toBe(sent)
  })
})

describe('AgentMarkdownComposer live block WYSIWYG, unified / menu & OutputFormatChips', () => {
  it('live renders multi-block Markdown, toggles checklist tasks, and switches Rich <-> Source via ⌘E and button', () => {
    const sample = [
      '# 视觉评审重点',
      '',
      '检查 **对比度** 与 ==留白==',
      '',
      '- [ ] 核对暗黑主题',
      '- [x] 验证圆角规范',
      '',
      '> 保持单层边框',
      '',
      '```ts',
      'const ratio = 4.5',
      '```',
      '',
      '| 维度 | 结论 |',
      '| --- | --- |',
      '| 对比度 | 通过 |',
      '',
      '$$',
      'E = mc^2',
      '$$',
    ].join('\n')

    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <ComposerHarness initialValue={sample} initialFormat="svg" />
      </QueryClientProvider>,
    )

    // Output format chip sits cleanly in meta bar without polluting Markdown body
    expect(screen.getByTestId('output-format-chip-svg')).toHaveTextContent('格式：SVG 图解')
    expect(screen.getByTestId('raw-markdown-out')).not.toHaveTextContent('```svg')

    // All block types live-render in the WYSIWYG stage
    const stage = screen.getByTestId('agent-composer-blocks')
    expect(stage.querySelector('h1')).toHaveTextContent('视觉评审重点')
    expect(stage.querySelector('strong')).toHaveTextContent('对比度')
    expect(stage.querySelector('mark')).toHaveTextContent('留白')
    expect(stage.querySelector('blockquote')).toHaveTextContent('保持单层边框')
    expect(stage.querySelector('table')).toHaveTextContent('对比度')
    expect(stage.textContent).toContain('const ratio = 4.5')

    // Clicking an interactive checklist checkbox updates underlying canonical Markdown
    const checkboxes = within(stage).getAllByRole('checkbox')
    expect(checkboxes).toHaveLength(2)
    fireEvent.click(checkboxes[0])
    expect(screen.getByTestId('raw-markdown-out').textContent).toContain('- [x] 核对暗黑主题')

    // Clicking the source/rich toggle switches cleanly to Markdown source mode
    fireEvent.click(screen.getByTestId('composer-mode-toggle'))
    expect(screen.queryByTestId('agent-composer-blocks')).toBeNull()
    const input = screen.getByTestId('md-composer-input') as HTMLTextAreaElement
    expect(input).toBeVisible()
    expect(input.value).toContain('# 视觉评审重点')

    // ⌘E switches right back to live WYSIWYG blocks
    fireEvent.keyDown(input, { key: 'e', metaKey: true })
    expect(screen.getByTestId('agent-composer-blocks')).toBeInTheDocument()

    // Removing the output format chip clears it cleanly
    fireEvent.click(screen.getByTestId('output-format-chip-remove-svg'))
    expect(screen.queryByTestId('output-format-chip-svg')).toBeNull()
  })

  it('groups Agent commands/skills and Markdown block insertions in unified / menu and inserts blocks cleanly', async () => {
    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <ComposerHarness />
      </QueryClientProvider>,
    )

    const input = screen.getByTestId('md-composer-input') as HTMLTextAreaElement
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value: '/', selectionStart: 1, selectionEnd: 1 } })

    const pop = await screen.findByTestId('agent-mention-popover')
    expect(pop).toHaveAttribute('data-mode', 'slash')
    expect(within(pop).getByTestId('slash-group-agent')).toHaveTextContent('Agent 命令与技能')
    expect(within(pop).getByTestId('slash-group-markdown')).toHaveTextContent('插入 Markdown 块')
    expect(screen.getByTestId('agent-slash-option-compare')).toBeInTheDocument()
    expect(screen.getByTestId('agent-slash-option-md-code')).toBeInTheDocument()
    expect(screen.getByTestId('agent-slash-option-md-checklist')).toBeInTheDocument()
    expect(screen.getByTestId('agent-slash-option-md-table')).toBeInTheDocument()
    expect(screen.getByTestId('agent-slash-option-md-math')).toBeInTheDocument()
    expect(screen.getByTestId('agent-slash-option-md-quote')).toBeInTheDocument()
    expect(screen.getByTestId('agent-slash-option-md-divider')).toBeInTheDocument()

    // Choosing Code Block inserts ```ts block and promotes into live block mode
    fireEvent.click(screen.getByTestId('agent-slash-option-md-code'))
    expect(screen.getByTestId('raw-markdown-out').textContent).toBe('```ts\n\n```')
    expect(screen.getByTestId('agent-composer-blocks')).toBeInTheDocument()
  })

  it('leaves the caret where an arrow key put it, however late the next frame comes', () => {
    const frames: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb))
    render(
      <QueryClientProvider client={createStudioQueryClient()}>
        <ComposerHarness />
      </QueryClientProvider>,
    )
    const input = screen.getByTestId('md-composer-input') as HTMLTextAreaElement
    act(() => input.focus())
    fireEvent.change(input, { target: { value: 'abcd', selectionStart: 4, selectionEnd: 4 } })
    input.setSelectionRange(2, 2) // two presses of ← before the browser paints
    act(() => frames.splice(0).forEach((run) => run(0)))
    expect(input.selectionStart).toBe(2)
  })

  it('respects Chinese/Japanese IME composition guard and ⌘B / ⌘Enter shortcuts', () => {
    const onSubmit = vi.fn()
    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <ComposerHarness onSubmit={onSubmit} />
      </QueryClientProvider>,
    )

    const input = screen.getByTestId('md-composer-input') as HTMLTextAreaElement
    fireEvent.focus(input)
    fireEvent.compositionStart(input)
    fireEvent.change(input, { target: { value: '# shuru', selectionStart: 7, selectionEnd: 7 } })
    // During IME composition: Enter NEVER submits and composer NEVER promotes mid-composition
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(onSubmit).not.toHaveBeenCalled()
    expect(screen.queryByTestId('agent-composer-blocks')).toBeNull()

    fireEvent.change(input, { target: { value: '普通中文', selectionStart: 4, selectionEnd: 4 } })
    fireEvent.compositionEnd(input)

    // ⌘B wraps selected text in **bold**
    input.setSelectionRange(0, 4)
    fireEvent.keyDown(input, { key: 'b', metaKey: true })
    expect(screen.getByTestId('raw-markdown-out')).toHaveTextContent('**普通中文**')

    // ⌘Enter submits even in rich block mode
    const rich = screen.getByTestId('live-md-rich-editor')
    fireEvent.keyDown(rich, { key: 'Enter', metaKey: true })
    expect(onSubmit).toHaveBeenCalledTimes(1)
  })

  it('attaches structured OutputFormatChip from FloatingAgentBar toolbar and appends format suffix on send', async () => {
    const prompts: string[] = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      if (url === '/api/v1/agent/sessions' && init?.method === 'POST') {
        return Response.json({ id: 'sess_flt', status: 'running' })
      }
      if (url === '/api/v1/acp/sessions/sess_flt:prompt' && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as { prompt?: string }
        prompts.push(body.prompt ?? '')
        return Response.json({ session: { id: 'sess_flt', status: 'running' } }, { status: 202 })
      }
      return Response.json({ items: [] })
    })

    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/library']}>
          <FloatingAgentBar />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    fireEvent.click(screen.getByTestId('floating-format-btn'))
    fireEvent.click(screen.getByTestId('floating-format-option-card'))
    expect(screen.getByTestId('output-format-chip-card')).toHaveTextContent('格式：指标卡片')

    const input = screen.getByTestId('floating-agent-input') as HTMLTextAreaElement
    expect(input.value).toBe('')
    fireEvent.change(input, { target: { value: '汇总本周素材增长' } })
    fireEvent.keyDown(input, { key: 'Enter' })

    await waitFor(() => {
      expect(prompts).toHaveLength(1)
      expect(prompts[0]).toContain('汇总本周素材增长')
      expect(prompts[0]).toContain('```weft-ui')
    })
  })
})
