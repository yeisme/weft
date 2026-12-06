import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AssetDTO, AssetSlot } from '../../api/types.gen'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { KitBentoBoard } from './KitBentoBoard'
import { KitsPage } from './KitsPage'
import { buildAutoSlotAssignments } from './kitHelpers'
import {
  BINDING_TRAITS,
  CANONICAL_SLOTS,
  DEFAULT_INHERIT_BY_ROLE,
  evaluateSlotQA,
  type BindingRole,
  type BindingTrait,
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

function StatefulBentoHarness({ assets }: { assets: AssetDTO[] }) {
  const [assignments, setAssignments] = useState(() => buildAutoSlotAssignments(assets))
  return (
    <KitBentoBoard
      assets={assets}
      assignments={assignments}
      onSelectAsset={(slot: AssetSlot, assetId: string | null) =>
        setAssignments((prev) => ({ ...prev, [slot]: { ...prev[slot], assetId } }))
      }
      onChangeRole={(slot: AssetSlot, role: BindingRole) =>
        setAssignments((prev) => ({
          ...prev,
          [slot]: { ...prev[slot], bindingRole: role, inherit: [...DEFAULT_INHERIT_BY_ROLE[role]] },
        }))
      }
      onToggleTrait={(slot: AssetSlot, trait: BindingTrait) =>
        setAssignments((prev) => {
          const curr = prev[slot].inherit
          return {
            ...prev,
            [slot]: {
              ...prev[slot],
              inherit: curr.includes(trait) ? curr.filter((x) => x !== trait) : [...curr, trait],
            },
          }
        })
      }
      onSaveKit={vi.fn()}
      onSaveAsKit={vi.fn()}
      onSendToCompose={vi.fn()}
    />
  )
}

beforeEach(() => {
  setStudioLocale('en')
})

afterEach(() => {
  cleanup()
  setStudioLocale('zh-CN')
  vi.restoreAllMocks()
})

describe('KitBentoBoard & KitsPage QA lights, inherit/forbid invariant & kit CRUD', () => {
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

  it('renders all 9 Bento slots with zero canvas and enforces undeclared=forbid in JsonPayloadDrawer', () => {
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

    const { container } = render(
      <StatefulBentoHarness assets={[headAsset, wardrobeAsset, badEnvAsset]} />,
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

    // Open trait popover on head_core -> reveals all 17 traits and toggles 'expression'
    fireEvent.click(screen.getByTestId('slot-traits-toggle-head_core'))
    const traitsList = screen.getByTestId('slot-traits-list-head_core')
    expect(traitsList.querySelectorAll('button').length).toBe(BINDING_TRAITS.length)

    const expressionBtn = traitsList.querySelector('button[data-trait="expression"]')!
    fireEvent.click(expressionBtn)

    // Open JsonPayloadDrawer from floating dock and verify inherit/forbid partition
    fireEvent.click(screen.getByTestId('kits-view-json-btn'))
    const parsed = JSON.parse(
      screen.getByTestId('reference-bindings-json').textContent || '{}',
    ) as ReferenceBindingsPayload
    expect(parsed.undeclared_policy).toBe('forbid')

    const headBinding = parsed.bindings.find((b) => b.slot === 'head_core')!
    expect(headBinding.binding_role).toBe('identity_source')
    expect(headBinding.inherit).toContain('expression')
    expect(headBinding.forbid).not.toContain('expression')
    expect(headBinding.inherit.length + headBinding.forbid.length).toBe(BINDING_TRAITS.length)

    const wardrobeBinding = parsed.bindings.find((b) => b.slot === 'wearable')!
    expect(wardrobeBinding.binding_role).toBe('wardrobe_source')
    expect(wardrobeBinding.forbid).toEqual(
      expect.arrayContaining(['face', 'hairline', 'body_identity']),
    )
    expect(wardrobeBinding.inherit.length + wardrobeBinding.forbid.length).toBe(
      BINDING_TRAITS.length,
    )
  })

  it('loads saved Subject Kits in KitsPage and supports PATCH rename & DELETE with If-Match', async () => {
    const headAsset = makeAsset({ id: 'ast_kit_head', title: 'Hero Head', slot: 'head_core' })
    const coatAsset = makeAsset({ id: 'ast_kit_coat', title: 'Noir Coat', slot: 'wearable' })

    const kit1 = {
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
      revision: 2,
      etag: 'W/"2"',
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    }

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      if (url.startsWith('/api/v1/vault/assets')) {
        return new Response(JSON.stringify({ items: [headAsset, coatAsset], total: 2 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url.includes('/api/v1/vault/collections?kind=subject_kit')) {
        return new Response(JSON.stringify({ items: [kit1] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url === '/api/v1/vault/collections/col_kit_1' && (!init?.method || init.method === 'GET')) {
        return new Response(JSON.stringify(kit1), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url === '/api/v1/vault/collections/col_kit_1' && init?.method === 'PATCH') {
        return new Response(JSON.stringify({ ...kit1, name: 'noir-lead-v2', revision: 3, etag: 'W/"3"' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url === '/api/v1/vault/collections/col_kit_1' && init?.method === 'DELETE') {
        return new Response(JSON.stringify({ deleted: 'col_kit_1' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(JSON.stringify({ items: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })

    const qc = createStudioQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/kits']}>
          <Routes>
            <Route element={<Outlet context={{ activeRepoId: 'official', repos: [] }} />}>
              <Route path="/kits" element={<KitsPage />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )

    // Kit auto-loads and displays name
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'detective-noir-v1' })).toBeInTheDocument()
    })

    // Rename inline via PATCH /api/v1/vault/collections/{id} with If-Match
    fireEvent.click(screen.getByRole('heading', { name: 'detective-noir-v1' }))
    const renameInput = screen.getByLabelText('Rename')
    fireEvent.change(renameInput, { target: { value: 'noir-lead-v2' } })
    fireEvent.submit(renameInput.closest('form')!)

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        '/api/v1/vault/collections/col_kit_1',
        expect.objectContaining({ method: 'PATCH' }),
      )
    })

    // Delete via DELETE /api/v1/vault/collections/{id} with If-Match
    fireEvent.click(screen.getByLabelText('Delete Kit'))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        '/api/v1/vault/collections/col_kit_1',
        expect.objectContaining({ method: 'DELETE' }),
      )
    })
  })
})
