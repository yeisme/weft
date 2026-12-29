import { X } from 'lucide-react'
import { SetRow } from '../../components/page/Part'
import { Tooltip } from '../../components/ui/Tooltip'
import { useMusicMobileT } from '../../i18n/m17MusicMobileCopy'
import { useM20ShellAiT } from '../../i18n/m20ShellAiCopy'
import { useAudioPlayerStore } from '../../state/audioPlayerStore'
import { formatClock } from './musicFormat'

/** A stretch of the song that plays over and over: from here, to here. */
export function ABLoopControl() {
  const tMobile = useMusicMobileT()
  const t = useM20ShellAiT()
  const loopA = useAudioPlayerStore((state) => state.loopA)
  const loopB = useAudioPlayerStore((state) => state.loopB)
  const { setLoopA, setLoopB, clearLoop } = useAudioPlayerStore.getState()
  const state = loopA === null ? 'idle' : loopB === null ? 'armed' : 'active'
  const status = state === 'active' ? tMobile('loopRange', { a: formatClock(loopA ?? 0), b: formatClock(loopB ?? 0) })
    : state === 'armed' ? tMobile('loopArmed', { a: formatClock(loopA ?? 0) }) : tMobile('loopIdle')
  return (
    <div role="group" aria-label={t('abLoopTitle')} data-testid="ab-loop-bar" data-loop-state={state}>
      <SetRow name={t('abLoopTitle')} help={<span data-testid="ab-loop-status">{status}</span>}>
        <button type="button" className="weft-chip" data-size="sm" data-testid="ab-set-a" aria-pressed={loopA !== null} onClick={() => setLoopA()}>{t('abSetA')}</button>
        <button type="button" className="weft-chip" data-size="sm" data-testid="ab-set-b" aria-pressed={state === 'active'} onClick={() => setLoopB()}>{t('abSetB')}</button>
        {state !== 'idle' && (
          <Tooltip label={t('abClear')}>
            <button type="button" className="weft-icon-btn" data-size="sm" data-testid="ab-clear" aria-label={t('abClear')} onClick={clearLoop}><X size={14} /></button>
          </Tooltip>
        )}
      </SetRow>
    </div>
  )
}
