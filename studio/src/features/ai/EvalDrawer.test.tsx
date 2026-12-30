import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { daemon, json, renderAt } from '../../test/library'
import { openReviews } from '../../api/endpoints/eval'
import { EvalSurface } from './EvalDrawer'
import { TemplatesPage } from '../playbook/TemplatesPage'
import { setStudioLocale } from '../../i18n'
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

it('compares changes and sends the reason with the rejection', async () => {
  setStudioLocale('zh-CN')
  const item = {
    id: 'ev_one',
    title: '脚本',
    tier: 'L2',
    status: 'pending',
    preview: { before_text: 'old', after_text: 'new' },
    blast_radius: { scope: 'docs' },
    judge: { fast_passed: true, fast_attempts: 1 },
  }
  const server = daemon({
    answer: ({ url }) => {
      if (url.endsWith('/summary')) return json({ latest: 'ev_one', pending: 1 })
      if (url.endsWith('/runs')) return json({ items: [item] })
      if (url.endsWith('/decide')) return json({ ...item, status: 'rejected' })
    },
  })
  renderAt('/build', <EvalSurface />)
  act(() => {
    openReviews()
  })
  expect(await screen.findByText('脚本')).toBeVisible()
  expect(screen.getByLabelText('修改前后')).toHaveTextContent('old')
  fireEvent.click(screen.getByText('拒绝并记住偏好'))
  fireEvent.change(screen.getByLabelText('偏好'), { target: { value: '套话' } })
  fireEvent.click(screen.getByText('确认并记住'))
  await waitFor(() =>
    expect(server.writes()).toContainEqual({
      method: 'POST',
      url: '/api/v1/eval/approvals/ev_one/decide',
      body: { action: 'reject', preference: '套话', kind: 'avoid', scope: 'docs' },
    }),
  )
})
it('creates a board from the Playbook and offers undo', async () => {
  setStudioLocale('zh-CN')
  daemon({
    answer: ({ url }) => {
      if (url === '/api/v1/templates')
        return json({
          items: [
            {
              id: 'storyboard',
              kind: 'board',
              title: '三镜头',
              source: 'builtin',
              payload: { nodes: [{ x: 0, y: 0, w: 200, h: 200 }] },
            },
          ],
        })
      if (url.endsWith('/instantiate')) return json({ board_id: 'board1', change_id: 'one' })
    },
  })
  renderAt('/playbook?drawer=templates', <TemplatesPage />)
  fireEvent.click(await screen.findByText('三镜头'))
  fireEvent.click(screen.getByText('使用此模板'))
  expect(await screen.findByText('撤销')).toBeVisible()
  expect(screen.getByText('打开')).toHaveAttribute('href', '/tasks?board=board1')
})

it('shows a late edit immediately and lets the reader restore all context', async () => {
  setStudioLocale('zh-CN')
  const prefix = Array.from({ length: 80 }, (_, i) => 'line-' + i).join('\n')
  const item = {
    id: 'ev_long',
    title: '长文',
    tier: 'L2',
    status: 'pending',
    preview: { before_text: prefix + '\nold', after_text: prefix + '\nupdated' },
    blast_radius: { scope: 'docs' },
    judge: { fast_passed: true, fast_attempts: 1 },
  }
  daemon({
    answer: ({ url }) => {
      if (url.endsWith('/summary')) return json({ latest: item.id, pending: 1 })
      if (url.endsWith('/runs')) return json({ items: [item] })
    },
  })
  renderAt('/build', <EvalSurface />)
  act(() => {
    openReviews()
  })
  const diff = await screen.findByLabelText('修改前后')
  expect(diff).toHaveTextContent('updated')
  expect(diff).not.toHaveTextContent('line-30')
  expect(screen.getByText('采用')).toHaveClass('weft-button')
  fireEvent.click(screen.getByText('查看完整差异'))
  expect(diff).toHaveTextContent('line-30')
})

it('keeps watch rows adjacent and asks before removing a binding', async () => {
  setStudioLocale('zh-CN')
  const { WatchSkills } = await import('./WatchSkills')
  const server = daemon({
    answer: ({ url, method }) => {
      if (url.endsWith('/watch-skills'))
        return json({
          items: ['a', 'b'].map((id) => ({
            id,
            enabled: true,
            trigger_kind: 'folder_ingest',
            delivery_mode: 'inbox_suggestion',
          })),
        })
      if (method === 'DELETE') return json({})
      return json({ items: [] })
    },
  })
  renderAt('/settings/skills', <WatchSkills readOnly={false} />)
  const remove = await screen.findAllByText('移除')
  expect(document.querySelectorAll('.weft-line + .weft-line')).toHaveLength(1)
  fireEvent.click(remove[0])
  fireEvent.click(await screen.findByText('取消'))
  expect(server.writes()).toHaveLength(0)
})
