import { readFileSync } from 'node:fs'
import { useState } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, createEvent, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { host } from '../../host'
import { PREVIEW_VERSION } from '../../formats/registry'
import { formatTranslation, setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { useAudioPlayerStore } from '../../state/audioPlayerStore'
import { useUIStore } from '../../state/ui'
import { useUndoStore } from '../../state/undoStore'
import { DocumentPropertiesPanel, type PropertiesCommit } from './DocumentPropertiesPanel'
import { LiveMarkdownEditor } from './LiveMarkdownEditor'
import {
  convertSourceBlock,
  deleteSourceBlock,
  duplicateSourceBlock,
  insertSourceBlockAfter,
  moveSourceBlock,
  replaceSourceBlock,
  splitMarkdownIntoSourceBlocks,
} from './liveMarkdownBlocks'
import {
  computeMarkdownStats,
  parseMarkdownBlocks,
  stripMarkdownToPlainText,
  toggleMarkdownTaskAtLine,
} from './markdownBlocks'
import { formatReadableWeftRef, parseAlertMarker, parseInlineWeftTokens } from './markdownTokens'
import { detectMentionTrigger } from './mentionSources'
import { toggleInlineMarker, wrapAsLink } from './MarkdownSelectionBubble'
import { buildSlashItems } from './MarkdownSlashMenu'
import {
  backspaceInModel,
  enterInModel,
  isRichDraft,
  parseRichBlock,
  richSignature,
  serializeRichModel,
  splitInlineAt,
} from './richBlockModel'
import { serializeRich } from './richDom'
import { WeftMarkdown } from './WeftMarkdown'
import {
  addProperty,
  changePropertyType,
  convertValue,
  findFrontmatterEnd,
  listFrontmatterEntries,
  listProperties,
  parseFrontmatter,
  removeProperty,
  renameProperty,
  sanitizePropertyKey,
  setProperty,
} from './yamlFrontmatter'

beforeEach(() => {
  setStudioLocale('zh-CN')
  useUndoStore.getState().clear()
  useAudioPlayerStore.getState().stopAndClear()
})

afterEach(() => {
  cleanup()
  setStudioLocale('zh-CN')
  vi.restoreAllMocks()
})

const SAMPLE_MD = [
  '## 设计规范',
  '核心变量 {{theme_name}} 使用暖白纸感，参考视觉素材 weft://asset/ast_ui_01。',
  '',
  '> [!TIP] 保持 1px 细线分隔与克制的单强调色。',
  '',
  '## 交付清单',
  '| 模块 | 类型 | 状态 |',
  '| --- | --- | --- |',
  '| M01 | 图标集 | ~~草稿~~ 已落地 |',
  '',
  '- [x] 令牌表整理',
  '- [ ] 打包导出',
  '',
  '```json',
  '{"surface": "#FFFFFF", "theme": "{{theme_name}}"}',
  '```',
  '',
  '```mermaid',
  'flowchart LR',
  '  Spark --> Curated',
  '  Curated --> Monetized',
  '```',
].join('\n')

describe('WeftMarkdown creator rendering engine', () => {
  it('renders weft asset image syntax and falls back cleanly on load error', () => {
    render(<WeftMarkdown content="![Swiss Cover](weft://asset/ast_123)" showToolbar={false} showMetaStrip={false} />)
    const image = screen.getByAltText('Swiss Cover')
    expect(image).toHaveAttribute('src', `/api/v1/vault/assets/ast_123/content?variant=preview1024&v=${PREVIEW_VERSION}`)
    fireEvent.error(image)
    expect(screen.getByText('Swiss Cover')).toBeInTheDocument()
  })
  it('renders GFM tables, task lists, callouts, {{var}} pills, weft://asset/ chips, lightweight diagram cards, TOC & 3-mode toggle', async () => {
    const copySpy = vi.spyOn(host, 'copyText').mockResolvedValue(undefined)
    const onVarClick = vi.fn()
    const onAssetClick = vi.fn()

    render(
      <WeftMarkdown
        content={SAMPLE_MD}
        onVariableClick={onVarClick}
        onAssetClick={onAssetClick}
      />,
    )

    const varPill = screen.getByTestId('weft-var-pill-theme_name')
    expect(varPill).toHaveTextContent('{{theme_name}}')
    fireEvent.click(varPill)
    expect(onVarClick).toHaveBeenCalledWith('theme_name')

    const assetChip = screen.getByTestId('weft-asset-chip-ast_ui_01')
    expect(assetChip).toHaveTextContent('ast_ui_01')
    fireEvent.click(assetChip)
    expect(onAssetClick).toHaveBeenCalledWith('ast_ui_01')

    expect(screen.getByTestId('weft-alert-tip')).toHaveTextContent('1px 细线分隔')
    expect(screen.getByText('M01')).toBeInTheDocument()
    expect(screen.getByText('草稿').tagName.toLowerCase()).toBe('del')

    expect(screen.getAllByText('Monetized').length).toBeGreaterThanOrEqual(2)

    fireEvent.click(screen.getAllByTestId('weft-code-copy-btn')[0])
    expect(copySpy).toHaveBeenCalled()

    fireEvent.click(screen.getByTestId('weft-md-toc-toggle'))
    expect(screen.getByTestId('weft-md-toc')).toHaveTextContent('设计规范')
    expect(screen.getByTestId('weft-md-toc')).toHaveTextContent('交付清单')

    fireEvent.click(screen.getByTestId('weft-md-mode-source'))
    expect(screen.getByTestId('weft-md-source')).toBeInTheDocument()
    expect(screen.queryByTestId('weft-md-rendered')).toBeNull()

    fireEvent.click(screen.getByTestId('weft-md-mode-split'))
    expect(screen.getByTestId('weft-md-rendered')).toBeInTheDocument()
    expect(screen.getByTestId('weft-md-source')).toBeInTheDocument()
  })

  it('renders human-readable titles for weft://asset/ chips when assetTitleMap is provided', () => {
    render(
      <WeftMarkdown
        content="Hero Grid: weft://asset/ast_01M983EXAMPLE123456"
        showToolbar={false}
        assetTitleMap={{ ast_01M983EXAMPLE123456: 'Swiss Editorial Paper Grid' }}
      />,
    )
    expect(screen.getByTestId('weft-asset-chip-ast_01M983EXAMPLE123456')).toHaveTextContent(
      'Swiss Editorial Paper Grid',
    )
  })

  it('renders YAML frontmatter badges, semantic callouts, collapsible details, standalone asset cards, and interactive checklists', () => {
    const onToggleTask = vi.fn()
    const onAssetClick = vi.fn()
    const richDoc = [
      '---',
      'version: 1.1.0',
      'locale: zh-CN',
      'status: ready',
      '---',
      '',
      '# 发布说明',
      '',
      ':::tip 排版建议',
      '保持统一 1px 细线分隔。',
      ':::',
      '',
      ':::warn',
      '导出前请核对私密素材。',
      ':::',
      '',
      '<details>',
      '<summary>查看部署步骤</summary>',
      '运行 `weft up` 启动本地工作台。',
      '</details>',
      '',
      'weft://asset/ast_hero_card',
      '',
      '- [ ] 审核双语译文',
      '- [x] 校验压缩包',
    ].join('\n')

    render(
      <WeftMarkdown
        content={richDoc}
        assetMetaMap={{
          ast_hero_card: {
            title: 'Warm Paper Cover',
            media_kind: 'image',
            tags: ['ui', 'cover'],
          },
        }}
        onAssetClick={onAssetClick}
        onToggleTask={onToggleTask}
      />,
    )

    // Frontmatter metadata bar
    const fm = screen.getByTestId('weft-md-frontmatter')
    expect(fm).toHaveTextContent('version')
    expect(fm).toHaveTextContent('1.1.0')
    expect(fm).toHaveTextContent('zh-CN')

    // Callout blocks
    expect(screen.getByTestId('weft-callout-tip')).toHaveTextContent('排版建议')
    expect(screen.getByTestId('weft-callout-tip')).toHaveTextContent('保持统一 1px 细线分隔')
    expect(screen.getByTestId('weft-callout-warn')).toHaveTextContent('导出前请核对私密素材')

    // Collapsible <details>
    const details = screen.getByTestId('weft-md-details')
    expect(details).toHaveTextContent('查看部署步骤')
    expect(details).toHaveTextContent('weft up')

    // Standalone asset card
    const card = screen.getByTestId('weft-asset-card-ast_hero_card')
    expect(card).toHaveTextContent('Warm Paper Cover')
    expect(card).toHaveTextContent('#ui')
    fireEvent.click(card)
    expect(onAssetClick).toHaveBeenCalledWith('ast_hero_card')

    // Interactive checklist toggle passes exact 0-based lineIndex
    const uncheckedBox = screen.getByTestId('weft-task-checkbox-23') as HTMLInputElement
    expect(uncheckedBox.checked).toBe(false)
    fireEvent.click(uncheckedBox)
    expect(onToggleTask).toHaveBeenCalledWith(23, true)

    // Helper mutates exact line cleanly
    const toggled = toggleMarkdownTaskAtLine(richDoc, 23, true)
    expect(toggled.split('\n')[23]).toBe('- [x] 审核双语译文')
    expect(toggled.split('\n')[24]).toBe('- [x] 校验压缩包')
  })

  it('collapses long code blocks by default and expands on click', () => {
    const longCode = Array.from({ length: 22 }, (_, i) => `const line${i + 1} = ${i + 1}`).join('\n')
    render(<WeftMarkdown content={`\`\`\`ts\n${longCode}\n\`\`\``} showToolbar={false} />)

    expect(screen.queryByText('line22')).toBeNull()
    fireEvent.click(screen.getByTestId('weft-code-collapse-btn'))
    expect(screen.getByText('line22')).toBeInTheDocument()
  })

  it('parses readable @[Label](weft://asset|task|topic|module/...) refs, legacy bare refs, and #tag chips without breaking headings or hex colors', () => {
    const tokens = parseInlineWeftTokens(
      '参考 @[暖纸主视觉](weft://asset/ast_01) 与 @[双语审核](weft://task/tsk_02)、@[瑞士排版](weft://topic/top_03)、@[设计规范](weft://module/mod_04) 及旧引用 weft://asset/ast_old，配色 #141413 和 #fff 不拆，标签 #设计系统 #m12-live 生效，网址 https://weft.dev#sec 不拆。',
    )

    expect(tokens).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: 'asset', assetId: 'ast_01', label: '暖纸主视觉' }),
        expect.objectContaining({ kind: 'entity', entityKind: 'task', entityId: 'tsk_02', label: '双语审核' }),
        expect.objectContaining({ kind: 'entity', entityKind: 'topic', entityId: 'top_03', label: '瑞士排版' }),
        expect.objectContaining({ kind: 'entity', entityKind: 'module', entityId: 'mod_04', label: '设计规范' }),
        expect.objectContaining({ kind: 'asset', assetId: 'ast_old' }),
        expect.objectContaining({ kind: 'tag', tag: '设计系统' }),
        expect.objectContaining({ kind: 'tag', tag: 'm12-live' }),
      ]),
    )

    const tagNames = tokens.filter((tk) => tk.kind === 'tag').map((tk) => tk.tag)
    expect(tagNames).toEqual(['设计系统', 'm12-live'])
    expect(formatReadableWeftRef('asset', 'ast_01', '暖纸 [封面]')).toBe(
      '@[暖纸 封面](weft://asset/ast_01)',
    )
  })

  it('renders readable multi-entity chips and #tag chips with live router navigation and standalone readable asset cards', () => {
    function LocationProbe() {
      const loc = useLocation()
      return <div data-testid="location-probe">{`${loc.pathname}${loc.search}`}</div>
    }

    const doc = [
      '# 瑞士暖纸指南',
      '',
      '关联 @[审核译文](weft://task/tsk_9) · @[视觉主题](weft://topic/top_7) · @[排版模块](weft://module/mod_3) · #暖纸排版 与 #141413。',
      '',
      '@[封面大图](weft://asset/ast_cover_01)',
    ].join('\n')

    const onAssetClick = vi.fn()
    render(
      <MemoryRouter initialEntries={['/build/prj_01']}>
        <Routes>
          <Route
            path="*"
            element={
              <>
                <WeftMarkdown content={doc} showToolbar={false} onAssetClick={onAssetClick} />
                <LocationProbe />
              </>
            }
          />
        </Routes>
      </MemoryRouter>,
    )

    // Heading preserved and hex color not rendered as tag chip
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('瑞士暖纸指南')
    expect(screen.queryByTestId('weft-tag-chip-141413')).toBeNull()

    // Standalone readable asset card renders readable label without raw ULID
    const card = screen.getByTestId('weft-asset-card-ast_cover_01')
    expect(card).toHaveTextContent('封面大图')
    fireEvent.click(card)
    expect(onAssetClick).toHaveBeenCalledWith('ast_cover_01')

    // Task -> /tasks?task=<id>
    fireEvent.click(screen.getByTestId('weft-task-chip-tsk_9'))
    expect(screen.getByTestId('location-probe')).toHaveTextContent('/tasks?task=tsk_9')

    // Topic -> /topics?topic=<id>
    fireEvent.click(screen.getByTestId('weft-topic-chip-top_7'))
    expect(screen.getByTestId('location-probe')).toHaveTextContent('/topics?topic=top_7')

    // Module -> /topics?module=<id>
    fireEvent.click(screen.getByTestId('weft-module-chip-mod_3'))
    expect(screen.getByTestId('location-probe')).toHaveTextContent('/topics?module=mod_3')

    // #tag -> /library?q=tag:<tag>
    fireEvent.click(screen.getByTestId('weft-tag-chip-暖纸排版'))
    expect(screen.getByTestId('location-probe')).toHaveTextContent(
      `/library?q=${encodeURIComponent('tag:暖纸排版')}`,
    )
  })

  it('splits and replaces markdown source blocks losslessly and detects @ and / triggers accurately', () => {
    const md = ['# 标题', '', '第一段说明', '', '```ts\nconst a = 1\n\nconst b = 2\n```', '', '- [ ] 任务'].join('\n')
    const blocks = splitMarkdownIntoSourceBlocks(md)
    expect(blocks.length).toBe(4)
    expect(blocks[0].raw).toBe('# 标题')
    expect(blocks[2].raw).toContain('const b = 2')

    const updated = replaceSourceBlock(md, blocks[1], '更新后的段落')
    expect(updated).toContain('# 标题')
    expect(updated).toContain('更新后的段落')
    expect(updated).toContain('const b = 2')

    expect(detectMentionTrigger('参考 @暖纸', 6)).toEqual({
      mode: 'mention',
      start: 3,
      end: 6,
      query: '暖纸',
    })
    expect(detectMentionTrigger('user@example.com', 10)).toBeNull()
    expect(detectMentionTrigger('/check', 6, true)).toEqual({
      mode: 'slash',
      start: 0,
      end: 6,
      query: 'check',
    })
    expect(detectMentionTrigger('/check', 6, false)).toBeNull()
  })

  it('does not prematurely parse incomplete streaming weft://asset/ast_ prefixes or unclosed readable refs', () => {
    const partialBare = parseInlineWeftTokens('参考 weft://asset/ast_')
    expect(partialBare.some((t) => t.kind === 'asset')).toBe(false)
    const unclosedReadable = parseInlineWeftTokens('参考 @[色板](weft://asset/ast_01M9ABC')
    expect(unclosedReadable.some((t) => t.kind === 'asset')).toBe(false)
  })
})

