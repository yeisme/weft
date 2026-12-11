import { ArrowUpRight } from 'lucide-react'
import type { ModuleKind } from '../../api/endpoints/topics'
import { Badge } from '../../components/ui/Badge'
import { useI18n } from '../../i18n'
import { moduleKindLabelKey, moduleKindTone } from '../topics/topicHelpers'

type TagEntityTopic = { id: string; name: string; color?: string }
type TagEntityModule = { id: string; name: string; kind: ModuleKind }

export interface TagDrawerTopicsListProps {
  topics: TagEntityTopic[]
  modules: TagEntityModule[]
  onOpenTopic: (topicId: string) => void
  onOpenModule: (moduleId: string) => void
}

const rowClass =
  'flex w-full items-center justify-between gap-2 rounded-[12px] border border-[var(--line)] bg-[var(--bg-surface)]/92 p-3 text-left transition-colors hover:border-[var(--line-strong)] cursor-pointer'

export function TagDrawerTopicsList({
  topics,
  modules,
  onOpenTopic,
  onOpenModule,
}: TagDrawerTopicsListProps) {
  const { t } = useI18n()

  return (
    <div className="space-y-4">
      {topics.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[10.5px] font-medium text-[var(--ink-3)]">
            {t('tags.drawerTopicsHeading')} ({topics.length})
          </div>
          {topics.map((tp) => (
            <button
              key={tp.id}
              type="button"
              data-testid={`tag-drawer-topic-${tp.id}`}
              onClick={() => onOpenTopic(tp.id)}
              className={rowClass}
            >
              <span className="flex min-w-0 items-center gap-2">
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: tp.color || 'var(--signal)' }}
                />
                <span className="truncate text-xs font-semibold text-[var(--ink)]">{tp.name}</span>
              </span>
              <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-[var(--ink-3)]" />
            </button>
          ))}
        </div>
      )}
      {modules.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[10.5px] font-medium text-[var(--ink-3)]">
            {t('tags.drawerModulesHeading')} ({modules.length})
          </div>
          {modules.map((mod) => (
            <button
              key={mod.id}
              type="button"
              data-testid={`tag-drawer-module-${mod.id}`}
              onClick={() => onOpenModule(mod.id)}
              className={rowClass}
            >
              <span className="flex min-w-0 items-center gap-2">
                <Badge tone={moduleKindTone(mod.kind)} className="text-[10px]">
                  {t(moduleKindLabelKey(mod.kind))}
                </Badge>
                <span className="truncate text-xs font-semibold text-[var(--ink)]">{mod.name}</span>
              </span>
              <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-[var(--ink-3)]" />
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
