import { Fragment } from 'react'
import { ChevronRight } from 'lucide-react'
import type { DramaStage, DramaStageCountDTO, DramaStageItemDTO } from '../../api/types.gen'
import { CreativeIconBadge } from '../../components/icons/CreativeIcon'
import { useI18n } from '../../i18n'
import { DRAMA_STAGES } from './dramaConstants'

interface DramaStageStepperProps {
  activeStage: DramaStage
  items: DramaStageItemDTO[]
  stageCounts?: Record<string, DramaStageCountDTO>
  onSelectStage: (stage: DramaStage) => void
}

export function DramaStageStepper({
  activeStage,
  items,
  stageCounts,
  onSelectStage,
}: DramaStageStepperProps) {
  const { locale, t } = useI18n()
  const isZh = locale === 'zh-CN'

  const getCounts = (stageId: DramaStage): { total: number; ready: number } => {
    const stageItems = items.filter((it) => it.stage === stageId)
    if (stageItems.length > 0 || items.length > 0) {
      const ready = stageItems.filter(
        (it) => it.status === 'ready' || it.status === 'approved',
      ).length
      return { total: stageItems.length, ready }
    }
    const server = stageCounts?.[stageId]
    if (server) {
      return {
        total: server.total,
        ready: Math.min(server.total, (server.ready ?? 0) + (server.approved ?? 0)),
      }
    }
    return { total: 0, ready: 0 }
  }

  return (
    <nav
      aria-label={t('drama.stagesAria')}
      data-testid="drama-stage-stepper"
      className="flex items-center gap-1.5 overflow-x-auto pb-1"
    >
      {DRAMA_STAGES.map((spec, idx) => {
        const active = spec.id === activeStage
        const counts = getCounts(spec.id)
        const allReady = counts.total > 0 && counts.ready >= counts.total

        return (
          <Fragment key={spec.id}>
            <button
              type="button"
              data-testid={`drama-stage-tab-${spec.id}`}
              aria-current={active ? 'step' : undefined}
              onClick={() => onSelectStage(spec.id)}
              className={`group flex min-w-[172px] flex-1 items-center gap-3 rounded-2xl px-3.5 py-3 text-left transition-all duration-150 cursor-pointer ${
                active
                  ? 'weft-card ring-1 ring-[var(--accent)]/45 shadow-md'
                  : 'bg-[var(--bg-panel)]/55 text-[var(--text-secondary)] hover:bg-[var(--bg-panel)] hover:text-[var(--text-primary)]'
              }`}
            >
              <CreativeIconBadge icon={spec.icon} accent={spec.accent} size="sm" />

              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-1.5">
                  <span className="truncate text-xs font-semibold text-[var(--text-primary)]">
                    <span className="mr-1 font-mono text-[10px] opacity-60">0{spec.step}</span>
                    {isZh ? spec.titleZh : spec.titleEn}
                  </span>
                </div>
                <div className="mt-0.5 flex items-center gap-1.5 text-[10px]">
                  <span
                    className={`rounded-full px-1.5 py-0.5 font-mono tabular-nums ${
                      allReady
                        ? 'bg-[var(--emerald-bg)] text-[var(--emerald)]'
                        : 'bg-[var(--bg-well)] text-[var(--text-muted)]'
                    }`}
                  >
                    {counts.ready}/{counts.total}
                  </span>
                  <span className="truncate text-[var(--text-muted)]">
                    {counts.total === 0
                      ? isZh
                        ? '待添加'
                        : 'Empty'
                      : allReady
                        ? isZh
                          ? '已就绪'
                          : 'Ready'
                        : isZh
                          ? '制作中'
                          : 'In progress'}
                  </span>
                </div>
              </div>
            </button>

            {idx < DRAMA_STAGES.length - 1 && (
              <ChevronRight
                className="h-4 w-4 shrink-0 text-[var(--text-muted)]/50"
                aria-hidden="true"
              />
            )}
          </Fragment>
        )
      })}
    </nav>
  )
}