// ---------------------------------------------------------------------------
// M17 — Notion × Obsidian Markdown
// ---------------------------------------------------------------------------

const JSON_HEADERS = { 'Content-Type': 'application/json' }

function ProbeLocation() {
  const loc = useLocation()
  return <div data-testid="probe-location">{`${loc.pathname}${loc.search}`}</div>
}

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: JSON_HEADERS })
}

describe('Obsidian syntax: ==highlight==, [[wikilink]] and collapsible callouts', () => {
  it('tokenizes ==highlight== and [[target|alias]] but never prose comparisons like a == b == c', () => {
    const tokens = parseInlineWeftTokens(
      '先看 ==重点== 再读 [[设计规范]] 与 [[目标页|别名]]；条件 a == b == c 不高亮，[[ ]] 为空不成链接',
    )
    expect(tokens.filter((tk) => tk.kind === 'highlight')).toEqual([
      expect.objectContaining({ value: '重点', raw: '==重点==' }),
    ])
    expect(tokens.filter((tk) => tk.kind === 'wikilink')).toEqual([
      expect.objectContaining({ target: '设计规范', label: '设计规范' }),
      expect.objectContaining({ target: '目标页', label: '别名' }),
    ])
    const plain = tokens
      .filter((tk) => tk.kind === 'text')
      .map((tk) => tk.value)
      .join('')
    expect(plain).toContain('a == b == c')
    expect(plain).toContain('[[ ]]')
  })

  it('renders highlight as a warm <mark> (also around and inside bold) and wikilinks as pills', () => {
    render(
      <WeftMarkdown
        content={'这是 ==重点== 与 ==**加粗** 高亮== 以及 **粗体里的 ==高亮==**。参见 [[设计规范]] 与 [[目标页|别名]]'}
        showToolbar={false}
      />,
    )
    const marks = screen.getAllByTestId('weft-highlight')
    expect(marks).toHaveLength(3)
    expect(marks[0].tagName.toLowerCase()).toBe('mark')
    expect(marks[0]).toHaveTextContent('重点')
    expect(marks[1].querySelector('strong')).toHaveTextContent('加粗')
    expect(marks[2].closest('strong')).not.toBeNull()

    expect(screen.getByTestId('weft-wikilink-设计规范')).toHaveTextContent('设计规范')
    expect(screen.getByTestId('weft-wikilink-目标页')).toHaveTextContent('别名')
  })

  it('opens a wikilink as a search when no router data is available', () => {
    render(
      <MemoryRouter initialEntries={['/build/prj_01']}>
        <Routes>
          <Route
            path="*"
            element={
              <>
                <WeftMarkdown content="[[待办 清单#章节|别名]]" showToolbar={false} />
                <ProbeLocation />
              </>
            }
          />
        </Routes>
      </MemoryRouter>,
    )
    fireEvent.click(screen.getByTestId('weft-wikilink-待办 清单#章节'))
    expect(screen.getByTestId('probe-location')).toHaveTextContent(
      `/search?q=${encodeURIComponent('待办 清单')}`,
    )
  })

  it('previews a wikilink on hover and opens the matching project, falling back to search', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      if (String(input).startsWith('/api/v1/projects')) {
        return jsonResponse({
          items: [
            { id: 'prj_spec', slug: 'design-spec', title: '设计规范', summary: '暖纸排版与网格系统', stage: 'building' },
          ],
        })
      }
      return jsonResponse({ items: [] })
    })
    render(
      <QueryClientProvider client={createStudioQueryClient()}>
        <MemoryRouter initialEntries={['/build/x']}>
          <Routes>
            <Route
              path="*"
              element={
                <>
                  <WeftMarkdown content="[[设计规范]] 与 [[不存在的页面]]" showToolbar={false} />
                  <ProbeLocation />
                </>
              }
            />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )

    fireEvent.mouseEnter(screen.getByTestId('weft-wikilink-设计规范'))
    await waitFor(() => {
      const preview = screen.getByTestId('weft-wikilink-preview')
      expect(preview).toHaveTextContent('暖纸排版与网格系统')
      expect(preview).toHaveTextContent('文档')
    })
    fireEvent.mouseLeave(screen.getByTestId('weft-wikilink-设计规范'))
    expect(screen.queryByTestId('weft-wikilink-preview')).toBeNull()

    fireEvent.click(screen.getByTestId('weft-wikilink-设计规范'))
    await waitFor(() => expect(screen.getByTestId('probe-location')).toHaveTextContent('/build/prj_spec'))

    fireEvent.click(screen.getByTestId('weft-wikilink-不存在的页面'))
    await waitFor(() =>
      expect(screen.getByTestId('probe-location')).toHaveTextContent(
        `/search?q=${encodeURIComponent('不存在的页面')}`,
      ),
    )
  })

  it('parses fold markers and titles, keeping the legacy one-line alert meaning', () => {
    expect(parseAlertMarker('[!tip]- Title\nbody')).toEqual({
      kind: 'TIP',
      fold: 'closed',
      title: 'Title',
      remainder: 'body',
    })
    expect(parseAlertMarker('[!NOTE]+')).toEqual({ kind: 'NOTE', fold: 'open', title: '', remainder: '' })
    expect(parseAlertMarker('[!TIP] 单行正文')).toEqual({
      kind: 'TIP',
      fold: null,
      title: '',
      remainder: '单行正文',
    })
    expect(parseAlertMarker('[!WARNING]\n正文')).toEqual({
      kind: 'WARNING',
      fold: null,
      title: '',
      remainder: '正文',
    })
    expect(parseAlertMarker('[!info] 标题\n正文')).toEqual(
      expect.objectContaining({ kind: 'NOTE', title: '标题', remainder: '正文' }),
    )
    expect(parseAlertMarker('[!bogus] x')).toBeNull()

    expect(parseMarkdownBlocks('> [!tip]- 折叠\n> 正文')).toEqual([
      { type: 'alert', kind: 'TIP', fold: 'closed', title: '折叠', body: '正文' },
    ])
    expect(parseMarkdownBlocks('> 普通引用')[0].type).toBe('blockquote')
    expect(stripMarkdownToPlainText('> [!tip]- 标题\n> ==高亮== 与 [[页|别名]]')).toBe('标题\n高亮 与 别名')
    expect(computeMarkdownStats('==高亮== [[页]]').cjkChars).toBe(3)
    expect(computeMarkdownStats('1. A word\n2. Two café-goers\n\n___\n\nweft://asset/ast_demo').words).toBe(4)
    expect(computeMarkdownStats('---\ntags:\n- [x] hidden\n---\n~~~txt\n- [ ] code\n~~~\n- [X] task')).toMatchObject({ tasksDone: 1, tasksTotal: 1 })
    expect(computeMarkdownStats('- [x] Don’t rush\n- [ ] **two** words\n\n| a | b |\n| --- | --- |\n\n---').words).toBe(6)
  })

  it('renders collapsible Obsidian callouts as <details> (open for +, closed for -) and keeps plain alerts', () => {
    const doc = [
      '> [!note]+ 默认展开',
      '> 展开的正文',
      '',
      '> [!tip]- 默认折叠',
      '> 折叠的正文 与 ==高亮==',
      '',
      '> [!warning] 旧语法单行正文',
      '',
      '> [!IMPORTANT]',
      '> GitHub 风格正文',
    ].join('\n')
    render(<WeftMarkdown content={doc} showToolbar={false} />)

    const open = screen.getByTestId('weft-alert-note')
    expect(open.tagName.toLowerCase()).toBe('details')
    expect(open).toHaveAttribute('data-collapsible', 'true')
    expect(open).toHaveAttribute('open')
    expect(open.querySelector('summary')).toHaveTextContent('默认展开')
    expect(open).toHaveTextContent('展开的正文')

    const closed = screen.getByTestId('weft-alert-tip')
    expect(closed.tagName.toLowerCase()).toBe('details')
    expect(closed).not.toHaveAttribute('open')
    expect(closed.querySelector('summary')).toHaveTextContent('默认折叠')
    expect(closed.querySelector('[data-testid="weft-highlight"]')).toHaveTextContent('高亮')
    fireEvent.click(closed.querySelector('summary') as HTMLElement)
    expect(closed).toHaveAttribute('open')

    const legacy = screen.getByTestId('weft-alert-warning')
    expect(legacy.tagName.toLowerCase()).toBe('div')
    expect(legacy).not.toHaveAttribute('data-collapsible')
    expect(legacy).toHaveTextContent('注意')
    expect(legacy).toHaveTextContent('旧语法单行正文')

    const important = screen.getByTestId('weft-alert-important')
    expect(important).toHaveTextContent('重要')
    expect(important).toHaveTextContent('GitHub 风格正文')
  })
})

describe('Notion-style pure block transforms', () => {
  const DOC = ['# 标题', '', '第一段', '', '- [ ] 任务甲', '- [x] 任务乙', '', '```ts', 'const a = 1', '```'].join('\n')
  const heads = (md: string) => splitMarkdownIntoSourceBlocks(md).map((b) => b.raw.split('\n')[0])

  it('moves blocks while preserving untouched spacing, clamping, CRLF and pinned frontmatter', () => {
    expect(heads(moveSourceBlock(DOC, 3, 1))).toEqual(['# 标题', '```ts', '第一段', '- [ ] 任务甲'])
    expect(heads(moveSourceBlock(DOC, 0, 1))).toEqual(['第一段', '# 标题', '- [ ] 任务甲', '```ts'])
    expect(moveSourceBlock(DOC, 3, 1)).toBe(
      ['# 标题', '', '```ts', 'const a = 1', '```', '', '第一段', '', '- [ ] 任务甲', '- [x] 任务乙'].join('\n'),
    )
    expect(moveSourceBlock(DOC, 1, 1)).toBe(DOC)
    expect(moveSourceBlock(DOC, 9, 0)).toBe(DOC)
    expect(heads(moveSourceBlock(DOC, 1, 99))).toEqual(['# 标题', '- [ ] 任务甲', '```ts', '第一段'])

    const crlf = moveSourceBlock(DOC.replace(/\n/g, '\r\n'), 0, 1)
    expect(crlf).toContain('\r\n')
    expect(crlf.split('\r\n').join('')).not.toContain('\n')

    const fm = ['---', 'title: 示例', '---', '', '正文一', '', '正文二'].join('\n')
    expect(moveSourceBlock(fm, 0, 2)).toBe(fm)
    expect(moveSourceBlock(fm, 2, 0)).toBe(['---', 'title: 示例', '---', '', '正文二', '', '正文一'].join('\n'))
  })

  it('inserts, duplicates and deletes blocks without merging neighbours', () => {
    expect(insertSourceBlockAfter(DOC, 1, '插入的段落')).toBe(
      ['# 标题', '', '第一段', '', '插入的段落', '', '- [ ] 任务甲', '- [x] 任务乙', '', '```ts', 'const a = 1', '```'].join('\n'),
    )
    // adjacent (blank-less) neighbours get a separating blank line so they never fuse into one paragraph
    expect(insertSourceBlockAfter('# A\n段落', 0, '新块')).toBe('# A\n\n新块\n\n段落')
    expect(insertSourceBlockAfter('', 0, 'abc')).toBe('abc')
    expect(insertSourceBlockAfter(DOC, 1, '   ')).toBe(DOC)
    const fm = ['---', 'title: 示例', '---', '', '正文'].join('\n')
    expect(insertSourceBlockAfter(fm, -1, '顶部')).toBe(['---', 'title: 示例', '---', '', '顶部', '', '正文'].join('\n'))

    const duplicated = duplicateSourceBlock(DOC, 1)
    expect(heads(duplicated)).toEqual(['# 标题', '第一段', '第一段', '- [ ] 任务甲', '```ts'])
    expect(duplicateSourceBlock(fm, 0)).toBe(fm)

    expect(deleteSourceBlock(DOC, 1)).toBe(
      ['# 标题', '', '- [ ] 任务甲', '- [x] 任务乙', '', '```ts', 'const a = 1', '```'].join('\n'),
    )
    expect(deleteSourceBlock(DOC, 0).startsWith('第一段')).toBe(true)
    expect(deleteSourceBlock(DOC, 3).trimEnd()).toBe(['# 标题', '', '第一段', '', '- [ ] 任务甲', '- [x] 任务乙'].join('\n'))
    expect(deleteSourceBlock('唯一', 0)).toBe('')
    expect(deleteSourceBlock(DOC, 42)).toBe(DOC)
  })

  it('converts blocks between heading, text, checklist, quote, callout and code', () => {
    expect(convertSourceBlock(DOC, 1, 'h2').split('\n')[2]).toBe('## 第一段')
    expect(convertSourceBlock(DOC, 2, 'quote')).toContain('> 任务甲\n> 任务乙')
    expect(convertSourceBlock(DOC, 1, 'callout')).toContain('> [!note]\n> 第一段')
    expect(convertSourceBlock(DOC, 0, 'checklist').startsWith('- [ ] 标题')).toBe(true)
    expect(convertSourceBlock(DOC, 3, 'paragraph')).toContain('\n\nconst a = 1')
    expect(convertSourceBlock(DOC, 1, 'code')).toContain('```\n第一段\n```')
    expect(convertSourceBlock('> [!tip]- 标题\n> 正文', 0, 'h3')).toBe('### 标题 正文')
    expect(convertSourceBlock(':::tip 提示\n正文\n:::', 0, 'quote')).toBe('> 提示\n> 正文')
    expect(convertSourceBlock('第一段', 0, 'paragraph')).toBe('第一段')
    expect(convertSourceBlock('---\n\n正文', 0, 'h1')).toBe('---\n\n正文')

    const fm = ['---', 'title: 示例', '---', '', '正文'].join('\n')
    expect(convertSourceBlock(fm, 0, 'h1')).toBe(fm)
  })
})

