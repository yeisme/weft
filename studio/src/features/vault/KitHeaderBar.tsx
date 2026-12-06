import { Check, Pencil, Trash2 } from 'lucide-react'
import type { CollectionDTO } from '../../api/types.gen'
import { CustomSelect, type CustomSelectOption } from '../../components/ui/CustomSelect'
import { useI18n } from '../../i18n'

interface KitHeaderBarProps {
  kitName: string
  editingName: boolean
  activeKit: CollectionDTO | null
  kitOptions: CustomSelectOption[]
  mode: 'board' | 'contact'
  readyCount: number
  confirmDelete: boolean
  writeDisabled: boolean
  onChangeName: (name: string) => void
  onStartEditName: () => void
  onSubmitRename: () => void | Promise<void>
  onSwitchKit: (id: string) => void
  onRequestDelete: (confirming: boolean) => void
  onConfirmDelete: () => void | Promise<void>
  onChangeMode: (mode: 'board' | 'contact') => void
}

export function KitHeaderBar({
  kitName,
  editingName,
  activeKit,
  kitOptions,
  mode,
  readyCount,
  confirmDelete,
  writeDisabled,
  onChangeName,
  onStartEditName,
  onSubmitRename,
  onSwitchKit,
  onRequestDelete,
  onConfirmDelete,
  onChangeMode,
}: KitHeaderBarProps) {
  const { t } = useI18n()

  return (
    <section className="mb-6 flex flex-wrap items-center justify-between gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2">
          {editingName ? (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                void onSubmitRename()
              }}
              className="flex items-center gap-1.5"
            >
              <input
                autoFocus
                value={kitName}
                onChange={(e) => onChangeName(e.target.value)}
                onBlur={() => void onSubmitRename()}
                aria-label={t('kits.renameKit')}
                className="weft-well h-9 w-56 rounded-xl px-3 text-base font-semibold tracking-tight"
              />
              <button
                type="submit"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--accent-fg)] cursor-pointer"
              >
                <Check className="h-3.5 w-3.5" />
              </button>
            </form>
          ) : (
            <button
              type="button"
              disabled={writeDisabled}
              onClick={onStartEditName}
              className="group inline-flex items-center gap-2 text-left cursor-pointer disabled:cursor-default"
            >
              <h1 className="text-[22px] font-semibold tracking-tight text-[var(--text-primary)]">
                {kitName}
              </h1>
              {!writeDisabled && (
                <Pencil className="h-3.5 w-3.5 text-[var(--text-muted)] opacity-0 transition-opacity group-hover:opacity-100" />
              )}
            </button>
          )}

          {kitOptions.length > 0 && (
            <CustomSelect
              variant="compact"
              value={activeKit?.id ?? ''}
              options={kitOptions}
              placeholder={t('kits.switchKit')}
              ariaLabel={t('kits.switchKit')}
              dataTestId="slot-kit-switcher"
              onChange={onSwitchKit}
              className="w-36"
            />
          )}

          {activeKit && !writeDisabled && (
            confirmDelete ? (
              <div className="flex items-center gap-1.5 rounded-full bg-[var(--danger-bg)] px-3 py-1 text-[11px] text-[var(--danger)]">
                <span>{t('kits.confirmDeleteKit', { name: activeKit.name })}</span>
                <button
                  type="button"
                  onClick={() => void onConfirmDelete()}
                  className="font-semibold underline cursor-pointer"
                >
                  {t('lightbox.confirm')}
                </button>
                <button
                  type="button"
                  onClick={() => onRequestDelete(false)}
                  className="opacity-75 hover:opacity-100 cursor-pointer"
                >
                  {t('library.cancel')}
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => onRequestDelete(true)}
                title={t('kits.deleteKit')}
                aria-label={t('kits.deleteKit')}
                className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-[var(--danger-bg)] hover:text-[var(--danger)] cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )
          )}
        </div>

        <div className="inline-flex items-center rounded-full bg-[var(--bg-panel)] p-0.5 ring-1 ring-[var(--border-hairline)]">
          <button
            type="button"
            onClick={() => onChangeMode('board')}
            className={`rounded-full px-3.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
              mode === 'board'
                ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {t('kits.modeBoard')}
          </button>
          <button
            type="button"
            onClick={() => onChangeMode('contact')}
            className={`rounded-full px-3.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
              mode === 'contact'
                ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {t('kits.modeContact')}
          </button>
        </div>
      </div>

      <div className="inline-flex items-center gap-2 rounded-full bg-[var(--bg-panel)] px-3.5 py-1.5 text-xs text-[var(--text-secondary)]">
        <span className="h-1.5 w-1.5 rounded-full bg-[var(--emerald)]" />
        <span className="tabular-nums">{t('kits.readyStatus', { ready: readyCount })}</span>
      </div>
    </section>
  )
}
