import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setStudioLocale } from '../../../i18n'
import { DocumentStage } from './DocumentStage'

beforeEach(() => setStudioLocale('zh-CN'))
afterEach(() => { cleanup(); vi.useRealTimers() })

describe('A saved page while it loads', () => {
  it('says a page is loading until it has, offers a new tab when that takes long, and then gets out of the way', () => {
    vi.useFakeTimers()
    render(
      <DocumentStage
        src="/api/v1/vault/assets/ast_demo/content"
        mime="text/html"
        mediaKind="interactive"
        title="Demo Interactive"
      />,
    )

    expect(screen.getByRole('status')).toHaveTextContent('加载中')
    expect(within(screen.getByRole('status')).queryByRole('link')).not.toBeInTheDocument()

    act(() => {
      vi.advanceTimersByTime(5900)
    })
    expect(screen.getByRole('status')).toHaveTextContent('加载中')
    act(() => {
      vi.advanceTimersByTime(200)
    })
    const slow = screen.getByRole('status')
    expect(slow).toHaveTextContent('比平时慢')
    expect(within(slow).getByRole('link', { name: '新标签打开' })).toHaveAttribute('href', '/api/v1/vault/assets/ast_demo/content')

    fireEvent.load(screen.getByTitle('Demo Interactive'))
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })
})