describe('Selection bubble helpers', () => {
  it('toggles inline markers, composes italic with bold, and builds links', () => {
    expect(toggleInlineMarker('hello world', 0, 5, '**')).toEqual({ value: '**hello** world', start: 2, end: 7 })
    expect(toggleInlineMarker('**hello** world', 2, 7, '**')).toEqual({ value: 'hello world', start: 0, end: 5 })
    expect(toggleInlineMarker('**hello** world', 0, 9, '**')).toEqual({ value: 'hello world', start: 0, end: 5 })
    expect(toggleInlineMarker('**hello** world', 2, 7, '*').value).toBe('***hello*** world')
    expect(toggleInlineMarker('say hi', 4, 6, '==').value).toBe('say ==hi==')

    expect(wrapAsLink('see docs here', 4, 8)).toEqual({ value: 'see [docs](https://) here', start: 11, end: 19 })
    expect(wrapAsLink('go https://weft.dev now', 3, 19)).toEqual({
      value: 'go [](https://weft.dev) now',
      start: 4,
      end: 4,
    })
  })

  it('filters the / catalogue by id, label and zh/en keywords', () => {
    const tZh = (key: Parameters<typeof formatTranslation>[1], params?: Record<string, string | number>) =>
      formatTranslation('zh-CN', key, params)
    const ids = (query: string) => buildSlashItems(tZh, query).map((item) => item.id)
    expect(buildSlashItems(tZh)).toHaveLength(21)
    expect(ids('heading')).toEqual(['h1', 'h2', 'h3'])
    expect(ids('标题')).toEqual(['h1', 'h2', 'h3'])
    expect(ids('表格')).toEqual(['table', 'table-3x3'])
    expect(ids('callout')).toEqual(['callout-note', 'callout-tip', 'callout-warn'])
    expect(ids('音频')).toEqual(['asset'])
    expect(ids('折叠')).toEqual(['toggle'])
    expect(ids('书签')).toEqual(['bookmark']) // #30 /bookmark joins the shared catalogue
    expect(ids('zzzz')).toEqual([])
  })
})

function LiveHarness({
  initial,
  ...rest
}: { initial: string } & Partial<React.ComponentProps<typeof LiveMarkdownEditor>>) {
  const [doc, setDoc] = useState(initial)
  return (
    <>
      <LiveMarkdownEditor value={doc} onChange={setDoc} {...rest} />
      <pre data-testid="harness-doc">{doc}</pre>
    </>
  )
}

function renderLive(initial: string, props: Partial<React.ComponentProps<typeof LiveMarkdownEditor>> = {}) {
  return render(
    <QueryClientProvider client={createStudioQueryClient()}>
      <MemoryRouter>
        <LiveHarness initial={initial} {...props} />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

const docOf = () => screen.getByTestId('harness-doc').textContent

/** Lets every queued `requestAnimationFrame` (selection restores scheduled by the overlays) run. */
const flushFrames = () =>
  act(async () => {
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
  })

/** Opens block `index` on the Markdown SOURCE surface the way a user does: click it, then ⌘E. */
function openSource(index: number) {
  fireEvent.click(screen.getByTestId(`live-md-block-${index}`))
  fireEvent.keyDown(screen.getByTestId('live-md-rich-editor'), { key: 'e', metaKey: true })
  return screen.getByTestId('live-md-block-textarea') as HTMLTextAreaElement
}

/** "Add paragraph" → ⌘E: an empty block on the Markdown source surface. */
function openNewSource() {
  fireEvent.click(screen.getByTestId('live-md-add-block'))
  fireEvent.keyDown(screen.getByTestId('live-md-rich-editor'), { key: 'e', metaKey: true })
  return screen.getByTestId('live-md-block-textarea') as HTMLTextAreaElement
}

describe('LiveMarkdownEditor: / slash menu, selection bubble, block gutter and unified undo', () => {
  beforeEach(() => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => jsonResponse({ items: [] }))
    useUIStore.setState({ floatingComposerOpen: false, agentContextPrompt: null, toasts: [] })
  })

  it('opens the / menu at line start, navigates by keyboard, filters, closes on Esc and inserts blocks', async () => {
    renderLive('# 标题\n\n正文')
    const ta = openNewSource()

    fireEvent.change(ta, { target: { value: '/' } })
    const menu = await screen.findByTestId('markdown-slash-menu')
    expect(within(menu).getAllByRole('option')).toHaveLength(21)
    expect(screen.getByTestId('slash-option-h1')).toHaveAttribute('aria-selected', 'true')

    fireEvent.keyDown(ta, { key: 'ArrowDown' })
    expect(screen.getByTestId('slash-option-h2')).toHaveAttribute('aria-selected', 'true')
    fireEvent.keyDown(ta, { key: 'ArrowUp' })
    fireEvent.keyDown(ta, { key: 'ArrowUp' })
    expect(screen.getByTestId('slash-option-video')).toHaveAttribute('aria-selected', 'true')
    fireEvent.keyDown(ta, { key: 'ArrowDown' })
    fireEvent.keyDown(ta, { key: 'ArrowDown' })
    fireEvent.keyDown(ta, { key: 'Enter' })
    expect(ta.value).toBe('## ')
    expect(screen.queryByTestId('markdown-slash-menu')).toBeNull()

    // zh keyword filter, then Esc only closes the menu (the block stays in edit mode)
    fireEvent.change(ta, { target: { value: '/表格' } })
    await waitFor(() => expect(within(screen.getByTestId('markdown-slash-menu')).getAllByRole('option')).toHaveLength(2))
    fireEvent.keyDown(ta, { key: 'Escape' })
    expect(screen.queryByTestId('markdown-slash-menu')).toBeNull()
    expect(screen.getByTestId('live-md-block-textarea')).toBeInTheDocument()

    // no match → friendly empty state, and Enter must not insert (or finish editing)
    fireEvent.change(ta, { target: { value: '/zzzz' } })
    expect(await screen.findByTestId('markdown-slash-empty')).toHaveTextContent('没有这样的块')
    fireEvent.keyDown(ta, { key: 'Enter' })
    expect(ta.value).toBe('/zzzz')
    expect(screen.getByTestId('live-md-block-textarea')).toBeInTheDocument()

    // table + checklist + callouts + toggle + code + divider snippets
    fireEvent.change(ta, { target: { value: '/table' } })
    await screen.findByTestId('markdown-slash-menu')
    fireEvent.click(screen.getByTestId('slash-option-table'))
    expect(ta.value).toBe('| 列 1 | 列 2 |\n| --- | --- |\n|  |  |')

    fireEvent.change(ta, { target: { value: '/toggle' } })
    await screen.findByTestId('markdown-slash-menu')
    fireEvent.keyDown(ta, { key: 'Tab' })
    expect(ta.value).toBe('> [!note]- \n> ')

    fireEvent.change(ta, { target: { value: '/warn' } })
    await screen.findByTestId('markdown-slash-menu')
    fireEvent.keyDown(ta, { key: 'Enter' })
    expect(ta.value).toBe('> [!warning]\n> ')

    // not at the start of a line → no menu
    fireEvent.change(ta, { target: { value: '路径 a/b' } })
    expect(screen.queryByTestId('markdown-slash-menu')).toBeNull()
  })

  it('hands the audio / asset item over to the @ mention picker', async () => {
    renderLive('正文')
    const ta = openNewSource()
    fireEvent.change(ta, { target: { value: '/音频' } })
    await screen.findByTestId('markdown-slash-menu')
    fireEvent.keyDown(ta, { key: 'Enter' })
    expect(ta.value).toBe('@')
    await waitFor(() =>
      expect(screen.getByTestId('markdown-mention-popover')).toHaveAttribute('data-mode', 'mention'),
    )
  })

  it('shows the selection bubble, toggles marks, links and sends the selection to the Agent', async () => {
    renderLive('hello world')
    const ta = openSource(0)
    expect(screen.queryByTestId('md-bubble')).toBeNull()

    act(() => ta.setSelectionRange(0, 5))
    fireEvent.select(ta)
    expect(await screen.findByTestId('md-bubble')).toBeInTheDocument()

    fireEvent.click(screen.getByTestId('md-bubble-bold'))
    expect(ta.value).toBe('**hello** world')
    fireEvent.click(screen.getByTestId('md-bubble-bold'))
    expect(ta.value).toBe('hello world')
    fireEvent.click(screen.getByTestId('md-bubble-highlight'))
    expect(ta.value).toBe('==hello== world')
    fireEvent.click(screen.getByTestId('md-bubble-highlight'))
    fireEvent.click(screen.getByTestId('md-bubble-italic'))
    expect(ta.value).toBe('*hello* world')
    fireEvent.click(screen.getByTestId('md-bubble-italic'))
    fireEvent.click(screen.getByTestId('md-bubble-strike'))
    expect(ta.value).toBe('~~hello~~ world')
    fireEvent.click(screen.getByTestId('md-bubble-strike'))
    fireEvent.click(screen.getByTestId('md-bubble-code'))
    expect(ta.value).toBe('`hello` world')
    fireEvent.click(screen.getByTestId('md-bubble-code'))
    fireEvent.click(screen.getByTestId('md-bubble-link'))
    expect(ta.value).toBe('[hello](https://) world')
    // Each action queued a rAF that restores ITS selection; let them all land before reselecting.
    await flushFrames()

    // collapsing the selection hides the bubble
    act(() => ta.setSelectionRange(3, 3))
    fireEvent.keyUp(ta, { key: 'ArrowLeft' })
    expect(screen.queryByTestId('md-bubble')).toBeNull()

    // reselect and ask the Agent to polish
    act(() => ta.setSelectionRange(1, 6))
    fireEvent.select(ta)
    fireEvent.click(await screen.findByTestId('md-bubble-polish'))
    const ui = useUIStore.getState()
    expect(ui.floatingComposerOpen).toBe(true)
    expect(ui.agentContextPrompt).toContain('hello')
    expect(ui.agentContextPrompt).toContain('润色')
    expect(screen.queryByTestId('md-bubble')).toBeNull()
  })

  it('keeps the edited block menu open, returns focus on Escape, and changes its heading type', () => {
    renderLive('paragraph')
    fireEvent.click(screen.getByTestId('live-md-block-0'))
    fireEvent.click(screen.getByTestId('md-block-handle-0'))
    expect(screen.getByTestId('md-block-menu')).toBeInTheDocument()

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByTestId('md-block-menu')).toBeNull()
    expect(screen.getByTestId('live-md-active-0')).toBeInTheDocument()

    fireEvent.click(screen.getByTestId('md-block-handle-0'))
    fireEvent.click(screen.getByTestId('md-block-turn-h2'))
    expect(docOf()).toBe('## paragraph')
  })

  it('runs gutter actions (turn into / move / duplicate / delete / add below) as separate markdown undo steps', async () => {
    renderLive(['# 标题', '', '第一段', '', '- [ ] 任务'].join('\n'))
    const openMenu = (index: number) => fireEvent.click(screen.getByTestId(`md-block-handle-${index}`))

    openMenu(1)
    expect(screen.getByTestId('md-block-menu')).toBeInTheDocument()
    expect(screen.getByTestId('md-block-move-up')).not.toBeDisabled()
    fireEvent.click(screen.getByTestId('md-block-turn-h2'))
    expect(screen.queryByTestId('md-block-menu')).toBeNull()
    expect(docOf()).toBe(['# 标题', '', '## 第一段', '', '- [ ] 任务'].join('\n'))

    openMenu(1)
    fireEvent.click(screen.getByTestId('md-block-move-down'))
    expect(docOf()).toBe(['# 标题', '', '- [ ] 任务', '', '## 第一段'].join('\n'))

    openMenu(0)
    expect(screen.getByTestId('md-block-move-up')).toBeDisabled()
    fireEvent.click(screen.getByTestId('md-block-duplicate'))
    expect(docOf()).toBe(['# 标题', '', '# 标题', '', '- [ ] 任务', '', '## 第一段'].join('\n'))

    openMenu(1)
    fireEvent.click(screen.getByTestId('md-block-delete'))
    expect(docOf()).toBe(['# 标题', '', '- [ ] 任务', '', '## 第一段'].join('\n'))

    fireEvent.click(screen.getByTestId('md-block-insert-0'))
    expect(screen.getByTestId('live-md-active-new')).toHaveAttribute('data-surface', 'rich')
    fireEvent.keyDown(screen.getByTestId('live-md-rich-editor'), { key: 'e', metaKey: true })
    const ta = screen.getByTestId('live-md-block-textarea') as HTMLTextAreaElement
    fireEvent.change(ta, { target: { value: '新插入的段落' } })
    expect(docOf()).toBe(['# 标题', '', '新插入的段落', '', '- [ ] 任务', '', '## 第一段'].join('\n'))

    const { past } = useUndoStore.getState()
    expect(past.map((entry) => entry.scope)).toEqual(['markdown', 'markdown', 'markdown', 'markdown', 'markdown'])
    expect(past.map((entry) => entry.label)).toEqual([
      '转换块类型',
      '移动块',
      '复制块',
      '删除块',
      '添加块',
    ])

    // unwind: every step undoes cleanly and redo replays it
    const unwound: string[] = []
    for (let i = 0; i < 5; i += 1) {
      await act(async () => {
        await useUndoStore.getState().undo()
      })
      unwound.push(docOf() ?? '')
    }
    expect(unwound[0]).toBe(['# 标题', '', '- [ ] 任务', '', '## 第一段'].join('\n'))
    expect(unwound[4]).toBe(['# 标题', '', '第一段', '', '- [ ] 任务'].join('\n'))
    await act(async () => {
      await useUndoStore.getState().redo()
    })
    expect(docOf()).toBe(['# 标题', '', '## 第一段', '', '- [ ] 任务'].join('\n'))
  })

  it('reorders blocks with HTML5 drag & drop and shows a drop indicator', () => {
    renderLive(['# 标题', '', '第一段', '', '最后一段'].join('\n'))
    const target = screen.getByTestId('live-md-block-2')
    target.getBoundingClientRect = () => ({ top: 0, height: 20, bottom: 20, left: 0, right: 100, width: 100, x: 0, y: 0, toJSON: () => ({}) })
    const dataTransfer = { setData: vi.fn(), effectAllowed: '', dropEffect: '' }

    fireEvent.dragStart(screen.getByTestId('md-block-handle-0'), { dataTransfer })
    expect(screen.getByTestId('live-md-block-0')).toHaveAttribute('data-dragging', 'true')
    const over = createEvent.dragOver(target, { dataTransfer })
    Object.defineProperty(over, 'clientY', { value: 18 })
    fireEvent(target, over)
    expect(screen.getByTestId('md-drop-indicator')).toBeInTheDocument()

    const drop = createEvent.drop(target, { dataTransfer })
    Object.defineProperty(drop, 'clientY', { value: 18 })
    fireEvent(target, drop)
    expect(docOf()).toBe(['第一段', '', '最后一段', '', '# 标题'].join('\n'))
    expect(screen.queryByTestId('md-drop-indicator')).toBeNull()
    expect(useUndoStore.getState().past).toHaveLength(1)
    expect(useUndoStore.getState().past[0]).toMatchObject({ scope: 'markdown', label: '移动块' })

    // dropping above a block (upper half) moves it before that block
    const first = screen.getByTestId('live-md-block-0')
    first.getBoundingClientRect = () => ({ top: 0, height: 20, bottom: 20, left: 0, right: 100, width: 100, x: 0, y: 0, toJSON: () => ({}) })
    fireEvent.dragStart(screen.getByTestId('md-block-handle-2'), { dataTransfer })
    const upper = createEvent.drop(first, { dataTransfer })
    Object.defineProperty(upper, 'clientY', { value: 2 })
    fireEvent(first, upper)
    expect(docOf()).toBe(['# 标题', '', '第一段', '', '最后一段'].join('\n'))
  })

  it('coalesces typing bursts, records checkbox toggles, and purges its own steps on unmount', async () => {
    const { unmount } = renderLive(['# 标题', '', '- [ ] 任务'].join('\n'))
    const ta = openSource(0)
    fireEvent.change(ta, { target: { value: '# 标题A' } })
    fireEvent.change(ta, { target: { value: '# 标题AB' } })
    expect(useUndoStore.getState().past).toHaveLength(1)
    expect(useUndoStore.getState().past[0].label).toBe('编辑文本 · 第 1 块')
    await act(async () => {
      await useUndoStore.getState().undo()
    })
    expect(docOf()).toBe(['# 标题', '', '- [ ] 任务'].join('\n'))
    await act(async () => {
      await useUndoStore.getState().redo()
    })
    expect(docOf()).toBe(['# 标题AB', '', '- [ ] 任务'].join('\n'))

    fireEvent.keyDown(screen.getByTestId('live-md-block-textarea'), { key: 'Escape' })
    fireEvent.click(screen.getByTestId('weft-task-checkbox-2'))
    expect(docOf()).toBe(['# 标题AB', '', '- [x] 任务'].join('\n'))
    expect(useUndoStore.getState().past.at(-1)?.label).toBe('切换待办状态')

    unmount()
    expect(useUndoStore.getState().past).toHaveLength(0)
    expect(useUndoStore.getState().future).toHaveLength(0)
  })

  it('leaves owner-keyed steps to the host and exposes no editing chrome when read-only', () => {
    const owned = renderLive('# 标题', { undoKey: 'md:prj_x' })
    openSource(0)
    fireEvent.change(screen.getByTestId('live-md-block-textarea'), { target: { value: '# 标题2' } })
    expect(useUndoStore.getState().past[0].coalesceKey).toMatch(/^md:prj_x:block-0$/)
    owned.unmount()
    expect(useUndoStore.getState().past).toHaveLength(1)

    renderLive('# 只读', { readOnly: true })
    expect(screen.queryByTestId('md-block-handle-0')).toBeNull()
    expect(screen.queryByTestId('live-md-add-block')).toBeNull()
    fireEvent.click(screen.getByTestId('live-md-block-0'))
    expect(screen.queryByTestId('live-md-block-textarea')).toBeNull()
    expect(screen.queryByTestId('live-md-rich-editor')).toBeNull()
  })

  it('keeps frontmatter pinned: only delete is offered and nothing can move above it', () => {
    renderLive(['---', 'title: 示例', '---', '', '正文'].join('\n'))
    fireEvent.click(screen.getByTestId('md-block-handle-0'))
    expect(screen.getByTestId('md-block-delete')).toBeInTheDocument()
    expect(screen.queryByTestId('md-block-turn-h1')).toBeNull()
    expect(screen.queryByTestId('md-block-move-down')).toBeNull()
    fireEvent.keyDown(screen.getByTestId('md-block-delete'), { key: 'Escape' })
    expect(screen.queryByTestId('md-block-menu')).toBeNull()

    fireEvent.click(screen.getByTestId('md-block-handle-1'))
    expect(screen.getByTestId('md-block-move-up')).toBeDisabled()
  })
})

