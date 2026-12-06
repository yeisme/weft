import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { AssetDTO } from '../../api/types.gen'
import { setStudioLocale } from '../../i18n'
import { ContactSheet } from './ContactSheet'
import { CANONICAL_VIEWS } from './vaultConstants'

beforeEach(() => {
  setStudioLocale('en')
})

afterEach(() => {
  cleanup()
  setStudioLocale('zh-CN')
})

function makeViewAsset(id: string, viewId: string, qaStatus = 'approved'): AssetDTO {
  return {
    id,
    blob_sha256: 'c'.repeat(64),
    kind: 'slot',
    slot: 'head_core',
    view_id: viewId,
    title: `Head ${viewId}`,
    rights: 'internal',
    sensitivity: 'normal',
    qa_status: qaStatus,
    revision: 1,
    etag: 'W/"1"',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    blob: {
      sha256: 'c'.repeat(64),
      size: 64_000,
      mime: 'image/png',
      width: 1024,
      height: 1024,
      has_alpha: true,
      alpha_coverage: 0.45,
      edge_fringe_ratio: 0.02,
      fake_alpha_suspect: false,
      analysis_version: 1,
      created_at: '2026-01-01T00:00:00Z',
    },
  }
}

describe('ContactSheet 6-view CSS Grid & pure clip-path A/B wipe slider', () => {
  it('renders all 6 canonical views with QA pills and drives A/B wipe via pure CSS clip-path', () => {
    const assets: AssetDTO[] = [
      makeViewAsset('ast_v1', 'detail_front', 'approved'),
      makeViewAsset('ast_v2', 'front_left_three_quarter', 'pending'),
      makeViewAsset('ast_v3', 'left_profile', 'rejected'),
      makeViewAsset('ast_v4', 'back', 'approved'),
    ]

    const { container } = render(<ContactSheet assets={assets} />)

    // Pure CSS Grid & clip-path: zero canvas elements
    expect(container.querySelectorAll('canvas').length).toBe(0)

    const grid = screen.getByTestId('contact-sheet-grid')
    expect(grid.className).toContain('grid')

    for (const view of CANONICAL_VIEWS) {
      const tile = screen.getByTestId(`contact-view-${view.id}`)
      expect(tile).toHaveTextContent(view.label)
      expect(tile).toHaveTextContent(view.id)
    }

    expect(screen.getByTestId('contact-view-detail_front')).toHaveTextContent(/approved/i)
    expect(screen.getByTestId('contact-view-left_profile')).toHaveTextContent(/rejected/i)
    expect(screen.getByTestId('contact-view-right_profile')).toHaveTextContent(/missing/i)

    // A/B wipe slider clips Layer A using CSS inset()
    const layerA = screen.getByTestId('ab-wipe-layer-a')
    expect(layerA).toHaveStyle({ clipPath: 'inset(0 50% 0 0)' })

    const slider = screen.getByLabelText('A/B wipe split percentage')
    fireEvent.change(slider, { target: { value: '75' } })
    expect(layerA).toHaveStyle({ clipPath: 'inset(0 25% 0 0)' })
  })
})
