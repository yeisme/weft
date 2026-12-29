import { Choice } from '../../components/page/PageBar'
import { useM20ShellAiT, type M20ShellAiKey } from '../../i18n/m20ShellAiCopy'
import { useAudioPlayerStore } from '../../state/audioPlayerStore'
import { AUDIO_EQ_PRESETS, type AudioEqPreset } from './audioEqEngine'

const NAMES: Record<AudioEqPreset, M20ShellAiKey> = { flat: 'eqFlat', warm_paper: 'eqWarmPaper', vocal: 'eqVocal', late_night: 'eqLateNight', studio: 'eqStudio' }

export function useEqName() {
  const t = useM20ShellAiT()
  const preset = useAudioPlayerStore((s) => s.eqPreset)
  return t(NAMES[preset])
}

/** How the song sounds. */
export function AudioEqSelector() {
  const t = useM20ShellAiT()
  const preset = useAudioPlayerStore((s) => s.eqPreset)
  const setPreset = useAudioPlayerStore((s) => s.setEqPreset)
  return <Choice<AudioEqPreset> label={t('eqTitle')} value={preset} onChange={setPreset} options={AUDIO_EQ_PRESETS.map(({ id }) => ({ value: id, label: t(NAMES[id]), testId: `eq-preset-${id}` }))} />
}
