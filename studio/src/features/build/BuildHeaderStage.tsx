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

/** Save state of the document: saving spinner, amber unsaved dot, or a quiet saved check. */
export function SaveStatusBadge({ state }: { state: SaveState }) {
  const { ct } = useCraftT()
  const label = state === 'saving' ? ct('build.statusSaving') : state === 'dirty' ? ct('build.statusUnsaved') : ct('build.statusSaved')
  return (
    <span
      data-testid="build-save-status"
      data-state={state}
      className={`inline-flex h-6 shrink-0 items-center gap-1 rounded-full border px-2 text-[11px] font-medium whitespace-nowrap ${
        state === 'dirty' ? 'border-[var(--star-border)] bg-[var(--star-bg)] text-[var(--star)]' : 'border-transparent bg-transparent text-[var(--ink-2)]'
      }`}
    >
      {state === 'saving' ? (
        <Loader2 className="h-3 w-3 animate-spin" />
      ) : state === 'dirty' ? (
        <span className="h-1.5 w-1.5 rounded-full bg-[var(--star)]" />
      ) : (
        <Check className="h-3 w-3 text-[var(--ok)]" />
      )}
      <span>{label}</span>
    </span>
  )
}
