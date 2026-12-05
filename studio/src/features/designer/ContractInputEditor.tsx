import { ShieldAlert } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import {
  applySensitivityPolicy,
  LEGAL_INPUT_TYPES,
  validateInputDraft,
  type ContractInputDraft,
} from './contractHelpers'
import type { InputType } from '../../api/types.gen'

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
  const isSensitive = draft.sensitivity === 'sensitive'
  const validation = validateInputDraft(draft)

  const patch = (next: Partial<ContractInputDraft>) => onChange({ ...draft, ...next })

  return (
    <div className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-3.5 text-xs space-y-3">
      <div className="flex items-center justify-between">
        <span className="font-semibold text-[var(--text-primary)]">
          {isNew ? 'Add Contract Input' : `Edit Input: ${draft.name}`}
        </span>
        <span className="font-mono text-[10px] text-[var(--text-muted)]">
          contract.input.set
        </span>
      </div>

      <div className="grid grid-cols-3 gap-2.5">
        <div>
          <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">Name *</label>
          <input
            aria-label="Input name"
            disabled={!isNew || disabled}
            value={draft.name}
            onChange={(e) => patch({ name: e.target.value })}
            placeholder="reference_face"
            className="w-full rounded border border-[var(--border-strong)] bg-[var(--bg-input)] px-2 py-1.5 font-mono text-xs text-[var(--text-primary)] disabled:opacity-60 focus:outline-none"
          />
        </div>

        <div>
          <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">Type (5 legal)</label>
          <select
            aria-label="Input type"
            disabled={disabled}
            value={draft.type}
            onChange={(e) => patch({ type: e.target.value as InputType })}
            className="w-full rounded border border-[var(--border-strong)] bg-[var(--bg-input)] px-2 py-1.5 font-mono text-xs text-[var(--text-primary)] focus:outline-none"
          >
            {LEGAL_INPUT_TYPES.map((t) => (
              <option key={t} value={t} disabled={isSensitive && t === 'enum'}>
                {t}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">Sensitivity</label>
          <select
            aria-label="Input sensitivity"
            disabled={disabled}
            value={draft.sensitivity}
            onChange={(e) =>
              onChange(
                applySensitivityPolicy(
                  draft,
                  e.target.value === 'sensitive' ? 'sensitive' : 'public',
                ),
              )
            }
            className="w-full rounded border border-[var(--border-strong)] bg-[var(--bg-input)] px-2 py-1.5 font-mono text-xs text-[var(--text-primary)] focus:outline-none"
          >
            <option value="public">public</option>
            <option value="sensitive">sensitive</option>
          </select>
        </div>
      </div>

      <label className="inline-flex items-center gap-2 text-[11px] text-[var(--text-secondary)] cursor-pointer">
        <input
          type="checkbox"
          disabled={disabled}
          checked={draft.required}
          onChange={(e) => patch({ required: e.target.checked })}
        />
        Required input
      </label>

      {isSensitive && (
        <div className="flex items-start gap-2 rounded-md border border-[var(--amber-border)] bg-[var(--amber-bg)] px-2.5 py-2 text-[11px] text-[var(--amber)]">
          <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            Sensitive policy active: <code>default</code>, <code>examples</code>, and{' '}
            <code>enum</code> are disabled and cleared to prevent secret leakage into Git contracts.
          </span>
        </div>
      )}

      <div className="grid grid-cols-3 gap-2.5">
        <div>
          <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">Default</label>
          <input
            aria-label="Default value"
            disabled={disabled || isSensitive}
            value={draft.defaultText}
            onChange={(e) => patch({ defaultText: e.target.value })}
            placeholder={isSensitive ? 'Disabled (sensitive)' : 'Optional default'}
            className="w-full rounded border border-[var(--border-strong)] bg-[var(--bg-input)] px-2 py-1 font-mono text-xs text-[var(--text-primary)] disabled:opacity-45 focus:outline-none"
          />
        </div>

        <div>
          <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">
            Examples (comma-sep)
          </label>
          <input
            aria-label="Examples"
            disabled={disabled || isSensitive}
            value={draft.examplesText}
            onChange={(e) => patch({ examplesText: e.target.value })}
            placeholder={isSensitive ? 'Disabled (sensitive)' : 'example_a, example_b'}
            className="w-full rounded border border-[var(--border-strong)] bg-[var(--bg-input)] px-2 py-1 font-mono text-xs text-[var(--text-primary)] disabled:opacity-45 focus:outline-none"
          />
        </div>

        <div>
          <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">
            Enum (comma-sep)
          </label>
          <input
            aria-label="Enum values"
            disabled={disabled || isSensitive || draft.type !== 'enum'}
            value={draft.enumText}
            onChange={(e) => patch({ enumText: e.target.value })}
            placeholder={
              isSensitive
                ? 'Disabled (sensitive)'
                : draft.type === 'enum'
                  ? 'draft, final'
                  : 'Select enum type'
            }
            className="w-full rounded border border-[var(--border-strong)] bg-[var(--bg-input)] px-2 py-1 font-mono text-xs text-[var(--text-primary)] disabled:opacity-45 focus:outline-none"
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        <div>
          <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">Label (en)</label>
          <input
            disabled={disabled}
            value={draft.labelEn}
            onChange={(e) => patch({ labelEn: e.target.value })}
            placeholder="Reference Face"
            className="w-full rounded border border-[var(--border-strong)] bg-[var(--bg-input)] px-2 py-1 text-xs text-[var(--text-primary)] focus:outline-none"
          />
        </div>
        <div>
          <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">Label (zh-CN)</label>
          <input
            disabled={disabled}
            value={draft.labelZh}
            onChange={(e) => patch({ labelZh: e.target.value })}
            placeholder="参考人脸"
            className="w-full rounded border border-[var(--border-strong)] bg-[var(--bg-input)] px-2 py-1 text-xs text-[var(--text-primary)] focus:outline-none"
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        <div>
          <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">
            Description (en)
          </label>
          <input
            disabled={disabled}
            value={draft.descriptionEn}
            onChange={(e) => patch({ descriptionEn: e.target.value })}
            placeholder="Identity lock description"
            className="w-full rounded border border-[var(--border-strong)] bg-[var(--bg-input)] px-2 py-1 text-xs text-[var(--text-primary)] focus:outline-none"
          />
        </div>
        <div>
          <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">Regex</label>
          <input
            disabled={disabled}
            value={draft.regex}
            onChange={(e) => patch({ regex: e.target.value })}
            placeholder="^[a-z0-9_-]+$"
            className="w-full rounded border border-[var(--border-strong)] bg-[var(--bg-input)] px-2 py-1 font-mono text-xs text-[var(--text-primary)] focus:outline-none"
          />
        </div>
      </div>

      {(draft.type === 'integer' || draft.type === 'number') && (
        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">Min</label>
            <input
              disabled={disabled}
              value={draft.min}
              onChange={(e) => patch({ min: e.target.value })}
              className="w-full rounded border border-[var(--border-strong)] bg-[var(--bg-input)] px-2 py-1 font-mono text-xs text-[var(--text-primary)] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">Max</label>
            <input
              disabled={disabled}
              value={draft.max}
              onChange={(e) => patch({ max: e.target.value })}
              className="w-full rounded border border-[var(--border-strong)] bg-[var(--bg-input)] px-2 py-1 font-mono text-xs text-[var(--text-primary)] focus:outline-none"
            />
          </div>
        </div>
      )}

      {!validation.valid && (
        <ul className="space-y-0.5 rounded border border-[var(--danger-border)] bg-[var(--danger-bg)] px-2.5 py-2 text-[11px] text-[var(--danger)]">
          {validation.errors.map((err) => (
            <li key={err}>• {err}</li>
          ))}
        </ul>
      )}

      <div className="flex items-center justify-end gap-2 pt-1">
        <Button variant="ghost" size="xs" onClick={onCancel}>
          Cancel
        </Button>
        <Button
          variant="primary"
          size="xs"
          disabled={disabled || !validation.valid}
          onClick={onStageCommand}
        >
          Stage Command
        </Button>
      </div>
    </div>
  )
}
