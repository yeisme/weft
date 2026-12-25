import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import type { AssetDTO } from '../../api/types.gen'
import { setStudioLocale } from '../../i18n'
import { AssetInspectorSpecCard } from './AssetInspectorSpecCard'

const created = '2026-12-07T00:00:00Z'
const asset: AssetDTO = {
  id: 'ast_film', blob_sha256: 'a'.repeat(64), title: 'Film', summary: 'Evening light',
  stage: 'curated', rating: 4, source_type: 'local', rights: 'internal', sensitivity: 'normal',
  qa_status: 'approved', revision: 1, created_at: created, updated_at: created,
  blob: {
    sha256: 'a'.repeat(64), size: 2048, mime: 'video/mp4', media_kind: 'video',
    width: 1600, height: 1000, duration_ms: 64000, created_at: created,
  },
}

describe('Asset inspector preview and specs', () => {
  beforeEach(() => setStudioLocale('en'))

  it('keeps file details and hash actions accessible through the spec disclosure', () => {
    render(<AssetInspectorSpecCard asset={asset} />)
    const details = screen.getByTestId('asset-spec-card')
    expect(details).not.toHaveAttribute('open')
    fireEvent.click(screen.getByText('Media Spec'))
    expect(details).toHaveAttribute('open')
    expect(screen.getByTestId('spec-copy-sha-btn')).toBeVisible()
  })
})
