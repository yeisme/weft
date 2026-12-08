import type { RuleActionKind, RuleTriggerEvent } from '../../api/endpoints/engine'
import { Button } from '../../components/ui/Button'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { Modal } from '../../components/ui/Modal'
import { useI18n } from '../../i18n'

interface RuleCreateModalProps {
  open: boolean
  name: string
  triggerEvent: RuleTriggerEvent
  filterQuery: string
  actionKind: RuleActionKind
  actionTarget: string
  creating: boolean
  onNameChange: (val: string) => void
  onEventChange: (val: RuleTriggerEvent) => void
  onFilterChange: (val: string) => void
  onActionChange: (val: RuleActionKind) => void
  onTargetChange: (val: string) => void
  onClose: () => void
  onSubmit: (e: React.FormEvent) => void
}

export function RuleCreateModal({
  open,
  name,
  triggerEvent,
  filterQuery,
  actionKind,
  actionTarget,
  creating,
  onNameChange,
  onEventChange,
  onFilterChange,
  onActionChange,
  onTargetChange,
  onClose,
  onSubmit,
}: RuleCreateModalProps) {
  const { t } = useI18n()

  return (
    <Modal open={open} onClose={onClose} title={t('rules.newRule')} widthClass="max-w-md">
      <form onSubmit={onSubmit} className="space-y-3 text-xs">
        <div>
          <label className="mb-1 block text-[11px] font-medium text-[var(--ink-2)]">
            {t('rules.fieldName')}
          </label>
          <input
            required
            value={name}
            onChange={(e) => onNameChange(e.target.value)}
            className="h-8 w-full rounded-[6px] border border-[var(--line)] bg-[var(--bg-canvas)] px-2.5 text-xs focus:border-[var(--line-strong)] focus:outline-none"
          />
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="mb-1 block text-[11px] font-medium text-[var(--ink-2)]">
              {t('rules.fieldEvent')}
            </label>
            <CustomSelect
              value={triggerEvent}
              onChange={(v) => onEventChange(v as RuleTriggerEvent)}
              ariaLabel={t('rules.fieldEvent')}
              className="w-full"
              options={[
                { value: 'vault.asset', label: t('rules.eventVaultAsset') },
                { value: 'creator.tags', label: t('rules.eventCreatorTags') },
                { value: 'creator.project', label: t('rules.eventCreatorProject') },
              ]}
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-[var(--ink-2)]">
              {t('rules.fieldAction')}
            </label>
            <CustomSelect
              value={actionKind}
              onChange={(v) => onActionChange(v as RuleActionKind)}
              ariaLabel={t('rules.fieldAction')}
              className="w-full"
              options={[
                { value: 'run_skill', label: t('rules.actionRunSkill') },
                { value: 'run_agent', label: t('rules.actionRunAgent') },
                { value: 'auto_translate', label: t('rules.actionAutoTranslate') },
                { value: 'add_tags', label: t('rules.actionAddTags') },
              ]}
            />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-medium text-[var(--ink-2)]">
            {t('rules.fieldFilter')}
          </label>
          <input
            value={filterQuery}
            onChange={(e) => onFilterChange(e.target.value)}
            placeholder="source:web -has:tag"
            className="h-8 w-full rounded-[6px] border border-[var(--line)] bg-[var(--bg-canvas)] px-2.5 font-mono text-xs focus:border-[var(--line-strong)] focus:outline-none"
          />
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-medium text-[var(--ink-2)]">
            {t('rules.fieldActionTarget')}
          </label>
          <input
            value={actionTarget}
            onChange={(e) => onTargetChange(e.target.value)}
            placeholder="auto-tagger"
            className="h-8 w-full rounded-[6px] border border-[var(--line)] bg-[var(--bg-canvas)] px-2.5 font-mono text-xs focus:border-[var(--line-strong)] focus:outline-none"
          />
        </div>

        <div className="flex justify-end gap-2 pt-1">
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" variant="primary" disabled={creating}>
            {t('common.create')}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
