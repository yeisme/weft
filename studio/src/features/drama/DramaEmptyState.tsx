import { Plus, Sparkles } from 'lucide-react'
import type { DramaStage } from '../../api/types.gen'
import { CreativeIconBadge } from '../../components/icons/CreativeIcon'
import { Button } from '../../components/ui/Button'
import { useI18n } from '../../i18n'
import { DRAMA_STAGES, getStageSpec } from './dramaConstants'

interface DramaEmptyStateProps {
  seedingDemo: boolean
  writeDisabled: boolean
  onSeedDemo: () => void
  onCreateBlank: () => void
}

export function DramaEmptyState({
  seedingDemo,
  writeDisabled,
  onSeedDemo,
  onCreateBlank,
}: DramaEmptyStateProps) {
  const { locale, t } = useI18n()
  const isZh = locale === 'zh-CN'

  return (
    <div
      data-testid="drama-empty-state"
      className="flex h-full items-center justify-center overflow-y-auto p-6"
    >
      <div className="weft-card max-w-2xl space-y-6 rounded-3xl p-8 text-center">
        <div className="mx-auto flex justify-center">
          <CreativeIconBadge icon="clapperboard" accent="amber" size="lg" />
        </div>
        <div className="space-y-2">
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            {t('drama.emptyTitle')}
          </h1>
          <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
            {t('drama.emptyDesc')}
          </p>
        </div>

        <div className="grid grid-cols-5 gap-2">
          {DRAMA_STAGES.map((st) => (
            <div
              key={st.id}
              className="flex flex-col items-center gap-1.5 rounded-2xl bg-[var(--bg-well)] p-3"
            >
              <CreativeIconBadge icon={st.icon} accent={st.accent} size="sm" />
              <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                {isZh ? st.shortZh : st.shortEn}
              </span>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
          <Button
            variant="primary"
            size="md"
            disabled={writeDisabled || seedingDemo}
            data-testid="drama-seed-demo-btn"
            onClick={onSeedDemo}
          >
            <Sparkles className="h-4 w-4" />
            <span>{seedingDemo ? t('drama.seedingDemo') : t('drama.seedDemoCta')}</span>
          </Button>
          <Button
            variant="secondary"
            size="md"
            disabled={writeDisabled}
            data-testid="drama-create-blank-btn"
            onClick={onCreateBlank}
          >
            <Plus className="h-4 w-4" />
            <span>{t('drama.newBlankProject')}</span>
          </Button>
        </div>
      </div>
    </div>
  )
}

export function DramaStageEmptyCard({
  stage,
  writeDisabled,
  onOpenTemplatePicker,
  onCreateCustom,
}: {
  stage: DramaStage
  writeDisabled: boolean
  onOpenTemplatePicker: () => void
  onCreateCustom: () => void
}) {
  const { t } = useI18n()
  const spec = getStageSpec(stage)

  return (
    <div className="weft-card flex flex-1 flex-col items-center justify-center gap-3 rounded-3xl p-8 text-center">
      <CreativeIconBadge icon={spec.icon} accent={spec.accent} size="lg" />
      <div className="text-sm font-semibold text-[var(--text-primary)]">
        {t('drama.selectOrAddCard')}
      </div>
      <p className="max-w-sm text-xs text-[var(--text-secondary)]">
        {t('drama.selectOrAddCardDesc')}
      </p>
      <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
        <Button
          variant="primary"
          size="sm"
          disabled={writeDisabled}
          onClick={onOpenTemplatePicker}
        >
          <Sparkles className="h-3.5 w-3.5" />
          {t('drama.addFromOfficialTemplates')}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          disabled={writeDisabled}
          onClick={onCreateCustom}
        >
          <Plus className="h-3.5 w-3.5" />
          {t('drama.addCustomCard')}
        </Button>
      </div>
    </div>
  )
}
