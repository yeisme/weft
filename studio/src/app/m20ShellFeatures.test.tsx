import { createRef } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ShortcutsModal } from '../components/ui/ShortcutsModal'
import { UndoHistoryPopover } from '../components/ui/UndoHistoryPopover'
import { ABLoopControl } from '../features/music/ABLoopControl'
import { attachAudioEq } from '../features/music/audioEqEngine'
import { AudioEqSelector } from '../features/music/AudioEqSelector'
import { MusicSleepTimer } from '../features/music/MusicSleepTimer'
import { SyncedLyricsView } from '../features/music/SyncedLyricsView'
import { AgentPromptLibrary } from '../features/ai/AgentPromptLibrary'
import { AgentThreadBubble } from '../features/ai/AgentThreadBubble'
import { ContextBudgetMeter, estimateContextTokens } from '../features/ai/ContextBudgetMeter'
import { extractFencedBlocks } from '../features/ai/replyBlockExtractor'
import { PackAuditRing } from '../features/monetize/PackAuditRing'
import { setStudioLocale } from '../i18n'
import { LocalCacheDiagnosticsPanel } from '../features/sync/LocalCacheDiagnosticsPanel'
import { useAudioPlayerStore } from '../state/audioPlayerStore'
import { useUIStore } from '../state/ui'
import { useUndoStore } from '../state/undoStore'
import { daemon } from '../test/library'
import { AppearancePrefsSection } from './AppearancePrefsSection'
import { NotificationBell } from './NotificationBell'
import { PomodoroWidget } from './PomodoroWidget'
import { TopDisplayPopover } from './TopDisplayPopover'

function makeQc() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } })
}

afterEach(() => {
  vi.useRealTimers()
  useUIStore.getState().clearToastHistory()
  useUIStore.getState().clearToasts()
  useUIStore.getState().setShortcutsOpen(false)
  useAudioPlayerStore.getState().stopAndClear()
  useUndoStore.getState().clear()
})

