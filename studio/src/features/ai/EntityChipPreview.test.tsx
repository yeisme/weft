import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { computeChipPreviewPos, EntityChipPreviewCard } from './EntityChipPreview'

const VIEWPORT = { width: 1280, height: 800 }

function place(testId: string, rect: DOMRect): HTMLElement {
  const el = document.createElement('div')
  el.dataset.testid = testId
  el.getBoundingClientRect = () => rect
  document.body.append(el)
  return el
}

afterEach(() => {
  cleanup()
  document.body.replaceChildren()
  vi.unstubAllGlobals()
})

describe('computeChipPreviewPos', () => {
  const chipRect = new DOMRect(400, 700, 120, 26)

  it('sits 8px above its chip when nothing is in the way', () => {
    vi.stubGlobal('innerWidth', VIEWPORT.width)
    vi.stubGlobal('innerHeight', VIEWPORT.height)
    expect(computeChipPreviewPos(place('chip', chipRect))).toEqual({ left: 400, bottom: 800 - 700 + 8 })
  })

  it.each(['floating-quick-intents', 'floating-live-run-strip'])('clears %s when that row crosses its columns', (row) => {
    vi.stubGlobal('innerWidth', VIEWPORT.width)
    vi.stubGlobal('innerHeight', VIEWPORT.height)
    const chip = place('chip', chipRect)
    place(row, new DOMRect(360, 664, 200, 28))
    // The preview's lower edge is 8px above the top of the row, so the two never overlap.
    expect(computeChipPreviewPos(chip).bottom).toBe(800 - 664 + 8)
  })

  it('ignores a row that is beside it, below it or not laid out', () => {
    vi.stubGlobal('innerWidth', VIEWPORT.width)
    vi.stubGlobal('innerHeight', VIEWPORT.height)
    const chip = place('chip', chipRect)
    place('floating-quick-intents', new DOMRect(900, 664, 200, 28))
    place('floating-live-run-strip', new DOMRect(0, 0, 0, 0))
    place('floating-quick-intents', new DOMRect(380, 740, 200, 28))
    expect(computeChipPreviewPos(chip).bottom).toBe(800 - 700 + 8)
  })

  it('stays inside the window near the right edge', () => {
    vi.stubGlobal('innerWidth', 390)
    vi.stubGlobal('innerHeight', VIEWPORT.height)
    expect(computeChipPreviewPos(place('chip', new DOMRect(350, 700, 30, 26))).left).toBe(390 - 236 - 8)
  })
})

describe('EntityChipPreviewCard', () => {
  it('falls back to the kind icon when a document has no thumbnail to show', () => {
    render(
      <EntityChipPreviewCard
        entity={{ kind: 'asset', id: 'a1', title: 'Field notes', mediaKind: 'document', thumbUrl: '/missing.webp' }}
        pos={{ left: 0, bottom: 0 }}
        locale="en"
        thumbFailed={false}
      />,
    )
    const preview = screen.getByTestId('entity-chip-preview')
    const img = preview.querySelector('img')!
    fireEvent.error(img)
    expect(preview.querySelector('img')).toBeNull()
    expect(preview.querySelector('svg')).toBeInTheDocument()
    expect(preview).toHaveTextContent('Field notes')
  })
})
