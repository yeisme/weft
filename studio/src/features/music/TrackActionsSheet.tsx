import type { AudioTrackDTO } from '../../api/endpoints/audio'
import { MobileBottomSheet } from '../../components/ui/MobileBottomSheet'
import { useMusicMobileT } from '../../i18n/m17MusicMobileCopy'
import type { TrackAct } from './musicActs'

/** The menu of a song on a phone. */
export function TrackActionsSheet({ track, acts, onClose }: { track: AudioTrackDTO | null; acts: readonly TrackAct[]; onClose: () => void }) {
  const t = useMusicMobileT()
  return (
    <MobileBottomSheet open={track !== null} onClose={onClose} title={track?.title} closeLabel={t('close')} testId="track-actions-sheet">
      <ul className="pb-1">
        {acts.map(({ id, label, Icon, run }) => (
          <li key={id} className="weft-line">
            <button type="button" data-testid={`track-action-${id}`} className="flex min-h-12 w-full items-center gap-3 text-left text-[15px]" onClick={() => { onClose(); run() }}><Icon className="h-5 w-5 text-[var(--ink-3)]" strokeWidth={1.8} />{label}</button>
          </li>
        ))}
      </ul>
    </MobileBottomSheet>
  )
}