describe('MarkdownAudioEmbed: inline playable strip for audio assets', () => {
  const track = {
    asset_id: 'ast_audio_1',
    title: '雨声循环',
    artist: 'Weft Foley',
    album: '环境音',
    album_artist: '',
    track_num: 1,
    disc_num: 1,
    genre: 'ambient',
    release_year: 2026,
    codec: 'flac',
    sample_rate: 48000,
    bit_depth: 24,
    bitrate_kbps: 1411,
    channels: 2,
    is_hires: true,
    duration_ms: 90_000,
    audio_url: '/api/v1/vault/assets/ast_audio_1/content',
    accent_color: '#c27803',
    waveform_peaks: [],
    lyrics_lrc: '',
    play_count: 0,
    last_position_ms: 0,
    rating: 0,
    tags: [],
    updated_at: '2026-12-10T00:00:00Z',
  }

  function mockAudioFetch() {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url.startsWith('/api/v1/audio/library')) {
        return jsonResponse({ tracks: [track], albums: [], artists: [], playlists: [], synced_devices: [], hires_count: 1 })
      }
      if (url.startsWith('/api/v1/vault/assets/ast_unknown_audio')) {
        return jsonResponse({
          id: 'ast_unknown_audio',
          title: '未登记音频',
          tags: [],
          blob: { sha256: 'x', size: 1, mime: 'audio/mpeg', media_kind: 'audio', created_at: '' },
        })
      }
      return jsonResponse({ items: [] })
    })
  }

  function renderAudioDoc(content: string, meta: Record<string, { title?: string; media_kind?: string }>) {
    return render(
      <QueryClientProvider client={createStudioQueryClient()}>
        <WeftMarkdown content={content} showToolbar={false} assetMetaMap={meta} />
      </QueryClientProvider>,
    )
  }

  it('renders an audio strip for audio asset cards and keeps the preview card for everything else', async () => {
    mockAudioFetch()
    renderAudioDoc('weft://asset/ast_audio_1\n\nweft://asset/ast_img_1', {
      ast_audio_1: { title: '雨声循环', media_kind: 'audio' },
      ast_img_1: { title: '封面', media_kind: 'image' },
    })
    const strip = screen.getByTestId('weft-audio-embed-ast_audio_1')
    expect(strip).toHaveTextContent('雨声循环')
    expect(screen.queryByTestId('weft-asset-card-ast_audio_1')).toBeNull()
    expect(screen.getByTestId('weft-asset-card-ast_img_1')).toBeInTheDocument()
    await waitFor(() => expect(strip).toHaveTextContent('Weft Foley'))
    expect(strip).toHaveTextContent('1:30')
    expect(screen.getByTestId('weft-audio-seek-ast_audio_1')).toBeDisabled()
  })

  it('plays, pauses and seeks through the shared audio player store', async () => {
    mockAudioFetch()
    renderAudioDoc('weft://asset/ast_audio_1', { ast_audio_1: { media_kind: 'audio' } })
    const strip = screen.getByTestId('weft-audio-embed-ast_audio_1')
    const play = screen.getByTestId('weft-audio-play-ast_audio_1')
    await waitFor(() => expect(strip).toHaveTextContent('雨声循环'))

    fireEvent.click(play)
    expect(useAudioPlayerStore.getState().playing).toBe(true)
    expect(useAudioPlayerStore.getState().currentTrack()?.asset_id).toBe('ast_audio_1')
    expect(strip).toHaveAttribute('data-playing', 'true')
    expect(play).toHaveAttribute('aria-pressed', 'true')

    act(() => useAudioPlayerStore.getState().setTime(30, 120))
    const seek = screen.getByTestId('weft-audio-seek-ast_audio_1')
    expect(seek).not.toBeDisabled()
    expect(strip).toHaveTextContent('0:30 / 2:00')
    fireEvent.change(seek, { target: { value: '60' } })
    expect(useAudioPlayerStore.getState().currentTimeSec).toBe(60)
    expect(strip).toHaveTextContent('1:00 / 2:00')

    fireEvent.click(screen.getByTestId('weft-audio-open-ast_audio_1'))
    expect(useAudioPlayerStore.getState().sheetOpen).toBe(true)

    fireEvent.click(play)
    expect(useAudioPlayerStore.getState().playing).toBe(false)
    expect(strip).toHaveAttribute('data-playing', 'false')
  })

  it('detects audio from the vault when no metadata is known and falls back to a minimal track', async () => {
    mockAudioFetch()
    renderAudioDoc('@[未登记音频](weft://asset/ast_unknown_audio)', {})
    // preview card first, strip once the vault says it is audio
    expect(screen.getByTestId('weft-asset-card-ast_unknown_audio')).toBeInTheDocument()
    const strip = await screen.findByTestId('weft-audio-embed-ast_unknown_audio')
    expect(strip).toHaveTextContent('未登记音频')
    expect(strip).not.toHaveTextContent('未知艺人') // nobody is known, so nobody is named
    fireEvent.click(screen.getByTestId('weft-audio-play-ast_unknown_audio'))
    expect(useAudioPlayerStore.getState().currentTrack()?.audio_url).toContain('/assets/ast_unknown_audio/')
  })
})

