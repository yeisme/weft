import { useMemo, useState } from 'react'
import { Check, Trash2 } from 'lucide-react'
import type {
  CreateTopicModuleRequest,
  ModuleKind,
  ModuleStatus,
  TopicModuleDTO,
  UpdateTopicModuleRequest,
} from '../../api/endpoints/topics'
import { resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { AssetDTO, CreatorProjectDTO } from '../../api/types.gen'
import { Button } from '../../components/ui/Button'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { Modal } from '../../components/ui/Modal'
import { useI18n } from '../../i18n'
import { parseCommaTags } from '../tasks/taskHelpers'
import {
  MODULE_KINDS,
  MODULE_STATUSES,
  moduleKindLabelKey,
  moduleStatusLabelKey,
} from './topicHelpers'

export interface ModuleEditModalProps {
  open: boolean
  module: TopicModuleDTO | null
  projects: readonly CreatorProjectDTO[]
  assets: readonly AssetDTO[]
  readOnly: boolean
  onClose: () => void
  onCreate: (payload: CreateTopicModuleRequest) => Promise<boolean | void>
  onUpdate: (moduleId: string, payload: UpdateTopicModuleRequest) => Promise<boolean | void>
  onDelete: (moduleId: string) => Promise<boolean | void>
}

export function ModuleEditModal({
  open,
  module,
  projects,
  assets,
  readOnly,
  onClose,
  onCreate,
  onUpdate,
  onDelete,
}: ModuleEditModalProps) {
  const { t } = useI18n()
  const [name, setName] = useState(module?.name ?? '')
  const [summary, setSummary] = useState(module?.summary ?? '')
  const [kind, setKind] = useState<ModuleKind>(module?.kind ?? 'design')
  const [status, setStatus] = useState<ModuleStatus>(module?.status ?? 'active')
  const [projectId, setProjectId] = useState(module?.project_id ?? '')
  const [assetIds, setAssetIds] = useState<string[]>(module?.asset_ids ?? [])
  const [tagsRaw, setTagsRaw] = useState((module?.tags ?? []).join(', '))
  const [saving, setSaving] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const kindOptions = useMemo(
    () => MODULE_KINDS.map((k) => ({ value: k, label: t(moduleKindLabelKey(k)) })),
    [t],
  )
  const statusOptions = useMemo(
    () => MODULE_STATUSES.map((s) => ({ value: s, label: t(moduleStatusLabelKey(s)) })),
    [t],
  )
  const projectOptions = useMemo(
    () => [
      { value: '', label: t('topics.noProject') },
      ...projects.map((p) => ({ value: p.id, label: p.title })),
    ],
    [projects, t],
  )

  const toggleAsset = (id: string) => {
    setAssetIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim() || readOnly) return
    setSaving(true)
    try {
      const payload = {
        name: name.trim(),
        summary: summary.trim(),
        kind,
        status,
        project_id: projectId || '',
        asset_ids: assetIds,
        tags: parseCommaTags(tagsRaw),
      }
      const saved = module ? await onUpdate(module.id, payload) : await onCreate(payload)
      if (saved === false) return
      onClose()
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={module ? t('topics.editModule') : t('topics.newModule')}
      widthClass="max-w-lg"
    >
      <form data-testid="module-edit-form" onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        <label className="block space-y-1">
          <span className="text-[11px] font-medium text-[var(--ink-2)]">{t('topics.fieldName')}</span>
          <input
            autoFocus
            required
            disabled={readOnly}
            data-testid="module-name-input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t('topics.fieldModuleNamePlaceholder')}
            className="h-9 w-full rounded-[9px] border border-[var(--line)] bg-[var(--bg-surface)] px-3 text-xs text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:border-[var(--line-strong)]"
          />
        </label>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <span className="block text-[11px] font-medium text-[var(--ink-2)]">{t('topics.fieldKind')}</span>
            <CustomSelect value={kind} onChange={(v) => setKind(v as ModuleKind)} options={kindOptions} disabled={readOnly} ariaLabel={t('topics.fieldKind')} dataTestId="module-kind-select" className="w-full" />
          </div>
          <div className="space-y-1">
            <span className="block text-[11px] font-medium text-[var(--ink-2)]">{t('topics.fieldStatus')}</span>
            <CustomSelect value={status} onChange={(v) => setStatus(v as ModuleStatus)} options={statusOptions} disabled={readOnly} ariaLabel={t('topics.fieldStatus')} dataTestId="module-status-select" className="w-full" />
          </div>
        </div>

        <div className="space-y-1">
          <span className="block text-[11px] font-medium text-[var(--ink-2)]">{t('topics.fieldProject')}</span>
          <CustomSelect value={projectId} onChange={setProjectId} options={projectOptions} disabled={readOnly} ariaLabel={t('topics.fieldProject')} dataTestId="module-project-select" className="w-full" />
        </div>

        <label className="block space-y-1">
          <span className="text-[11px] font-medium text-[var(--ink-2)]">{t('topics.fieldModuleSummary')}</span>
          <textarea
            rows={2}
            disabled={readOnly}
            data-testid="module-summary-input"
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            placeholder={t('topics.fieldModuleSummaryPlaceholder')}
            className="w-full rounded-[9px] border border-[var(--line)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:border-[var(--line-strong)]"
          />
        </label>

        <label className="block space-y-1">
          <span className="text-[11px] font-medium text-[var(--ink-2)]">{t('topics.fieldTags')}</span>
          <input
            disabled={readOnly}
            data-testid="module-tags-input"
            value={tagsRaw}
            onChange={(e) => setTagsRaw(e.target.value)}
            placeholder={t('tasks.fieldTagsPlaceholder')}
            className="h-8 w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:border-[var(--line-strong)]"
          />
        </label>

        {assets.length > 0 && (
          <div className="space-y-1.5">
            <span className="block text-[11px] font-medium text-[var(--ink-2)]">
              {t('topics.attachAssets')} ({assetIds.length})
            </span>
            <div className="grid max-h-32 grid-cols-2 gap-1.5 overflow-y-auto rounded-[10px] border border-[var(--line)] bg-[var(--bg-canvas)] p-2">
              {assets.slice(0, 18).map((asset) => {
                const picked = assetIds.includes(asset.id)
                return (
                  <button
                    key={asset.id}
                    type="button"
                    disabled={readOnly}
                    onClick={() => toggleAsset(asset.id)}
                    className={`flex items-center gap-2 rounded-[8px] border px-2 py-1 text-left text-[11px] transition-colors cursor-pointer ${
                      picked
                        ? 'border-[var(--signal)] bg-[var(--signal-bg)] text-[var(--ink)]'
                        : 'border-[var(--line)] bg-[var(--bg-surface)] text-[var(--ink-2)] hover:border-[var(--line-strong)]'
                    }`}
                  >
                    {asset.blob?.media_kind === 'image' ? (
                      <img src={asset.thumb_url || resolveAssetMediaUrl(asset.id, 'thumb256')} alt="" className="h-5 w-5 shrink-0 rounded-[4px] object-cover" />
                    ) : (
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-[4px] bg-[var(--bg-well)] text-[9px] text-[var(--ink-3)]">
                        {picked ? <Check className="h-3 w-3 text-[var(--signal)]" /> : '·'}
                      </span>
                    )}
                    <span className="truncate">{asset.title || asset.id}</span>
                  </button>
                )
              })}
            </div>
          </div>
        )}

        <div className="flex items-center justify-between gap-2 border-t border-[var(--line)] pt-3">
          <div>
            {module && !readOnly && (
              <Button
                size="sm"
                variant="danger"
                data-testid="module-delete-btn"
                onClick={async () => {
                  if (!confirmDelete) { setConfirmDelete(true); return }
                  const deleted = await onDelete(module.id)
                  if (deleted === false) return
                  onClose()
                }}
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>{confirmDelete ? t('common.confirmDelete') : t('common.delete')}</span>
              </Button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
            {!readOnly && (
              <Button type="submit" size="sm" variant="primary" disabled={saving || !name.trim()} data-testid="module-save-btn">
                {saving ? t('common.saving') : module ? t('common.save') : t('common.create')}
              </Button>
            )}
          </div>
        </div>
      </form>
    </Modal>
  )
}
