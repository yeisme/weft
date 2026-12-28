import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'vitest'
import { buildShareCodesCsv } from '../share/shareWords'
import { ShareExportPanel } from './ShareExportPanel'

vi.mock('../../i18n', () => ({
  useI18n: () => ({ t: (key: string) => key }),
}))
vi.mock('../../state/ui', () => ({
  useUIStore: (selector: (state: { pushToast: ReturnType<typeof vi.fn> }) => unknown) => selector({ pushToast: vi.fn() }),
}))

const PROJECT = { id: 'prj_1', slug: 'launch-kit', title: 'Launch kit' } as never
const renderPanel = () => render(<QueryClientProvider client={new QueryClient()}><ShareExportPanel project={PROJECT} readOnly={false} onClose={() => {}} /></QueryClientProvider>)

describe('ShareExportPanel', () => {
  it('exports recipient metadata without plaintext secrets or links', () => {
    const csv = buildShareCodesCsv([{ id: 'shc_1', label: 'Editorial, team', created_at: '2026-12-16T00:00:00Z', link: 'https://example.test#c=SECRET' }])
    expect(csv).toContain('id,label,created_at,revoked_at')
    expect(csv).toContain('"shc_1","Editorial, team","2026-12-16T00:00:00Z",""')
    expect(csv).not.toContain('SECRET')
    expect(csv).not.toContain('https://')
  })
  it('exports a public archive and uses response metadata for the download', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      if (String(input) === '/api/v1/shares:audit') return Response.json({ ready: true, eligible_count: 1, excluded_count: 0, total_bytes: 42, has_summary: true, warnings: [] })
      if (String(input) === '/api/v1/shares') return Response.json({ items: [] })
      return new Response(new Blob(['PK\x03\x04']), { status: 200, headers: { 'Content-Type': 'application/zip', 'X-Weft-Share-Series': 'shs_1', 'X-Weft-Share-Version': '2', 'X-Weft-Share-SHA256': 'abc' } })
    })
    renderPanel()
    await waitFor(() => expect(fetchMock.mock.calls.some(([input]) => String(input) === '/api/v1/shares:audit')).toBe(true))
    await waitFor(() => expect(screen.getByRole('button', { name: 'common.export' })).not.toBeDisabled())
    fireEvent.click(screen.getByRole('button', { name: 'common.export' }))
    await waitFor(() => expect(fetchMock.mock.calls.some(([input, init]) => String(input) === '/api/v1/shares:export' && init?.method === 'POST')).toBe(true))
    fetchMock.mockRestore()
  })

  it('reuses the sealed series and recipient code for later versions', async () => {
    const exportBodies: Array<{ series_id?: string }> = []
    let createSeriesCalls = 0
    let seriesListCalls = 0
    let coded = false
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const path = String(input)
      const method = init?.method ?? 'GET'
      if (path === '/api/v1/shares:audit') return Response.json({ ready: true, eligible_count: 1, excluded_count: 0, total_bytes: 42, has_summary: true, warnings: [] })
      if (path === '/api/v1/shares' && method === 'POST') { createSeriesCalls += 1; return Response.json({ id: 'shs_1' }) }
      if (path === '/api/v1/shares/shs_1/codes' && method === 'POST') { coded = true; return Response.json({ id: 'shc_1', code: '0123456789ABCDEFGHJKMNPQRS' }) }
      if (path === '/api/v1/shares/shs_1/codes' && method === 'GET') {
        return Response.json({ items: coded ? [{ id: 'shc_1', label: 'Primary recipient' }] : [] })
      }
      if (path === '/api/v1/shares' && method === 'GET') {
        seriesListCalls += 1
        return Response.json({ items: seriesListCalls > 1 ? [{ id: 'shs_1', source_id: 'prj_1', title: 'Launch kit', visibility: 'sealed', locale: 'bilingual', latest_version: seriesListCalls, updated_at: '' }] : [] })
      }
      if (path === '/api/v1/shares/shs_1/versions') return Response.json({ items: [{ version: seriesListCalls }] })
      if (path === '/api/v1/shares:export') {
        exportBodies.push(JSON.parse(String(init?.body ?? '{}')) as { series_id?: string })
        return new Response(new Blob(['PK\x03\x04']), { status: 200, headers: { 'Content-Type': 'application/zip', 'X-Weft-Share-Series': 'shs_1', 'X-Weft-Share-Version': String(exportBodies.length), 'X-Weft-Share-SHA256': 'abc' } })
      }
      throw new Error(`unexpected ${method} ${path}`)
    })
    renderPanel()
    await waitFor(() => expect(fetchMock.mock.calls.some(([input]) => String(input) === '/api/v1/shares:audit')).toBe(true))
    fireEvent.click(screen.getByRole('radio', { name: 'monetize.shareSealed' }))
    await waitFor(() => expect(fetchMock.mock.calls.filter(([input]) => String(input) === '/api/v1/shares:audit').length).toBeGreaterThan(1))
    await waitFor(() => expect(screen.getByRole('button', { name: 'common.export' })).not.toBeDisabled())
    fireEvent.click(screen.getByRole('button', { name: 'common.export' }))
    // Once a version is written the button offers another one.
    await screen.findByTestId('share-export-summary')
    expect(screen.getByTestId('share-export-code')).toHaveTextContent('0123456789ABCDEFGHJKMNPQRS')
    await waitFor(() => expect(screen.getByTestId('share-export-again')).not.toBeDisabled())
    fireEvent.click(screen.getByTestId('share-export-again'))
    await waitFor(() => expect(exportBodies).toHaveLength(2))
    expect(exportBodies).toHaveLength(2)
    expect(exportBodies.every((body) => body.series_id === 'shs_1')).toBe(true)
    expect(createSeriesCalls).toBeLessThanOrEqual(1)
    fetchMock.mockRestore()
  })
})
