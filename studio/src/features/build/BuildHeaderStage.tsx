import { Check, Loader2, PackageCheck } from 'lucide-react'
import { Tooltip } from '../../components/ui/Tooltip'
import { Link } from 'react-router-dom'
import type { ProjectStage } from '../../api/types.gen'
import { getStageColor } from '../../design/stageColors'
import { useCraftT } from '../../i18n/craftCopy'
import type { SaveState } from './useProjectDraft'

/**
 * One stage dot, coloured by the shared `stageColors` map — never a local duplicate. The stage name
 * next to it carries the meaning, so the dot is decorative.
 */
export function StageDot({ stage }: { stage: ProjectStage }) {
  return (
    <span
      aria-hidden="true"
      data-stage={stage}
      className="h-1.5 w-1.5 shrink-0 rounded-full"
      style={{ backgroundColor: getStageColor(stage) }}
    />
  )
}

/** Once the work is real there is one thing left to do with it: hand it over. While it is still being written nothing is said. */
export function PublishNextStep({ stage, label }: { stage: ProjectStage; label: string }) {
  if (stage !== 'realized' && stage !== 'monetized') return null
  return (
    <Tooltip label={label} side="bottom">
      <Link to="/share" data-testid="build-publish-cta" data-stage={stage} aria-label={label} className="weft-icon-btn hidden md:@min-[500px]:inline-flex">
        <PackageCheck size={15} />
      </Link>
    </Tooltip>
  )
}

/** Whether the document is on the disk, in a word. It stays quiet unless there is something to save. */
export function SaveStatusBadge({ state }: { state: SaveState }) {
  const { ct } = useCraftT()
  const label = state === 'saving' ? ct('build.statusSaving') : state === 'dirty' ? ct('build.statusUnsaved') : ct('build.statusSaved')
  return (
    <span data-testid="build-save-status" data-state={state} role="status" className={`inline-flex items-center gap-1.5 whitespace-nowrap ${state === 'dirty' ? 'text-[var(--star)]' : 'text-[var(--ink-3)]'}`}>
      {state === 'saving' ? <Loader2 size={14} className="motion-safe:animate-spin" /> : state === 'dirty' ? <i className="h-1.5 w-1.5 rounded-full bg-[var(--star)]" /> : <Check size={14} />}
      <span className="sr-only @min-[760px]:not-sr-only">{label}</span>
    </span>
  )
}
