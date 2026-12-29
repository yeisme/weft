import { useRef, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Trash2 } from 'lucide-react'
import {
  deleteTranslation,
  translationQueryKeys,
  upsertTranslation,
  type TranslationDTO,
  type TranslationLocale,
} from '../../api/endpoints/translate'
import type { ProjectAssetLinkDTO } from '../../api/types.gen'
import type { AssetPreviewMeta } from '../../components/markdown/AssetRefChip'
import { LiveMarkdownEditor } from '../../components/markdown/LiveMarkdownEditor'
import { toggleMarkdownTaskAtLine } from '../../components/markdown/markdownBlocks'
import { MarkdownMentionPopover } from '../../components/markdown/MarkdownMentionPopover'
import { WeftMarkdown } from '../../components/markdown/WeftMarkdown'
import { Choice } from '../../components/page/PageBar'
import { Button } from '../../components/ui/Button'
import { useCraftT } from '../../i18n/craftCopy'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'
import './documentViews.css'
import type { BuildEditorMode } from './useProjectDraft'

interface ProjectBilingualPaneProps {
  projectId: string
  mode: 'single' | 'bilingual'
  targetLocale: TranslationLocale
  onChangeTargetLocale: (locale: TranslationLocale) => void
  originalTitle: string
  originalSummary: string
  onOriginalTitleChange: (title: string) => void
  onOriginalSummaryChange: (summary: string) => void
  originalDoc: string
  onOriginalDocChange: (nextDoc: string) => void
  translation?: TranslationDTO
  editorMode: BuildEditorMode
  readOnly: boolean
  projectAssets?: ProjectAssetLinkDTO[]
  assetTitleMap: Record<string, string>
  assetMetaMap: Record<string, AssetPreviewMeta>
  onAssetClick: (assetId: string) => void
}

/** What stands above the text of one language: which one it is, its title and what it says in short. */
function LangHead({ name, title, summary, disabled, titleHint, summaryHint, onTitle, onSummary, children }: {
  name?: string
  title: string
  summary: string
  disabled: boolean
  titleHint: string
  summaryHint: string
  onTitle: (title: string) => void
  onSummary: (summary: string) => void
  children?: ReactNode
}) {
  return (
    <div className="weft-lang-head">
      <div className="weft-lang-words">
        {name && <small>{name}</small>}
        <input disabled={disabled} value={title} aria-label={titleHint} placeholder={titleHint} onChange={(e) => onTitle(e.target.value)} />
        <input disabled={disabled} value={summary} aria-label={summaryHint} placeholder={summaryHint} onChange={(e) => onSummary(e.target.value)} />
      </div>
      {children && <div className="weft-lang-tools">{children}</div>}
    </div>
  )
}

