import { QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { setStudioLocale } from '../i18n'
import { createStudioQueryClient, queryKeys } from '../state/queryClient'
import { VaultOverviewPanel } from './VaultOverviewPanel'

it('filters by exact palette colours, tag and media kind without merging similar colours', () => {
  setStudioLocale('en')
  const client = createStudioQueryClient()
  client.setQueryData(queryKeys.vaultFacets, {
    total: 4, by_media_kind: { video: 1, audio: 3 },
    tags: [{ value: 'tag:poster', count: 2 }], top_colors: ['#112233', '#112234', 'bad', '#112234'],
  })
  const color = vi.fn()
  const kind = vi.fn()
  const tag = vi.fn()
  render(
    <QueryClientProvider client={client}>
      <VaultOverviewPanel onFilterByColor={color} onFilterByKind={kind} onFilterByTag={tag} />
    </QueryClientProvider>,
  )
  expect(screen.queryByRole('button', { name: 'bad' })).toBeNull()
  expect(screen.getByRole('button', { name: '#112233' })).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: '#112234' }))
  fireEvent.click(screen.getByRole('button', { name: /#poster/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Audio · 3 items · 75%' }))
  expect(color).toHaveBeenCalledWith('#112234')
  expect(kind).toHaveBeenCalledWith('audio')
  expect(tag).toHaveBeenCalledWith('poster')
})
