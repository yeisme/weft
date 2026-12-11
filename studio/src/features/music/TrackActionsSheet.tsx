import { Info, ListEnd, ListPlus, ListStart } from 'lucide-react'
import type { AudioTrackDTO } from '../../api/endpoints/audio'
import { MobileBottomSheet } from '../../components/ui/MobileBottomSheet'
import { useMusicMobileT } from '../../i18n/m17MusicMobileCopy'
import { queueWithFeedback } from './musicQueue'

interface TrackActionsSheetProps {
  track: AudioTrackDTO | null
  open: boolean
  onClose: () => void
  onAddToPlaylist: (track: AudioTrackDTO) => void
  onInspect: (track: AudioTrackDTO) => void
}

export function TrackActionsSheet({
  track,
  open,
  onClose,
  onAddToPlaylist,
  onInspect,
}: TrackActionsSheetProps) {
  const t = useMusicMobileT()

  const actions = track
    ? [
        { id: 'next', label: t('playNext'), Icon: ListStart, run: () => queueWithFeedback([track], 'next', t) },
        { id: 'queue', label: t('addToQueue'), Icon: ListEnd, run: () => queueWithFeedback([track], 'end', t) },
        { id: 'playlist', label: t('addToPlaylist'), Icon: ListPlus, run: () => onAddToPlaylist(track) },
        { id: 'inspect', label: t('inspect'), Icon: Info, run: () => onInspect(track) },
      ]
    : []

  return (
    <MobileBottomSheet
      open={open && track !== null}
      onClose={onClose}
      title={track?.title}
      closeLabel={t('close')}
      testId="track-actions-sheet"
    >
      <ul className="pb-1">
        {actions.map(({ id, label, Icon, run }) => (
          <li key={id}>
            <button
              type="button"
              data-testid={`track-action-${id}`}
              onClick={() => {
                onClose()
                run()
              }}
              className="flex min-h-12 w-full items-center gap-3 rounded-xl px-2 text-left text-sm text-[var(--ink)] hover:bg-[var(--bg-hover)]"
            >
              <Icon className="h-5 w-5 text-[var(--ink-2)]" />
              {label}
            </button>
          </li>
        ))}
      </ul>
    </MobileBottomSheet>
  )
}
