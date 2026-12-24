import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AssetDTO } from '../../../api/types.gen'
import { setStudioLocale } from '../../../i18n'
import { host } from '../../../host'
import { createStudioQueryClient } from '../../../state/queryClient'
import { PaintChips, PropertyCard } from './InspectorParts'

const asset = (overrides: Partial<AssetDTO> = {}): AssetDTO => ({
  id: 'asset-1', blob_sha256: 'hash', title: 'Poster', stage: 'spark', rating: 0, source_type: 'local', rights: 'internal',
  sensitivity: 'normal', qa_status: 'approved', revision: 1, created_at: '2026-12-20T10:30:00Z', updated_at: '2026-12-20T10:30:00Z',
  blob: { sha256: 'hash', size: 2048, mime: 'image/png', media_kind: 'image', width: 1200, height: 800, palette: ['#ab5a4a', '#f0c000'], created_at: '2026-12-20T10:30:00Z' },
  ...overrides,
})

describe('inspector parts', () => {
  afterEach(() => { vi.restoreAllMocks(); setStudioLocale('zh-CN') })

  it('shows each paint value, copies it, and can filter by it', async () => {
    setStudioLocale('en')
    const copyText = vi.spyOn(host, 'copyText').mockResolvedValue(undefined)
    const onFilter = vi.fn()
    render(<PaintChips asset={asset()} onFilterByColor={onFilter} />)
    expect(screen.getByRole('button', { name: /Copy #ab5a4a/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Copy #f0c000/i })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Copy #ab5a4a/i }))
    await waitFor(() => expect(copyText).toHaveBeenCalledWith('#AB5A4A'))
    fireEvent.click(screen.getByRole('button', { name: /Find colours like #ab5a4a/i }))
    expect(onFilter).toHaveBeenCalledWith('#ab5a4a')
  })

  it('leaves absent properties out of the card', () => {
    setStudioLocale('en')
    render(<QueryClientProvider client={createStudioQueryClient()}><PropertyCard asset={asset({ blob: { ...asset().blob!, height: undefined, facts: undefined } })} /></QueryClientProvider>)
    expect(screen.getByTestId('asset-spec-card')).toHaveTextContent('Format')
    expect(screen.getByTestId('asset-spec-card')).not.toHaveTextContent('Dimensions')
    expect(screen.getByTestId('asset-spec-card')).toHaveTextContent('SHA-256')
  })
})
