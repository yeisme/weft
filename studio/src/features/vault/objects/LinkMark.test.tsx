import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { setStudioLocale } from '../../../i18n'
import { LinkMark } from './LinkMark'

const state = vi.hoisted(() => ({ runs: [] as Array<Record<string, unknown>> }))

vi.mock('../../ai/layer/useResearchRuns', () => ({
  useRecentResearch: (select: (runs: Array<Record<string, unknown>>) => unknown) => select(state.runs),
}))

const link = { asset_id: 'asset-link', url: 'https://example.com/story' }
const base = { id: 'run-1', links: [link], phase: 'reading', counts: { read: 2 }, steps: [] }

describe('LinkMark', () => {
  beforeEach(() => { state.runs = []; setStudioLocale('en') })

  it('says what the tile is doing while research runs', () => {
    state.runs = [{ ...base, status: 'running', note: 'Reading the story' }]
    render(<LinkMark assetId="asset-link" />)
    expect(screen.getByTestId('link-mark-asset-link')).toHaveTextContent('Reading the story · 2 pages read')
  })

  it('announces an unread report', () => {
    state.runs = [{ ...base, status: 'finished', phase: 'finished', report: { markdown: '# Report' }, read: false }]
    render(<LinkMark assetId="asset-link" />)
    expect(screen.getByTestId('link-mark-asset-link')).toHaveTextContent('The report is ready')
  })

  it('disappears after the report has been read', () => {
    state.runs = [{ ...base, status: 'finished', phase: 'finished', report: { markdown: '# Report' }, read: true }]
    render(<LinkMark assetId="asset-link" />)
    expect(screen.queryByTestId('link-mark-asset-link')).toBeNull()
  })

  it('says when research was interrupted', () => {
    state.runs = [{ ...base, status: 'interrupted', phase: 'reading' }]
    render(<LinkMark assetId="asset-link" />)
    expect(screen.getByTestId('link-mark-asset-link')).toHaveTextContent('Research was interrupted')
  })
})
