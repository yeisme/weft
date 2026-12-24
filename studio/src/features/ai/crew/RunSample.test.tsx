import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { setStudioLocale } from '../../../i18n'
import { createStudioQueryClient } from '../../../state/queryClient'
import { RunSample } from './RunSample'

describe('run sample', () => {
  it('identifies itself as sample data', () => {
    setStudioLocale('en')
    render(<QueryClientProvider client={createStudioQueryClient()}><RunSample /></QueryClientProvider>)
    expect(screen.getByTestId('run-sample')).toHaveTextContent('Sample data. No agent is running.')
  })
})
