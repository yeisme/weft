import { fireEvent, render, screen } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'vitest'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { BilingualBar } from './BilingualBar'

describe('BilingualBar recovery', () => {
  it('shows retry when translation versions are unavailable', () => {
    setStudioLocale('en')
    const retry = vi.fn()
    render(
      <QueryClientProvider client={createStudioQueryClient()}>
        <BilingualBar
        entityType="project"
        entityId="project-1"
        activeView="original"
        onChangeView={vi.fn()}
        translations={[]}
        dataUnavailable
        onRetryData={retry}
        />
      </QueryClientProvider>,
    )
    expect(screen.getByTestId('bilingual-data-error')).toHaveTextContent('Translation versions are unavailable right now.')
    fireEvent.click(screen.getByTestId('bilingual-data-retry'))
    expect(retry).toHaveBeenCalledTimes(1)
  })
})
