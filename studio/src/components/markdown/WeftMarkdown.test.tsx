import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { host } from '../../host'
import { setStudioLocale } from '../../i18n'
import { toggleMarkdownTaskAtLine } from './markdownBlocks'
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
})
