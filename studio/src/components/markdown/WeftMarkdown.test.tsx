import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { host } from '../../host'
import { setStudioLocale } from '../../i18n'
import { replaceSourceBlock, splitMarkdownIntoSourceBlocks } from './liveMarkdownBlocks'
import { toggleMarkdownTaskAtLine } from './markdownBlocks'
import { formatReadableWeftRef, parseInlineWeftTokens } from './markdownTokens'
import { detectMentionTrigger } from './mentionSources'
import { WeftMarkdown } from './WeftMarkdown'

beforeEach(() => {
  setStudioLocale('zh-CN')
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