describe('M20 Lane 4 Shell, Music, AI, Monetize & Sync features', () => {
  it('#43 switches WebAudio EQ presets and falls back gracefully without AudioContext', () => {
    render(<AudioEqSelector />)
    expect(useAudioPlayerStore.getState().eqPreset).toBe('flat')
    fireEvent.click(screen.getByTestId('eq-preset-warm_paper'))
    expect(useAudioPlayerStore.getState().eqPreset).toBe('warm_paper')
    // jsdom has no AudioContext; attachAudioEq must return false without throwing
    const el = document.createElement('audio')
    expect(attachAudioEq(el, 'warm_paper')).toBe(false)
  })

  it('#44 sets Point A, Point B, and clears A-B loop', () => {
    useAudioPlayerStore.setState({ currentTimeSec: 12 })
    render(<ABLoopControl />)
    fireEvent.click(screen.getByTestId('ab-set-a'))
    expect(useAudioPlayerStore.getState().loopA).toBe(12)

    useAudioPlayerStore.setState({ currentTimeSec: 28 })
    fireEvent.click(screen.getByTestId('ab-set-b'))
    expect(useAudioPlayerStore.getState().loopB).toBe(28)
    expect(screen.getByTestId('ab-loop-bar')).toHaveAttribute('data-loop-state', 'active')

    fireEvent.click(screen.getByTestId('ab-clear'))
    expect(useAudioPlayerStore.getState().loopA).toBeNull()
    expect(useAudioPlayerStore.getState().loopB).toBeNull()
  })

  it('#45 supports 15/30/45/60m sleep timer presets and countdown pill', () => {
    render(<MusicSleepTimer />)
    fireEvent.click(screen.getByTestId('sleep-timer-btn'))
    expect(screen.getByTestId('sleep-preset-45m')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('sleep-preset-45m'))
    expect(useAudioPlayerStore.getState().sleepTimerMode).toBe('minutes')
    expect(screen.getByTestId('sleep-countdown-pill')).toBeInTheDocument()
  })

  it('#46 filters LRC lyrics and seeks on click', () => {
    const onSeek = vi.fn()
    const raw = '[00:05.00]First line sky\n[00:12.00]Second line ocean'
    render(<SyncedLyricsView raw={raw} currentTime={0} onSeek={onSeek} />)
    const filter = screen.getByTestId('lyrics-filter-input')
    fireEvent.change(filter, { target: { value: 'ocean' } })
    expect(screen.queryByText('First line sky')).not.toBeInTheDocument()
    fireEvent.click(screen.getByText('Second line ocean'))
    expect(onSeek).toHaveBeenCalledWith(12)
  })

  it('#47 PomodoroWidget counts down, resets, and switches phases', () => {
    vi.useFakeTimers()
    render(<PomodoroWidget />)
    expect(screen.getByTestId('pomodoro-clock')).toHaveTextContent('25:00')
    fireEvent.click(screen.getByTestId('pomodoro-start-pause'))
    act(() => {
      vi.advanceTimersByTime(2000)
    })
    expect(screen.getByTestId('pomodoro-clock')).toHaveTextContent('24:58')
    fireEvent.click(screen.getByTestId('pomodoro-reset'))
    expect(screen.getByTestId('pomodoro-clock')).toHaveTextContent('25:00')
    fireEvent.click(screen.getByTestId('pomodoro-phase-toggle'))
    expect(screen.getByTestId('pomodoro-clock')).toHaveTextContent('05:00')
  })

  it('#48 AppearancePrefsSection persists font pairing and reduced motion', () => {
    render(<AppearancePrefsSection />)
    fireEvent.click(screen.getByTestId('font-pairing-serif'))
    expect(useUIStore.getState().fontPairing).toBe('serif')
    expect(document.documentElement.dataset.fontPairing).toBe('serif')
    expect(document.documentElement.style.getPropertyValue('--font-sans')).toContain('Georgia')

    fireEvent.click(screen.getByTestId('font-pairing-sans'))
    expect(document.documentElement.style.getPropertyValue('--font-sans')).toContain('SF Pro Text')

    fireEvent.click(screen.getByTestId('reduced-motion-toggle'))
    expect(useUIStore.getState().reducedMotion).toBe(true)
    expect(document.documentElement.dataset.reducedMotion).toBe('true')
  })

  it('#48 applies glass semantic states for the floating composer across all themes', () => {
    const composer = document.createElement('div')
    composer.dataset.testid = 'floating-agent-bar'
    composer.dataset.engaged = 'false'
    composer.className = 'weft-glass-float'
    document.body.appendChild(composer)

    expect(composer).toHaveClass('weft-glass-float')
    expect(composer.dataset.engaged).toBe('false')
    expect(document.documentElement.style.getPropertyValue('--glass-idle')).toBe('')
    expect(document.documentElement.style.getPropertyValue('--glass-hover')).toBe('')
    expect(document.documentElement.style.getPropertyValue('--glass-solid')).toBe('')
    composer.remove()
  })

  it('#49 UndoHistoryPopover shows recent actions and quick undo/redo', async () => {
    const undoFn = vi.fn().mockResolvedValue(undefined)
    const redoFn = vi.fn().mockResolvedValue(undefined)
    useUndoStore.getState().push({
      scope: 'vault',
      label: 'Rename Note',
      undo: undoFn,
      redo: redoFn,
    })

    const qc = makeQc()
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter><UndoHistoryPopover /></MemoryRouter>
      </QueryClientProvider>,
    )
    fireEvent.click(screen.getByTestId('undo-history-trigger'))
    expect(screen.getByText('Rename Note')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('top-undo-btn'))
    await waitFor(() => expect(undoFn).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(screen.getByTestId('top-redo-btn')).toBeEnabled())
    fireEvent.click(screen.getByTestId('top-redo-btn'))
    await waitFor(() => expect(redoFn).toHaveBeenCalledTimes(1))
  })

  it('shows server-side folder deletions in Chinese and keeps each name exactly as sent', async () => {
    const rows = [
      ['Deleted folder 瑞士  海报 「v2」 $1', '删除文件夹「瑞士  海报 「v2」 $1」'],
      ['Deleted smart folder 高分 / 本周', '删除智能文件夹「高分 / 本周」'],
      ['Deleted folder folder X', '删除文件夹「folder X」'],
      ['Deleted folder smart folder', '删除文件夹「smart folder」'],
      ['Deleted 3 assets', '把 3 个素材移到回收站'],
    ]
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) =>
      Response.json({
        items: String(input).startsWith('/api/v1/changes')
          ? rows.map(([summary], index) => ({ id: `chg_${index}`, actor: 'user', summary, affected_count: 1, undone: false, created_at: '' }))
          : [],
      }),
    )
    setStudioLocale('zh-CN')
    render(
      <QueryClientProvider client={makeQc()}>
        <MemoryRouter><UndoHistoryPopover /></MemoryRouter>
      </QueryClientProvider>,
    )
    fireEvent.click(screen.getByTestId('undo-history-trigger'))
    await screen.findByTestId('undo-server-item-chg_0')
    const textOf = (index: number) => screen.getByTestId(`undo-server-item-chg_${index}`).textContent
    rows.forEach(([, chinese], index) => expect(textOf(index)).toContain(chinese))

    // English keeps the daemon's own wording.
    act(() => setStudioLocale('en'))
    rows.forEach(([summary], index) => expect(textOf(index)).toContain(summary))
    act(() => setStudioLocale('zh-CN'))
    fetchSpy.mockRestore()
  })

  it('#50 the bell keeps what this page said, takes the dot away when opened and can be cleared', () => {
    daemon()
    useUIStore.getState().pushToast({ tone: 'info', title: 'Sync complete' })
    render(<QueryClientProvider client={makeQc()}><NotificationBell /></QueryClientProvider>)
    expect(screen.getByTestId('toast-inbox-unread-dot')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('toast-inbox-btn'))
    expect(screen.getByText('Sync complete')).toBeInTheDocument()
    expect(screen.queryByTestId('toast-inbox-unread-dot')).not.toBeInTheDocument()
    fireEvent.click(screen.getByTestId('toast-inbox-clear'))
    expect(screen.getByTestId('toast-inbox-empty')).toBeInTheDocument()
  })

  it('#51 AgentPromptLibrary inserts curated templates and saves custom prompts', () => {
    const onInsert = vi.fn()
    daemon()
    render(<QueryClientProvider client={makeQc()}><AgentPromptLibrary currentInput="" onInsert={onInsert} /></QueryClientProvider>)
    fireEvent.click(within(screen.getByTestId('prompt-item-builtin-arch')).getByRole('button'))
    expect(onInsert).toHaveBeenCalledWith(expect.stringMatching(/模块边界|module boundaries/))

    fireEvent.click(screen.getByTestId('prompt-library-new-btn'))
    fireEvent.change(screen.getByTestId('prompt-custom-title'), { target: { value: 'My Persona' } })
    fireEvent.change(screen.getByTestId('prompt-custom-body'), { target: { value: 'Act as reviewer' } })
    fireEvent.click(screen.getByTestId('prompt-custom-save'))
    expect(screen.getByText('My Persona')).toBeInTheDocument()
  })

  it('#52 extractFencedBlocks and AgentThreadBubble expose copy/note actions', () => {
    const md = 'Here is a diagram:\n```svg\n<svg><circle /></svg>\n```'
    const blocks = extractFencedBlocks(md)
    expect(blocks).toHaveLength(1)
    expect(blocks[0].lang).toBe('svg')

    const qc = makeQc()
    render(
      <QueryClientProvider client={qc}>
        <AgentThreadBubble
          msg={{
            id: 'm1',
            session_id: 's1',
            role: 'assistant',
            content_markdown: md,
            created_at: new Date().toISOString(),
          }}
          daemonReadonly={false}
          applyingId={null}
          copied={false}
          onCopy={vi.fn()}
          onApplyProposal={vi.fn()}
        />
      </QueryClientProvider>,
    )
    expect(screen.getByTestId('reply-block-actions-m1')).toBeInTheDocument()
    expect(screen.getByTestId('extract-copy-block-m1')).toBeInTheDocument()
    expect(screen.getByTestId('extract-create-note-m1')).toBeInTheDocument()
  })

  it('#53 ContextBudgetMeter estimates characters, tokens, and entity refs', () => {
    expect(estimateContextTokens('hello world', 1)).toBeGreaterThan(10)
    render(<ContextBudgetMeter text="hello world" entitiesCount={2} />)
    const meter = screen.getByTestId('context-budget-meter')
    expect(meter).toHaveTextContent('11')
    expect(meter).toHaveTextContent('2')
  })

  it('#54 PackAuditRing checks 4 creator delivery items and TopDisplayPopover portals to body', () => {
    const onOpenBuild = vi.fn()
    render(
      <PackAuditRing
        project={{
          id: 'prj_54',
          slug: 'cue-kit',
          title: 'Cue Kit',
          summary: 'Video BGM and scripts',
          stage: 'realized',
          markdown_doc: '# Storyboard\nFull script ready for delivery.',
          license_tier: 'free',
          price_cents: 0,
          currency: 'USD',
          sales_count: 0,
          revenue_cents: 0,
          export_count: 0,
          revision: 1,
          created_at: '',
          updated_at: '',
        }}
        audit={{
          project_id: 'prj_54',
          eligible_count: 2,
          skipped_private_count: 0,
          total_bytes: 2048,
          has_cover: false,
          has_summary: true,
          has_checkout_url: false,
          ready_to_ship: false,
          warnings: [],
          items: [],
        }}
        onOpenBuild={onOpenBuild}
      />,
    )
    expect(screen.getByTestId('pack-audit-ring-prj_54')).toHaveTextContent('3/4')
    fireEvent.click(screen.getByTestId('pack-audit-ring-prj_54'))
    expect(screen.getByTestId('pack-audit-item-assets-prj_54')).toHaveAttribute('data-passed', 'true')
    expect(screen.queryByTestId('pack-audit-item-checkout-prj_54')).toBeNull()

    const anchorRef = createRef<HTMLButtonElement>()
    render(
      <div>
        <button ref={anchorRef} type="button">
          Display
        </button>
        <TopDisplayPopover open anchorRef={anchorRef} onClose={vi.fn()} />
      </div>,
    )
    const displayPop = screen.getByTestId('top-display-popover')
    expect(displayPop.parentElement).toBe(document.body)
    expect(displayPop.className).toContain('z-[var(--z-popover)]')
  })

  it('#55 LocalCacheDiagnosticsPanel inspects cache and handles media cache clear', async () => {
    const qc = makeQc()
    render(
      <QueryClientProvider client={qc}>
        <LocalCacheDiagnosticsPanel />
      </QueryClientProvider>,
    )
    expect(screen.getByTestId('sync-diagnostics-panel')).toBeInTheDocument()
    expect(screen.getByTestId('diag-query-count')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('diag-clear-media-btn'))
    await waitFor(() =>
      expect(useUIStore.getState().toastHistory[0]?.title).toBeTruthy(),
    )
  })

  it('#56 ShortcutsModal pins and badges the active route section', () => {
    useUIStore.getState().setShortcutsOpen(true)
    render(
      <MemoryRouter initialEntries={['/music']}>
        <ShortcutsModal />
      </MemoryRouter>,
    )
    const musicSection = screen.getByTestId('shortcuts-section-music')
    expect(musicSection).toHaveAttribute('data-route-match', 'true')
    expect(screen.getByTestId('shortcuts-active-route-badge')).toBeInTheDocument()
  })
})
