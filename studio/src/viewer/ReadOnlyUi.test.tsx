
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { ShareMarkdown } from './markdown'
import { WeftMarkdown } from '../components/markdown/WeftMarkdown'

const json = (data: unknown) => ['```weft-ui', JSON.stringify(data), '```'].join('\n')
const doc = [
  '## 交付',
  '<Checklist title="打样"><Item label="核对蓝版" checked="true"/><Item label="校样" checked="false"/></Checklist>',
  '~~~intelligent-ui',
  '<SelectList title="纸张"><Option value="a" label="未选用纸"/><Option value="b" label="铜版纸" selected /></SelectList>',
  '~~~',
  json([
    { kind: 'metrics', title: '批次', items: [{ label: '份数', value: 160 }] },
    { kind: 'bar-chart', unit: '份', bars: [{ label: '留样', value: 3 }] },
    { kind: 'comparison', columns: ['A3', 'A4'], rows: [['单价', '20', '15']] },
    { kind: 'timeline', steps: [{ title: '装车', status: 'done' }] },
    { kind: 'cards', items: [{ title: '材料', body: '环保油墨' }] },
    { kind: 'callout', tone: 'star', body: '小心轻放' },
    {
      kind: 'asset-compare', title: '备选版式', differencesOnly: true,
      items: ['竖版', '横版', '未选图稿'].map((title, i) => ({
        id: 'private_' + i, title, tags: ['相同标签'], media: 'image', stage: 'spark', rating: i,
        url: 'https://example.org/private.png', action: 'send',
      })),
    },
  ]),
].join('\n')

afterEach(() => { cleanup(); vi.restoreAllMocks() })

it.each(['studio', 'offline'])('shows all nine result types in %s without active UI, retrieval or source', mode => {
  const request = vi.spyOn(globalThis, 'fetch')
  const { container } = render(mode === 'studio'
    ? <WeftMarkdown uiMode="readonly" content={doc} showToolbar defaultMode="source" />
    : <ShareMarkdown content={doc} />)
  expect(container.querySelectorAll('[data-result-kind]')).toHaveLength(9)
  for (const label of ['核对蓝版', '校样', '铜版纸', '160', '留样', '单价', '装车', '环保油墨', '小心轻放', '竖版', '横版']) {
    expect(container.textContent).toContain(label)
  }
  expect(container.textContent).not.toMatch(/未选|相同标签|private_|https:|<Option|<Item|weft-ui/)
  expect(container.querySelector('a,button,select,textarea,input,[contenteditable],script,iframe,img')).toBeNull()
  expect(request).not.toHaveBeenCalled()
})

it.each([
  '```mdx\n<Callout title="工作中">',
  '<Checklist><Item label="未完成"',
  '```intelligent-ui\n<RemoteRequest url="https://example.org" />\n```',
  '```weft-ui\n{"kind":"asset-compare","items":[]}\n```',
])('gives a static fallback for malformed results, even offline (%s)', content => {
  const { container } = render(<ShareMarkdown content={content} locale="en" />)
  expect(screen.getByRole('note')).toHaveTextContent('This block could not be displayed')
  expect(container.textContent).not.toMatch(/<|https:|weft-ui|asset-compare/)
  expect(container.querySelector('button,iframe,img,pre,script')).toBeNull()
})

it('leaves code samples literal and renders no HTML from generated text', () => {
  const code = '````tsx example.tsx\n<Checklist title="Sample"/>\n````'
  const { container } = render(<ShareMarkdown content={[code, json({ kind: 'callout', body: '<img src="bad" onerror="alert(1)"> ' })].join('\n')} />)
  expect(container.querySelector('pre')).toHaveTextContent('Checklist')
  expect(container.querySelector('img,script')).toBeNull()
  expect(container.querySelector('[data-result-kind="callout"]')).toHaveTextContent('<img')
})
