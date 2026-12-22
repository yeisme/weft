import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AssetDTO } from '../../api/types.gen'
import { AssetCardPreview } from './AssetCardPreview'

const code: AssetDTO = {
  id: 'contrast',
  title: 'Contrast utility',
  note: 'Checks contrast across themes.',
  language: 'typescript',
  tags: [{ ns: 'lang', value: 'typescript' }, { ns: 'tag', value: 'color' }],
  blob_sha256: 'a'.repeat(64),
  blob: { sha256: 'a'.repeat(64), size: 120, mime: 'text/plain', media_kind: 'document', created_at: '2026-01-01' },
  stage: 'curated',
  rating: 4,
  source_type: 'local',
  rights: 'internal',
  sensitivity: 'normal',
  qa_status: 'approved',
  revision: 1,
  created_at: '2026-01-01',
  updated_at: '2026-01-01',
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('editorial document previews', () => {
  it('shows prose without fake line numbers and prefers inline code when available', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    const { rerender } = render(<AssetCardPreview asset={code} />)
    expect(screen.getByText(code.note!)).toBeInTheDocument()
    expect(screen.queryByText('1L')).toBeNull()
    expect(screen.getByText('#color')).toBeInTheDocument()
    expect(screen.queryByText('#lang:typescript')).toBeNull()
    rerender(<AssetCardPreview asset={{ ...code, excerpt: 'export const n = 1' }} />)
    expect(screen.getByText('export const n = 1')).toBeInTheDocument()
    expect(screen.getByText('1L')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('code-stage-flip-btn-contrast'))
    expect(screen.getByText(code.note!)).toBeInTheDocument()
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('shows real prototype metadata and leaves the compact preview title-only below its badge', () => {
    const html: AssetDTO = { ...code, language: 'html', blob: { ...code.blob!, media_kind: 'interactive', mime: 'text/html' } }
    const { rerender } = render(<AssetCardPreview asset={html} />)
    expect(screen.getByText('html')).toBeInTheDocument()
    expect(screen.getByText('#color')).toBeInTheDocument()
    rerender(<AssetCardPreview asset={html} density="compact" />)
    expect(screen.getByText(html.title)).toBeInTheDocument()
    expect(screen.queryByText(html.note!)).toBeNull()
    expect(screen.queryByText('#color')).toBeNull()
  })
})
