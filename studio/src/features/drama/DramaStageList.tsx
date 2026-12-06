import { Plus, Shield, Sparkles, Trash2 } from 'lucide-react'
import type { DramaItemStatus, DramaStage, DramaStageItemDTO } from '../../api/types.gen'
import { CreativeIconBadge } from '../../components/icons/CreativeIcon'
import { Button } from '../../components/ui/Button'
import { useI18n } from '../../i18n'
import {
  getItemStatusLabel,
  getStageSpec,
  nextItemStatus,
  parseSolutionRef,
} from './dramaConstants'

interface DramaStageListProps {
  stage: DramaStage
  items: DramaStageItemDTO[]
  selectedItemId?: string
  writeDisabled: boolean
  onSelectItem: (itemId: string) => void
  onQuickToggleStatus: (item: DramaStageItemDTO, nextStatus: DramaItemStatus) => void
  onDeleteItem: (item: DramaStageItemDTO) => void
  onOpenTemplatePicker: () => void
  onCreateCustomItem: () => void
}

function statusDotClass(status: string): string {
  if (status === 'approved') return 'bg-[var(--emerald)]'
  if (status === 'ready') return 'bg-[var(--info)]'
  return 'bg-[var(--amber)]'
}

export function DramaStageList({
  stage,
  items,
  selectedItemId,
  writeDisabled,
  onSelectItem,
  onQuickToggleStatus,
  onDeleteItem,
  onOpenTemplatePicker,
  onCreateCustomItem,
}: DramaStageListProps) {
  const { locale, t } = useI18n()
  const isZh = locale === 'zh-CN'
  const stageSpec = getStageSpec(stage)

  return (
    <aside
      data-testid="drama-stage-list"
      className="weft-card flex flex-col overflow-hidden rounded-3xl p-4"
    >
      <div className="mb-3 space-y-1 px-1">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
            <CreativeIconBadge icon={stageSpec.icon} accent={stageSpec.accent} size="xs" />
            <span>{isZh ? stageSpec.titleZh : stageSpec.titleEn}</span>
          </div>
          <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
            {items.length} {isZh ? '张卡片' : 'cards'}
          </span>
        </div>
        <p className="text-[11px] leading-relaxed text-[var(--text-muted)]">
          {isZh ? stageSpec.descZh : stageSpec.descEn}
        </p>
      </div>

      {/* Stage Items */}
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-0.5">
        {items.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[var(--border-strong)] px-4 py-8 text-center text-xs text-[var(--text-muted)]">
            {t('drama.stageEmpty')}
          </div>
        ) : (
          items.map((item) => {
            const selected = item.id === selectedItemId
            const parsedRef = parseSolutionRef(item.solution_ref)

            return (
              <div
                key={item.id}
                role="button"
                tabIndex={0}
                data-testid={`drama-item-card-${item.id}`}
                onClick={() => onSelectItem(item.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    onSelectItem(item.id)
                  }
                }}
                className={`group relative flex items-start gap-3 rounded-2xl p-3 text-left transition-all cursor-pointer ${
                  selected
                    ? 'bg-[var(--bg-active)] ring-1 ring-[var(--border-strong)]'
                    : 'bg-[var(--bg-well)] hover:bg-[var(--bg-hover)]/75'
                }`}
              >
                <CreativeIconBadge
                  icon={item.icon || stageSpec.icon}
                  accent={stageSpec.accent}
                  size="sm"
                />

                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-start justify-between gap-2">
                    <span className="line-clamp-1 text-xs font-semibold text-[var(--text-primary)]">
                      {item.title}
                    </span>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        disabled={writeDisabled}
                        title={
                          isZh
                            ? `状态：${getItemStatusLabel(item.status, locale)}（点击切换）`
                            : `Status: ${getItemStatusLabel(item.status, locale)} (click to cycle)`
                        }
                        onClick={(e) => {
                          e.stopPropagation()
                          onQuickToggleStatus(item, nextItemStatus(item.status))
                        }}
                        className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-panel)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)] disabled:pointer-events-none cursor-pointer"
                      >
                        <span className={`h-1.5 w-1.5 rounded-full ${statusDotClass(item.status)}`} />
                        <span>{getItemStatusLabel(item.status, locale)}</span>
                      </button>

                      {!writeDisabled && (
                        <button
                          type="button"
                          aria-label={isZh ? `删除 ${item.title}` : `Delete ${item.title}`}
                          onClick={(e) => {
                            e.stopPropagation()
                            onDeleteItem(item)
                          }}
                          className="flex h-6 w-6 items-center justify-center rounded-full text-[var(--text-muted)] opacity-0 transition-all hover:bg-[var(--danger-bg)] hover:text-[var(--danger)] group-hover:opacity-100 cursor-pointer"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-[var(--text-muted)]">
                    {parsedRef ? (
                      <span className="truncate font-mono">
                        {parsedRef.pkg}/{parsedRef.id}
                        {item.role ? ` · ${item.role}` : ''}
                      </span>
                    ) : (
                      <span>{isZh ? '自定义提示词卡' : 'Custom prompt card'}</span>
                    )}

                    {item.kit_collection_id && (
                      <span className="inline-flex items-center gap-0.5 rounded-full bg-[var(--emerald-bg)] px-1.5 py-0.5 text-[9px] font-medium text-[var(--emerald)]">
                        <Shield className="h-2.5 w-2.5" />
                        {isZh ? '视觉锁' : 'Kit Lock'}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            )
          })
        )}
      </div>

      {/* Add Action Buttons */}
      <div className="mt-3 space-y-2 border-t border-[var(--border-hairline)] pt-3">
        <Button
          variant="primary"
          size="sm"
          disabled={writeDisabled}
          data-testid="drama-add-from-template-btn"
          onClick={onOpenTemplatePicker}
          className="w-full justify-center"
        >
          <Sparkles className="h-3.5 w-3.5" />
          <span>{t('drama.addFromOfficialTemplates')}</span>
        </Button>
        <Button
          variant="secondary"
          size="sm"
          disabled={writeDisabled}
          data-testid="drama-add-custom-card-btn"
          onClick={onCreateCustomItem}
          className="w-full justify-center"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>{t('drama.addCustomCard')}</span>
        </Button>
      </div>
    </aside>
  )
}
