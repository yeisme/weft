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
import type { AssetPreviewMeta } from '../../components/markdown/AssetRefChip'
import { toggleMarkdownTaskAtLine } from '../../components/markdown/markdownBlocks'
import { WeftMarkdown } from '../../components/markdown/WeftMarkdown'
import { Button } from '../../components/ui/Button'
import { useCraftT } from '../../i18n/craftCopy'
import { useUIStore } from '../../state/ui'

interface ProjectBilingualPaneProps {
  projectId: string
  mode: 'single' | 'bilingual'
  targetLocale: TranslationLocale
  onChangeTargetLocale: (locale: TranslationLocale) => void
  originalTitle: string
  originalSummary: string
  originalDoc: string
  onOriginalDocChange: (nextDoc: string) => void
  translation?: TranslationDTO
  editorMode: 'edit' | 'split' | 'preview'
  readOnly: boolean
  assetTitleMap: Record<string, string>
  assetMetaMap: Record<string, AssetPreviewMeta>
  onAssetClick: (assetId: string) => void
}

export function ProjectBilingualPane({
  projectId,
  mode,
  targetLocale,
  onChangeTargetLocale,
  originalTitle,
  originalSummary,
  originalDoc,
  onOriginalDocChange,
  translation,
  editorMode,
  readOnly,
  assetTitleMap,
  assetMetaMap,
  onAssetClick,
}: ProjectBilingualPaneProps) {
  const { ct } = useCraftT()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)

  const syncKey = `${projectId}:${targetLocale}:${translation?.updated_at ?? 'empty'}`
  const [draft, setDraft] = useState({
    key: '',
    title: '',
    summary: '',
    markdownDoc: '',
  })
  const [saving, setSaving] = useState(false)

  const active =
    draft.key === syncKey
      ? draft
      : {
          key: syncKey,
          title: translation?.title ?? '',
          summary: translation?.summary ?? '',
          markdownDoc: translation?.markdown_doc ?? '',
        }

  const localeLabel = targetLocale === 'zh-CN' ? '中文' : 'English'
  const dirty =
    active.title !== (translation?.title ?? '') ||
    active.summary !== (translation?.summary ?? '') ||
    active.markdownDoc !== (translation?.markdown_doc ?? '')

  const handleSave = async () => {
    if (readOnly || saving) return
    setSaving(true)
    try {
      await upsertTranslation('project', projectId, targetLocale, {
        title: active.title,
        summary: active.summary,
        markdown_doc: active.markdownDoc,
      })
      void qc.invalidateQueries({ queryKey: translationQueryKeys.entity('project', projectId) })
      pushToast({ tone: 'success', title: ct('bilingual.versionSaved', { locale: localeLabel }) })
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async () => {
    if (readOnly || !translation) return
    try {
      await deleteTranslation('project', projectId, targetLocale)
      void qc.invalidateQueries({ queryKey: translationQueryKeys.entity('project', projectId) })
      pushToast({ tone: 'success', title: ct('bilingual.versionDeleted', { locale: localeLabel }) })
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    }
  }

  const handleToggleTranslatedTask = (lineIndex: number, nextChecked: boolean) => {
    if (readOnly) return
    setDraft({
      ...active,
      markdownDoc: toggleMarkdownTaskAtLine(active.markdownDoc, lineIndex, nextChecked),
    })
  }

  const translationMetaInputs = (
    <div className="flex flex-wrap items-center gap-2 border-b border-[var(--line)] bg-[var(--bg-rail)]/40 px-3 py-2">
      <div className="min-w-0 flex-1 space-y-1">
        <input
          disabled={readOnly}
          value={active.title}
          onChange={(e) => setDraft({ ...active, title: e.target.value })}
          placeholder={ct('bilingual.titleLabel', { locale: localeLabel })}
          className="w-full bg-transparent text-xs font-semibold text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:outline-none"
        />
        <input
          disabled={readOnly}
          value={active.summary}
          onChange={(e) => setDraft({ ...active, summary: e.target.value })}
          placeholder={ct('bilingual.summaryLabel', { locale: localeLabel })}
          className="w-full bg-transparent text-[11px] text-[var(--ink-2)] placeholder:text-[var(--ink-3)] focus:outline-none"
        />
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        {mode === 'bilingual' && (
          <div className="inline-flex rounded-[5px] border border-[var(--line)] bg-[var(--bg-surface)] p-0.5 text-[10px]">
            {(['zh-CN', 'en'] as const).map((loc) => (
              <button
                key={loc}
                type="button"
                onClick={() => onChangeTargetLocale(loc)}
                className={`rounded-[4px] px-1.5 py-0.5 font-medium cursor-pointer ${
                  targetLocale === loc
                    ? 'bg-[var(--bg-active)] text-[var(--ink)]'
                    : 'text-[var(--ink-3)] hover:text-[var(--ink)]'
                }`}
              >
                {loc === 'zh-CN' ? '中文' : 'EN'}
              </button>
            ))}
          </div>
        )}
        {!readOnly && translation && (
          <button
            type="button"
            title={ct('bilingual.deleteVersion')}
            onClick={() => void handleDelete()}
            className="rounded-[4px] p-1 text-[var(--ink-3)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger)] cursor-pointer"
          >
            <Trash2 className="h-3 w-3" />
          </button>
        )}
        {!readOnly && (
          <Button size="xs" variant="primary" disabled={!dirty || saving} onClick={() => void handleSave()}>
            <Save className="h-3 w-3" />
            <span>{ct('bilingual.saveVersion', { locale: localeLabel })}</span>
          </Button>
        )}
      </div>
    </div>
  )

  if (mode === 'bilingual') {
    return (
      <div
        data-testid="project-bilingual-split"
        className="grid min-h-0 flex-1 grid-cols-1 divide-y divide-[var(--line)] overflow-hidden lg:grid-cols-2 lg:divide-x lg:divide-y-0"
      >
        {/* Left: Original Source */}
        <div className="flex min-h-0 flex-col overflow-hidden">
          <div className="border-b border-[var(--line)] bg-[var(--bg-rail)]/40 px-3 py-2">
            <div className="truncate text-xs font-semibold text-[var(--ink)]">{originalTitle}</div>
            <div className="truncate text-[11px] text-[var(--ink-2)]">
              {originalSummary || ct('bilingual.leftSource')}
            </div>
          </div>
          {editorMode === 'preview' ? (
            <div className="min-h-0 flex-1 overflow-y-auto bg-[var(--bg-surface)] p-4">
              <WeftMarkdown
                content={originalDoc}
                showToolbar={false}
                assetTitleMap={assetTitleMap}
                assetMetaMap={assetMetaMap}
                onAssetClick={onAssetClick}
                onToggleTask={
                  readOnly
                    ? undefined
                    : (lineIdx, checked) =>
                        onOriginalDocChange(toggleMarkdownTaskAtLine(originalDoc, lineIdx, checked))
                }
              />
            </div>
          ) : (
            <textarea
              value={originalDoc}
              disabled={readOnly}
              onChange={(e) => onOriginalDocChange(e.target.value)}
              className="min-h-0 flex-1 resize-none bg-[var(--bg-canvas)] p-4 font-mono text-xs leading-relaxed text-[var(--ink)] focus:outline-none"
            />
          )}
        </div>

        {/* Right: Target Translation */}
        <div className="flex min-h-0 flex-col overflow-hidden">
          {translationMetaInputs}
          {editorMode === 'preview' ? (
            <div className="min-h-0 flex-1 overflow-y-auto bg-[var(--bg-surface)] p-4">
              <WeftMarkdown
                content={active.markdownDoc}
                showToolbar={false}
                emptyText={ct('bilingual.emptyHint', { locale: localeLabel })}
                assetTitleMap={assetTitleMap}
                assetMetaMap={assetMetaMap}
                onAssetClick={onAssetClick}
                onToggleTask={readOnly ? undefined : handleToggleTranslatedTask}
              />
            </div>
          ) : (
            <textarea
              data-testid="bilingual-translation-textarea"
              value={active.markdownDoc}
              disabled={readOnly}
              onChange={(e) => setDraft({ ...active, markdownDoc: e.target.value })}
              placeholder={ct('bilingual.markdownPlaceholder', { locale: localeLabel })}
              className="min-h-0 flex-1 resize-none bg-[var(--bg-canvas)] p-4 font-mono text-xs leading-relaxed text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:outline-none"
            />
          )}
        </div>
      </div>
    )
  }

  return (
    <div data-testid={`project-translation-${targetLocale}`} className="flex min-h-0 flex-1 flex-col">
      {translationMetaInputs}
      <div
        className={`min-h-0 flex-1 overflow-hidden ${
          editorMode === 'split'
            ? 'grid grid-cols-1 divide-y lg:grid-cols-2 lg:divide-x lg:divide-y-0'
            : 'flex'
        } divide-[var(--line)]`}
      >
        {(editorMode === 'edit' || editorMode === 'split') && (
          <textarea
            data-testid="bilingual-translation-textarea"
            value={active.markdownDoc}
            disabled={readOnly}
            onChange={(e) => setDraft({ ...active, markdownDoc: e.target.value })}
            placeholder={ct('bilingual.markdownPlaceholder', { locale: localeLabel })}
            className="h-full min-h-0 w-full flex-1 resize-none bg-[var(--bg-canvas)] p-4 font-mono text-xs leading-relaxed text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:outline-none"
          />
        )}
        {(editorMode === 'preview' || editorMode === 'split') && (
          <div className="min-h-0 flex-1 overflow-y-auto bg-[var(--bg-surface)] p-4">
            <WeftMarkdown
              content={active.markdownDoc}
              showToolbar={false}
              emptyText={ct('bilingual.emptyHint', { locale: localeLabel })}
              assetTitleMap={assetTitleMap}
              assetMetaMap={assetMetaMap}
              onAssetClick={onAssetClick}
              onToggleTask={readOnly ? undefined : handleToggleTranslatedTask}
            />
          </div>
        )}
      </div>
    </div>
  )
}