// ---------------------------------------------------------------------------
// M19 Wave 1 · Lane B — typed YAML properties (the pure, line-preserving layer)
// ---------------------------------------------------------------------------
describe('yamlFrontmatter: typed properties patched line by line', () => {
  const DOC = [
    '---',
    'icon: 📘',
    'cover_y: 40',
    '# kept comment',
    'title: Hello',
    'count: 12',
    'due: 2026-12-11 # keep me',
    'done: true',
    'link: https://weft.dev/a',
    'tags: [ui, "design system"]',
    'status: "2026"',
    '---',
    '',
    '# Body',
  ].join('\n')
  const lines = (md: string) => md.split('\n')

  it('detects the block and infers text / number / date / checkbox / url / tags — quoted values stay text', () => {
    expect(findFrontmatterEnd(lines(DOC))).toBe(11)
    const props = listProperties(DOC)
    expect(props.map((p) => [p.key, p.type])).toEqual([
      ['title', 'text'],
      ['count', 'number'],
      ['due', 'date'],
      ['done', 'checkbox'],
      ['link', 'url'],
      ['tags', 'tags'],
      ['status', 'text'],
    ])
    const valueOf = (key: string) => props.find((p) => p.key === key)?.value
    expect(valueOf('tags')).toEqual(['ui', 'design system'])
    expect(valueOf('done')).toBe(true)
    expect(valueOf('status')).toBe('2026')
    // The presentation keys are parsed (so they survive) but never offered as properties.
    expect(parseFrontmatter(DOC).properties.filter((p) => p.hidden).map((p) => p.key)).toEqual(['icon', 'cover_y'])
  })

  it('is conservative: a rule around prose is not frontmatter, and keys are unicode-aware', () => {
    expect(findFrontmatterEnd(['---', 'Some prose line', '---'])).toBe(-1)
    expect(findFrontmatterEnd(['---', 'Heads up: read this', '---'])).toBe(-1)
    expect(findFrontmatterEnd(['---', '---', 'x'])).toBe(-1)
    expect(findFrontmatterEnd(['---', 'tags:', '  - a', '---', ''])).toBe(3)
    expect(findFrontmatterEnd(['---', '标题: 示例', 'créé: 2026-01-01', '---'])).toBe(3)
  })

  it('reads block lists, nested maps and block scalars; the last two stay opaque and verbatim', () => {
    const doc = ['---', 'tags:', '  - ui', '  - "a, b"', 'author:', '  name: Ada', 'note: |', '  multi', 'k: v', '---', '', 'x'].join('\n')
    const props = listProperties(doc)
    expect(props.map((p) => [p.key, p.type, p.opaque])).toEqual([
      ['tags', 'tags', false],
      ['author', 'text', true],
      ['note', 'text', true],
      ['k', 'text', false],
    ])
    expect(props[0]).toMatchObject({ value: ['ui', 'a, b'], style: 'block' })
    // Editing the list keeps the author's block style and never touches the opaque entries.
    expect(lines(setProperty(doc, 'tags', ['ui', 'a, b', 'new']))).toEqual([
      '---', 'tags:', '  - ui', '  - "a, b"', '  - new', 'author:', '  name: Ada', 'note: |', '  multi', 'k: v', '---', '', 'x',
    ])
    expect(setProperty(doc, 'author', 'nope')).toBe(doc)
    expect(removeProperty(doc, 'tags')).toBe(['---', 'author:', '  name: Ada', 'note: |', '  multi', 'k: v', '---', '', 'x'].join('\n'))
  })

  it('patches only the lines a property owns: comments, hidden keys and inline comments survive byte for byte', () => {
    expect(setProperty(DOC, 'title', 'Hello')).toBe(DOC) // no change → the very same string (no undo entry)
    const edited = setProperty(DOC, 'due', '2027-01-02')
    expect(lines(edited)).toEqual(lines(DOC).map((l) => (l === 'due: 2026-12-11 # keep me' ? 'due: 2027-01-02 # keep me' : l)))
    expect(edited).toContain('icon: 📘\ncover_y: 40\n# kept comment\n')

    const renamed = renameProperty(DOC, 'count', 'total')
    expect(lines(renamed)[5]).toBe('total: 12')
    expect(renameProperty(DOC, 'count', 'title')).toBe(DOC) // taken
    expect(renameProperty(DOC, 'icon', 'glyph')).toBe(DOC) // presentation keys are not renamable
    expect(renameProperty(DOC, 'count', 'two words')).toBe(DOC) // not a YAML key
    expect(removeProperty(DOC, 'icon')).toBe(DOC)
    expect(lines(removeProperty(DOC, 'link'))).toEqual(lines(DOC).filter((l) => !l.startsWith('link:')))
  })

  it('adds properties with a sensible empty value per type, creating the block when there is none', () => {
    const now = new Date(2026, 11, 11)
    const added = addProperty(DOC, 'owner', 'text')
    expect(lines(added).slice(10, 13)).toEqual(['status: "2026"', 'owner:', '---'])
    expect(addProperty(DOC, 'title', 'text')).toBe(DOC)
    expect(addProperty(DOC, 'icon', 'text')).toBe(DOC)
    expect(addProperty(DOC, 'bad key', 'text')).toBe(DOC)

    expect(addProperty('# Hi', 'status', 'text')).toBe('---\nstatus:\n---\n\n# Hi')
    const typed = ['number', 'date', 'tags', 'checkbox', 'url'] as const
    const doc = typed.reduce((md, type) => addProperty(md, `p_${type}`, type, now), '# Hi')
    expect(doc).toContain('p_number: 0\np_date: 2026-12-11\np_tags: []\np_checkbox: false\np_url: https://\n---')
    expect(listProperties(doc).map((p) => p.type)).toEqual(['number', 'date', 'tags', 'checkbox', 'url'])
  })

  it('converts between types like Notion — keep what survives, quote text so it cannot read back as another type', () => {
    const type = (md: string, key: string) => parseFrontmatter(md).properties.find((p) => p.key === key)?.type
    const asText = changePropertyType(DOC, 'count', 'text')
    expect(lines(asText)).toContain('count: "12"')
    expect(type(asText, 'count')).toBe('text')
    expect(lines(changePropertyType(DOC, 'done', 'text'))).toContain('done: "true"')
    expect(lines(changePropertyType(DOC, 'link', 'text'))).toContain('link: "https://weft.dev/a"')
    expect(lines(changePropertyType(DOC, 'title', 'number'))).toContain('title:') // not a number: dropped
    expect(lines(changePropertyType(DOC, 'title', 'checkbox'))).toContain('title: false')
    expect(lines(changePropertyType(DOC, 'title', 'tags'))).toContain('title: [Hello]')

    const listKey = changePropertyType(DOC, 'tags', 'text')
    expect(lines(listKey)).toContain('tags: "ui, design system"')
    expect(type(listKey, 'tags')).toBe('text') // a list-ish key can still be plain text
    expect(convertValue('weft.dev', 'text', 'url')).toBe('https://weft.dev')
    expect(convertValue('2026-12-11', 'text', 'date')).toBe('2026-12-11')
    expect(convertValue('3.5kg', 'text', 'number')).toBe('3.5')
    expect(convertValue(['a', 'b'], 'tags', 'text')).toBe('a, b')
    expect(convertValue('yes', 'text', 'checkbox')).toBe(true)
  })

  it('quotes text that would read back as another type or break the line, and round-trips it exactly', () => {
    for (const text of ['2026', '1.0', 'true', 'null', '2026-12-11', 'https://weft.dev', 'a: b', 'x # y', ' padded ', '-dash', '[x]']) {
      const md = setProperty('---\nk: v\n---\n', 'note', text, 'text')
      const prop = parseFrontmatter(md).properties.find((p) => p.key === 'note')
      expect(prop, text).toMatchObject({ type: 'text', value: text })
    }
    expect(lines(setProperty('---\nk: v\n---\n', 'plain', 'just words', 'text'))).toContain('plain: just words')
  })

  it('keeps CRLF documents CRLF, and drops the fences when the last property goes', () => {
    const crlf = DOC.replace(/\n/g, '\r\n')
    expect(setProperty(crlf, 'count', '13')).not.toMatch(/(?<!\r)\n/)
    expect(setProperty(crlf, 'count', '13')).toContain('count: 13\r\n')
    expect(removeProperty(['---', 'status: x', '---', '', '# Body'].join('\n'), 'status')).toBe('# Body')
    expect(sanitizePropertyKey(' Due date! ')).toBe('Due_date')
  })

  it('drives the renderer and the block splitter: block lists are frontmatter everywhere, presentation keys stay hidden', () => {
    const entries = listFrontmatterEntries(lines(DOC).slice(0, 12))
    expect(entries.find((e) => e.key === 'tags')?.value).toBe('[ui, design system]')
    expect(entries.map((e) => e.key)).not.toContain('icon')

    const doc = ['---', 'tags:', '  - a', '  - b', 'icon: 📘', '---', '', '正文'].join('\n')
    const fm = parseMarkdownBlocks(doc)[0]
    expect(fm).toMatchObject({ type: 'frontmatter', entries: [{ key: 'tags', value: '[a, b]' }] })
    const blocks = splitMarkdownIntoSourceBlocks(doc)
    expect(blocks.map((b) => b.raw)).toEqual(['---\ntags:\n  - a\n  - b\nicon: 📘\n---', '正文'])
  })
})

// ---------------------------------------------------------------------------
// M19 Wave 1 · Lane B — the rich block model and its DOM serialiser (pure)
// ---------------------------------------------------------------------------
describe('richBlockModel: one block as prefix + inline Markdown, Enter and Backspace as pure edits', () => {
  it('owns paragraphs, headings H1–H4, quotes and lists; everything else edits as Markdown source', () => {
    expect(parseRichBlock('Hello')?.kind).toBe('paragraph')
    expect(parseRichBlock('')).toMatchObject({ kind: 'paragraph' })
    expect(parseRichBlock('## Title')).toMatchObject({ kind: 'heading', level: 2 })
    expect(parseRichBlock('## ')).toMatchObject({ kind: 'heading', level: 2 }) // `## ` just typed
    expect(parseRichBlock('> a\n> b')?.kind).toBe('quote')
    expect(parseRichBlock('- [ ] a\n- [x] b')?.kind).toBe('ul')
    expect(parseRichBlock('1. a\n2. b')?.kind).toBe('ol')
    expect(parseRichBlock('##### five')?.kind).toBe('paragraph') // only H1–H4 are headings
    const dedicated = [
      '```ts\nconst a = 1\n```',
      ':::tip\nx\n:::',
      '<details>\n<summary>x</summary>\n</details>',
      '---',
      '> [!note] Title\n> body',
      '| a | b |\n| --- | --- |\n| 1 | 2 |',
      'weft://asset/ast_demo_01',
      '@[Hero](weft://asset/ast_hero)',
      'one\n\ntwo',
      'text\n- item',
      '- a\n1. b',
    ]
    for (const raw of dedicated) expect(isRichDraft(raw), raw).toBe(false)
  })

  it('round-trips every rich block byte for byte (indent, markers, soft breaks, task state)', () => {
    for (const raw of ['soft\nbreak', '### 小标题', '>no space\n> two', '  * a\n  * b', '3. x\n4. y', '- [x] done\n- [ ] todo', '#hashtag stays text']) {
      expect(serializeRichModel(parseRichBlock(raw)!), raw).toBe(raw)
    }
    expect(richSignature(parseRichBlock('# a'))).not.toBe(richSignature(parseRichBlock('## a')))
    expect(richSignature(parseRichBlock('a'))).toBe(richSignature(parseRichBlock('b')))
    expect(richSignature(null)).toBe('source')
  })

  it('splits inline Markdown without tearing a construct: marker-safe, link-safe, atom-safe', () => {
    // Whitespace at the seam moves outside the delimiters (`** world**` is not emphasis).
    expect(splitInlineAt('Hello **bold world** end', 12)).toEqual(['Hello **bold**', ' **world** end'])
    expect(splitInlineAt('a ==x **y** z== b', 9)).toEqual(['a ==x **y**==', ' ==z== b']) // nested bold stays whole
    expect(splitInlineAt('see [the docs](https://a.dev) now', 8)).toEqual(['see [the](https://a.dev)', '[ docs](https://a.dev) now'])
    expect(splitInlineAt('see [the docs](https://a.dev) now', 20)).toEqual(['see [the docs](https://a.dev)', ' now']) // inside the URL → snap
    expect(splitInlineAt('a `co de` b', 5)).toEqual(['a `co`', ' `de` b'])
    const atom = 'x @[Hero](weft://asset/ast_hero) y'
    expect(splitInlineAt(atom, 5)).toEqual(['x ', '@[Hero](weft://asset/ast_hero) y'])
    expect(splitInlineAt(atom, 30)).toEqual(['x @[Hero](weft://asset/ast_hero)', ' y'])
    expect(splitInlineAt('plain text', 5)).toEqual(['plain', ' text'])
    expect(splitInlineAt('**a**', 2)).toEqual(['', '**a**']) // inside the opening marker
  })

  it('Enter: lists continue (task items start unchecked, ordered numbers follow), paragraphs split', () => {
    const enter = (raw: string, offset: number) => enterInModel(parseRichBlock(raw)!, offset)
    expect(enter('Hello **bold world** end', 12)).toEqual({ type: 'split', before: 'Hello **bold**', after: '**world** end' })
    expect(enter('Hello', 5)).toEqual({ type: 'split', before: 'Hello', after: '' })
    expect(enter('Hello', 0)).toEqual({ type: 'none' })
    expect(enter('## Title', 8)).toEqual({ type: 'split', before: '## Title', after: '' })
    expect(enter('> a b', 3)).toEqual({ type: 'split', before: '> a', after: 'b' })

    expect(enter('- a\n- b', 3)).toEqual({ type: 'draft', edit: { draft: '- a\n- \n- b', caret: 6 } })
    expect(enter('- [x] done', 10)).toEqual({ type: 'draft', edit: { draft: '- [x] done\n- [ ] ', caret: 17 } })
    expect(enter('1. a\n2. b', 4)).toEqual({ type: 'draft', edit: { draft: '1. a\n2. \n3. b', caret: 8 } })
    expect(enter('1. a\n1. b', 4)).toEqual({ type: 'draft', edit: { draft: '1. a\n1. \n1. b', caret: 8 } })
    expect(enter('- ab', 3)).toEqual({ type: 'draft', edit: { draft: '- a\n- b', caret: 6 } })
    // The empty LAST item leaves the list; an empty item in the middle does nothing.
    expect(enter('- a\n- ', 6)).toEqual({ type: 'split', before: '- a', after: '' })
    expect(enter('- ', 2)).toEqual({ type: 'split', before: '', after: '' })
    expect(enter('- a\n- \n- b', 6)).toEqual({ type: 'none' })
  })

  it('Backspace at the start unwraps headings / quotes / the only list item and merges list items', () => {
    const back = (raw: string, offset: number) => backspaceInModel(parseRichBlock(raw)!, offset)
    expect(back('## Title', 3)).toEqual({ draft: 'Title', caret: 0 })
    expect(back('> a\n> b', 2)).toEqual({ draft: 'a\nb', caret: 0 })
    expect(back('- [ ] only', 6)).toEqual({ draft: 'only', caret: 0 })
    expect(back('- a\n- b', 6)).toEqual({ draft: '- ab', caret: 3 })
    expect(back('- a\n- b', 2)).toBe('noop') // first of several: keep the list
    expect(back('plain', 0)).toBeNull() // the browser handles it
    expect(back('## Title', 6)).toBeNull() // not at the start
  })
})

describe('richDom: the editing surface serialises back to canonical Markdown', () => {
  const md = (html: string) => {
    const host = document.createElement('div')
    host.innerHTML = html
    return serializeRich(host).md
  }

  it('emits delimiters for formatting, verbatim text for everything else (NBSP → space)', () => {
    expect(md('<p data-md-kind="paragraph">a <strong>b</strong> <em>c</em> <del>d</del> <mark>e</mark> <code>f</code></p>')).toBe('a **b** *c* ~~d~~ ==e== `f`')
    expect(md('<p data-md-kind="paragraph">x&nbsp;y</p>')).toBe('x y')
    expect(md('<p data-md-kind="paragraph"><b>b</b><i>i</i><s>s</s></p>')).toBe('**b***i*~~s~~')
  })

  it('moves edge whitespace outside a delimiter and drops empty formatting', () => {
    expect(md('<p data-md-kind="paragraph">a<strong> b </strong>c</p>')).toBe('a **b** c')
    expect(md('<p data-md-kind="paragraph">a<em></em><strong>   </strong>b</p>')).toBe('a   b')
  })

  it('serialises links with a safe target, atoms by their stored source, and ignores the caret-placeholder <br>', () => {
    expect(md('<p data-md-kind="paragraph"><a href="https://x.dev/a b(1)">go</a></p>')).toBe('[go](https://x.dev/a%20b%281%29)')
    expect(md('<p data-md-kind="paragraph"><a>no target</a><a href="https://x.dev"></a></p>')).toBe('no target')
    expect(md('<p data-md-kind="paragraph">see <span data-md-atom data-md-src="@[Hero](weft://asset/ast_hero)"><button>Hero</button></span>!</p>')).toBe('see @[Hero](weft://asset/ast_hero)!')
    expect(md('<p data-md-kind="paragraph">line<br>two<br></p>')).toBe('line\ntwo')
    expect(md('<p data-md-kind="paragraph"><br></p>')).toBe('')
  })

  it('re-applies each block kind’s structural prefix', () => {
    expect(md('<h2 data-md-kind="heading" data-md-prefix="## ">Title</h2>')).toBe('## Title')
    expect(md('<blockquote data-md-kind="quote" data-md-prefix="> ">a<br>b</blockquote>')).toBe('> a\n> b')
    expect(
      md(
        '<ul data-md-kind="ul"><li data-md-prefix="- [x] "><input type="checkbox"><span>done</span></li><li data-md-prefix="  - "><span>nested</span></li></ul>',
      ),
    ).toBe('- [x] done\n  - nested')
    expect(md('<ol data-md-kind="ol"><li data-md-prefix="1. ">a</li><li data-md-prefix="2. ">b</li></ol>')).toBe('1. a\n2. b')
    // The browser removed the block element: whatever is left is a paragraph, never lost.
    expect(md('typed after delete')).toBe('typed after delete')
  })

  it('maps DOM points to Markdown offsets through delimiters, prefixes and atoms', () => {
    const host = document.createElement('div')
    host.innerHTML = '<h2 data-md-kind="heading" data-md-prefix="## ">a <strong>bold</strong> <span data-md-atom data-md-src="@[H](weft://asset/ast_h)"><b>H</b></span>z</h2>'
    const h2 = host.firstElementChild!
    const bold = h2.querySelector('strong')!.firstChild!
    const tail = h2.lastChild!
    const { md: out, offsets } = serializeRich(host, [
      { node: h2.firstChild!, offset: 0 }, // start of the text → after the `## ` prefix
      { node: bold, offset: 2 }, // inside the bold, after the opening `**`
      { node: tail, offset: 1 }, // after the atom and `z`
      { node: host, offset: 1 }, // the very end
      { node: bold, offset: 0 }, // the inside edges stay inside the delimiters…
      { node: bold, offset: 4 },
      { node: h2, offset: 1 }, // …while the spot between the elements is outside them
      { node: h2, offset: 2 },
    ])
    expect(out).toBe('## a **bold** @[H](weft://asset/ast_h)z')
    expect(offsets).toEqual([3, 9, out.length, out.length, 7, 11, 5, 13])
  })
})

