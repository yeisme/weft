import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ToastInboxPopover } from '../components/ui/ToastInboxPopover'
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
import { PricingLicenseCalculator } from '../features/monetize/PricingLicenseCalculator'
import { LocalCacheDiagnosticsPanel } from '../features/sync/LocalCacheDiagnosticsPanel'
import { useAudioPlayerStore } from '../state/audioPlayerStore'
import { useUIStore } from '../state/ui'
import { useUndoStore } from '../state/undoStore'
import { AppearancePrefsSection } from './AppearancePrefsSection'
import { PomodoroWidget } from './PomodoroWidget'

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

    fireEvent.click(screen.getByTestId('reduced-motion-toggle'))
    expect(useUIStore.getState().reducedMotion).toBe(true)
    expect(document.documentElement.dataset.reducedMotion).toBe('true')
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
        <UndoHistoryPopover />
      </QueryClientProvider>,
    )
    fireEvent.click(screen.getByTestId('undo-history-trigger'))
    expect(screen.getByText('Rename Note')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('history-quick-undo'))
    await waitFor(() => expect(undoFn).toHaveBeenCalledTimes(1))
  })

  it('#50 ToastInboxPopover logs toasts, marks read on open, and clears all', () => {
    useUIStore.getState().pushToast({ tone: 'info', title: 'Sync complete' })
    render(<ToastInboxPopover />)
    expect(screen.getByTestId('toast-inbox-unread-dot')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('toast-inbox-btn'))
    expect(screen.getByText('Sync complete')).toBeInTheDocument()
    expect(screen.queryByTestId('toast-inbox-unread-dot')).not.toBeInTheDocument()
    fireEvent.click(screen.getByTestId('toast-inbox-clear'))
    expect(screen.getByTestId('toast-inbox-empty')).toBeInTheDocument()
  })

  it('#51 AgentPromptLibrary inserts curated templates and saves custom prompts', () => {
    const onInsert = vi.fn()
    render(<AgentPromptLibrary currentInput="" onInsert={onInsert} />)
    fireEvent.click(screen.getByTestId('prompt-library-btn'))
    fireEvent.click(screen.getByTestId('prompt-item-builtin-arch'))
    expect(onInsert).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByTestId('prompt-library-btn'))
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

  it('#54 PricingLicenseCalculator computes net revenue and switches licenses', () => {
    render(<PricingLicenseCalculator />)
    fireEvent.change(screen.getByTestId('calc-price-input'), { target: { value: '100' } })
    fireEvent.change(screen.getByTestId('calc-fee-input'), { target: { value: '20' } })
    expect(screen.getByTestId('calc-net-unit')).toHaveTextContent('$80.00')
    expect(screen.getByTestId('calc-net-100')).toHaveTextContent('$8000')

    fireEvent.click(screen.getByTestId('license-preset-CC-BY-4.0'))
    expect(screen.getByTestId('license-snippet-preview')).toHaveTextContent('CC-BY-4.0')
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
