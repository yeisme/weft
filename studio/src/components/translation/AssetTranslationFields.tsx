import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Save, Trash2 } from 'lucide-react'
import {
  deleteTranslation,
  translationQueryKeys,
  upsertTranslation,
  type TranslationDTO,
  type TranslationLocale,
} from '../../api/endpoints/translate'
import { useCraftT } from '../../i18n/craftCopy'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'

interface AssetTranslationFieldsProps {
  assetId: string
  targetLocale: TranslationLocale
  translation?: TranslationDTO
  readOnly: boolean
}

export function AssetTranslationFields({
  assetId,
  targetLocale,
  translation,
  readOnly,
}: AssetTranslationFieldsProps) {
  const { ct } = useCraftT()
  const { t } = useI18n()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)

  const syncKey = `${assetId}:${targetLocale}:${translation?.updated_at ?? 'empty'}`
  const [draft, setDraft] = useState({
    key: '',
    title: '',
    summary: '',
    note: '',
  })
  const [saving, setSaving] = useState(false)

  const active =
    draft.key === syncKey
      ? draft
      : {
          key: syncKey,
          title: translation?.title ?? '',
          summary: translation?.summary ?? '',
          note: translation?.note ?? '',
        }

  const localeLabel = targetLocale === 'zh-CN' ? '中文' : 'English'
  const dirty =
    active.title !== (translation?.title ?? '') ||
    active.summary !== (translation?.summary ?? '') ||
    active.note !== (translation?.note ?? '')

  const handleSave = async () => {
    if (readOnly || saving) return
    setSaving(true)
    try {
      await upsertTranslation('asset', assetId, targetLocale, {
        title: active.title,
        summary: active.summary,
        note: active.note,
      })
      void qc.invalidateQueries({ queryKey: translationQueryKeys.entity('asset', assetId) })
      pushToast({ tone: 'success', title: ct('bilingual.versionSaved', { locale: localeLabel }) })
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async () => {
    if (readOnly || !translation) return
    try {
      await deleteTranslation('asset', assetId, targetLocale)
      void qc.invalidateQueries({ queryKey: translationQueryKeys.entity('asset', assetId) })
      pushToast({ tone: 'success', title: ct('bilingual.versionDeleted', { locale: localeLabel }) })
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    }
  }

  return (
    <div data-testid={`asset-translation-fields-${targetLocale}`} className="space-y-2 pt-2">
      {!translation && (
        <p className="text-[10px] leading-relaxed text-[var(--ink-3)]">
          {ct('bilingual.emptyHint', { locale: localeLabel })}
        </p>
      )}

      <div>
        <span className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-[var(--ink-3)]">
          {ct('bilingual.titleLabel', { locale: localeLabel })}
        </span>
        <input
          disabled={readOnly}
          value={active.title}
          onChange={(e) => setDraft({ ...active, title: e.target.value })}
          onBlur={() => {
            if (dirty) void handleSave()
          }}
          className="h-7 w-full rounded-[5px] border border-[var(--line)] bg-[var(--bg-surface)] px-2 text-[11px] font-medium text-[var(--ink)] focus:border-[var(--line-strong)] focus:outline-none"
        />
      </div>

      <div>
        <span className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-[var(--ink-3)]">
          {ct('bilingual.summaryLabel', { locale: localeLabel })}
        </span>
        <textarea
          rows={2}
          disabled={readOnly}
          value={active.summary}
          onChange={(e) => setDraft({ ...active, summary: e.target.value })}
          onBlur={() => {
            if (dirty) void handleSave()
          }}
          className="w-full resize-none rounded-[5px] border border-[var(--line)] bg-[var(--bg-surface)] p-2 text-[11px] leading-relaxed text-[var(--ink)] focus:border-[var(--line-strong)] focus:outline-none"
        />
      </div>

      <div>
        <span className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-[var(--ink-3)]">
          {ct('bilingual.noteLabel', { locale: localeLabel })}
        </span>
        <textarea
          rows={3}
          disabled={readOnly}
          value={active.note}
          onChange={(e) => setDraft({ ...active, note: e.target.value })}
          onBlur={() => {
            if (dirty) void handleSave()
          }}
          className="w-full resize-none rounded-[5px] border border-[var(--line)] bg-[var(--bg-surface)] p-2 text-[11px] leading-relaxed text-[var(--ink)] focus:border-[var(--line-strong)] focus:outline-none"
        />
      </div>

      {!readOnly && (
        <div className="flex items-center justify-between pt-0.5">
          {translation ? (
            <button
              type="button"
              onClick={() => void handleDelete()}
              className="inline-flex items-center gap-1 rounded-[4px] px-1.5 py-0.5 text-[10px] text-[var(--ink-3)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger)] cursor-pointer"
            >
              <Trash2 className="h-3 w-3" />
              <span>{ct('bilingual.deleteVersion')}</span>
            </button>
          ) : (
            <span />
          )}
          <button
            type="button"
            disabled={!dirty || saving}
            onClick={() => void handleSave()}
            className="inline-flex items-center gap-1 rounded-[4px] border border-[var(--line)] bg-[var(--bg-surface)] px-2 py-0.5 text-[10px] font-medium text-[var(--ink)] hover:border-[var(--line-strong)] disabled:opacity-40 cursor-pointer"
          >
            <Save className="h-3 w-3" />
            <span>{ct('bilingual.saveVersion', { locale: localeLabel })}</span>
          </button>
        </div>
      )}
    </div>
  )
}