export function ProjectBilingualPane({
  projectId,
  mode,
  targetLocale,
  onChangeTargetLocale,
  originalTitle,
  originalSummary,
  onOriginalTitleChange,
  onOriginalSummaryChange,
  originalDoc,
  onOriginalDocChange,
  translation,
  editorMode,
  readOnly,
  projectAssets,
  assetTitleMap,
  assetMetaMap,
  onAssetClick,
}: ProjectBilingualPaneProps) {
  const { ct } = useCraftT()
  const { t } = useI18n()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
  const transTextareaRef = useRef<HTMLTextAreaElement>(null)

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
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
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
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    }
  }

  const handleToggleTranslatedTask = (lineIndex: number, nextChecked: boolean) => {
    if (readOnly) return
    setDraft({
      ...active,
      markdownDoc: toggleMarkdownTaskAtLine(active.markdownDoc, lineIndex, nextChecked),
    })
  }

  const translationHead = (
    <LangHead
      name={ct('bilingual.rightTarget')} title={active.title} summary={active.summary} disabled={readOnly}
      titleHint={ct('bilingual.titleLabel', { locale: localeLabel })} summaryHint={ct('bilingual.summaryLabel', { locale: localeLabel })}
      onTitle={(title) => setDraft({ ...active, title })} onSummary={(summary) => setDraft({ ...active, summary })}
    >
      {mode === 'bilingual' && (
        <Choice label={ct('bilingual.rightTarget')} value={targetLocale} onChange={onChangeTargetLocale} options={[{ value: 'zh-CN', label: '中文' }, { value: 'en', label: 'English' }]} />
      )}
      {!readOnly && translation && (
        <button type="button" title={ct('bilingual.deleteVersion')} aria-label={ct('bilingual.deleteVersion')} onClick={() => void handleDelete()} className="weft-icon-btn"><Trash2 size={15} /></button>
      )}
      {!readOnly && (dirty || saving) && (
        <Button size="sm" variant="primary" disabled={saving} onClick={() => void handleSave()}>{ct('bilingual.saveVersion', { locale: localeLabel })}</Button>
      )}
    </LangHead>
  )

  if (mode === 'bilingual') {
    return (
      <div className="@container flex min-h-0 min-w-0 flex-1 flex-col">
        <div
          data-testid="project-bilingual-split"
          className="grid min-h-0 flex-1 grid-cols-1 divide-y divide-[var(--line)] overflow-hidden @min-[760px]:grid-cols-2 @min-[760px]:divide-x @min-[760px]:divide-y-0"
        >
          <div className="weft-lang" data-editor={editorMode}>
            <LangHead
              name={ct('bilingual.leftSource')} title={originalTitle} summary={originalSummary} disabled={readOnly}
              titleHint={t('build.projectTitlePlaceholder')} summaryHint={t('build.projectSummaryPlaceholder')}
              onTitle={onOriginalTitleChange} onSummary={onOriginalSummaryChange}
            />
            {editorMode === 'live' ? (
              <LiveMarkdownEditor
                value={originalDoc}
                onChange={onOriginalDocChange}
                readOnly={readOnly}
                projectAssets={projectAssets}
                assetTitleMap={assetTitleMap}
                assetMetaMap={assetMetaMap}
                onAssetClick={onAssetClick}
              />
            ) : editorMode === 'preview' ? (
              <div className="min-h-0 flex-1 overflow-y-auto px-6 pt-2 pb-40">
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
                aria-label={ct('bilingual.leftSource')}
                className="weft-lang-source"
              />
            )}
          </div>

          <div className="weft-lang" data-editor={editorMode}>
            {translationHead}
            {editorMode === 'live' ? (
              <LiveMarkdownEditor
                value={active.markdownDoc}
                onChange={(nextDoc) => setDraft({ ...active, markdownDoc: nextDoc })}
                readOnly={readOnly}
                placeholder={ct('bilingual.markdownPlaceholder', { locale: localeLabel })}
                projectAssets={projectAssets}
                assetTitleMap={assetTitleMap}
                assetMetaMap={assetMetaMap}
                onAssetClick={onAssetClick}
              />
            ) : editorMode === 'preview' ? (
              <div className="min-h-0 flex-1 overflow-y-auto px-6 pt-2 pb-40">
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
              <>
                <textarea
                  ref={transTextareaRef}
                  data-testid="bilingual-translation-textarea"
                  value={active.markdownDoc}
                  disabled={readOnly}
                  onChange={(e) => setDraft({ ...active, markdownDoc: e.target.value })}
                  placeholder={ct('bilingual.markdownPlaceholder', { locale: localeLabel })}
                  className="weft-lang-source"
                />
                <MarkdownMentionPopover
                  textareaRef={transTextareaRef}
                  value={active.markdownDoc}
                  onChange={(nextDoc) => setDraft({ ...active, markdownDoc: nextDoc })}
                  projectAssets={projectAssets}
                  disabled={readOnly}
                />
              </>
            )}
          </div>
        </div>
      </div>
    )
  }

  return (
    <div data-testid={`project-translation-${targetLocale}`} className="weft-lang" data-editor={editorMode}>
      {translationHead}
      {editorMode === 'live' ? (
        <LiveMarkdownEditor
          value={active.markdownDoc}
          onChange={(nextDoc) => setDraft({ ...active, markdownDoc: nextDoc })}
          readOnly={readOnly}
          placeholder={ct('bilingual.markdownPlaceholder', { locale: localeLabel })}
          projectAssets={projectAssets}
          assetTitleMap={assetTitleMap}
          assetMetaMap={assetMetaMap}
          onAssetClick={onAssetClick}
        />
      ) : (
        <div className="@container flex min-h-0 min-w-0 flex-1 flex-col">
          <div
            className={`min-h-0 flex-1 overflow-hidden ${
              editorMode === 'split'
                ? 'grid grid-cols-1 divide-y @min-[760px]:grid-cols-2 @min-[760px]:divide-x @min-[760px]:divide-y-0'
                : 'flex'
            } divide-[var(--line)]`}
          >
            {(editorMode === 'edit' || editorMode === 'split') && (
              <>
                <textarea
                  ref={transTextareaRef}
                  data-testid="bilingual-translation-textarea"
                  value={active.markdownDoc}
                  disabled={readOnly}
                  onChange={(e) => setDraft({ ...active, markdownDoc: e.target.value })}
                  placeholder={ct('bilingual.markdownPlaceholder', { locale: localeLabel })}
                  className="weft-lang-source"
                />
                <MarkdownMentionPopover
                  textareaRef={transTextareaRef}
                  value={active.markdownDoc}
                  onChange={(nextDoc) => setDraft({ ...active, markdownDoc: nextDoc })}
                  projectAssets={projectAssets}
                  disabled={readOnly}
                />
              </>
            )}
            {(editorMode === 'preview' || editorMode === 'split') && (
              <div className="min-h-0 flex-1 overflow-y-auto px-6 pt-2 pb-40">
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
      )}
    </div>
  )
}