// ---------------------------------------------------------------------------
// M19 Wave 1 · Lane B — Obsidian / Notion hybrid WYSIWYG block editor
// ---------------------------------------------------------------------------
type RichSurfaceEl = HTMLElement & { value: string; selectionStart: number; selectionEnd: number }
const richHost = () => screen.getByTestId('live-md-rich-editor') as RichSurfaceEl
const noEditor = () => {
  expect(screen.queryByTestId('live-md-rich-editor')).toBeNull()
  expect(screen.queryByTestId('live-md-block-textarea')).toBeNull()
}

function selectRange(start: [Node, number], end: [Node, number] = start) {
  const sel = document.getSelection()!
  const range = document.createRange()
  range.setStart(start[0], start[1])
  range.setEnd(end[0], end[1])
  sel.removeAllRanges()
  sel.addRange(range)
}
const caretIn = (node: Node, offset: number) => selectRange([node, offset])

function textNodeOf(root: Element, text: string): Text {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let n = walker.nextNode(); n; n = walker.nextNode()) if ((n.nodeValue ?? '').includes(text)) return n as Text
  throw new Error(`no text node containing "${text}" in ${root.outerHTML}`)
}

/** Types into the surface the way a browser would: change a text node, then `input`. */
function typeInto(el: Element, text: string) {
  el.textContent = text
  fireEvent.input(richHost())
}

