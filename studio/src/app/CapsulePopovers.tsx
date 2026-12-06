import { Database, Plus } from 'lucide-react'
import type { CustomSelectOption } from '../components/ui/CustomSelect'
import { CustomSelect } from '../components/ui/CustomSelect'
import { useI18n } from '../i18n'

interface CapsuleRepoPopoverProps {
  activeRepoId?: string
  repoOptions: CustomSelectOption[]
  onSelectRepo: (repoId: string) => void
  onManageRepos: () => void
}

export function CapsuleRepoPopover({
  activeRepoId,
  repoOptions,
  onSelectRepo,
  onManageRepos,
}: CapsuleRepoPopoverProps) {
  const { t } = useI18n()

  return (
    <div
      role="dialog"
      data-testid="capsule-repo-popover"
      className="weft-glass weft-float absolute left-full top-0 z-50 ml-3 w-64 space-y-3 rounded-2xl p-3.5"
    >
      <div className="text-[11px] font-medium text-[var(--text-secondary)]">
        {t('topbar.activeRepo')}
      </div>
      <CustomSelect
        variant="well"
        value={activeRepoId ?? ''}
        options={repoOptions}
        onChange={onSelectRepo}
        ariaLabel={t('topbar.activeRepo')}
        dataTestId="capsule-repo-select"
        placeholder={t('topbar.noRepos')}
        className="w-full"
      />
      <button
        type="button"
        onClick={onManageRepos}
        className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-[var(--bg-well)] px-3 py-2 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
      >
        <Database className="h-3.5 w-3.5" />
        <span>{t('utility.gitManageRepos')}</span>
      </button>
    </div>
  )
}

export interface QuickCreateItem {
  id: string
  label: string
  icon: typeof Plus
  disabled?: boolean
  onSelect: () => void
}

interface CapsuleQuickCreatePopoverProps {
  items: QuickCreateItem[]
}

export function CapsuleQuickCreatePopover({ items }: CapsuleQuickCreatePopoverProps) {
  const { locale } = useI18n()
  const isZh = locale === 'zh-CN'

  return (
    <div
      role="menu"
      data-testid="capsule-quick-create-popover"
      className="weft-glass weft-float absolute bottom-0 left-full z-50 ml-3 w-56 space-y-1 rounded-2xl p-2"
    >
      <div className="px-2.5 py-1 text-[10px] font-medium text-[var(--text-muted)]">
        {isZh ? '快捷新建与导入' : 'Quick Create & Import'}
      </div>
      {items.map((entry) => {
        const EntryIcon = entry.icon
        return (
          <button
            key={entry.id}
            type="button"
            role="menuitem"
            disabled={entry.disabled}
            data-testid={`quick-${entry.id}`}
            onClick={entry.onSelect}
            className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)]/75 hover:text-[var(--text-primary)] disabled:pointer-events-none disabled:opacity-40 cursor-pointer"
          >
            <EntryIcon className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
            <span className="truncate">{entry.label}</span>
          </button>
        )
      })}
    </div>
  )
}
