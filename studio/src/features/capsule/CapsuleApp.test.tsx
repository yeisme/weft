import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { HostAdapter } from '../../host'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { CapsuleApp } from './CapsuleApp'

function makeMockAdapter(): HostAdapter {
  return {
    kind: 'mygo',
    caps: {
      nativeDialogs: true,
      clipboardImage: true,
      dragOut: false,
      reveal: true,
      capsule: true,
    },
    pickRepository: vi.fn().mockResolvedValue(null),
    importFiles: vi.fn().mockResolvedValue(null),
    pasteToVault: vi.fn().mockResolvedValue({
      dedupe_hit: false,
      asset: {
        id: 'ast_pasted_99',
        blob_sha256: 'f'.repeat(64),
        kind: 'reference',
        title: 'Pasted Ref',
        rights: 'user-private',
        sensitivity: 'normal',
        qa_status: 'pending',
        revision: 1,
        etag: 'W/"1"',
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      },
    }),
    copyText: vi.fn().mockResolvedValue(undefined),
    copyAsset: vi.fn().mockResolvedValue(undefined),
    openExternal: vi.fn().mockResolvedValue(undefined),
    toggleCapsule: vi.fn().mockResolvedValue(false),
    openMain: vi.fn().mockResolvedValue(undefined),
    onHostEvent: vi.fn().mockReturnValue(() => {}),
  }
}

beforeEach(() => {
  setStudioLocale('en')
})

afterEach(() => {
  cleanup()
  setStudioLocale('zh-CN')
  vi.restoreAllMocks()
})

describe('Weft Capsule privacy redaction & instant search workflow', () => {
  it('redacts sensitivity=restricted thumbnails, copies exact promptrepo:// ref on Enter, and invokes paste/openMain', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url.startsWith('/api/v1/repos') && !url.includes('/solutions')) {
        return new Response(
          JSON.stringify({ items: [{ id: 'official', display_label: 'Official' }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.includes('/solutions')) {
        return new Response(
          JSON.stringify({
            total: 1,
            items: [
              {
                key: { repo: 'official', package: 'image', id: 'eikona-realtexture-beta' },
                version: '1.0.0-beta.1',
                category: 'image',
                maturity: 'exploratory',
                rights: 'internal',
                locales: { en: { title: 'Real Texture Portrait', summary: 'Skin fidelity' } },
                role_count: 1,
                revision: { value: 'rev1', etag: '"rev:1"' },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.startsWith('/api/v1/vault/assets')) {
        return new Response(
          JSON.stringify({
            total: 2,
            items: [
              {
                id: 'ast_public_1',
                blob_sha256: '1'.repeat(64),
                kind: 'slot',
                slot: 'head_core',
                title: 'Public Head Ref',
                rights: 'internal',
                sensitivity: 'normal',
                qa_status: 'approved',
                revision: 1,
                etag: 'W/"1"',
                created_at: '2026-01-01T00:00:00Z',
                updated_at: '2026-01-01T00:00:00Z',
              },
              {
                id: 'ast_secret_2',
                blob_sha256: '2'.repeat(64),
                kind: 'reference',
                title: 'Restricted Portrait',
                rights: 'user-private',
                sensitivity: 'restricted',
                qa_status: 'approved',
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
      return new Response(JSON.stringify({ items: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })

    const adapter = makeMockAdapter()
    const qc = createStudioQueryClient()

    render(
      <QueryClientProvider client={qc}>
        <CapsuleApp adapter={adapter} />
      </QueryClientProvider>,
    )

    const shell = screen.getByTestId('capsule-shell')
    expect(shell).toHaveAttribute('data-expanded', 'false')

    const searchInput = screen.getByLabelText(/Search Weft recipes and visual assets/i)
    fireEvent.focus(searchInput)
    fireEvent.change(searchInput, { target: { value: 'real' } })
    expect(shell).toHaveAttribute('data-expanded', 'true')

    // Wait for both solution and vault items to render
    await waitFor(() => {
      expect(screen.getByText('Real Texture Portrait')).toBeInTheDocument()
      expect(screen.getByText('Public Head Ref')).toBeInTheDocument()
      expect(screen.getByText('Restricted Portrait')).toBeInTheDocument()
    })

    // STRICT PRIVACY: sensitivity=restricted asset NEVER renders an <img> tag!
    const restrictedRow = screen.getByTestId('capsule-item-ast:ast_secret_2')
    expect(screen.getByTestId('capsule-redacted-ast_secret_2')).toBeInTheDocument()
    expect(restrictedRow.querySelectorAll('img').length).toBe(0)

    // Public asset renders same-origin mygo /media thumbnail
    const publicRow = screen.getByTestId('capsule-item-ast:ast_public_1')
    const publicImg = publicRow.querySelector('img')
    expect(publicImg).not.toBeNull()
    expect(publicImg?.getAttribute('src')).toBe('/media/ast_public_1/thumb256')

    // Press Enter on first result (Solution) -> copies exact promptrepo:// ref
    fireEvent.keyDown(searchInput, { key: 'Enter' })
    await waitFor(() => {
      expect(adapter.copyText).toHaveBeenCalledWith(
        'promptrepo://official/image/eikona-realtexture-beta@1.0.0-beta.1?role=main&locale=en',
      )
    })

    // Copy Asset button -> host.copyAsset
    fireEvent.click(screen.getByLabelText('Copy asset ast_public_1'))
    await waitFor(() => {
      expect(adapter.copyAsset).toHaveBeenCalledWith('ast_public_1')
    })

    // Open in Studio button -> host.openMain
    fireEvent.click(screen.getByLabelText('Open Public Head Ref in Studio'))
    await waitFor(() => {
      expect(adapter.openMain).toHaveBeenCalledWith('/vault?asset=ast_public_1')
    })

    // Cmd+V invokes host.pasteToVault
    fireEvent.keyDown(searchInput, { key: 'v', metaKey: true })
    await waitFor(() => {
      expect(adapter.pasteToVault).toHaveBeenCalled()
    })
  })
})
