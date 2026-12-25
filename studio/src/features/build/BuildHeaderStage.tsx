import { ArrowRight, Check, Loader2 } from 'lucide-react'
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

/**
 * The single next-step action of the Build header: once a project is *realized* (or already
 * monetized) the work is publishable, so the row points at `/monetize`. Nothing else in the row
 * competes with it, and it stays out of the header while the work is still being built.
 */
export function PublishNextStep({ stage, label }: { stage: ProjectStage; label: string }) {
  if (stage !== 'realized' && stage !== 'monetized') return null
  return (
    <Link
      to="/monetize"
      data-testid="build-publish-cta"
      data-stage={stage}
      title={label}
      aria-label={label}
      className="hidden h-7 w-7 shrink-0 items-center justify-center gap-1 rounded-[var(--radius-control)] bg-[var(--ink)] px-0 text-[11px] font-semibold whitespace-nowrap text-[var(--bg-surface)] transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] md:inline-flex min-[1840px]:w-auto min-[1840px]:px-2.5"
    >
      <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span className="hidden min-[1840px]:inline">{label}</span>
    </Link>
  )
}

/** Whether the document is on the disk, in a word. It stays quiet unless there is something to save. */
export function SaveStatusBadge({ state }: { state: SaveState }) {
  const { ct } = useCraftT()
  const label = state === 'saving' ? ct('build.statusSaving') : state === 'dirty' ? ct('build.statusUnsaved') : ct('build.statusSaved')
  return (
    <span data-testid="build-save-status" data-state={state} role="status" className={`inline-flex items-center gap-1.5 whitespace-nowrap ${state === 'dirty' ? 'text-[var(--star)]' : 'text-[var(--ink-3)]'}`}>
      {state === 'saving' ? <Loader2 size={14} className="motion-safe:animate-spin" /> : state === 'dirty' ? <i className="h-1.5 w-1.5 rounded-full bg-[var(--star)]" /> : <Check size={14} />}
      <span className="hidden @min-[760px]:inline">{label}</span>
    </span>
  )
}
