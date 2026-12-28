import { useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronRight, File as FileIcon, Paperclip, X } from 'lucide-react'
import { listTags } from '../../api/endpoints/tags'
import { formatTagLabel } from '../../api/endpoints/vault'
import { Kinds } from '../../components/page/PageBar'
import { Button } from '../../components/ui/Button'
import { Checkbox } from '../../components/ui/Checkbox'
import { Modal } from '../../components/ui/Modal'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore, type CaptureTab } from '../../state/ui'
import { DecisionEvalPanel } from '../ai/DecisionEvalPanel'
import { fileSize } from './FileCover'
import { isOwnTag } from './place/tagWords'
import { useQuickCapture } from './useQuickCapture'
import './place/place.css'
import './capture.css'

/** One field for whatever somebody has: a link, a thought, some code, a file. What it becomes is worked out here and can be put right. */
export function QuickCaptureModal() {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const open = useUIStore((s) => s.captureModalOpen)
  const cap = useQuickCapture()
  const fileRef = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const known = useQuery({ queryKey: queryKeys.tags, queryFn: ({ signal }) => listTags(signal), enabled: open, staleTime: 60_000, retry: false })
  const has = Boolean(cap.rawInput.trim()) || Boolean(cap.pastedImage) || cap.queuedCount > 0
  const mine = cap.tagsRaw.split(/[,，]/).map((tag) => tag.trim().replace(/^#/, ''))
  const often = (known.data?.items ?? []).filter((tag) => isOwnTag(formatTagLabel(tag))).sort((a, b) => b.count - a.count).slice(0, 6).map(formatTagLabel)
  const found = cap.analysis.detectedLabel
  const files = [
    ...(cap.pastedImage ? [{ file: cap.pastedImage.file, picture: cap.pastedImage.previewUrl, drop: cap.clearPastedImage }] : []),
    ...cap.queuedFiles.map((file, i) => ({ file, picture: '', drop: () => cap.removeQueuedFile(i) })),
  ]
  const placeholder = cap.modeOverride === 'url' ? t('capture.urlPlaceholder')
    : cap.modeOverride === 'local' ? t('capture.snippetContent')
    : cap.modeOverride === 'thought' ? t('capture.thoughtContent')
    : zh ? '贴一个链接、写一句话，或者把图片和文件拖进来' : 'Paste a link, write something down, or drop pictures and files here'

  return (
    <Modal open={open} onClose={cap.close} title={t('capture.title')} widthClass="max-w-[600px]">
      <form
        className="weft-capture" data-over={over || undefined}
        onSubmit={(e) => void cap.handleSubmit(e)}
        onPaste={cap.handlePaste}
        onDragOver={(e) => { e.preventDefault(); setOver(true) }}
        onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false) }}
        onDrop={(e) => {
          e.preventDefault()
          setOver(false)
          if (e.dataTransfer?.files?.length) cap.handleFilesSelected(e.dataTransfer.files)
        }}
      >
        <input ref={fileRef} type="file" multiple className="hidden" onChange={(e) => { cap.handleFilesSelected(e.target.files); e.target.value = '' }} />
        <textarea autoFocus rows={5} data-testid="capture-omnibox" data-mono={cap.analysis.detectedKind === 'code' || undefined} aria-label={t('capture.title')} value={cap.rawInput} onChange={(e) => cap.setRawInput(e.target.value)} placeholder={placeholder} />

        {files.length > 0 && (
          <ul data-testid="capture-files">
            {files.map(({ file, picture, drop }, i) => (
              <li key={`${file.name}-${i}`}>
                {picture ? <img src={picture} alt="" /> : <FileIcon size={16} strokeWidth={1.7} aria-hidden="true" />}
                <span>{file.name || (zh ? '粘贴的图片' : 'Pasted picture')}</span><small>{fileSize(file.size)}</small>
                <button type="button" className="weft-icon-btn" data-size="sm" aria-label={`${t('common.remove')} ${file.name}`} onClick={drop}><X size={14} strokeWidth={2} /></button>
              </li>
            ))}
          </ul>
        )}

        <div className="weft-capture-line">
          <span>{zh ? '存成' : 'Keep as'}</span>
          <Kinds<CaptureTab | 'auto'> label={zh ? '存成' : 'Keep as'} value={cap.modeOverride} onChange={(mode) => (mode === 'auto' ? cap.resetAutoMode() : cap.setTab(mode))} options={[
            { value: 'auto', label: has ? (zh ? `自动（${found}）` : `Automatic (${found})`) : zh ? '自动' : 'Automatic', testId: 'capture-tab-auto' },
            { value: 'url', label: t('capture.tabUrl'), testId: 'capture-tab-url' },
            { value: 'thought', label: t('capture.tabThought'), testId: 'capture-tab-thought' },
            { value: 'local', label: t('capture.tabLocal'), testId: 'capture-tab-local' },
          ]} />
        </div>
        <label className="weft-capture-line">
          <span>{zh ? '标题' : 'Title'}</span>
          <input value={cap.customTitle} data-testid="capture-title" onChange={(e) => cap.setCustomTitle(e.target.value)} placeholder={cap.analysis.suggestedTitle || (zh ? '不写就自动取一个' : 'Leave it empty to have one found')} />
        </label>
        <div className="weft-capture-line">
          <span>{zh ? '标签' : 'Tags'}</span>
          <div>
            <input value={cap.tagsRaw} data-testid="capture-tags" aria-label={zh ? '标签' : 'Tags'} onChange={(e) => cap.setTagsRaw(e.target.value)} placeholder={t('capture.tagsPlaceholder')} />
            {(often.length > 0 || cap.selectedStage) && (
              <p>
                {often.map((tag) => <button key={tag} type="button" aria-pressed={mine.includes(tag)} data-testid={`capture-often-${tag}`} onClick={() => cap.togglePresetTag(tag)}>{tag}</button>)}
                {cap.selectedStage && <span className="weft-token" data-testid="capture-selected-stage">{zh ? `放到「${t(`stage.${cap.selectedStage}` as const)}」` : `Kept as “${t(`stage.${cap.selectedStage}` as const)}”`}<button type="button" aria-label={t('common.remove')} onClick={() => cap.setSelectedStage(null)}><X size={12} strokeWidth={2.2} /></button></span>}
              </p>
            )}
          </div>
        </div>
        {has && (
          <section className="weft-fold" data-testid="capture-decision-pill">
            <button type="button" aria-expanded={cap.decisionExpanded} data-testid="capture-decision-expand" onClick={() => cap.setDecisionExpanded((on) => !on)}>
              <span>{zh ? '判断' : 'Decision'}</span>
              <span className="tabular-nums">{cap.liveEvaluation.totalScore} · {cap.liveEvaluation.verdictLabel}{cap.attachEval && (zh ? ' · 写进备注' : ' · goes into the note')}<ChevronRight size={13} strokeWidth={2.2} aria-hidden="true" /></span>
            </button>
            {cap.decisionExpanded && (
              <div>
                <DecisionEvalPanel
                  evaluation={cap.liveEvaluation} modelId={cap.evalModel} onSelectModel={cap.setEvalModel} preset={cap.weightPreset} onSelectPreset={cap.setWeightPreset}
                  onChangeScore={cap.setCriterionScore} rationale={cap.rationale} onChangeRationale={cap.setRationale} onResetBaseline={cap.resetDecisionDraft} compact testIdPrefix="capture-decision"
                  attachChecked={cap.attachEval} onToggleAttach={cap.setAttachEval} applied={cap.appliedSuggestions} onApplySuggestions={cap.applySuggestedMeta}
                />
              </div>
            )}
          </section>
        )}

        <footer>
          <button type="button" className="weft-tool" data-testid="capture-pick-files" onClick={() => fileRef.current?.click()}><Paperclip size={15} strokeWidth={1.8} aria-hidden="true" />{t('capture.pickFiles')}</button>
          <Checkbox checked={cap.autoTag} onCheckedChange={cap.setAutoTag} label={t('capture.autoTag')} />
          {cap.tab === 'url' && <Checkbox checked={cap.readsOn} onCheckedChange={cap.setReadOn} label={zh ? '让 Agent 接着读' : 'Let the Agent read on'} />}
          {cap.tab === 'thought' && <Checkbox checked={cap.autoSummarize} onCheckedChange={cap.setAutoSummarize} label={t('capture.autoSummarize')} />}
          <span className="flex-1" />
          <Button type="submit" variant="primary" loading={cap.busy} disabled={!has}>{t('capture.submit')}</Button>
        </footer>
      </form>
    </Modal>
  )
}
