import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RenderEvidenceDTO } from '../../api/types.gen'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { EvidenceTimeline } from './EvidenceTimeline'

const ROOT_PREVIEW: RenderEvidenceDTO = {
  id: 'ev_01ROOT',
  output_asset_id: 'ast_preview_1',
  solution_ref: 'promptrepo://official/image/eikona-human-realtexture@1.0.0-beta.1',
  role: 'preview',
  locale: 'en',
  template_digest: 'sha256:1111111111111111111111111111111111111111111111111111111111111111',
  contract_digest: 'sha256:2222222222222222222222222222222222222222222222222222222222222222',
  variables_redacted_json: {
    subject_id: 'char_lin',
    skin_note: '[REDACTED]',
    lighting: 'overcast_window',
  },
  variables_digest: 'sha256:3333333333333333333333333333333333333333333333333333333333333333',
  provider: 'eikona',
  model: 'flux-pro-1.1',
  seed: '42091',
  run_id: 'run_prev_01',
  registry_session_ref: 'sess_reg_20261205_01',
  canonical: false,
  qa_status: 'rejected',
  failure_tags: ['waxy_skin', 'plastic_sheen'],
  stale_digest: true,
  created_at: '2026-12-05T10:15:00Z',
}

const CHILD_CANONICAL: RenderEvidenceDTO = {
  id: 'ev_02CHILD',
  output_asset_id: 'ast_final_2',
  solution_ref: 'promptrepo://official/image/eikona-human-realtexture@1.0.0-beta.1',
  role: 'main',
  locale: 'en',
  template_digest: 'sha256:9999999999999999999999999999999999999999999999999999999999999999',
  variables_redacted_json: {
    subject_id: 'char_lin',
    lighting: 'soft_north_window',
  },
  variables_digest: 'sha256:4444444444444444444444444444444444444444444444444444444444444444',
  input_asset_ids: ['ast_head_core_1'],
  provider: 'eikona',
  model: 'flux-pro-1.1',
  run_id: 'run_canon_02',
  registry_session_ref: 'sess_reg_20261205_02',
  canonical: true,
  qa_status: 'approved',
  parent_evidence_id: 'ev_01ROOT',
  stale_digest: false,
  created_at: '2026-12-05T11:20:00Z',
}

beforeEach(() => {
  setStudioLocale('en')
})

afterEach(() => {
  cleanup()
  setStudioLocale('zh-CN')
  vi.restoreAllMocks()
})

describe('EvidenceTimeline immutable lineage display', () => {
  it('renders immutable badges, canonical vs preview pills, stale digest, failure tags, lineage chain, redacted vars viewer, and zero edit/delete controls', () => {
    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <EvidenceTimeline
            items={[CHILD_CANONICAL, ROOT_PREVIEW]}
            currentTemplateDigest={CHILD_CANONICAL.template_digest}
          />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    // Immutable append-only markers & zero mutation controls
    expect(screen.getByText('Append-only')).toBeInTheDocument()
    expect(screen.getAllByText('append-only')).toHaveLength(2)
    expect(screen.queryByRole('button', { name: /delete|edit|update|remove/i })).toBeNull()

    // Parent rendered before child in lineage order
    const cards = screen.getAllByTestId(/^evidence-card-/)
    expect(cards.map((el) => el.getAttribute('data-evidence-id'))).toEqual([
      'ev_01ROOT',
      'ev_02CHILD',
    ])

    // canonical=false amber Preview pill vs canonical=true emerald Canonical pill
    const previewPill = screen.getByTestId('evidence-canonical-pill-ev_01ROOT')
    expect(previewPill).toHaveAttribute('data-canonical', 'false')
    expect(previewPill).toHaveTextContent('Preview')

    const canonicalPill = screen.getByTestId('evidence-canonical-pill-ev_02CHILD')
    expect(canonicalPill).toHaveAttribute('data-canonical', 'true')
    expect(canonicalPill).toHaveTextContent('Canonical')

    // Stale digest flagged on root preview, clean on child
    const rootCard = screen.getByTestId('evidence-card-ev_01ROOT')
    expect(rootCard).toHaveTextContent('Stale Digest')
    expect(rootCard).toHaveTextContent('eikona · flux-pro-1.1')
    expect(rootCard).toHaveTextContent('run_prev_01')
    expect(screen.getByTestId('evidence-session-ev_01ROOT')).toHaveTextContent(
      'sess_reg_20261205_01',
    )

    // Red failure_tags chips
    const failureChips = screen.getByTestId('evidence-failure-tags-ev_01ROOT')
    expect(failureChips).toHaveTextContent('waxy_skin')
    expect(failureChips).toHaveTextContent('plastic_sheen')

    // Parent lineage link on child
    const parentRef = screen.getByTestId('evidence-parent-ev_02CHILD')
    expect(parentRef).toHaveTextContent('ev_01ROOT')

    // Toggleable redacted variables JSON viewer
    expect(screen.queryByTestId('evidence-vars-json-ev_01ROOT')).not.toBeInTheDocument()
    fireEvent.click(screen.getByTestId('evidence-vars-toggle-ev_01ROOT'))
    const varsPre = screen.getByTestId('evidence-vars-json-ev_01ROOT')
    expect(varsPre).toHaveTextContent('[REDACTED]')
    expect(varsPre).toHaveTextContent('"subject_id": "char_lin"')
    fireEvent.click(screen.getByTestId('evidence-vars-toggle-ev_01ROOT'))
    expect(screen.queryByTestId('evidence-vars-json-ev_01ROOT')).not.toBeInTheDocument()
  })

  it('fetches evidence via GET /api/v1/vault/evidence when given assetId', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ items: [ROOT_PREVIEW] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )

    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <EvidenceTimeline assetId="ast_preview_1" compact />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('evidence-card-ev_01ROOT')).toBeInTheDocument()
    })

    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/v1/vault/evidence?asset_id=ast_preview_1',
      expect.any(Object),
    )
  })
})
