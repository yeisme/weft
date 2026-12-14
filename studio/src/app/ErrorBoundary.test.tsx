import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { setStudioLocale } from '../i18n'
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
})
