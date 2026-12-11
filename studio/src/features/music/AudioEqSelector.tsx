import { Sliders } from 'lucide-react'
import { SegmentedPill } from '../../components/ui/SegmentedPill'
import { useM20ShellAiT, type M20ShellAiKey } from '../../i18n/m20ShellAiCopy'
import { useAudioPlayerStore } from '../../state/audioPlayerStore'
import { AUDIO_EQ_PRESETS, type AudioEqPreset } from './audioEqEngine'

const PRESET_LABEL_KEYS: Record<AudioEqPreset, M20ShellAiKey> = {
  flat: 'eqFlat',
  warm_paper: 'eqWarmPaper',
  vocal: 'eqVocal',
  late_night: 'eqLateNight',
  studio: 'eqStudio',
}

/**
 * Compact WebAudio Equalizer preset selector used in NowPlayingPlayerView and MusicPage.
 */
export function AudioEqSelector({ compact = false }: { compact?: boolean }) {
  const t = useM20ShellAiT()
  const eqPreset = useAudioPlayerStore((s) => s.eqPreset)
  const setEqPreset = useAudioPlayerStore((s) => s.setEqPreset)

  return (
    <div
      data-testid="audio-eq-selector"
      className={`flex max-w-full items-center gap-2 ${compact ? '' : 'justify-center'}`}
    >
      <span className="inline-flex shrink-0 items-center gap-1 text-xs text-[var(--ink-2)]">
        <Sliders className="h-3.5 w-3.5" aria-hidden="true" />
        {!compact && <span>{t('eqTitle')}</span>}
      </span>
      <div className="max-w-full overflow-x-auto">
        <SegmentedPill
          size="xs"
          ariaLabel={t('eqTitle')}
          value={eqPreset}
          onChange={(val) => setEqPreset(val as AudioEqPreset)}
          options={AUDIO_EQ_PRESETS.map((p) => ({
            value: p.id,
            label: t(PRESET_LABEL_KEYS[p.id]),
            testId: `eq-preset-${p.id}`,
          }))}
        />
      </div>
    </div>
  )
}
