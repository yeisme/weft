import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ShortcutsModal } from '../../components/ui/ShortcutsModal'
import { setStudioLocale } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { AgentStepTimeline } from './AgentStreamTimeline'
import { AgentThreadView } from './AgentThreadView'
import { FloatingContextChip, FloatingQuickIntents } from './FloatingContextChip'
import { ProposalBatchGroup } from './ProposalDiffCard'
import { computeWordDiff } from './wordDiff'

afterEach(() => {
  setStudioLocale('zh-CN')
  useUIStore.setState({ shortcutsOpen: false })
})

describe('M18 Lane 6 Agent Craft, Proposal Diff & Shortcuts Overlay', () => {
  it('computes word-level diff segments and applies only selected proposals in batch', () => {
    const diff = computeWordDiff('old title draft', 'new title final')
    expect(diff.some((s) => s.type === 'removed' && s.text.includes('old'))).toBe(true)
    expect(diff.some((s) => s.type === 'added' && s.text.includes('new'))).toBe(true)
    expect(diff.some((s) => s.type === 'equal' && s.text.includes('title'))).toBe(true)

    const onApplyBatch = vi.fn()
    render(
      <ProposalBatchGroup
        daemonReadonly={false}
        applyingId={null}
        onApplyBatch={onApplyBatch}
        proposals={[
          { id: 'p1', kind: 'tag_batch', title: 'Tag A', summary: '', before_text: 'foo', after_text: 'bar', applied: false },
          { id: 'p2', kind: 'tag_batch', title: 'Tag B', summary: '', before_text: 'baz', after_text: 'qux', applied: false },
          { id: 'p3', kind: 'tag_batch', title: 'Tag C', summary: '', before_text: 'one', after_text: 'two', applied: false },
        ]}
      />,
    )

    const checkboxes = screen.getAllByRole('checkbox')
    expect(checkboxes).toHaveLength(3)
    fireEvent.click(checkboxes[1])

    const applyBtn = screen.getByTestId('proposal-batch-apply')
    expect(applyBtn).toHaveTextContent('2/3')
    fireEvent.click(applyBtn)
    expect(onApplyBatch).toHaveBeenCalledWith(['p1', 'p3'])
  })

  it('renders 4-section ShortcutsModal with tactile keycaps and live search filtering', () => {
    setStudioLocale('en')
    useUIStore.setState({ shortcutsOpen: true })
    render(<ShortcutsModal />)

    expect(screen.getByTestId('shortcuts-section-global')).toBeInTheDocument()
    expect(screen.getByTestId('shortcuts-section-library')).toBeInTheDocument()
    expect(screen.getByTestId('shortcuts-section-music')).toBeInTheDocument()
    expect(screen.getByTestId('shortcuts-section-build')).toBeInTheDocument()

    const wrapper = screen.getByTestId('shortcuts-search-wrapper')
    expect(wrapper.className).toContain('focus-within:border-[var(--line-strong)]')
    expect(wrapper.className).toContain('focus-within:ring-2')
    expect(wrapper.className).toContain('focus-within:ring-[var(--focus-ring)]')

    const search = screen.getByTestId('shortcuts-search-input')
    fireEvent.change(search, { target: { value: 'Zen' } })
    expect(screen.queryByTestId('shortcuts-section-global')).toBeNull()
    expect(screen.getByTestId('shortcuts-section-build')).toBeInTheDocument()

    fireEvent.change(search, { target: { value: 'nonexistent-xyz' } })
    expect(screen.getByText('No matching shortcuts')).toBeInTheDocument()
  })

  it('renders route/track-aware FloatingContextChip and 2 contextual quick-intent chips', () => {
    setStudioLocale('en')
    const onDismiss = vi.fn()
    const onPrefill = vi.fn()
    const qc = new QueryClient()

    render(
      <QueryClientProvider client={qc}>
        <FloatingContextChip
          routeProjectId={null}
          currentTrack={{
            asset_id: 'ast_1',
            title: 'Midnight Rain',
            artist: 'Weft',
            album: 'Singles',
            album_artist: 'Weft',
            track_num: 1,
            disc_num: 1,
            genre: 'Ambient',
            release_year: 2026,
            codec: 'flac',
            sample_rate: 48000,
            bit_depth: 24,
            channels: 2,
            duration_ms: 180_000,
            bitrate_kbps: 1411,
            lrc_available: false,
            is_hi_res: true,
            play_count: 1,
          } as never}
          dismissed={false}
          onDismiss={onDismiss}
        />
        <FloatingQuickIntents
          pathname="/build/proj_1"
          visible
          disabled={false}
          onPrefill={onPrefill}
        />
      </QueryClientProvider>,
    )

    const pill = screen.getByTestId('floating-context-pill')
    expect(pill).toHaveTextContent('Playing: Midnight Rain')
    fireEvent.click(screen.getByRole('button', { name: 'Remove context: Playing: Midnight Rain' }))
    expect(onDismiss).toHaveBeenCalledTimes(1)

    const intentsWrap = screen.getByTestId('floating-quick-intents')
    expect(intentsWrap.querySelectorAll('button')).toHaveLength(2)
    fireEvent.click(intentsWrap.querySelectorAll('button')[0])
    expect(onPrefill).toHaveBeenCalledTimes(1)
  })

  it('renders AgentStepTimeline as an ordered list with step status', () => {
    render(
      <AgentStepTimeline
        turn={{
          status: 'running',
          steps: [
            { id: 's1', kind: 'step', label: 'Reading 3 assets', done: true },
            { id: 's2', kind: 'tool', label: 'Generating layout', done: false },
          ],
          text: '',
          proposals: [],
          startedWithHistory: false,
        }}
      />,
    )

    const timeline = screen.getByTestId('agent-step-timeline')
    expect(timeline.querySelectorAll('ol > li')).toHaveLength(2)
  })

  it('renders 3 bilingual starter prompt chips in empty AgentThreadView and fills + focuses composer on click', () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ items: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )

    setStudioLocale('zh-CN')
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const { rerender } = render(
      <QueryClientProvider client={qc}>
        <AgentThreadView selectedAssetId={null} />
      </QueryClientProvider>,
    )

    const wrap = screen.getByTestId('agent-starter-prompts')
    expect(wrap.querySelectorAll('button')).toHaveLength(3)
    expect(wrap.textContent).not.toMatch(/\b0[123]\b/)
    expect(screen.getByTestId('agent-starter-prompt-0')).toHaveTextContent('提炼视觉特征')

    setStudioLocale('en')
    rerender(
      <QueryClientProvider client={qc}>
        <AgentThreadView selectedAssetId={null} />
      </QueryClientProvider>,
    )
    const chip0 = screen.getByTestId('agent-starter-prompt-0')
    expect(chip0).toHaveTextContent('Distill visual traits')
    fireEvent.click(chip0)

    const input = screen.getByTestId('drawer-thread-input')
    expect(input).toHaveValue('Distill key insights from selection')
    expect(document.activeElement).toBe(input)
  })
})
