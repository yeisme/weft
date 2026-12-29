import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { setStudioLocale } from '../../i18n'
import { WeftMarkdown } from './WeftMarkdown'
import { parseWeftUiStreaming, repairPartialJson } from './generativeUiSpec'
import { parseMdxUiStreaming, stripMdxUiToPlainText } from './mdxGenerativeUi'

afterEach(() => {
  act(() => {
    setStudioLocale('en')
  })
})

describe('repairPartialJson & parseWeftUiStreaming', () => {
  it('repairs truncated JSON objects and arrays mid-stream', () => {
    const partial = '{"type":"metrics","title":"Q4","items":[{"label":"Revenue","value":"$1.2M","delta":"+12%"},{"label":"Churn"'
    const repaired = repairPartialJson(partial)
    expect(repaired).not.toBeNull()
    expect(() => JSON.parse(repaired!)).not.toThrow()

    const parsed = parseWeftUiStreaming(partial, true)
    expect(parsed.ok).toBe(true)
    if (parsed.ok) {
      expect(parsed.streaming).toBe(true)
      expect(parsed.specs).toHaveLength(1)
      expect(parsed.specs[0].kind).toBe('metrics')
      if (parsed.specs[0].kind === 'metrics') {
        expect(parsed.specs[0].items[0]).toMatchObject({ label: 'Revenue', value: '$1.2M', delta: '+12%' })
      }
    }
  })

  it('progressively renders completed weft-ui items live before closing fence arrives', () => {
    const partialFence =
      '```weft-ui\n{"type":"metrics","title":"Live KPI","items":[{"label":"ARR","value":"$4.2M","delta":"+18%"},{"label":"NRR","val'
    render(<WeftMarkdown streaming content={partialFence} showToolbar={false} hideMeta />)

    const block = screen.getByTestId('weft-ui-block')
    expect(within(block).getByTestId('weft-ui-render')).toHaveAttribute('data-streaming', 'true')
    expect(within(block).getByTestId('weft-ui-metrics')).toHaveTextContent('ARR')
    expect(within(block).getByTestId('weft-ui-metrics')).toHaveTextContent('$4.2M')
    expect(within(block).getByTestId('mdx-ui-streaming-shimmer')).toBeInTheDocument()
    expect(within(block).getByTestId('weft-ui-streaming')).toBeInTheDocument()
  })

  it('supports interactive checklist and select-list specs inside weft-ui', () => {
    const doc = [
      '```weft-ui',
      JSON.stringify([
        {
          type: 'checklist',
          title: 'Launch Checklist',
          items: [
            { label: 'Audit tokens', checked: true },
            { label: 'Verify contrast', checked: false },
          ],
        },
        {
          type: 'select-list',
          title: 'Target Style',
          options: [
            { value: 'card', label: 'Unified Swiss Card', badge: 'Recommended', description: 'Crisp single-surface card rhythm', selected: true },
            { value: 'tactile', label: 'Tactile Paper', badge: 'Classic', description: 'Warm paper elevation' },
          ],
        },
      ]),
      '```',
    ].join('\n')

    render(<WeftMarkdown content={doc} showToolbar={false} hideMeta />)

    const checklist = screen.getByTestId('weft-ui-checklist')
    expect(checklist).toHaveTextContent('1 / 2')
    fireEvent.click(within(checklist).getAllByRole('checkbox')[1])
    expect(checklist).toHaveTextContent('2 / 2')

    // A few choices are all in sight, each with what it means.
    const select = screen.getByTestId('weft-ui-select-list')
    expect(within(select).getByRole('radio', { name: /Unified Swiss Card/ })).toBeChecked()
    expect(within(select).getByTestId('weft-ui-select-detail')).toHaveTextContent('Crisp single-surface card rhythm')
    fireEvent.click(within(select).getByRole('radio', { name: /Tactile Paper/ }))
    expect(within(select).getByRole('radio', { name: /Tactile Paper/ })).toBeChecked()
    expect(within(select).getByTestId('weft-ui-select-detail')).toHaveTextContent('Warm paper elevation')
  })

  it('picks from a list when there are more choices than fit in sight', () => {
    const options = Array.from({ length: 7 }, (_, i) => ({ value: `v${i}`, label: `Choice ${i}`, description: `About ${i}` }))
    render(<WeftMarkdown content={['```weft-ui', JSON.stringify({ type: 'select-list', title: 'Pick', options }), '```'].join('\n')} showToolbar={false} hideMeta />)
    const select = screen.getByTestId('weft-ui-select-list')
    expect(within(select).queryByRole('radio')).toBeNull()
    fireEvent.click(within(select).getByTestId('weft-ui-select-trigger'))
    fireEvent.click(within(screen.getByTestId('weft-ui-select-menu')).getByRole('option', { name: /Choice 4/ }))
    expect(within(select).getByTestId('weft-ui-select-detail')).toHaveTextContent('About 4')
  })
})

