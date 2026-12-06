import { PolarAngleAxis, RadialBar, RadialBarChart, ResponsiveContainer } from 'recharts'
import { ArrowRight, Plus, Share2, Sparkles } from 'lucide-react'
import type { DramaProjectDTO, OverviewStageStatDTO } from '../../api/types.gen'
import { CreativeIconBadge } from '../../components/icons/CreativeIcon'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { useI18n } from '../../i18n'
import { DRAMA_STAGES, getGenreLabel, getStageLabel } from '../drama/dramaConstants'

interface OverviewHeroCardProps {
  activeProject?: DramaProjectDTO | null
  completionPct: number
  dramaStages: OverviewStageStatDTO[]
  seedingDemo: boolean
  writeDisabled: boolean
  onContinueDrama: (projectId: string) => void
  onOpenExport: (projectId: string) => void
  onSeedDemo: () => void
  onCreateProject: () => void
}

export function OverviewHeroCard({
  activeProject,
  completionPct,
  dramaStages,
  seedingDemo,
  writeDisabled,
  onContinueDrama,
  onOpenExport,
  onSeedDemo,
  onCreateProject,
}: OverviewHeroCardProps) {
  const { locale, t } = useI18n()
  const isZh = locale === 'zh-CN'

  const clampedPct = Math.max(0, Math.min(100, Math.round(completionPct || 0)))
  const radialData = [{ name: 'completion', value: clampedPct, fill: '#e2b166' }]

  const stageMap = new Map(dramaStages.map((s) => [s.stage, s]))

  if (!activeProject) {
    return (
      <section
        data-testid="overview-hero-empty"
        className="weft-card relative overflow-hidden rounded-3xl p-7 sm:p-8"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full opacity-20 blur-3xl"
          style={{ background: 'radial-gradient(circle, #e2b166 0%, transparent 70%)' }}
        />
        <div className="relative flex flex-col items-start justify-between gap-6 lg:flex-row lg:items-center">
          <div className="max-w-2xl space-y-3">
            <div className="flex items-center gap-3">
              <CreativeIconBadge icon="clapperboard" accent="amber" size="lg" />
              <div>
                <span className="text-[11px] font-medium uppercase tracking-wider text-[var(--amber)]">
                  {t('overview.heroBadge')}
                </span>
                <h1 className="text-xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-[24px]">
                  {t('overview.emptyHeroTitle')}
                </h1>
              </div>
            </div>
            <p className="text-xs leading-relaxed text-[var(--text-secondary)] sm:text-[13px]">
              {t('overview.emptyHeroDesc')}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Button
              variant="primary"
              size="md"
              disabled={writeDisabled || seedingDemo}
              data-testid="overview-seed-demo-btn"
              onClick={onSeedDemo}
            >
              <Sparkles className="h-4 w-4" />
              <span>{seedingDemo ? t('drama.seedingDemo') : t('drama.seedDemoCta')}</span>
            </Button>
            <Button
              variant="secondary"
              size="md"
              disabled={writeDisabled}
              data-testid="overview-create-project-btn"
              onClick={onCreateProject}
            >
              <Plus className="h-4 w-4" />
              <span>{t('drama.newBlankProject')}</span>
            </Button>
          </div>
        </div>
      </section>
    )
  }

  return (
    <section
      data-testid="overview-hero-active"
      className="weft-card relative overflow-hidden rounded-3xl p-6 sm:p-7"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-12 -top-16 h-64 w-64 rounded-full opacity-15 blur-3xl"
        style={{ background: 'radial-gradient(circle, #e2b166 0%, transparent 72%)' }}
      />

      <div className="relative flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0 flex-1 space-y-4">
          <div className="flex items-start gap-3.5">
            <CreativeIconBadge
              icon={activeProject.icon || 'clapperboard'}
              accent={activeProject.accent_color || 'amber'}
              size="lg"
            />
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-medium text-[var(--text-muted)]">
                  {t('overview.activeEpisode')}
                </span>
                <Badge tone="amber">{getGenreLabel(activeProject.genre, locale)}</Badge>
              </div>
              <h1 className="truncate text-xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-[24px]">
                {activeProject.title}
              </h1>
              {activeProject.summary && (
                <p className="line-clamp-2 max-w-2xl text-xs leading-relaxed text-[var(--text-secondary)]">
                  {activeProject.summary}
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {DRAMA_STAGES.map((stage) => {
              const stat = stageMap.get(stage.id)
              const total = stat?.total ?? 0
              const ready = (stat?.ready ?? 0) + (stat?.approved ?? 0)
              return (
                <div
                  key={stage.id}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[var(--bg-well)] px-3 py-1 text-[11px]"
                >
                  <CreativeIconBadge icon={stage.icon} accent={stage.accent} size="xs" />
                  <span className="font-medium text-[var(--text-secondary)]">
                    {getStageLabel(stage.id, locale, true)}
                  </span>
                  <span className="font-mono tabular-nums text-[var(--text-primary)]">
                    {Math.min(ready, total)}/{total}
                  </span>
                </div>
              )
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <Button
              variant="primary"
              size="md"
              data-testid="overview-continue-drama-btn"
              onClick={() => onContinueDrama(activeProject.id)}
            >
              <span>{t('overview.continueDrama')}</span>
              <ArrowRight className="h-4 w-4" />
            </Button>
            <Button
              variant="secondary"
              size="md"
              data-testid="overview-export-drama-btn"
              onClick={() => onOpenExport(activeProject.id)}
            >
              <Share2 className="h-3.5 w-3.5" />
              <span>{t('drama.multiModelExport')}</span>
            </Button>
          </div>
        </div>

        {/* 5-Stage Completion Ring (Recharts RadialBarChart) */}
        <div className="flex shrink-0 items-center gap-4 self-start rounded-2xl bg-[var(--bg-well)] px-5 py-4 lg:self-center">
          <div className="relative h-28 w-28 shrink-0">
            <ResponsiveContainer width="100%" height="100%">
              <RadialBarChart
                cx="50%"
                cy="50%"
                innerRadius="72%"
                outerRadius="100%"
                barSize={9}
                data={radialData}
                startAngle={90}
                endAngle={-270}
              >
                <PolarAngleAxis type="number" domain={[0, 100]} angleAxisId={0} tick={false} />
                <RadialBar
                  background={{ fill: 'rgba(154,156,166,0.16)' }}
                  dataKey="value"
                  cornerRadius={10}
                />
              </RadialBarChart>
            </ResponsiveContainer>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-xl font-semibold tabular-nums text-[var(--text-primary)]">
                {clampedPct}%
              </span>
              <span className="text-[10px] text-[var(--text-muted)]">
                {isZh ? '完成度' : 'Ready'}
              </span>
            </div>
          </div>

          <div className="space-y-1 text-xs">
            <div className="font-medium text-[var(--text-primary)]">
              {t('overview.ringTitle')}
            </div>
            <p className="max-w-[140px] text-[11px] leading-relaxed text-[var(--text-secondary)]">
              {t('overview.ringDesc')}
            </p>
          </div>
        </div>
      </div>
    </section>
  )
}
