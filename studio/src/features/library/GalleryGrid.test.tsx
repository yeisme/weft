import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SolutionSummaryDTO, TemplateAssetLinkDTO } from '../../api/types.gen'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { GalleryGrid, isLinkDrifted } from './GalleryGrid'

beforeEach(() => {
  setStudioLocale('en')
})

afterEach(() => {
  cleanup()
  setStudioLocale('zh-CN')
  vi.restoreAllMocks()
})

const SOLUTIONS: SolutionSummaryDTO[] = [
  {
    key: { repo: 'official', package: 'image', id: 'portrait-linked' },
    version: '1.0.0-beta.1',
    digest: 'sha256:new_digest_999',
    category: 'image',
    maturity: 'exploratory',
    rights: 'internal',
    locales: { en: { title: 'Portrait Linked', summary: 'Has a drifted cover thumbnail' } },
    role_count: 2,
    revision: { value: 'rev1', etag: '"rev:1"' },
  },
  {
    key: { repo: 'official', package: 'writing', id: 'plain-unlinked' },
    version: '1.0.0',
    digest: 'sha256:fresh_digest_111',
    category: 'writing',
    maturity: 'mature',
    rights: 'public-eval',
    locales: { en: { title: 'Plain Unlinked', summary: 'Minimal fallback without fake cover' } },
    role_count: 1,
    revision: { value: 'rev2', etag: '"rev:2"' },
  },
]

const LINKS: TemplateAssetLinkDTO[] = [
  {
    id: 'lnk_cover_1',
    asset_id: 'ast_cover_77',
    repo_id: 'official',
    solution_ref: 'promptrepo://official/image/portrait-linked@1.0.0-beta.1',
    role: 'main',
    locale: 'en',
    purpose: 'cover',
    pinned_template_digest: 'sha256:old_digest_000',
    template_drifted: false,
    created_at: '2026-01-01T00:00:00Z',
  },
]

describe('GalleryGrid linked covers, drift detection & zero fake covers', () => {
  it('flags drift whenever pinned_template_digest differs from current digest or server marks template_drifted', () => {
    expect(
      isLinkDrifted({ pinned_template_digest: 'sha256:aaa', template_drifted: false }, 'sha256:bbb'),
    ).toBe(true)
    expect(
      isLinkDrifted({ pinned_template_digest: 'sha256:aaa', template_drifted: false }, 'sha256:aaa'),
    ).toBe(false)
    expect(isLinkDrifted({ template_drifted: true }, 'sha256:aaa')).toBe(true)
  })

  it('renders linked cover with Drifted badge and crisp minimal fallback for unlinked solutions', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ items: LINKS }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )

    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <GalleryGrid
          repoId="official"
          items={SOLUTIONS}
          onSelect={vi.fn()}
          onOpenDesigner={vi.fn()}
        />
      </QueryClientProvider>,
    )

    const linkedCard = screen.getByTestId('gallery-card-portrait-linked')
    await waitFor(() => {
      const img = linkedCard.querySelector('img')
      expect(img).not.toBeNull()
      expect(img?.getAttribute('src')).toContain('ast_cover_77')
      expect(linkedCard).toHaveTextContent('Drifted')
    })

    // Unlinked solution MUST render minimal typographic fallback with ZERO <img> tags
    const unlinkedCard = screen.getByTestId('gallery-card-plain-unlinked')
    expect(unlinkedCard.querySelectorAll('img').length).toBe(0)
    expect(unlinkedCard).toHaveTextContent('Plain Unlinked')
    expect(unlinkedCard).toHaveTextContent('writing')
  })
})
