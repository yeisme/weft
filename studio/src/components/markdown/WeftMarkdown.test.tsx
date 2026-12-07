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
  '## 角色设定',
  '主角 {{character_name}} 身穿深绿风衣，参考资产 weft://asset/ast_lin_01。',
  '',
  '> [!TIP] 使用 35mm 变形镜头保持雨夜反光。',
  '',
  '## 场次清单',
  '| 镜号 | 景别 | 状态 |',
  '| --- | --- | --- |',
  '| S01 | 特写 | ~~草稿~~ 定稿 |',
  '',
  '- [x] 角色身份锁',
  '- [ ] 音频配音',
  '',
  '```json',
  '{"lens": "35mm", "subject": "{{character_name}}"}',
  '```',
].join('\n')

describe('WeftMarkdown darkroom rendering engine', () => {
  it('renders GFM tables, task lists, GitHub alerts, clickable {{var}} pills, weft://asset/ chips, TOC & 3-mode toggle', async () => {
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

    // Clickable {{variable}} pill
    const varPill = screen.getByTestId('weft-var-pill-character_name')
    expect(varPill).toHaveTextContent('{{character_name}}')
    fireEvent.click(varPill)
    expect(onVarClick).toHaveBeenCalledWith('character_name')

    // Inline weft://asset/<id> thumbnail badge
    const assetChip = screen.getByTestId('weft-asset-chip-ast_lin_01')
    expect(assetChip).toHaveTextContent('ast_lin_01')
    fireEvent.click(assetChip)
    expect(onAssetClick).toHaveBeenCalledWith('ast_lin_01')

    // GitHub Alert callout [!TIP]
    expect(screen.getByTestId('weft-alert-tip')).toHaveTextContent('35mm 变形镜头')

    // GFM table & strikethrough
    expect(screen.getByText('S01')).toBeInTheDocument()
    expect(screen.getByText('草稿').tagName.toLowerCase()).toBe('del')

    // Code block copy
    fireEvent.click(screen.getByTestId('weft-code-copy-btn'))
    expect(copySpy).toHaveBeenCalled()

    // Collapsible TOC
    fireEvent.click(screen.getByTestId('weft-md-toc-toggle'))
    expect(screen.getByTestId('weft-md-toc')).toHaveTextContent('角色设定')
    expect(screen.getByTestId('weft-md-toc')).toHaveTextContent('场次清单')

    // 3-mode toggle: Rendered -> Source -> Split
    fireEvent.click(screen.getByTestId('weft-md-mode-source'))
    expect(screen.getByTestId('weft-md-source')).toBeInTheDocument()
    expect(screen.queryByTestId('weft-md-rendered')).toBeNull()

    fireEvent.click(screen.getByTestId('weft-md-mode-split'))
    expect(screen.getByTestId('weft-md-rendered')).toBeInTheDocument()
    expect(screen.getByTestId('weft-md-source')).toBeInTheDocument()
  })
})
