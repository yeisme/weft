import { useState } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, createEvent, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { host } from '../../host'
import { formatTranslation, setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { useAudioPlayerStore } from '../../state/audioPlayerStore'
import { useUIStore } from '../../state/ui'
import { useUndoStore } from '../../state/undoStore'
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
import { WeftMarkdown } from './WeftMarkdown'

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
  '核心变量 {{theme_name}} 使用暖白纸感，参考视觉资产 weft://asset/ast_ui_01。',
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
      expect(preview).toHaveTextContent('项目')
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
    expect(buildSlashItems(tZh)).toHaveLength(13)
    expect(ids('heading')).toEqual(['h1', 'h2', 'h3'])
    expect(ids('标题')).toEqual(['h1', 'h2', 'h3'])
    expect(ids('表格')).toEqual(['table'])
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

describe('LiveMarkdownEditor: / slash menu, selection bubble, block gutter and unified undo', () => {
  beforeEach(() => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => jsonResponse({ items: [] }))
    useUIStore.setState({ floatingComposerOpen: false, agentContextPrompt: null, toasts: [] })
  })

  it('opens the / menu at line start, navigates by keyboard, filters, closes on Esc and inserts blocks', async () => {
    renderLive('# 标题\n\n正文')
    fireEvent.click(screen.getByTestId('live-md-add-block'))
    const ta = screen.getByTestId('live-md-block-textarea') as HTMLTextAreaElement

    fireEvent.change(ta, { target: { value: '/' } })
    const menu = await screen.findByTestId('markdown-slash-menu')
    expect(within(menu).getAllByRole('option')).toHaveLength(13)
    expect(screen.getByTestId('slash-option-h1')).toHaveAttribute('aria-selected', 'true')

    fireEvent.keyDown(ta, { key: 'ArrowDown' })
    expect(screen.getByTestId('slash-option-h2')).toHaveAttribute('aria-selected', 'true')
    fireEvent.keyDown(ta, { key: 'ArrowUp' })
    fireEvent.keyDown(ta, { key: 'ArrowUp' })
    expect(screen.getByTestId('slash-option-asset')).toHaveAttribute('aria-selected', 'true')
    fireEvent.keyDown(ta, { key: 'ArrowDown' })
    fireEvent.keyDown(ta, { key: 'ArrowDown' })
    fireEvent.keyDown(ta, { key: 'Enter' })
    expect(ta.value).toBe('## ')
    expect(screen.queryByTestId('markdown-slash-menu')).toBeNull()

    // zh keyword filter, then Esc only closes the menu (the block stays in edit mode)
    fireEvent.change(ta, { target: { value: '/表格' } })
    await waitFor(() => expect(within(screen.getByTestId('markdown-slash-menu')).getAllByRole('option')).toHaveLength(1))
    fireEvent.keyDown(ta, { key: 'Escape' })
    expect(screen.queryByTestId('markdown-slash-menu')).toBeNull()
    expect(screen.getByTestId('live-md-block-textarea')).toBeInTheDocument()

    // no match → friendly empty state, and Enter must not insert (or finish editing)
    fireEvent.change(ta, { target: { value: '/zzzz' } })
    expect(await screen.findByTestId('markdown-slash-empty')).toHaveTextContent('没有匹配的块')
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
    fireEvent.click(screen.getByTestId('live-md-add-block'))
    const ta = screen.getByTestId('live-md-block-textarea') as HTMLTextAreaElement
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
    fireEvent.click(screen.getByTestId('live-md-block-0'))
    const ta = screen.getByTestId('live-md-block-textarea') as HTMLTextAreaElement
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
    const ta = screen.getByTestId('live-md-block-textarea') as HTMLTextAreaElement
    expect(screen.getByTestId('live-md-active-new')).toBeInTheDocument()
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
    fireEvent.click(screen.getByTestId('live-md-block-0'))
    const ta = screen.getByTestId('live-md-block-textarea') as HTMLTextAreaElement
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
    fireEvent.click(screen.getByTestId('live-md-block-0'))
    fireEvent.change(screen.getByTestId('live-md-block-textarea'), { target: { value: '# 标题2' } })
    expect(useUndoStore.getState().past[0].coalesceKey).toMatch(/^md:prj_x:block-0$/)
    owned.unmount()
    expect(useUndoStore.getState().past).toHaveLength(1)

    renderLive('# 只读', { readOnly: true })
    expect(screen.queryByTestId('md-block-handle-0')).toBeNull()
    expect(screen.queryByTestId('live-md-add-block')).toBeNull()
    fireEvent.click(screen.getByTestId('live-md-block-0'))
    expect(screen.queryByTestId('live-md-block-textarea')).toBeNull()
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
    expect(strip).toHaveTextContent('0:00 / 1:30')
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
    expect(strip).toHaveTextContent('未知艺人')
    fireEvent.click(screen.getByTestId('weft-audio-play-ast_unknown_audio'))
    expect(useAudioPlayerStore.getState().currentTrack()?.audio_url).toContain('/assets/ast_unknown_audio/')
  })
})