describe('MDX Intelligent UI streaming renderer', () => {
  it('streams inline top-level MDX JSX components progressively as tokens arrive', () => {
    const chunk1 = '<MetricGrid title="Studio Health">\n  <Metric label="Pass Rate" value="99.4%" delta="+1.2%" />\n  <Metric label="Latency"'
    const { rerender } = render(<WeftMarkdown streaming content={chunk1} showToolbar={false} hideMeta />)

    expect(screen.getByTestId('mdx-ui-block')).toBeInTheDocument()
    expect(screen.getByTestId('mdx-ui-render')).toHaveAttribute('data-streaming', 'true')
    expect(screen.getByTestId('weft-ui-metrics')).toHaveTextContent('Pass Rate')
    expect(screen.getByTestId('weft-ui-metrics')).toHaveTextContent('99.4%')
    expect(screen.getByTestId('mdx-ui-streaming-shimmer')).toHaveTextContent('Latency')
    expect(screen.queryByTestId('mdx-ui-source')).toBeNull()

    const complete = [
      '<MetricGrid title="Studio Health">',
      '  <Metric label="Pass Rate" value="99.4%" delta="+1.2%" />',
      '  <Metric label="Latency" value="42ms" delta="-8ms" trend="up" />',
      '</MetricGrid>',
    ].join('\n')
    rerender(<WeftMarkdown content={complete} showToolbar={false} hideMeta />)

    expect(screen.getByTestId('mdx-ui-render')).toHaveAttribute('data-streaming', 'false')
    expect(screen.getByTestId('weft-ui-metrics')).toHaveTextContent('Latency')
    expect(screen.getByTestId('weft-ui-metrics')).toHaveTextContent('42ms')
    expect(screen.queryByTestId('mdx-ui-streaming-shimmer')).toBeNull()
  })

  it('renders fenced ```mdx-ui blocks including SelectList, Timeline, BarChart, and Callout', () => {
    act(() => {
      setStudioLocale('zh-CN')
    })
    const mdxDoc = [
      '```mdx-ui',
      '<SelectList title="选择部署环境" description="下拉选择目标运行环境">',
      '  <Option value="local" label="本机工作站" badge="默认" description="127.0.0.1:17788 零延迟" selected />',
      '  <Option value="air" label="Air 算力机" badge="远程" description="通过 SSH 隧道安全转发" />',
      '</SelectList>',
      '<Timeline title="交付里程碑">',
      '  <Step title="全局卡片统一" status="done" date="Day 1">清除折角与左侧彩条</Step>',
      '  <Step title="MDX 流式渲染" status="active" date="Day 2">支持增量解析与下拉列表</Step>',
      '</Timeline>',
      '<Callout tone="ok" title="安全沙箱">零 eval、纯声明式主题令牌组件。</Callout>',
      '```',
    ].join('\n')

    render(<WeftMarkdown content={mdxDoc} showToolbar={false} hideMeta />)
    expect(screen.getByTestId('mdx-ui-block')).toHaveAccessibleName('选择部署环境')
    expect(screen.getByTestId('mdx-ui-block')).not.toHaveTextContent('MDX 智能 UI')
    expect(screen.getByTestId('weft-ui-select-list')).toHaveTextContent('本机工作站')
    expect(screen.getByTestId('weft-ui-timeline')).toHaveTextContent('全局卡片统一')
    expect(screen.getByTestId('weft-ui-callout')).toHaveTextContent('零 eval')

    // Source toggle works cleanly
    fireEvent.click(screen.getByTestId('mdx-ui-toggle-source'))
    expect(screen.getByTestId('mdx-ui-source')).toHaveTextContent('<SelectList')
  })

  it('stays completely XSS-safe and strips readable text for plain-text copy', () => {
    const xssMdx = '<Callout tone="danger" title="<img src=x onerror=alert(1)>"><script>evil()</script>Safe text</Callout>'
    const parsed = parseMdxUiStreaming(xssMdx, false)
    expect(parsed.ok).toBe(true)

    render(<WeftMarkdown content={xssMdx} showToolbar={false} hideMeta />)
    const block = screen.getByTestId('mdx-ui-block')
    expect(block.querySelector('img, script')).toBeNull()
    expect(block).toHaveTextContent('<img src=x onerror=alert(1)>')

    const plain = stripMdxUiToPlainText('<MetricGrid title="Summary"><Metric label="Users" value="1,200" delta="+5%" /></MetricGrid>')
    expect(plain).toContain('Summary')
    expect(plain).toContain('Users: 1,200 (+5%)')
  })
})
