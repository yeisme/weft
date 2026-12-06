import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RoleDTO, SolutionDetailDTO } from '../../api/types.gen'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { ComposeStudio } from './ComposeStudio'

const SAMPLE_ROLE: RoleDTO = {
  name: 'main',
  templates: [{ locale: 'en', rel_path: 'prompts/main.en.md', template_digest: 'sha256:abc' }],
  contract: {
    role: 'main',
    locale: 'en',
    digest_fresh: true,
    inputs: [
      {
        name: 'reference_bindings_json',
        type: 'string',
        required: false,
      },
      {
        name: 'lighting',
        type: 'enum',
        required: true,
        enum: ['overcast', 'rembrandt', 'neon'],
      },
      {
        name: 'camera_lens',
        type: 'enum',
        required: false,
        enum: ['24mm', '35mm', '50mm', '85mm', '105mm', '135mm'],
      },
      {
        name: 'scene_note',
        type: 'string',
        required: true,
        descriptions: { en: 'Atmosphere details' },
      },
    ],
  },
  consistency: {
    declared: ['reference_bindings_json', 'lighting', 'camera_lens', 'scene_note'],
    used: ['lighting', 'camera_lens', 'scene_note'],
    undeclared: [],
    unused: ['reference_bindings_json'],
  },
  fixtures: { total: 0, cases: [] },
  mirror: { canonical: 'en', state: 'missing' },
}

const SAMPLE_SOLUTION: SolutionDetailDTO = {
  key: { repo: 'official', package: 'image', id: 'portrait-darkroom' },
  version: '1.0.0',
  category: 'image',
  maturity: 'mature',
  rights: 'internal',
  locales: {
    en: { title: 'Darkroom Portrait', summary: 'Natural portrait lighting composer' },
    'zh-CN': { title: '暗房人像写实', summary: '自然光人像提示词组装配方' },
  },
  roles: [SAMPLE_ROLE],
  revision: { value: 'rev1', etag: '"rev:1"' },
}

beforeEach(() => {
  setStudioLocale('en')
  useUIStore.setState({ previewVars: {}, previewPresets: {}, pendingKitBindingsJson: null, pendingKitId: null })
})

afterEach(() => {
  cleanup()
  setStudioLocale('zh-CN')
  vi.restoreAllMocks()
})

describe('ComposeStudio visual kit binding, segmented vs CustomSelect controls & live output', () => {
  it('renders short enum as pills, long enum as CustomSelect, attaches Subject Kit, and switches Prose/Payload views', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url.includes('/api/v1/vault/collections?kind=subject_kit')) {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: 'col_lin',
                kind: 'subject_kit',
                name: 'lin-hero-v1',
                items: [
                  {
                    collection_id: 'col_lin',
                    asset_id: 'ast_lin_head',
                    position: 1,
                    binding_role: 'identity_source',
                    inherit_json: ['face', 'hairline'],
                  },
                ],
                revision: 1,
                etag: 'W/"1"',
                created_at: '2026-01-01T00:00:00Z',
                updated_at: '2026-01-01T00:00:00Z',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.includes('/api/v1/vault/collections/col_lin')) {
        return new Response(
          JSON.stringify({
            id: 'col_lin',
            kind: 'subject_kit',
            name: 'lin-hero-v1',
            items: [
              {
                collection_id: 'col_lin',
                asset_id: 'ast_lin_head',
                position: 1,
                binding_role: 'identity_source',
                inherit_json: ['face', 'hairline'],
              },
            ],
            revision: 1,
            etag: 'W/"1"',
            created_at: '2026-01-01T00:00:00Z',
            updated_at: '2026-01-01T00:00:00Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.startsWith('/api/v1/vault/assets')) {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: 'ast_lin_head',
                blob_sha256: 'a'.repeat(64),
                kind: 'slot',
                slot: 'head_core',
                title: 'Lin Head',
                rights: 'internal',
                sensitivity: 'normal',
                qa_status: 'approved',
                revision: 1,
                etag: 'W/"1"',
                created_at: '2026-01-01T00:00:00Z',
                updated_at: '2026-01-01T00:00:00Z',
              },
            ],
            total: 1,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.includes(':preview')) {
        return new Response(
          JSON.stringify({
            rendered: '# Lighting\nPortrait lit with rembrandt and 85mm lens. Rainy alley mist.',
            missing: [],
            ready: true,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } })
    })

    const qc = createStudioQueryClient()
    const { container } = render(
      <QueryClientProvider client={qc}>
        <ComposeStudio
          solution={SAMPLE_SOLUTION}
          activeRole={SAMPLE_ROLE}
          activeLocale="en"
          promptText="# Lighting\nPortrait lit with {{lighting}} and {{camera_lens}} lens. {{scene_note}}"
          promptRef="promptrepo://official/image/portrait-darkroom@1.0.0?role=main&locale=en"
          templateDigest="sha256:abc"
          onSelectRole={vi.fn()}
        />
      </QueryClientProvider>,
    )

    // Zero native select elements
    expect(container.querySelectorAll('select').length).toBe(0)
    expect(screen.getByRole('heading', { name: 'Darkroom Portrait' })).toBeInTheDocument()

    // Short enum (3 options) renders as clickable pill buttons
    fireEvent.click(screen.getByRole('button', { name: 'rembrandt' }))

    // Long enum (6 options) renders as CustomSelect combobox
    fireEvent.click(screen.getByRole('combobox', { name: 'camera_lens' }))
    fireEvent.click(screen.getByRole('option', { name: '85mm' }))

    // Text well updates live prose
    const noteInput = screen.getByLabelText('scene_note')
    fireEvent.change(noteInput, { target: { value: 'Rainy alley mist.' } })

    expect(screen.getByTestId('compose-prose-view')).toHaveTextContent('rembrandt')
    expect(screen.getByTestId('compose-prose-view')).toHaveTextContent('Rainy alley mist.')

    // Attach Subject Kit visually via ComposeKitCard popover
    fireEvent.click(screen.getByTestId('compose-change-kit-btn'))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /lin-hero-v1/i })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: /lin-hero-v1/i }))

    await waitFor(() => {
      expect(screen.getByTestId('compose-kit-card')).toHaveTextContent('lin-hero-v1')
    })

    // Toggle to Full Payload tab -> shows weft.handoff.v1 JSON with reference_bindings
    fireEvent.click(screen.getByTestId('compose-tab-payload'))
    const payloadView = screen.getByTestId('compose-payload-view')
    expect(payloadView).toHaveTextContent('"schema": "weft.handoff.v1"')
    expect(payloadView).toHaveTextContent('weft://asset/ast_lin_head')

    // Save snapshot adds a preset chip
    fireEvent.click(screen.getByRole('button', { name: 'Save Snapshot' }))
    expect(screen.getByRole('button', { name: /^Snapshot /i })).toBeInTheDocument()
  })
})