describe('LiveMarkdownEditor · rich WYSIWYG blocks', () => {
  beforeEach(() => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url === '/api/v1/tasks') return jsonResponse({ items: [{ id: 'tsk_1', title: '校验双语', status: 'todo' }] })
      return jsonResponse({ items: [] })
    })
    useUIStore.setState({ floatingComposerOpen: false, agentContextPrompt: null, toasts: [] })
  })

  it('opens prose in place on a styled surface: formatting, links and chips keep their look — no monospace textarea', () => {
    renderLive('Hello **bold** *it* and [link](https://a.dev) with `code` and ==mark== @[Hero](weft://asset/ast_hero)')
    fireEvent.click(screen.getByTestId('live-md-block-0'))

    const active = screen.getByTestId('live-md-active-0')
    expect(active).toHaveAttribute('data-surface', 'rich')
    expect(screen.queryByTestId('live-md-block-textarea')).toBeNull()
    const host = richHost()
    expect(host).toHaveAttribute('contenteditable', 'true')
    expect(host).toHaveAttribute('role', 'textbox')
    expect(host.className).toContain('weft-prose')
    expect(host.className).not.toContain('font-mono')
    for (const sel of ['strong', 'em', 'a[href="https://a.dev"]', 'code', 'mark']) expect(host.querySelector(sel), sel).not.toBeNull()
    // The chip is one non-editable atom that remembers its source.
    const atom = host.querySelector('[data-md-atom]')!
    expect(atom).toHaveAttribute('contenteditable', 'false')
    expect(atom).toHaveAttribute('data-md-src', '@[Hero](weft://asset/ast_hero)')
    expect(within(atom as HTMLElement).getByTestId('weft-asset-chip-ast_hero')).toBeInTheDocument()
    // Opening the surface is not an edit.
    expect(docOf()).toBe('Hello **bold** *it* and [link](https://a.dev) with `code` and ==mark== @[Hero](weft://asset/ast_hero)')
    expect(useUndoStore.getState().past).toHaveLength(0)
  })

  it('serialises WYSIWYG edits to canonical Markdown and records one coalesced undo step', async () => {
    renderLive('Hello **bold** and [link](https://a.dev) end')
    fireEvent.click(screen.getByTestId('live-md-block-0'))
    const host = richHost()

    host.querySelector('strong')!.textContent = 'BOLDER'
    fireEvent.input(host)
    expect(docOf()).toBe('Hello **BOLDER** and [link](https://a.dev) end')
    textNodeOf(host, ' end').nodeValue = ' finale' // a browser types NBSP at the edge of a line
    fireEvent.input(host)
    expect(docOf()).toBe('Hello **BOLDER** and [link](https://a.dev) finale')
    host.querySelector('a')!.textContent = 'docs'
    fireEvent.input(host)
    expect(docOf()).toBe('Hello **BOLDER** and [docs](https://a.dev) finale')
    host.querySelector('strong')!.textContent = '' // emptied formatting vanishes instead of leaving `****`
    fireEvent.input(host)
    expect(docOf()).toBe('Hello  and [docs](https://a.dev) finale')

    const { past } = useUndoStore.getState()
    expect(past).toHaveLength(1)
    expect(past[0]).toMatchObject({ scope: 'markdown', label: '编辑文本 · 第 1 块' })
    await act(async () => {
      await useUndoStore.getState().undo()
    })
    expect(docOf()).toBe('Hello **bold** and [link](https://a.dev) end')
  })

  it('never breaks interactive clicks: links, chips, tags, wikilinks and checkboxes act without opening the editor', () => {
    const doc = ['Read [docs](https://a.dev) @[Task A](weft://task/tsk_1) @[Hero](weft://asset/ast_hero) #design [[Page One]]', '', '- [ ] todo'].join('\n')
    const onAssetClick = vi.fn()
    const onEntityClick = vi.fn()
    const onTagClick = vi.fn()
    renderLive(doc, { onAssetClick, onEntityClick, onTagClick })

    const link = within(screen.getByTestId('live-md-rendered-0')).getByRole('link', { name: 'docs' })
    expect(fireEvent.click(link)).toBe(true) // the default action (following the link) is not prevented
    expect(link).toHaveAttribute('href', 'https://a.dev')
    expect(link).toHaveAttribute('target', '_blank')
    noEditor()

    fireEvent.click(screen.getByTestId('weft-task-chip-tsk_1'))
    expect(onEntityClick).toHaveBeenCalledWith('task', 'tsk_1')
    fireEvent.click(screen.getByTestId('weft-asset-chip-ast_hero'))
    expect(onAssetClick).toHaveBeenCalledWith('ast_hero')
    fireEvent.click(screen.getByTestId('weft-tag-chip-design'))
    expect(onTagClick).toHaveBeenCalledWith('design')
    fireEvent.click(screen.getByTestId('weft-wikilink-Page One'))
    noEditor()

    fireEvent.click(screen.getByTestId('weft-task-checkbox-2'))
    expect(docOf()).toBe(doc.replace('- [ ] todo', '- [x] todo'))
    noEditor()

    // Keyboard activation belongs to the focused control, not to the block around it…
    for (const key of ['Enter', ' ']) fireEvent.keyDown(screen.getByTestId('weft-asset-chip-ast_hero'), { key })
    fireEvent.keyDown(link, { key: 'Enter' })
    noEditor()
    // …while the block itself still opens from the keyboard.
    fireEvent.keyDown(screen.getByTestId('live-md-block-0'), { key: 'Enter' })
    expect(screen.getByTestId('live-md-active-0')).toHaveAttribute('data-surface', 'rich')
  })

  it('does not steal a text selection: drag-selecting rendered prose copies, a plain click then edits', () => {
    renderLive('Select this sentence')
    const block = screen.getByTestId('live-md-block-0')
    const text = textNodeOf(block, 'Select')
    selectRange([text, 0], [text, 6])
    fireEvent.click(block)
    noEditor()
    document.getSelection()!.removeAllRanges()
    fireEvent.click(block)
    expect(screen.getByTestId('live-md-active-0')).toBeInTheDocument()
  })

  it('⌘/Ctrl+Click edits a link in a popover instead of following it; the caret in a link raises it too', () => {
    renderLive('Go [home](https://a.dev) now')
    const link = within(screen.getByTestId('live-md-rendered-0')).getByRole('link')
    expect(fireEvent.click(link, { metaKey: true })).toBe(false) // default prevented: no navigation
    expect(screen.getByTestId('live-md-active-0')).toHaveAttribute('data-surface', 'rich')
    expect(screen.getByTestId('live-link-popover')).toHaveAttribute('data-mode', 'edit')
    const input = screen.getByTestId('live-link-input') as HTMLInputElement
    expect(input.value).toBe('https://a.dev')

    // A target the renderer would not link is refused; nothing changes.
    fireEvent.change(input, { target: { value: 'javascript:alert(1)' } })
    fireEvent.submit(screen.getByTestId('live-link-form'))
    expect(input).toHaveAttribute('aria-invalid', 'true')
    expect(docOf()).toBe('Go [home](https://a.dev) now')

    fireEvent.change(input, { target: { value: 'https://new.dev/x' } })
    fireEvent.submit(screen.getByTestId('live-link-form'))
    expect(docOf()).toBe('Go [home](https://new.dev/x) now')
    expect(screen.getByTestId('live-link-popover')).toHaveAttribute('data-mode', 'view')
    expect(screen.getByTestId('live-link-href')).toHaveTextContent('https://new.dev/x')
    expect(screen.getByTestId('live-link-open')).toHaveAttribute('href', 'https://new.dev/x')
    expect(screen.queryByTestId('live-md-block-textarea')).toBeNull() // never dropped to raw Markdown

    fireEvent.click(screen.getByTestId('live-link-unlink'))
    expect(docOf()).toBe('Go home now')
    expect(screen.queryByTestId('live-link-popover')).toBeNull()

    // Plain clicks on a link while editing only place the caret; the caret inside a link raises the popover.
    typeInto(richHost().querySelector('p')!, 'See [docs](https://b.dev) here')
    expect(docOf()).toBe('See [docs](https://b.dev) here')
    fireEvent.keyDown(richHost(), { key: 'e', metaKey: true })
    fireEvent.keyDown(screen.getByTestId('live-md-block-textarea'), { key: 'e', metaKey: true })
    const anchor = richHost().querySelector('a')!
    expect(fireEvent.click(anchor)).toBe(false) // caret placement only — never navigates while editing
    caretIn(anchor.firstChild!, 2)
    fireEvent(document, new Event('selectionchange'))
    expect(screen.getByTestId('live-link-popover')).toHaveAttribute('data-mode', 'view')
    fireEvent.click(screen.getByTestId('live-link-edit'))
    expect(screen.getByTestId('live-link-popover')).toHaveAttribute('data-mode', 'edit')
    fireEvent.keyDown(screen.getByTestId('live-link-input'), { key: 'Escape' })
    expect(screen.getByTestId('live-link-popover')).toHaveAttribute('data-mode', 'view')
  })

  it('Enter splits at the caret without tearing formatting; Enter at the end starts an empty block below', async () => {
    renderLive('Hello **bold world** end')
    fireEvent.click(screen.getByTestId('live-md-block-0'))
    caretIn(textNodeOf(richHost(), 'bold world'), 4)
    fireEvent.keyDown(richHost(), { key: 'Enter' })
    expect(docOf()).toBe('Hello **bold**\n\n**world** end')
    expect(screen.getByTestId('live-md-active-1')).toHaveAttribute('data-surface', 'rich')
    expect(richHost().querySelector('strong')).toHaveTextContent('world')
    expect(richHost().selectionStart).toBe(0) // caret at the start of the new block
    expect(useUndoStore.getState().past.at(-1)?.label).toBe('拆分块')

    await act(async () => {
      await useUndoStore.getState().undo()
    })
    expect(docOf()).toBe('Hello **bold world** end')
    expect(screen.queryByTestId('live-md-rich-editor')).toBeNull() // the session belonged to the undone state

    fireEvent.click(screen.getByTestId('live-md-block-0'))
    caretIn(textNodeOf(richHost(), ' end'), 4)
    fireEvent.keyDown(richHost(), { key: 'Enter' })
    expect(docOf()).toBe('Hello **bold world** end')
    expect(screen.getByTestId('live-md-active-new')).toHaveAttribute('data-surface', 'rich')
    expect(screen.getByTestId('live-md-rich-placeholder')).toBeInTheDocument()
    typeInto(richHost().querySelector('p')!, 'Next paragraph')
    expect(docOf()).toBe('Hello **bold world** end\n\nNext paragraph')
    // Enter at the very start of a block, or in an empty one, never creates a stray block.
    caretIn(textNodeOf(richHost(), 'Next'), 0)
    expect(fireEvent.keyDown(richHost(), { key: 'Enter' })).toBe(false)
    expect(docOf()).toBe('Hello **bold world** end\n\nNext paragraph')
  })

  it('lists: Enter continues (ordered numbers follow, tasks start unchecked), an empty last item exits, Backspace merges', () => {
    renderLive('- a\n- b')
    fireEvent.click(screen.getByTestId('live-md-block-0'))
    caretIn(textNodeOf(richHost(), 'a'), 1)
    fireEvent.keyDown(richHost(), { key: 'Enter' })
    expect(docOf()).toBe('- a\n- \n- b')
    expect(richHost().querySelectorAll('li')).toHaveLength(3)
    expect(richHost().selectionStart).toBe(6) // caret in the fresh item
    typeInto(richHost().querySelectorAll('li')[1], 'new')
    expect(docOf()).toBe('- a\n- new\n- b')

    caretIn(textNodeOf(richHost().querySelectorAll('li')[2], 'b'), 0) // start of the last item
    fireEvent.keyDown(richHost(), { key: 'Backspace' })
    expect(docOf()).toBe('- a\n- newb')
    cleanup()

    renderLive('1. one\n2. two')
    fireEvent.click(screen.getByTestId('live-md-block-0'))
    caretIn(textNodeOf(richHost(), 'one'), 3)
    fireEvent.keyDown(richHost(), { key: 'Enter' })
    expect(docOf()).toBe('1. one\n2. \n3. two')
    cleanup()

    renderLive('- [x] done')
    fireEvent.click(screen.getByTestId('live-md-block-0'))
    caretIn(textNodeOf(richHost(), 'done'), 4)
    fireEvent.keyDown(richHost(), { key: 'Enter' })
    expect(docOf()).toBe('- [x] done\n- [ ] ')
    fireEvent.keyDown(richHost(), { key: 'Enter' }) // the empty last item leaves the list
    expect(docOf()).toBe('- [x] done')
    expect(screen.getByTestId('live-md-active-new')).toBeInTheDocument()
  })

  it('task checkboxes inside a list being edited flip the `[ ]` / `[x]` prefix and strike the text', () => {
    renderLive('- [ ] write tests\n- [x] ship')
    fireEvent.click(screen.getByTestId('live-md-block-0'))
    const boxes = richHost().querySelectorAll('input[type="checkbox"]')
    expect(boxes).toHaveLength(2)
    fireEvent.click(boxes[0])
    expect(docOf()).toBe('- [x] write tests\n- [x] ship')
    expect(richHost().querySelector('[data-md-task-text]')!.className).toContain('line-through')
    fireEvent.click(boxes[1])
    expect(docOf()).toBe('- [x] write tests\n- [ ] ship')
  })

  it('Backspace at the start unwraps a heading; typing a Markdown shortcut turns a paragraph into that block in place', () => {
    renderLive('## Title\n\ntail')
    fireEvent.click(screen.getByTestId('live-md-block-0'))
    expect(richHost().querySelector('h2')).not.toBeNull()
    caretIn(textNodeOf(richHost(), 'Title'), 0)
    fireEvent.keyDown(richHost(), { key: 'Backspace' })
    expect(docOf()).toBe('Title\n\ntail')
    expect(richHost().querySelector('h2')).toBeNull()
    expect(richHost().querySelector('p')).toHaveTextContent('Title')
    cleanup()

    // [typed, kind selector, element the user types into, resulting Markdown]
    const shortcuts: Array<[string, string, string, string]> = [
      ['# ', 'h1', 'h1', '# Hi'],
      ['## ', 'h2', 'h2', '## Hi'],
      ['### ', 'h3', 'h3', '### Hi'],
      ['- ', 'ul li', 'ul li', '- Hi'],
      ['1. ', 'ol li', 'ol li', '1. Hi'],
      ['> ', 'blockquote', 'blockquote', '> Hi'],
      ['- [ ] ', 'ul li input[type="checkbox"]', 'ul li [data-md-task-text]', '- [ ] Hi'],
    ]
    for (const [typed, kind, target, expected] of shortcuts) {
      renderLive('para')
      fireEvent.click(screen.getByTestId('live-md-add-block'))
      typeInto(richHost().querySelector('p')!, typed.replace(/ $/, '\u00a0')) // browsers type NBSP for a trailing space
      expect(richHost().querySelector(kind), typed).not.toBeNull() // the surface re-rendered as that kind
      expect(richHost().querySelector('p'), typed).toBeNull()
      typeInto(richHost().querySelector(target)!, 'Hi')
      expect(docOf(), typed).toBe(`para\n\n${expected}`)
      cleanup()
    }
  })

  it('⌘E swaps the SAME block between rich text and Markdown source, keeping the caret and every edit', () => {
    renderLive('Hello **bold** end')
    fireEvent.click(screen.getByTestId('live-md-block-0'))
    caretIn(textNodeOf(richHost(), 'bold'), 2)
    expect(richHost().selectionStart).toBe(10) // `Hello **bo|ld**`
    fireEvent.click(screen.getByTestId('live-md-source-toggle'))

    const ta = screen.getByTestId('live-md-block-textarea') as HTMLTextAreaElement
    expect(screen.getByTestId('live-md-active-0')).toHaveAttribute('data-surface', 'source')
    expect(ta.value).toBe('Hello **bold** end')
    expect([ta.selectionStart, ta.selectionEnd]).toEqual([10, 10])
    fireEvent.change(ta, { target: { value: 'Hello *it* end' } })
    fireEvent.keyDown(ta, { key: 'e', ctrlKey: true }) // Ctrl+E works too
    expect(screen.getByTestId('live-md-active-0')).toHaveAttribute('data-surface', 'rich')
    expect(richHost().querySelector('em')).toHaveTextContent('it')
    expect(richHost().querySelector('strong')).toBeNull()
    expect(docOf()).toBe('Hello *it* end')

    fireEvent.keyDown(richHost(), { key: 'Escape' })
    noEditor()
  })

  it('hands blocks that need their own editor to Markdown source — code, callouts, tables, rules, asset cards, multi-block drafts', () => {
    renderLive('para\n\n```ts\nconst a = 1\n```\n\n> [!tip] Hi\n> body\n\nweft://asset/ast_demo_01')
    for (const index of [1, 2, 3]) {
      fireEvent.click(screen.getByTestId(`live-md-block-${index}`))
      expect(screen.getByTestId(`live-md-active-${index}`)).toHaveAttribute('data-surface', 'source')
      expect(screen.queryByTestId('live-md-source-toggle')).toBeNull()
      expect(screen.queryByTestId('live-md-rich-toggle')).toBeNull() // nothing to go back to
      fireEvent.keyDown(screen.getByTestId('live-md-block-textarea'), { key: 'e', metaKey: true })
      expect(screen.getByTestId('live-md-active-' + index)).toHaveAttribute('data-surface', 'source')
      fireEvent.keyDown(screen.getByTestId('live-md-block-textarea'), { key: 'Escape' })
    }

    // Typing a code fence into a rich block continues on the source surface, caret intact.
    fireEvent.click(screen.getByTestId('live-md-block-0'))
    typeInto(richHost().querySelector('p')!, '```')
    const ta = screen.getByTestId('live-md-block-textarea') as HTMLTextAreaElement
    expect(ta.value).toBe('```')
    expect(screen.getByTestId('live-md-active-0')).toHaveAttribute('data-surface', 'source')
    expect(screen.queryByTestId('live-md-rich-toggle')).toBeNull() // a fence cannot go back to rich text
  })

  it('the / menu and @ mentions run on the rich surface: the block re-renders and the caret lands after the insertion', async () => {
    renderLive('para')
    fireEvent.click(screen.getByTestId('live-md-add-block'))
    const p = richHost().querySelector('p')!
    p.textContent = '/h2'
    caretIn(p.firstChild!, 3)
    fireEvent.input(richHost())
    expect(await screen.findByTestId('markdown-slash-menu')).toBeInTheDocument()
    fireEvent.keyDown(richHost(), { key: 'Enter' }) // the menu owns Enter while it is open
    expect(screen.queryByTestId('markdown-slash-menu')).toBeNull()
    const h2 = richHost().querySelector('h2')!
    expect(h2).not.toBeNull() // `## ` made the block a heading in place
    await flushFrames()
    expect(richHost().selectionStart).toBe(3)

    h2.textContent = 'See @校'
    caretIn(h2.firstChild!, 6)
    fireEvent.input(richHost())
    await waitFor(() => expect(screen.getByTestId('markdown-mention-popover')).toHaveAttribute('data-mode', 'mention'))
    fireEvent.click(await screen.findByTestId('mention-option-task-tsk_1'))
    expect(docOf()).toBe('para\n\n## See @[校验双语](weft://task/tsk_1) ')
    await flushFrames()
    const atom = richHost().querySelector('[data-md-atom]')!
    expect(atom).toHaveAttribute('data-md-src', '@[校验双语](weft://task/tsk_1)')
    expect(within(atom as HTMLElement).getByTestId('weft-task-chip-tsk_1')).toBeInTheDocument()
    expect(richHost().selectionStart).toBe(docOf()!.length - 'para\n\n'.length)
  })

  it('the selection bubble formats a WYSIWYG selection: Markdown changes, the block re-renders, the selection stays', async () => {
    renderLive('hello world')
    fireEvent.click(screen.getByTestId('live-md-block-0'))
    const text = textNodeOf(richHost(), 'hello world')
    selectRange([text, 0], [text, 5])
    fireEvent.keyUp(richHost(), { key: 'ArrowRight' })
    expect(await screen.findByTestId('md-bubble')).toBeInTheDocument()

    fireEvent.click(screen.getByTestId('md-bubble-bold'))
    expect(docOf()).toBe('**hello** world')
    await flushFrames()
    expect(richHost().querySelector('strong')).toHaveTextContent('hello')
    expect([richHost().selectionStart, richHost().selectionEnd]).toEqual([2, 7])
    fireEvent.click(screen.getByTestId('md-bubble-bold'))
    expect(docOf()).toBe('hello world')
    fireEvent.click(screen.getByTestId('md-bubble-link'))
    expect(docOf()).toBe('[hello](https://) world')
  })

  it('ArrowUp / ArrowDown at the edge of a block hand the editor to its neighbour; inside the text they do not', () => {
    renderLive('First\n\nSecond\n\nThird')
    fireEvent.click(screen.getByTestId('live-md-block-1'))
    caretIn(textNodeOf(richHost(), 'Second'), 3)
    expect(fireEvent.keyDown(richHost(), { key: 'ArrowUp' })).toBe(true) // mid-text: the browser moves the caret
    expect(screen.getByTestId('live-md-active-1')).toBeInTheDocument()

    caretIn(textNodeOf(richHost(), 'Second'), 0)
    expect(fireEvent.keyDown(richHost(), { key: 'ArrowUp' })).toBe(false)
    expect(screen.getByTestId('live-md-active-0')).toBeInTheDocument()
    expect(richHost().selectionStart).toBe(5) // arrived at the end of "First"

    fireEvent.keyDown(richHost(), { key: 'ArrowUp' }) // nothing above the first block
    expect(screen.getByTestId('live-md-active-0')).toBeInTheDocument()
    caretIn(textNodeOf(richHost(), 'First'), 5)
    fireEvent.keyDown(richHost(), { key: 'ArrowDown' })
    expect(screen.getByTestId('live-md-active-1')).toBeInTheDocument()
    expect(richHost().selectionStart).toBe(0)
  })

  it('pastes plain text only; a URL pasted over a selection becomes a link', () => {
    renderLive('Visit the site today')
    fireEvent.click(screen.getByTestId('live-md-block-0'))
    const text = textNodeOf(richHost(), 'Visit')
    selectRange([text, 6], [text, 14]) // "the site"
    fireEvent.paste(richHost(), { clipboardData: { getData: () => 'https://weft.dev' } })
    expect(docOf()).toBe('Visit [the site](https://weft.dev) today')
    expect(richHost().querySelector('a')).toHaveAttribute('href', 'https://weft.dev')

    const tail = textNodeOf(richHost(), 'today')
    caretIn(tail, tail.length)
    fireEvent.paste(richHost(), { clipboardData: { getData: () => '<b>!</b>' } })
    expect(docOf()).toBe('Visit [the site](https://weft.dev) today<b>!</b>') // text, never markup
    expect(richHost().querySelector('b')).toBeNull()
  })

  it('lets the host own the YAML head: hideFrontmatterBlock hides the card but keeps the block, its index and the YAML intact', () => {
    const doc = ['---', 'title: 示例', '---', '', '正文'].join('\n')
    renderLive(doc, { hideFrontmatterBlock: true })
    expect(screen.queryByTestId('weft-md-frontmatter')).toBeNull()
    expect(screen.queryByTestId('live-md-block-0')).toBeNull()
    expect(screen.queryByTestId('md-block-handle-0')).toBeNull()
    fireEvent.click(screen.getByTestId('live-md-block-1'))
    typeInto(richHost().querySelector('p')!, '正文改')
    expect(docOf()).toBe(['---', 'title: 示例', '---', '', '正文改'].join('\n'))
    fireEvent.keyDown(richHost(), { key: 'ArrowUp' }) // never walks into the hidden block
    expect(screen.getByTestId('live-md-active-1')).toBeInTheDocument()
    cleanup()

    // Only frontmatter: the empty prompt appears and the first block lands AFTER the YAML.
    renderLive('---\ntitle: x\n---\n', { hideFrontmatterBlock: true })
    fireEvent.click(screen.getByTestId('live-md-empty-prompt'))
    typeInto(richHost().querySelector('p')!, 'hello')
    expect(docOf()).toBe('---\ntitle: x\n---\n\nhello')
    cleanup()

    // Standalone (no host-owned properties) the YAML still renders as its own card.
    renderLive(doc)
    expect(screen.getByTestId('weft-md-frontmatter')).toBeInTheDocument()
  })

  it('exposes no editing at all when read-only: links follow, ⌘+Click and keys do nothing', () => {
    renderLive('# 只读\n\n[a](https://a.dev)', { readOnly: true })
    const link = within(screen.getByTestId('live-md-rendered-1')).getByRole('link')
    expect(fireEvent.click(link, { metaKey: true })).toBe(true)
    fireEvent.click(screen.getByTestId('live-md-block-0'))
    fireEvent.keyDown(screen.getByTestId('live-md-block-0'), { key: 'Enter' })
    noEditor()
    expect(screen.queryByTestId('live-link-popover')).toBeNull()
  })
})

