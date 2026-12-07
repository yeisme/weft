import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { HostAdapter } from '../../host'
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
    importFiles: vi.fn().mockResolvedValue(null),
    pasteToVault: vi.fn().mockResolvedValue({
      deduplicated: false,
      asset: {
        id: 'ast_pasted_99',
        blob_sha256: 'f'.repeat(64),
        title: 'Pasted Spark',
        stage: 'spark',
        rating: 0,
        source_type: 'local',
        rights: 'user-private',
        sensitivity: 'normal',
        qa_status: 'pending',
        revision: 1,
        created_at: '2026-12-07T00:00:00Z',
        updated_at: '2026-12-07T00:00:00Z',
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

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('Weft Capsule privacy redaction & instant search workflow', () => {
  it('redacts sensitivity=restricted thumbnails, copies weft://asset/ ref on Enter, and invokes paste/openMain', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url.startsWith('/api/v1/vault/assets')) {
        return new Response(
          JSON.stringify({
            total: 2,
            items: [
              {
                id: 'ast_public_1',
                blob_sha256: '1'.repeat(64),
                title: 'Warm Paper Reference',
                stage: 'curated',
                rating: 5,
                source_type: 'local',
                rights: 'internal',
                sensitivity: 'normal',
                qa_status: 'approved',
                revision: 1,
                created_at: '2026-12-07T00:00:00Z',
                updated_at: '2026-12-07T00:00:00Z',
              },
              {
                id: 'ast_secret_2',
                blob_sha256: '2'.repeat(64),
                title: 'Restricted Asset',
                stage: 'spark',
                rating: 0,
                source_type: 'local',
                rights: 'user-private',
                sensitivity: 'restricted',
                qa_status: 'approved',
                revision: 1,
                created_at: '2026-12-07T00:00:00Z',
                updated_at: '2026-12-07T00:00:00Z',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response(JSON.stringify({ ok: true }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      })
    })

    const adapter = makeMockAdapter()
    render(<CapsuleApp adapter={adapter} />)

    const shell = screen.getByTestId('capsule-shell')
    expect(shell).toHaveAttribute('data-expanded', 'false')

    const searchInput = screen.getByLabelText(/Search Weft assets/i)
    fireEvent.focus(searchInput)
    fireEvent.change(searchInput, { target: { value: 'paper' } })
    expect(shell).toHaveAttribute('data-expanded', 'true')

    await waitFor(() => {
      expect(screen.getByText('Warm Paper Reference')).toBeInTheDocument()
      expect(screen.getByText('Restricted Asset')).toBeInTheDocument()
    })

    // STRICT PRIVACY: sensitivity=restricted asset NEVER renders an <img> tag!
    const restrictedRow = screen.getByTestId('capsule-item-ast_secret_2')
    expect(screen.getByTestId('capsule-redacted-ast_secret_2')).toBeInTheDocument()
    expect(restrictedRow.querySelectorAll('img').length).toBe(0)

    // Public asset renders same-origin mygo /media thumbnail
    const publicRow = screen.getByTestId('capsule-item-ast_public_1')
    expect(publicRow.querySelector('img')?.getAttribute('src')).toBe('/media/ast_public_1/thumb256')

    // Press Enter -> copies weft://asset/ ref
    fireEvent.keyDown(searchInput, { key: 'Enter' })
    await waitFor(() => {
      expect(adapter.copyText).toHaveBeenCalledWith('weft://asset/ast_public_1')
    })

    fireEvent.click(screen.getByLabelText('Copy asset ast_public_1'))
    await waitFor(() => {
      expect(adapter.copyAsset).toHaveBeenCalledWith('ast_public_1')
    })

    fireEvent.click(screen.getByLabelText('Open Warm Paper Reference in Weft'))
    await waitFor(() => {
      expect(adapter.openMain).toHaveBeenCalledWith('/library?asset=ast_public_1')
    })

    fireEvent.keyDown(searchInput, { key: 'v', metaKey: true })
    await waitFor(() => {
      expect(adapter.pasteToVault).toHaveBeenCalled()
    })
  })
})
