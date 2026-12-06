import { useEffect, useMemo, useRef } from 'react'
import { Check, X } from 'lucide-react'
import { CustomSelect, type CustomSelectOption } from '../../components/ui/CustomSelect'
import { useI18n } from '../../i18n'
import {
  BINDING_ROLE_LABELS,
  BINDING_TRAITS,
  getBindingRoleLabel,
  getTraitLabel,
  normalizeInheritForbid,
  type BindingRole,
  type BindingTrait,
} from './vaultConstants'

const ROLE_OPTIONS = Object.keys(BINDING_ROLE_LABELS) as BindingRole[]

interface SlotTraitPopoverProps {
  open: boolean
  slotId: string
  bindingRole: BindingRole
  inherit: BindingTrait[]
  onChangeRole: (role: BindingRole) => void
  onToggleTrait: (trait: BindingTrait) => void
  onClose: () => void
}

export function SlotTraitPopover({
  open,
  slotId,
  bindingRole,
  inherit,
  onChangeRole,
  onToggleTrait,
  onClose,
}: SlotTraitPopoverProps) {
  const { locale, t } = useI18n()
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onMouseDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose()
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('mousedown', onMouseDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('mousedown', onMouseDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [onClose, open])

  const roleSelectOptions = useMemo<CustomSelectOption[]>(
    () =>
      ROLE_OPTIONS.map((r) => ({
        value: r,
        label: getBindingRoleLabel(r, locale),
        badge: locale === 'zh-CN' ? r : undefined,
      })),
    [locale],
  )

  if (!open) return null

  const { inherit: normInherit, forbid: normForbid } = normalizeInheritForbid(inherit)
  const inheritSet = new Set(normInherit)

  return (
    <div
      ref={ref}
      role="dialog"
      data-testid={`slot-trait-popover-${slotId}`}
      aria-label={t('kits.traitPopoverTitle')}
      onClick={(e) => e.stopPropagation()}
      className="weft-glass weft-float absolute right-3 top-14 z-30 w-72 rounded-2xl p-3.5 text-xs"
    >
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-[11px] font-semibold text-[var(--text-primary)]">
            {t('kits.traitPopoverTitle')}
          </div>
          <div className="mt-0.5 text-[10px] text-[var(--emerald)]">
            {t('kits.traitSummary', {
              inherit: normInherit.length,
              forbid: normForbid.length,
            })}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close traits"
          className="flex h-6 w-6 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="mb-3 space-y-1">
        <span className="block text-[10px] text-[var(--text-muted)]">{t('kits.bindingRole')}</span>
        <CustomSelect
          variant="compact"
          value={bindingRole}
          options={roleSelectOptions}
          onChange={(val) => onChangeRole(val as BindingRole)}
          ariaLabel={t('kits.bindingRole')}
          className="w-full"
        />
      </div>

      <div
        data-testid={`slot-traits-list-${slotId}`}
        className="flex max-h-48 flex-wrap gap-1.5 overflow-y-auto pt-1"
      >
        {BINDING_TRAITS.map((trait) => {
          const allowed = inheritSet.has(trait)
          return (
            <button
              key={trait}
              type="button"
              aria-pressed={allowed}
              data-trait={trait}
              onClick={() => onToggleTrait(trait)}
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                allowed
                  ? 'bg-[var(--emerald-bg)] text-[var(--emerald)] ring-1 ring-[var(--emerald-border)]'
                  : 'bg-[var(--bg-well)] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
              }`}
            >
              <span>{getTraitLabel(trait, locale)}</span>
              {allowed && <Check className="h-3 w-3" />}
            </button>
          )
        })}
      </div>
    </div>
  )
}
