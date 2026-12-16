import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { AssetDTO } from '../../api/types.gen'
import { AssetLedgerView } from './AssetLedgerView'
import { AssetTimelineView } from './AssetTimelineView'
import { PaperNoteCard } from './PaperNoteCard'

function makeNoteAsset(overrides: Partial<AssetDTO> = {}): AssetDTO {
  return {
    id: 'ast_note_1',
    title: 'Editorial Typography Note',
    note:
      'Paragraph one explains Swiss warm paper grids and disciplined vertical rhythm across creator studios.\n\n' +
      'Paragraph two dives into high-contrast vermilion accents, hairline borders, and tactile 3D index cards that flip cleanly without layout shift.\n\n' +
      'Paragraph three covers pagination inside note cards so long excerpts stay scannable in place.',
    stage: 'curated',
    rating: 4,
    source_kind: 'thought',
    tags: [{ ns: 'tag', value: 'editorial' }, { ns: 'tag', value: 'typography' }],
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    ...overrides,
  } as AssetDTO
}

describe('Tactile PaperNoteCard 3D flip & page-turn + Structural Views', () => {
  it('flips PaperNoteCard between front/back and turns pages on multi-paragraph notes', () => {
    const asset = makeNoteAsset()
    render(
      <PaperNoteCard
        asset={asset}
        isHero={false}
        topTags={['editorial']}
        extraTagCount={1}
        charCount={asset.note?.length ?? 0}
      />,
    )

    const flipCard = screen.getByTestId(`paper-note-flip-${asset.id}`)
    expect(flipCard).toHaveAttribute('data-flipped', 'false')

    // Multi-page navigation
    const pager = screen.getByTestId(`paper-note-pager-${asset.id}`)
    expect(pager.textContent).toMatch(/^1\/\d+$/)
    fireEvent.click(screen.getByTestId(`paper-note-next-${asset.id}`))
    expect(pager.textContent).toMatch(/^2\/\d+$/)

    // 3D flip to back face and back to front
    fireEvent.click(screen.getByTestId(`paper-note-flip-btn-${asset.id}`))
    expect(flipCard).toHaveAttribute('data-flipped', 'true')
    fireEvent.click(screen.getByTestId(`paper-note-unflip-btn-${asset.id}`))
    expect(flipCard).toHaveAttribute('data-flipped', 'false')
  })

  it('renders AssetLedgerView with media specs and AssetTimelineView with date buckets', () => {
    const note = makeNoteAsset()
    const img = makeNoteAsset({
      id: 'ast_img_1',
      title: 'Hero Mockup',
      blob: { sha256: 'abc', media_kind: 'image', mime: 'image/png', width: 1440, height: 900, size: 512000, created_at: new Date().toISOString() },
    })

    const baseProps = {
      items: [note, img],
      selectedAssetId: null,
      selectedAssetIds: [],
      readOnly: false,
      onSelectAsset: vi.fn(),
      onOpenAsset: vi.fn(),
      onToggleCheck: vi.fn(),
      onQuickRate: vi.fn(),
      onAdvanceStage: vi.fn(),
      onContextMenuAsset: vi.fn(),
    }

    const { unmount } = render(<AssetLedgerView {...baseProps} />)
    expect(screen.getByTestId('library-ledger-view')).toBeInTheDocument()
    expect(screen.getByTestId('ledger-row-ast_img_1')).toHaveTextContent('1440×900 · PNG')
    unmount()

    render(<AssetTimelineView {...baseProps} />)
    expect(screen.getByTestId('library-timeline-view')).toBeInTheDocument()
    expect(screen.getByTestId('timeline-row-ast_note_1')).toBeInTheDocument()
  })
})
