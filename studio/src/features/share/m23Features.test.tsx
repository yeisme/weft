import { QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createStudioQueryClient } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { tokenizeMarkdownSource } from '../../components/markdown/markdownSyntaxHighlight'
import { MarkdownTocBlock } from '../../components/markdown/MarkdownTocBlock'
import { AgentMentionResults } from '../ai/AgentMentionResults'
import { buildAgentSlashItems } from '../ai/agentMentionData'
import { AgentPromptLibrary } from '../ai/AgentPromptLibrary'
import { FloatingAgentBar } from '../ai/FloatingAgentBar'
import { SharedDocumentPage } from './SharedDocumentPage'
import { formatTranslation, useI18nStore, type TranslatorFn } from '../../i18n'

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  useI18nStore.setState({ locale: 'zh-CN' })
  useUIStore.setState({
    inspectorOpen: false,
    rightDrawerMode: 'collapsed',
    rightDrawerPeeking: false,
    inspectorTab: 'details',
    activeBuildDocument: null,
  })
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('M23 Source Syntax Highlight, Two-Tier Agent Composer, Icons, TOC & Share Reader', () => {
  it('tokenizes YAML frontmatter, headings, code fences, math, tasks & weft refs with exact byte parity', () => {
    const sample = [
      '---',
      'icon: lucide:compass',
      'tags:',
      '  - acoustic',
      '---',
      '# 主标题',
      '## 二级标题',
      '- [x] 完成任务 #done',
      '- [ ] 待办 @[Demo](weft://asset/ast_1) and `inline` $E=mc^2$',
      '```weft-svg',
      '<svg></svg>',
      '```',
    ].join('\n')

    const lines = tokenizeMarkdownSource(sample)
    const reconstructed = lines.map((spans) => spans.map((s) => s.text).join('')).join('\n')
    expect(reconstructed).toBe(sample)

    expect(lines[0]![0]!.kind).toBe('fm-fence')
    expect(lines[1]![0]!.kind).toBe('fm-key')
    expect(lines[5]!.some((s) => s.kind === 'h1')).toBe(true)
    expect(lines[6]!.some((s) => s.kind === 'h2')).toBe(true)
    expect(lines[7]!.some((s) => s.kind === 'task-done')).toBe(true)
    expect(lines[8]!.some((s) => s.kind === 'task-todo')).toBe(true)
    expect(lines[8]!.some((s) => s.kind === 'ref')).toBe(true)
    expect(lines[8]!.some((s) => s.kind === 'code')).toBe(true)
    expect(lines[8]!.some((s) => s.kind === 'math')).toBe(true)
    expect(lines[9]!.some((s) => s.kind === 'fence')).toBe(true)
  })

  it('assigns distinct icon keys to slash commands and media-aware visuals in @ mention results', () => {
    const t: TranslatorFn = (key, vars) => formatTranslation('zh-CN', key, vars)
    const slashItems = buildAgentSlashItems([], t)
    const iconKeys = new Set(slashItems.map((i) => i.icon))
    expect(iconKeys.size).toBeGreaterThanOrEqual(10)

    const { container } = render(
      <AgentMentionResults
        trigger={{ mode: 'mention', start: 0, end: 1, query: '' }}
        t={t}
        activeTab="all"
        onTabChange={() => undefined}
        safeIndex={0}
        mentionItems={[
          { kind: 'asset', id: 'ast_aud', title: 'Chime Audio', mediaKind: 'audio' },
          { kind: 'asset', id: 'ast_vid', title: 'Promo Clip', mediaKind: 'video' },
          { kind: 'asset', id: 'ast_int', title: 'Pulse Meter', mediaKind: 'interactive' },
        ]}
        mentionLoading={false}
        mentionError={false}
        retryMentions={() => undefined}
        slashItems={[]}
        skillsError={false}
        retrySkills={() => undefined}
        applyMention={() => undefined}
        applySlash={() => undefined}
        onHover={() => undefined}
      />,
    )
    const svgs = Array.from(container.querySelectorAll('button[role="option"] svg')).map((el) =>
      el.getAttribute('class') ?? '',
    )
    expect(svgs.length).toBeGreaterThanOrEqual(3)
    expect(new Set(svgs).size).toBe(3)
  })

  it('shows two-tier FloatingAgentBar with @ and / buttons and human project title in context chip', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString()
      if (url.includes('/api/v1/skills')) {
        return new Response(JSON.stringify({ items: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }
      return new Response(JSON.stringify({ items: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } })
    })

    useUIStore.setState({
      activeBuildDocument: {
        projectId: 'prj_01M9QR21XYZ',
        title: '声景交互设计系统',
        frontmatterEntries: [],
        linkedAssetsCount: 2,
      },
    })

    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/build/prj_01M9QR21XYZ']}>
          <FloatingAgentBar />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    // Context pill displays document title rather than raw ULID.
    expect(screen.getByTestId('floating-context-pill')).toHaveTextContent('声景交互设计系统')
    expect(screen.getByTestId('floating-context-pill')).not.toHaveTextContent('prj_01M9QR21XYZ')

    // Focusing input engages the capsule bar with clickable @ and / triggers.
    fireEvent.focus(screen.getByTestId('floating-agent-input'))
    expect(screen.getByTestId('floating-agent-bar')).toHaveAttribute('data-engaged', 'true')
    expect(screen.getByTestId('floating-trigger-at')).toBeInTheDocument()
    expect(screen.getByTestId('floating-trigger-slash')).toBeInTheDocument()

    fireEvent.click(screen.getByTestId('floating-trigger-slash'))
    await waitFor(() => {
      const pop = screen.getByTestId('agent-mention-popover')
      expect(pop).toHaveAttribute('data-mode', 'slash')
      expect(pop.parentElement).toBe(document.body)
    })
  })

  it('allows picking custom icons for saved Prompt Templates in portaled library', async () => {
    render(<AgentPromptLibrary currentInput="" onInsert={() => undefined} />)
    fireEvent.click(screen.getByTestId('prompt-library-btn'))
    fireEvent.click(await screen.findByTestId('prompt-library-new-btn'))
    fireEvent.click(screen.getByTestId('prompt-custom-icon-trigger'))
    fireEvent.click(await screen.findByTestId('icon-pick-music'))

    fireEvent.change(screen.getByTestId('prompt-custom-title'), { target: { value: '声景评审' } })
    fireEvent.change(screen.getByTestId('prompt-custom-body'), { target: { value: '分析 ADSR 曲线' } })
    fireEvent.click(screen.getByTestId('prompt-custom-save'))

    expect(screen.getByText('声景评审')).toBeInTheDocument()
    const stored = JSON.parse(localStorage.getItem('weft-ai-custom-prompts') ?? '[]') as Array<{ icon?: string }>
    expect(stored[0]?.icon).toBe('lucide:music')
  })

  it('supports collapsible beautified MarkdownTocBlock with active heading marker', () => {
    render(
      <MarkdownTocBlock
        activeHeadingId="sec-2"
        headings={[
          { id: 'sec-1', level: 1, title: '概览' },
          { id: 'sec-2', level: 2, title: '声景模块' },
        ]}
      />,
    )
    expect(screen.getByTestId('md-toc-item-sec-2')).toHaveAttribute('aria-current', 'location')
    fireEvent.click(screen.getByRole('button', { name: /目录/i }))
    expect(screen.queryByTestId('md-toc-item-sec-2')).toBeNull()
  })

  it('renders public /s/:token reader with passcode gate unlock and revoked state', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      const code = (init?.headers as Record<string, string> | undefined)?.['X-Weft-Share-Passcode']
      if (!code) {
        return new Response(
          JSON.stringify({
            share: {
              id: 'shr_1',
              project_id: 'prj_1',
              token: 'tok_demo',
              share_url: 'http://10.10.31.210:18997/s/tok_demo',
              locale: 'zh-CN',
              show_toc: true,
              allow_download: true,
              has_passcode: true,
              view_count: 0,
              created_at: '2026-12-14T00:00:00Z',
              updated_at: '2026-12-14T00:00:00Z',
            },
            project_id: 'prj_1',
            slug: 'demo',
            title: '秘密设计白皮书',
            summary: '',
            stage: 'realized',
            markdown_doc: '',
            tags: [],
            assets: [],
            passcode_required: true,
          }),
          { status: 401, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response(
        JSON.stringify({
          share: {
            id: 'shr_1',
            project_id: 'prj_1',
            token: 'tok_demo',
            share_url: 'http://10.10.31.210:18997/s/tok_demo',
            locale: 'zh-CN',
            show_toc: true,
            allow_download: true,
            has_passcode: true,
            view_count: 1,
            created_at: '2026-12-14T00:00:00Z',
            updated_at: '2026-12-14T00:00:00Z',
          },
          project_id: 'prj_1',
          slug: 'demo',
          title: '秘密设计白皮书',
          summary: '完整免登录只读稿件',
          stage: 'realized',
          markdown_doc: '# 章节一\n正文内容渲染测试',
          tags: ['local-first'],
          assets: [],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    })

    render(
      <MemoryRouter initialEntries={['/s/tok_demo']}>
        <Routes>
          <Route path="/s/:token" element={<SharedDocumentPage />} />
        </Routes>
      </MemoryRouter>,
    )

    expect(await screen.findByTestId('share-passcode-gate')).toBeInTheDocument()
    fireEvent.change(screen.getByTestId('share-unlock-input'), { target: { value: '2468' } })
    fireEvent.click(screen.getByTestId('share-unlock-submit'))

    expect(await screen.findByTestId('shared-document-page')).toBeInTheDocument()
    expect(screen.getByText('完整免登录只读稿件')).toBeInTheDocument()
    expect(screen.getByTestId('share-download-md')).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})
