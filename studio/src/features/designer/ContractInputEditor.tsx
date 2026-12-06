import { useMemo } from 'react'
import { ShieldAlert } from 'lucide-react'
import type { InputType } from '../../api/types.gen'
import { Button } from '../../components/ui/Button'
import { CustomSelect, type CustomSelectOption } from '../../components/ui/CustomSelect'
import { useI18n } from '../../i18n'
import {
  applySensitivityPolicy,
  LEGAL_INPUT_TYPES,
  validateInputDraft,
  type ContractInputDraft,
} from './contractHelpers'

interface ContractInputEditorProps {
  draft: ContractInputDraft
  isNew: boolean
  disabled?: boolean
  onChange: (next: ContractInputDraft) => void
  onStageCommand: () => void
  onCancel: () => void
}

export function ContractInputEditor({
  draft,
  isNew,
  disabled = false,
  onChange,
  onStageCommand,
  onCancel,
}: ContractInputEditorProps) {
  const { locale, t } = useI18n()
  const isZh = locale === 'zh-CN'
  const isSensitive = draft.sensitivity === 'sensitive'
  const validation = validateInputDraft(draft)

  const patch = (next: Partial<ContractInputDraft>) => onChange({ ...draft, ...next })

  const typeOptions = useMemo<CustomSelectOption[]>(
    () =>
      LEGAL_INPUT_TYPES.map((tp) => ({
        value: tp,
        label: tp,
        disabled: isSensitive && tp === 'enum',
      })),
    [isSensitive],
  )

  const sensitivityOptions = useMemo<CustomSelectOption[]>(
    () => [
      { value: 'public', label: isZh ? '公开 (public)' : 'public' },
      { value: 'sensitive', label: isZh ? '敏感 (sensitive)' : 'sensitive' },
    ],
    [isZh],
  )

  return (
    <div className="weft-card space-y-3.5 rounded-2xl p-4 text-xs">
      <div className="flex items-center justify-between">
        <span className="font-semibold text-[var(--text-primary)]">
          {isNew ? t('contract.addInput') : t('contract.editInput', { name: draft.name })}
        </span>
        <span className="font-mono text-[10px] text-[var(--text-muted)]">
          contract.input.set
        </span>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="space-y-1">
          <label className="block text-[11px] text-[var(--text-secondary)]">
            {t('contract.name')} *
          </label>
          <input
            aria-label="Input name"
            disabled={!isNew || disabled}
            value={draft.name}
            onChange={(e) => patch({ name: e.target.value })}
            placeholder="reference_face"
            className="weft-well h-8 w-full rounded-xl px-3 font-mono text-xs disabled:opacity-60"
          />
        </div>

        <div className="space-y-1">
          <span className="block text-[11px] text-[var(--text-secondary)]">
            {t('contract.type')}
          </span>
          <CustomSelect
            variant="compact"
            ariaLabel="Input type"
            disabled={disabled}
            value={draft.type}
            options={typeOptions}
            onChange={(val) => patch({ type: val as InputType })}
            className="w-full"
          />
        </div>

        <div className="space-y-1">
          <span className="block text-[11px] text-[var(--text-secondary)]">
            {t('contract.sensitivity')}
          </span>
          <CustomSelect
            variant="compact"
            ariaLabel="Input sensitivity"
            disabled={disabled}
            value={draft.sensitivity}
            options={sensitivityOptions}
            onChange={(val) =>
              onChange(
                applySensitivityPolicy(
                  draft,
                  val === 'sensitive' ? 'sensitive' : 'public',
                ),
              )
            }
            className="w-full"
          />
        </div>
      </div>

      <label className="inline-flex items-center gap-2 text-[11px] text-[var(--text-secondary)] cursor-pointer">
        <input
          type="checkbox"
          disabled={disabled}
          checked={draft.required}
          onChange={(e) => patch({ required: e.target.checked })}
        />
        {t('contract.required')}
      </label>

      {isSensitive && (
        <div className="flex items-start gap-2 rounded-2xl bg-[var(--amber-bg)] px-3 py-2.5 text-[11px] text-[var(--amber)]">
          <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{t('contract.sensitiveWarning')}</span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="space-y-1">
          <label className="block text-[11px] text-[var(--text-secondary)]">
            {t('contract.default')}
          </label>
          <input
            aria-label="Default value"
            disabled={disabled || isSensitive}
            value={draft.defaultText}
            onChange={(e) => patch({ defaultText: e.target.value })}
            className="weft-well h-8 w-full rounded-xl px-3 font-mono text-xs disabled:opacity-40"
          />
        </div>

        <div className="space-y-1">
          <label className="block text-[11px] text-[var(--text-secondary)]">
            {t('contract.examples')}
          </label>
          <input
            aria-label="Examples"
            disabled={disabled || isSensitive}
            value={draft.examplesText}
            onChange={(e) => patch({ examplesText: e.target.value })}
            className="weft-well h-8 w-full rounded-xl px-3 font-mono text-xs disabled:opacity-40"
          />
        </div>

        <div className="space-y-1">
          <label className="block text-[11px] text-[var(--text-secondary)]">
            {t('contract.enum')}
          </label>
          <input
            aria-label="Enum values"
            disabled={disabled || isSensitive || draft.type !== 'enum'}
            value={draft.enumText}
            onChange={(e) => patch({ enumText: e.target.value })}
            className="weft-well h-8 w-full rounded-xl px-3 font-mono text-xs disabled:opacity-40"
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1">
          <label className="block text-[11px] text-[var(--text-secondary)]">
            {t('contract.labelEn')}
          </label>
          <input
            disabled={disabled}
            value={draft.labelEn}
            onChange={(e) => patch({ labelEn: e.target.value })}
            className="weft-well h-8 w-full rounded-xl px-3 text-xs"
          />
        </div>
        <div className="space-y-1">
          <label className="block text-[11px] text-[var(--text-secondary)]">
            {t('contract.labelZh')}
          </label>
          <input
            disabled={disabled}
            value={draft.labelZh}
            onChange={(e) => patch({ labelZh: e.target.value })}
            className="weft-well h-8 w-full rounded-xl px-3 text-xs"
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1">
          <label className="block text-[11px] text-[var(--text-secondary)]">
            {t('contract.descEn')}
          </label>
          <input
            disabled={disabled}
            value={draft.descriptionEn}
            onChange={(e) => patch({ descriptionEn: e.target.value })}
            className="weft-well h-8 w-full rounded-xl px-3 text-xs"
          />
        </div>
        <div className="space-y-1">
          <label className="block text-[11px] text-[var(--text-secondary)]">
            {t('contract.regex')}
          </label>
          <input
            disabled={disabled}
            value={draft.regex}
            onChange={(e) => patch({ regex: e.target.value })}
            className="weft-well h-8 w-full rounded-xl px-3 font-mono text-xs"
          />
        </div>
      </div>

      {(draft.type === 'integer' || draft.type === 'number') && (
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <label className="block text-[11px] text-[var(--text-secondary)]">Min</label>
            <input
              disabled={disabled}
              value={draft.min}
              onChange={(e) => patch({ min: e.target.value })}
              className="weft-well h-8 w-full rounded-xl px-3 font-mono text-xs"
            />
          </div>
          <div className="space-y-1">
            <label className="block text-[11px] text-[var(--text-secondary)]">Max</label>
            <input
              disabled={disabled}
              value={draft.max}
              onChange={(e) => patch({ max: e.target.value })}
              className="weft-well h-8 w-full rounded-xl px-3 font-mono text-xs"
            />
          </div>
        </div>
      )}

      {!validation.valid && (
        <ul className="space-y-0.5 rounded-2xl bg-[var(--danger-bg)] px-3 py-2.5 text-[11px] text-[var(--danger)]">
          {validation.errors.map((err) => (
            <li key={err}>• {err}</li>
          ))}
        </ul>
      )}

      <div className="flex items-center justify-end gap-2 pt-1">
        <Button variant="ghost" size="xs" onClick={onCancel}>
          {t('library.cancel')}
        </Button>
        <Button
          variant="primary"
          size="xs"
          disabled={disabled || !validation.valid}
          onClick={onStageCommand}
        >
          {t('contract.stageCommand')}
        </Button>
      </div>
    </div>
  )
}