// ---------------------------------------------------------------------------
// M19 Wave 1 · Lane B — Notion-style properties panel (bidirectional YAML)
// ---------------------------------------------------------------------------
describe('DocumentPropertiesPanel: a Notion-style table that is the document’s YAML head', () => {
  const DOC = [
    '---',
    'icon: 📘',
    'cover_y: 40',
    '# kept comment',
    'title: Hello',
    'count: 12',
    'due: 2026-12-11 # keep me',
    'done: true',
    'link: https://weft.dev/a',
    'tags: [ui, design]',
    '---',
    '',
    '# Body',
  ].join('\n')

  interface Call {
    label: string
    channel: string
  }
  function PanelHarness({ initial, readOnly = false, calls }: { initial: string; readOnly?: boolean; calls: Call[] }) {
    const [doc, setDoc] = useState(initial)
    const commit: PropertiesCommit = (update, label, channel) => {
      calls.push({ label, channel })
      setDoc((prev) => update(prev))
    }
    return (
      <>
        <DocumentPropertiesPanel doc={doc} readOnly={readOnly} onCommit={commit} />
        <pre data-testid="panel-doc">{doc}</pre>
      </>
    )
  }
  const renderPanel = (initial: string, opts: { readOnly?: boolean } = {}) => {
    const calls: Call[] = []
    render(<PanelHarness initial={initial} calls={calls} {...opts} />)
    return calls
  }
  const panelDoc = () => screen.getByTestId('panel-doc').textContent ?? ''

  it('shows the visible properties by type and never offers the presentation keys', () => {
    renderPanel(DOC)
    expect(screen.getByTestId('doc-properties')).toHaveAttribute('data-state', 'open')
    expect(screen.getByTestId('doc-properties-count')).toHaveTextContent('6')
    const typeOf = (key: string) => screen.getByTestId(`doc-property-${key}`).getAttribute('data-type')
    expect(['title', 'count', 'due', 'done', 'link', 'tags'].map(typeOf)).toEqual(['text', 'number', 'date', 'checkbox', 'url', 'tags'])
    expect(screen.queryByTestId('doc-property-icon')).toBeNull()
    expect(screen.queryByTestId('doc-property-cover_y')).toBeNull()
    expect(screen.getByTestId('doc-property-input-count')).toHaveValue(12)
    expect(screen.getByTestId('doc-property-input-due')).toHaveValue('2026-12-11')
    expect(screen.getByTestId('doc-property-checkbox-done')).toBeChecked()
    expect(screen.getByTestId('doc-property-open-link')).toHaveAttribute('href', 'https://weft.dev/a')
    expect(screen.getByTestId('doc-property-tag-tags-ui')).toBeInTheDocument()
  })

  it('edits every type in place, writing only that line back — icon, cover_y, comments and inline comments survive', () => {
    const calls = renderPanel(DOC)
    fireEvent.change(screen.getByTestId('doc-property-input-title'), { target: { value: 'World' } })
    fireEvent.change(screen.getByTestId('doc-property-input-count'), { target: { value: '13' } })
    fireEvent.change(screen.getByTestId('doc-property-input-due'), { target: { value: '2027-01-02' } })
    fireEvent.click(screen.getByTestId('doc-property-checkbox-done'))
    fireEvent.change(screen.getByTestId('doc-property-input-link'), { target: { value: 'https://weft.dev/b' } })
    expect(panelDoc()).toBe(
      DOC.replace('title: Hello', 'title: World')
        .replace('count: 12', 'count: 13')
        .replace('due: 2026-12-11 # keep me', 'due: 2027-01-02 # keep me')
        .replace('done: true', 'done: false')
        .replace('https://weft.dev/a', 'https://weft.dev/b'),
    )
    expect(panelDoc()).toContain('icon: 📘\ncover_y: 40\n# kept comment\n')
    // Every value edit is a coalescing channel of its own, so a typing burst is ONE undo step.
    expect(calls.map((c) => c.channel)).toEqual(['prop:title', 'prop:count', 'prop:due', 'prop:done', 'prop:link'])
    expect(calls.every((c) => c.label === '编辑属性')).toBe(true)
  })

  it('edits tags as chips: Enter and comma add, × and Backspace remove, duplicates and # are normalised', () => {
    renderPanel(DOC)
    const input = screen.getByTestId('doc-property-tag-input-tags')
    fireEvent.change(input, { target: { value: '#new' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(panelDoc()).toContain('tags: [ui, design, new]')
    fireEvent.change(input, { target: { value: 'ui' } })
    fireEvent.keyDown(input, { key: ',' })
    expect(panelDoc()).toContain('tags: [ui, design, new]') // no duplicate
    fireEvent.click(within(screen.getByTestId('doc-property-tag-tags-design')).getByRole('button'))
    expect(panelDoc()).toContain('tags: [ui, new]')
    fireEvent.keyDown(screen.getByTestId('doc-property-tag-input-tags'), { key: 'Backspace' })
    expect(panelDoc()).toContain('tags: [ui]')
  })

  it('keeps a composing tag and property name intact and labels the type control on focus', () => {
    const calls = renderPanel(DOC)
    const tag = screen.getByTestId('doc-property-tag-input-tags')
    fireEvent.change(tag, { target: { value: '校样' } })
    fireEvent.keyDown(tag, { key: 'Enter', isComposing: true })
    expect(tag).toHaveValue('校样')
    const key = screen.getByTestId('doc-property-key-title')
    fireEvent.change(key, { target: { value: '新标题' } })
    fireEvent.keyDown(key, { key: 'Escape', keyCode: 229 })
    expect(key).toHaveValue('新标题')
    expect(calls).toHaveLength(0)
    const button = screen.getByTestId('doc-property-type-title')
    fireEvent.focus(button)
    expect(screen.getByRole('tooltip')).toHaveTextContent(button.getAttribute('aria-label')!)
  })

  it('adds a property from the quiet "+ Add property" button, creating the YAML head and focusing its name', async () => {
    const calls = renderPanel('# Body\n\ntext')
    expect(screen.getByTestId('doc-properties')).toHaveAttribute('data-state', 'empty')
    expect(screen.queryByTestId('doc-properties-rows')).toBeNull()
    fireEvent.click(screen.getByTestId('doc-properties-add'))
    expect(panelDoc()).toBe('---\nproperty:\n---\n\n# Body\n\ntext')
    await waitFor(() => expect(screen.getByTestId('doc-property-key-property')).toHaveFocus())
    expect(calls[0]).toMatchObject({ label: '添加属性' })

    // Rename it (whitespace becomes `_`), then give it a value.
    const key = screen.getByTestId('doc-property-key-property') as HTMLInputElement
    fireEvent.change(key, { target: { value: 'Due date' } })
    fireEvent.blur(key)
    expect(panelDoc()).toBe('---\nDue_date:\n---\n\n# Body\n\ntext')
    fireEvent.change(screen.getByTestId('doc-property-input-Due_date'), { target: { value: 'soon' } })
    expect(panelDoc()).toBe('---\nDue_date: soon\n---\n\n# Body\n\ntext')

    // Another one lands below it, inside the same block.
    fireEvent.click(screen.getByTestId('doc-properties-add'))
    expect(panelDoc()).toBe('---\nDue_date: soon\nproperty:\n---\n\n# Body\n\ntext')
    expect(calls.map((c) => c.channel).filter((ch) => ch.startsWith('prop-op-'))).toHaveLength(new Set(calls.map((c) => c.channel).filter((ch) => ch.startsWith('prop-op-'))).size)
  })

  it('refuses a name that is taken or not a YAML key, and says why — the document never changes', () => {
    renderPanel(DOC)
    const key = screen.getByTestId('doc-property-key-count') as HTMLInputElement
    fireEvent.change(key, { target: { value: 'title' } })
    fireEvent.blur(key)
    expect(screen.getByTestId('doc-property-error-count')).toHaveTextContent('属性名已存在')
    expect(panelDoc()).toBe(DOC)
    expect(screen.getByTestId('doc-property-key-count')).toHaveValue('count')
    fireEvent.change(screen.getByTestId('doc-property-key-count'), { target: { value: 'icon' } })
    fireEvent.blur(screen.getByTestId('doc-property-key-count'))
    expect(screen.getByTestId('doc-property-error-count')).toHaveTextContent('仅限字母')
    expect(panelDoc()).toBe(DOC)
  })

  it('changes a property’s type by converting the value, and an empty typed value keeps its editor', () => {
    renderPanel(DOC)
    fireEvent.click(screen.getByTestId('doc-property-type-count'))
    fireEvent.click(screen.getByTestId('doc-property-type-option-count-text'))
    expect(panelDoc()).toContain('count: "12"') // text that looks like a number is quoted so it stays text
    expect(screen.getByTestId('doc-property-count')).toHaveAttribute('data-type', 'text')

    fireEvent.click(screen.getByTestId('doc-property-type-title'))
    fireEvent.click(screen.getByTestId('doc-property-type-option-title-number'))
    expect(panelDoc()).toContain('\ntitle:\n') // "Hello" is not a number: dropped
    expect(screen.getByTestId('doc-property-title')).toHaveAttribute('data-type', 'number') // …but the number editor stays
    fireEvent.change(screen.getByTestId('doc-property-input-title'), { target: { value: '5' } })
    expect(panelDoc()).toContain('\ntitle: 5\n')
    expect(screen.getByTestId('doc-property-title')).toHaveAttribute('data-type', 'number')

    fireEvent.click(screen.getByTestId('doc-property-type-link'))
    fireEvent.click(screen.getByTestId('doc-property-type-option-link-tags'))
    expect(panelDoc()).toContain('link: [https://weft.dev/a]')
  })

  it('removes a property (block lists included) and drops the YAML fences with the last one', () => {
    renderPanel(DOC)
    fireEvent.click(screen.getByTestId('doc-property-remove-link'))
    expect(panelDoc()).not.toContain('link:')
    expect(panelDoc()).toContain('icon: 📘')
    cleanup()

    renderPanel(['---', 'status: x', '---', '', '# Body'].join('\n'))
    fireEvent.click(screen.getByTestId('doc-property-remove-status'))
    expect(panelDoc()).toBe('# Body')
    expect(screen.getByTestId('doc-properties')).toHaveAttribute('data-state', 'empty')
  })

  it('collapses to its header, shows structured YAML read-only, and offers no editing when read-only', () => {
    renderPanel(['---', 'author:', '  name: Ada', 'status: draft', '---', '', 'x'].join('\n'))
    expect(screen.getByTestId('doc-property-value-author')).toHaveAttribute('data-type', 'structured')
    expect(screen.getByTestId('doc-property-type-author')).toBeDisabled()
    fireEvent.click(screen.getByTestId('doc-properties-toggle'))
    expect(screen.getByTestId('doc-properties')).toHaveAttribute('data-state', 'collapsed')
    expect(screen.queryByTestId('doc-properties-rows')).toBeNull()
    expect(screen.getByTestId('doc-properties-count')).toHaveTextContent('2')
    fireEvent.click(screen.getByTestId('doc-properties-toggle'))
    expect(screen.getByTestId('doc-properties-rows')).toBeInTheDocument()
    cleanup()

    renderPanel(DOC, { readOnly: true })
    expect(screen.queryByTestId('doc-properties-add')).toBeNull()
    expect(screen.queryByTestId('doc-property-remove-title')).toBeNull()
    expect(screen.getByTestId('doc-property-input-title')).toBeDisabled()
    expect(screen.getByTestId('doc-property-type-title')).toBeDisabled()
    cleanup()
    const { container } = render(<PanelHarness initial="# no props" calls={[]} readOnly />)
    expect(container.querySelector('[data-testid="doc-properties"]')).toBeNull()
  })
})

describe('Lane B file budget', () => {
  it('keeps every new or reworked editor file within the 400-line .tsx budget (m18VisualCraft enforces it repo-wide)', () => {
    const files = [
      'LiveMarkdownEditor',
      'LiveBlockEditor',
      'LiveRichBlock',
      'LiveRichContent',
      'LiveLinkPopover',
      'LiveRenderedBlock',
      'DocumentPropertiesPanel',
      'PropertyValueEditors',
      'WeftMarkdownBlocks',
      'WeftMarkdownInline',
      'MarkdownSlashMenu',
      // M19 Wave 2A
      'MarkdownMath',
      'MarkdownSvgBlock',
      'MarkdownGenerativeUiBlock',
      'GenerativeUiParts',
      'HtmlPreviewFrame',
      'MarkdownEmbedFrame',
      'MarkdownVideoEmbed',
    ]
    for (const name of files) {
      const lines = (readFileSync(`src/components/markdown/${name}.tsx`, 'utf8') as string).split('\n').length
      expect(lines, `${name}.tsx`).toBeLessThanOrEqual(400)
    }
  })
})

// ---------------------------------------------------------------------------
// M19 Wave 2A — LaTeX must survive the rich editor byte for byte
// ---------------------------------------------------------------------------
describe('LiveMarkdownEditor · LaTeX and prices through the rich surface', () => {
  const DOC = 'Euler $e^{i\\pi}+1=0$ costs $19.99 or \\$5, and $a*b + c*d$'

  beforeEach(() => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => jsonResponse({ items: [] }))
  })

  it('shows formulas as atoms that remember their source, and leaves a price as ordinary text', () => {
    renderLive(DOC)
    fireEvent.click(screen.getByTestId('live-md-block-0'))
    const host = richHost()
    expect(Array.from(host.querySelectorAll('[data-md-atom]')).map((a) => a.getAttribute('data-md-src'))).toEqual([
      '$e^{i\\pi}+1=0$',
      '\\$',
      '$a*b + c*d$',
    ])
    expect(textNodeOf(host, '19.99').nodeValue).toContain('costs $19.99 or ')
    expect(docOf()).toBe(DOC) // opening the surface is not an edit
  })

  it('typing around formulas, prices and the \\$ escape rewrites only what was typed', () => {
    renderLive(DOC)
    fireEvent.click(screen.getByTestId('live-md-block-0'))
    const host = richHost()
    const mid = textNodeOf(host, '19.99')
    mid.nodeValue = (mid.nodeValue ?? '').replace('or ', 'or really ')
    fireEvent.input(host)
    expect(docOf()).toBe('Euler $e^{i\\pi}+1=0$ costs $19.99 or really \\$5, and $a*b + c*d$')
    const head = textNodeOf(host, 'Euler')
    head.nodeValue = 'Hello Euler '
    fireEvent.input(host)
    expect(docOf()).toBe('Hello Euler $e^{i\\pi}+1=0$ costs $19.99 or really \\$5, and $a*b + c*d$')
  })

  it('opens a formula that is typeset (KaTeX loaded) without changing the document, and ⌘E shows the raw TeX', async () => {
    renderLive('Say $x^2$ now')
    await waitFor(() => expect(document.querySelector('[data-testid="weft-math-inline"] .katex')).not.toBeNull(), { timeout: 8000 })
    fireEvent.click(screen.getByTestId('live-md-block-0'))
    expect(docOf()).toBe('Say $x^2$ now')
    fireEvent.keyDown(richHost(), { key: 'e', metaKey: true })
    expect((screen.getByTestId('live-md-block-textarea') as HTMLTextAreaElement).value).toBe('Say $x^2$ now')
    expect(useUndoStore.getState().past).toHaveLength(0)
  })

  it('preserves ordered list start attribute across interrupted items and names the wrap switch', () => {
    const md = ['1. First', '', '- sub', '', '2. Second', '', '```json', '{"a": 1}', '```'].join('\n')
    render(<WeftMarkdown content={md} />)
    const ols = Array.from(document.querySelectorAll('ol'))
    expect(ols).toHaveLength(2)
    expect(ols[0]).not.toHaveAttribute('start')
    expect(ols[1]).toHaveAttribute('start', '2')
    expect(screen.getByTestId('weft-code-wrap-btn')).toHaveAccessibleName(/换行|wrap/i)
  })
})
