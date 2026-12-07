import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { host } from '../../host'
import { setStudioLocale } from '../../i18n'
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

    // Lightweight diagram edge chip + source line (without 5.3 MiB mermaid dependency)
    expect(screen.getAllByText('Monetized').length).toBeGreaterThanOrEqual(2)

    // Code block copy
    fireEvent.click(screen.getAllByTestId('weft-code-copy-btn')[0])
    expect(copySpy).toHaveBeenCalled()

    // Collapsible TOC
    fireEvent.click(screen.getByTestId('weft-md-toc-toggle'))
    expect(screen.getByTestId('weft-md-toc')).toHaveTextContent('设计规范')
    expect(screen.getByTestId('weft-md-toc')).toHaveTextContent('交付清单')

    // 3-mode toggle: Rendered -> Source -> Split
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
})
