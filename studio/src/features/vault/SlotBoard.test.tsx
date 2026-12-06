import { QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AssetDTO } from '../../api/types.gen'
import { createStudioQueryClient } from '../../state/queryClient'
import { SlotBoard } from './SlotBoard'
import {
  BINDING_TRAITS,
  CANONICAL_SLOTS,
  evaluateSlotQA,
  type ReferenceBindingsPayload,
} from './vaultConstants'

function makeAsset(overrides: Partial<AssetDTO> & { id: string }): AssetDTO {
  return {
    blob_sha256: 'a'.repeat(64),
    kind: 'slot',
    title: overrides.id,
    rights: 'internal',
    sensitivity: 'normal',
    qa_status: 'approved',
    revision: 1,
    etag: 'W/"1"',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    blob: {
      sha256: 'a'.repeat(64),
      size: 120_000,
      mime: 'image/png',
      width: 1024,
      height: 1024,
      has_alpha: true,
      alpha_coverage: 0.42,
      edge_fringe_ratio: 0.03,
      fake_alpha_suspect: false,
      palette: ['#1a1d24', '#c9a68b', '#526071', '#d8cfc4', '#38414d'],
      analysis_version: 1,
      created_at: '2026-01-01T00:00:00Z',
    },
    ...overrides,
  }
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('SlotBoard QA traffic lights & modular-visual-assets-v2 inherit/forbid invariant', () => {
  it('evaluates deterministic QA lights for character alpha, fake checkerboard, and opaque environment_shell', () => {
    const validHead = makeAsset({ id: 'ast_head_ok', slot: 'head_core' })
    const fakeAlphaHead = makeAsset({
      id: 'ast_head_fake',
      slot: 'head_core',
      blob: { ...validHead.blob!, has_alpha: false, fake_alpha_suspect: true },
    })
    const opaqueHead = makeAsset({
      id: 'ast_head_opaque',
      slot: 'head_core',
      blob: { ...validHead.blob!, has_alpha: false, fake_alpha_suspect: false },
    })
    const validEnv = makeAsset({
      id: 'ast_env_ok',
      slot: 'environment_shell',
      blob: { ...validHead.blob!, mime: 'image/jpeg', has_alpha: false, alpha_coverage: 1 },
    })
    const transparentEnv = makeAsset({
      id: 'ast_env_alpha',
      slot: 'environment_shell',
      blob: { ...validHead.blob!, has_alpha: true, alpha_coverage: 0.65 },
    })

    expect(evaluateSlotQA('head_core', validHead).light).toBe('pass')
    expect(evaluateSlotQA('head_core', fakeAlphaHead).light).toBe('fail')
    expect(evaluateSlotQA('head_core', fakeAlphaHead).code).toBe('FAKE_ALPHA_CHECKERBOARD')
    expect(evaluateSlotQA('head_core', opaqueHead).light).toBe('fail')
    expect(evaluateSlotQA('head_core', opaqueHead).code).toBe('ALPHA_REQUIRED')

    expect(evaluateSlotQA('environment_shell', validEnv).light).toBe('pass')
    expect(evaluateSlotQA('environment_shell', transparentEnv).light).toBe('fail')
    expect(evaluateSlotQA('environment_shell', transparentEnv).code).toBe('OPAQUE_REQUIRED')
  })

  it('renders all 9 slots with zero canvas compositing and enforces undeclared=forbid in reference_bindings_json', () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ items: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )

    const headAsset = makeAsset({
      id: 'ast_head_1',
      title: 'Bald Head Front',
      slot: 'head_core',
      view_id: 'detail_front',
    })
    const wardrobeAsset = makeAsset({
      id: 'ast_coat_1',
      title: 'Trench Coat',
      slot: 'wearable',
    })
    const badEnvAsset = makeAsset({
      id: 'ast_env_bad',
      title: 'Cutout Courtyard',
      slot: 'environment_shell',
      blob: {
        ...headAsset.blob!,
        has_alpha: true,
        alpha_coverage: 0.52,
        fake_alpha_suspect: false,
      },
    })

    const qc = createStudioQueryClient()
    const { container } = render(
      <QueryClientProvider client={qc}>
        <SlotBoard assets={[headAsset, wardrobeAsset, badEnvAsset]} />
      </QueryClientProvider>,
    )

    // Non-goal guard: NO fake 2D Canvas compositing preview!
    expect(container.querySelectorAll('canvas').length).toBe(0)

    // All 9 canonical slots rendered
    for (const slot of CANONICAL_SLOTS) {
      expect(screen.getByTestId(`slot-card-${slot.id}`)).toBeInTheDocument()
    }

    // Traffic light states
    expect(screen.getByTestId('slot-qa-light-head_core')).toHaveAttribute('data-qa-light', 'pass')
    expect(screen.getByTestId('slot-qa-light-wearable')).toHaveAttribute('data-qa-light', 'pass')
    expect(screen.getByTestId('slot-qa-light-environment_shell')).toHaveAttribute(
      'data-qa-light',
      'fail',
    )

    // Inspect generated reference_bindings_json
    const jsonPre = screen.getByTestId('reference-bindings-json')
    const parsed = JSON.parse(jsonPre.textContent || '{}') as ReferenceBindingsPayload
    expect(parsed.undeclared_policy).toBe('forbid')

    const headBinding = parsed.bindings.find((b) => b.slot === 'head_core')!
    expect(headBinding.binding_role).toBe('identity_source')
    expect(headBinding.forbid).toEqual(
      expect.arrayContaining(['expression', 'makeup', 'wardrobe', 'background']),
    )
    expect(headBinding.inherit.length + headBinding.forbid.length).toBe(BINDING_TRAITS.length)

    const wardrobeBinding = parsed.bindings.find((b) => b.slot === 'wearable')!
    expect(wardrobeBinding.binding_role).toBe('wardrobe_source')
    expect(wardrobeBinding.forbid).toEqual(
      expect.arrayContaining(['face', 'hairline', 'body_identity']),
    )
    expect(wardrobeBinding.inherit.length + wardrobeBinding.forbid.length).toBe(
      BINDING_TRAITS.length,
    )

    // By default, SlotCard collapses forbidden traits and renders ONLY the green +inherit chips (3 for head_core)
    const headCard = screen.getByTestId('slot-card-head_core')
    const headTraitsList = screen.getByTestId('slot-traits-list-head_core')
    expect(headTraitsList.querySelectorAll('button').length).toBe(3)
    expect(headCard.querySelector('button[title*="expression"]')).toBeNull()

    // Expanding traits reveals all 17 traits; toggling one keeps full inherit/forbid partition
    fireEvent.click(screen.getByTestId('slot-traits-toggle-head_core'))
    expect(headTraitsList.querySelectorAll('button').length).toBe(BINDING_TRAITS.length)

    const expressionChip = headCard.querySelector('button[title*="expression"]')!
    fireEvent.click(expressionChip)
    const updated = JSON.parse(
      screen.getByTestId('reference-bindings-json').textContent || '{}',
    ) as ReferenceBindingsPayload
    const updatedHead = updated.bindings.find((b) => b.slot === 'head_core')!
    expect(updatedHead.inherit).toContain('expression')
    expect(updatedHead.forbid).not.toContain('expression')
    expect(updatedHead.inherit.length + updatedHead.forbid.length).toBe(BINDING_TRAITS.length)
  })

  it('loads saved Subject Kit bindings via kit switcher dropdown', async () => {
    const headAsset = makeAsset({ id: 'ast_kit_head', title: 'Hero Head', slot: 'head_core' })
    const coatAsset = makeAsset({ id: 'ast_kit_coat', title: 'Noir Coat', slot: 'wearable' })

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url.includes('/api/v1/vault/collections?kind=subject_kit')) {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: 'col_kit_1',
                kind: 'subject_kit',
                name: 'detective-noir-v1',
                items: [
                  {
                    collection_id: 'col_kit_1',
                    asset_id: 'ast_kit_head',
                    position: 1,
                    binding_role: 'identity_source',
                    inherit_json: ['face', 'head_geometry'],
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
      if (url.includes('/api/v1/vault/collections/col_kit_1')) {
        return new Response(
          JSON.stringify({
            id: 'col_kit_1',
            kind: 'subject_kit',
            name: 'detective-noir-v1',
            items: [
              {
                collection_id: 'col_kit_1',
                asset_id: 'ast_kit_head',
                position: 1,
                binding_role: 'identity_source',
                inherit_json: ['face', 'head_geometry'],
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
      return new Response(JSON.stringify({ items: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })

    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <SlotBoard assets={[headAsset, coatAsset]} />
      </QueryClientProvider>,
    )

    const switcher = await screen.findByTestId('slot-kit-switcher')
    fireEvent.change(switcher, { target: { value: 'col_kit_1' } })

    await waitFor(() => {
      const parsed = JSON.parse(
        screen.getByTestId('reference-bindings-json').textContent || '{}',
      ) as ReferenceBindingsPayload
      expect(parsed.bindings).toHaveLength(1)
      expect(parsed.bindings[0].asset_ref).toBe('weft://asset/ast_kit_head')
      expect(parsed.bindings[0].inherit).toEqual(['face', 'head_geometry'])
    })
  })
})
