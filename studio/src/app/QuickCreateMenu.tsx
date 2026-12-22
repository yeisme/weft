import { CheckSquare, FolderSearch, Globe, Hammer, LayoutGrid, Upload } from 'lucide-react'
import { useI18n } from '../i18n'
import type { QuickCreateActionId } from '../state/ui'

export interface QuickCreateMenuProps {
  onChoose: (id: Exclude<QuickCreateActionId, 'menu'>) => void
}

export function QuickCreateMenu({ onChoose }: QuickCreateMenuProps) {
  const { t } = useI18n()

  const actionCards: Array<{
    id: Exclude<QuickCreateActionId, 'menu'>
    title: string
    desc: string
    shortcut?: string
    icon: typeof Upload
  }> = [
    { id: 'local', title: t('quickCreate.actionLocal'), desc: t('quickCreate.actionLocalDesc'), shortcut: '⌘N', icon: Upload },
    { id: 'url', title: t('quickCreate.actionUrl'), desc: t('quickCreate.actionUrlDesc'), shortcut: '⌥⇧U', icon: Globe },
    { id: 'task', title: t('quickCreate.actionTask'), desc: t('quickCreate.actionTaskDesc'), shortcut: '⌥⇧T', icon: CheckSquare },
    { id: 'topic', title: t('quickCreate.actionTopic'), desc: t('quickCreate.actionTopicDesc'), shortcut: '⌥⇧P', icon: LayoutGrid },
    { id: 'project', title: t('quickCreate.actionProject'), desc: t('quickCreate.actionProjectDesc'), shortcut: '⌥⇧B', icon: Hammer },
    { id: 'smart_folder', title: t('quickCreate.actionSmartFolder'), desc: t('quickCreate.actionSmartFolderDesc'), icon: FolderSearch },
  ]

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {actionCards.map((item) => {
          const Icon = item.icon
          return (
            <button
              key={item.id}
              type="button"
              data-testid={`quick-create-action-${item.id}`}
              onClick={() => onChoose(item.id)}
              className="at-paper at-press flex items-start gap-2.5 rounded-[var(--radius-card,14px)] border border-[var(--line)] bg-[var(--bg-surface)] p-3 text-left transition-colors hover:border-[var(--line-strong)] hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-control,10px)] border border-[var(--line)] bg-[var(--bg-canvas)] text-[var(--ink)]">
                <Icon className="h-4 w-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center justify-between gap-1.5">
                  <span className="truncate font-semibold text-[var(--ink)]">{item.title}</span>
                  {item.shortcut && <kbd className="weft-kbd">{item.shortcut}</kbd>}
                </span>
                <span className="mt-0.5 block text-[11px] leading-snug text-[var(--ink-2)]">
                  {item.desc}
                </span>
              </span>
            </button>
          )
        })}
      </div>
      <div className="text-right font-mono text-[10px] text-[var(--ink-3)]">
        {t('quickCreate.shortcutHint')}
      </div>
    </div>
  )
}
