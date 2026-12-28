import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { setStudioLocale } from '../i18n'
import { AgentLost } from './AgentLost'
import { ErrorBoundary } from './ErrorBoundary'

afterEach(() => {
  cleanup()
  setStudioLocale('zh-CN')
})

function BrokenView(): ReactNode {
  throw new Error('secret upstream path /private/workspace')
}

describe('ErrorBoundary', () => {
  it('keeps exception details out of the localized recovery surface', () => {
    setStudioLocale('en')
    render(
      <ErrorBoundary>
        <BrokenView />
      </ErrorBoundary>,
    )

    expect(
      screen.getByRole('heading', { name: 'Weft could not render this view' }),
    ).toBeInTheDocument()
    expect(
      screen.getByText(
        'Your local vault data is safe. Try rendering this view again or reload Weft.',
      ),
    ).toBeInTheDocument()
    expect(screen.queryByText(/secret upstream path/)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(screen.getByText('Weft could not render this view')).toBeInTheDocument()
  })

  it('leaves what stands beside it alone and shows a small notice where a card would be too much', () => {
    setStudioLocale('zh-CN')
    let broken = true
    const Fragile = () => (broken ? <BrokenView /> : <p>又好了</p>)
    render(
      <>
        <p>页面</p>
        <ErrorBoundary fallback={(again) => <AgentLost onAgain={again} />}>
          <Fragile />
        </ErrorBoundary>
      </>,
    )

    expect(screen.getByText('页面')).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('Agent 这里出错了，页面不受影响。')
    broken = false
    fireEvent.click(screen.getByRole('button', { name: '重新打开' }))
    expect(screen.getByText('又好了')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('forgets the error on the way to another page', () => {
    const at = (path: string) => (
      <ErrorBoundary resetKey={path}>{path === '/broken' ? <BrokenView /> : <p>{path}</p>}</ErrorBoundary>
    )
    const { rerender } = render(at('/broken'))
    expect(screen.getByRole('heading')).toBeInTheDocument()
    rerender(at('/library'))
    expect(screen.getByText('/library')).toBeInTheDocument()
  })
})
