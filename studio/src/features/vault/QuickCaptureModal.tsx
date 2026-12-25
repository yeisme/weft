import { useRef, useState } from 'react'
import { ChevronDown, ChevronUp, Code2, Globe, Paperclip, Sparkles, Wand2, X } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { Checkbox } from '../../components/ui/Checkbox'
import { Input, Textarea } from '../../components/ui/Input'
import { Modal } from '../../components/ui/Modal'
import { getStageColor } from '../../design/stageColors'
import { useI18n } from '../../i18n'
import { useM20VaultT } from '../../i18n/m20VaultCopy'
import { useUIStore, type CaptureTab } from '../../state/ui'
import { DecisionEvalPanel } from '../ai/DecisionEvalPanel'
import { useQuickCapture } from './useQuickCapture'

const PRESET_TAGS = ['inspiration', 'reference', 'wip'] as const

export function QuickCaptureModal() {
  const { locale, t } = useI18n()
  const isZh = locale === 'zh-CN'
  const v = useM20VaultT()
  const open = useUIStore((s) => s.captureModalOpen)
  const cap = useQuickCapture()
  const fileRef = useRef<HTMLInputElement>(null)
  const [dragOver, setDragOver] = useState(false)

  const hasContent =
    Boolean(cap.rawInput.trim()) || Boolean(cap.pastedImage) || cap.queuedCount > 0

  const omniboxPlaceholder =
    cap.modeOverride === 'url'
      ? t('capture.urlPlaceholder')
      : cap.modeOverride === 'local'
        ? t('capture.snippetContent')
        : cap.modeOverride === 'thought'
          ? t('capture.thoughtContent')
          : isZh
            ? '粘贴网页链接、输入灵感/笔记/代码，或 ⌘V 粘贴截图 / 拖入本地文件…'
            : 'Paste a URL, write notes/code/prompts, paste a screenshot (⌘V), or drop files…'

  const modePills: ReadonlyArray<{ id: CaptureTab; label: string; icon: React.ReactNode }> = [
    { id: 'local', label: t('capture.tabLocal'), icon: <Code2 className="h-3 w-3" /> },
    { id: 'url', label: t('capture.tabUrl'), icon: <Globe className="h-3 w-3" /> },
    { id: 'thought', label: t('capture.tabThought'), icon: <Sparkles className="h-3 w-3" /> },
  ]

  const recommendedStageLabel = t(`stage.${cap.liveEvaluation.recommendedStage}` as const)
  const stageDotColor = getStageColor(cap.liveEvaluation.recommendedStage)

  return (
    <Modal
      open={open}
      onClose={cap.close}
      title={t('capture.title')}
      subtitle={
        isZh
          ? '单入口静默采集：自动识别链接、代码、灵感与本地文件。'
          : 'Unified calm capture: auto-detects links, code, notes, and files.'
      }
      widthClass="max-w-xl"
    >
      <input
        ref={fileRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          cap.handleFilesSelected(e.target.files)
          e.target.value = ''
        }}
      />

      <form
        onSubmit={(e) => void cap.handleSubmit(e)}
        onPaste={cap.handlePaste}
        onDragOver={(e) => {
          e.preventDefault()
          setDragOver(true)
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragOver(false)
        }}
        onDrop={(e) => {
          e.preventDefault()
          setDragOver(false)
          if (e.dataTransfer?.files?.length) cap.handleFilesSelected(e.dataTransfer.files)
        }}
        className={`space-y-3 text-xs ${
          dragOver
            ? 'rounded-[12px] ring-2 ring-[var(--signal)] ring-offset-2 ring-offset-[var(--bg-surface)]'
            : ''
        }`}
      >
      {/* Quiet auto-detection & optional mode-override bar */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1">
            {modePills.map((pill) => (
              <button
                key={pill.id}
                type="button"
                data-testid={`capture-tab-${pill.id}`}
                aria-pressed={cap.tab === pill.id}
                onClick={() => cap.setTab(pill.id)}
                className={`inline-flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
                  cap.tab === pill.id ? 'bg-[var(--ink)] text-[var(--accent-fg)]' : 'bg-[var(--bg-well)] text-[var(--ink-2)] hover:text-[var(--ink)]'
                }`}
              >
                {pill.icon}
                <span>{pill.label}</span>
              </button>
            ))}
            {cap.modeOverride !== 'auto' && (
              <button type="button" onClick={cap.resetAutoMode} className="cursor-pointer rounded-full px-1.5 py-0.5 text-[11px] text-[var(--ink-3)] hover:text-[var(--ink)]">
                {isZh ? '自动识别' : 'Auto'}
              </button>
            )}
          </div>
          <span data-testid="capture-detected-badge" className="inline-flex items-center gap-1 rounded-[6px] bg-[var(--signal-bg)] px-2 py-0.5 text-[11px] font-medium text-[var(--signal)]">
            <Wand2 className="h-2.5 w-2.5" /><span>{cap.analysis.detectedLabel}</span>
          </span>
        </div>

        {/* Single Unified Omnibox */}
        <div className="space-y-2">
          <Textarea
            rows={4}
            data-testid="capture-omnibox"
            mono={cap.analysis.detectedKind === 'code' || cap.tab === 'url'}
            value={cap.rawInput}
            onChange={(e) => cap.setRawInput(e.target.value)}
            placeholder={omniboxPlaceholder}
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <Input
              value={cap.customTitle}
              onChange={(e) => cap.setCustomTitle(e.target.value)}
              placeholder={
                cap.analysis.suggestedTitle
                  ? isZh
                    ? `自动标题：${cap.analysis.suggestedTitle}`
                    : `Auto title: ${cap.analysis.suggestedTitle}`
                  : t('capture.optionalTitle')
              }
              className="min-w-0 flex-1"
            />
            <Button
              type="button"
              size="xs"
              variant="secondary"
              data-testid="capture-pick-files"
              onClick={() => fileRef.current?.click()}
            >
              <Paperclip className="h-3 w-3" />
              <span>{t('capture.pickFiles')}</span>
            </Button>
          </div>
        </div>

        {/* Pasted screenshot & queued files */}
        {cap.pastedImage && (
          <div
            data-testid="capture-pasted-preview"
            className="flex items-center gap-2.5 rounded-[10px] bg-[var(--bg-well)] p-2"
          >
            <img
              src={cap.pastedImage.previewUrl}
              alt={cap.pastedImage.file.name || 'pasted'}
              className="h-10 w-10 shrink-0 rounded-[6px] object-cover"
            />
            <span className="min-w-0 flex-1 truncate text-[11px] font-medium text-[var(--ink)]">
              {v('captureExt.pastedImage', { name: cap.pastedImage.file.name || 'clipboard.png' })}
            </span>
            <button
              type="button"
              aria-label={v('captureExt.clearPasted')}
              onClick={cap.clearPastedImage}
              className="cursor-pointer rounded p-1 text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {cap.queuedFiles.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              data-testid="capture-queued-badge"
              className="rounded-full bg-[var(--signal-bg)] px-2 py-0.5 font-mono text-[10px] font-medium text-[var(--signal)]"
            >
              {v('captureExt.queuedFiles', { count: cap.queuedCount })}
            </span>
            {cap.queuedFiles.map((file, idx) => (
              <span
                key={`${file.name}-${idx}`}
                className="inline-flex max-w-[180px] items-center gap-1 rounded-full bg-[var(--bg-well)] px-2 py-0.5 text-[11px] text-[var(--ink)]"
              >
                <span className="truncate">{file.name}</span>
                <button
                  type="button"
                  aria-label={`${t('common.remove')} ${file.name}`}
                  onClick={() => cap.removeQueuedFile(idx)}
                  className="cursor-pointer text-[var(--ink-3)] hover:text-[var(--ink)]"
                >
                  <X className="h-2.5 w-2.5" />
                </button>
              </span>
            ))}
          </div>
        )}

        {/* Calm Collapsible Decision Triage Pill / Interactive Panel */}
        {hasContent && (
          <div className="space-y-2">
            <div
              data-testid="capture-decision-pill"
              className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[var(--line)] bg-[var(--bg-rail)]/65 px-2.5 py-1.5 text-[11px]"
            >
              <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-[var(--ink-2)]">
                <span className="rounded-[6px] bg-[var(--signal-bg)] px-1.5 py-0.5 font-medium text-[var(--signal)]">
                  {cap.liveEvaluation.categoryLabel}
                </span>
                <span className="inline-flex items-center gap-1">
                  <span
                    aria-hidden="true"
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ backgroundColor: stageDotColor }}
                  />
                  <span>
                    {isZh ? `建议存入：${recommendedStageLabel}` : `Suggest: ${recommendedStageLabel}`}
                  </span>
                </span>
                <span aria-hidden="true" className="text-[var(--ink-3)]">
                  ·
                </span>
                <span className="font-mono font-medium tabular-nums text-[var(--ink)]">
                  {cap.evalModel.toUpperCase()} {cap.liveEvaluation.totalScore}
                </span>
                {cap.attachEval && (
                  <span className="text-[10px] text-[var(--ok)]">
                    {isZh ? '· 写入备注' : '· Attached'}
                  </span>
                )}
              </div>

              <button
                type="button"
                aria-expanded={cap.decisionExpanded}
                data-testid="capture-decision-expand"
                onClick={() => cap.setDecisionExpanded((prev) => !prev)}
                className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-[6px] px-1.5 py-0.5 text-[11px] font-medium text-[var(--ink-2)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]"
              >
                <span>
                  {cap.decisionExpanded
                    ? isZh ? '收起评估' : 'Hide'
                    : isZh ? '展开评估' : 'Tune'}
                </span>
                {cap.decisionExpanded ? (
                  <ChevronUp className="h-3 w-3" />
                ) : (
                  <ChevronDown className="h-3 w-3" />
                )}
              </button>
            </div>

            {cap.decisionExpanded && (
              <DecisionEvalPanel
                evaluation={cap.liveEvaluation}
                modelId={cap.evalModel}
                onSelectModel={cap.setEvalModel}
                preset={cap.weightPreset}
                onSelectPreset={cap.setWeightPreset}
                onChangeScore={cap.setCriterionScore}
                rationale={cap.rationale}
                onChangeRationale={cap.setRationale}
                onResetBaseline={cap.resetDecisionDraft}
                compact
                testIdPrefix="capture-decision"
                attachChecked={cap.attachEval}
                onToggleAttach={cap.setAttachEval}
                applied={cap.appliedSuggestions}
                onApplySuggestions={cap.applySuggestedMeta}
              />
            )}
          </div>
        )}

        {/* Tags & Presets */}
        <div className="space-y-1.5">
          <Input
            value={cap.tagsRaw}
            onChange={(e) => cap.setTagsRaw(e.target.value)}
            placeholder={t('capture.tagsPlaceholder')}
          />
          <div className="flex flex-wrap items-center gap-1">
            <span className="text-[11px] text-[var(--ink-3)]">{v('captureExt.presetTags')}:</span>
            {PRESET_TAGS.map((tag) => {
              const active = cap.tagsRaw
                .split(/[,，]/)
                .map((s) => s.trim().replace(/^#/, ''))
                .includes(tag)
              return (
                <button
                  key={tag}
                  type="button"
                  data-testid={`capture-preset-tag-${tag}`}
                  onClick={() => cap.togglePresetTag(tag)}
                  className={`cursor-pointer rounded-full px-2 py-0.5 text-[11px] transition-colors ${
                    active
                      ? 'bg-[var(--ink)] text-[var(--accent-fg)]'
                      : 'bg-[var(--bg-well)] text-[var(--ink-2)] hover:text-[var(--ink)]'
                  }`}
                >
                  #{tag}
                </button>
              )
            })}
            {cap.selectedStage && (
              <span
                data-testid="capture-selected-stage"
                className="ml-auto rounded-full bg-[var(--ok-bg)] px-2 py-0.5 text-[11px] font-medium text-[var(--ok)]"
              >
                {t(`stage.${cap.selectedStage}` as const)}
              </span>
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex items-center gap-3 text-[11px] text-[var(--ink-2)]">
            <Checkbox
              checked={cap.autoTag}
              onCheckedChange={cap.setAutoTag}
              label={t('capture.autoTag')}
            />
            {cap.tab === 'url' && (
              <Checkbox checked={cap.readsOn} onCheckedChange={cap.setReadOn} label={isZh ? '让 Agent 接着读' : 'Let the Agent read on'} />
            )}
            {cap.tab === 'thought' && (
              <Checkbox
                checked={cap.autoSummarize}
                onCheckedChange={cap.setAutoSummarize}
                label={t('capture.autoSummarize')}
              />
            )}
          </div>

          <div className="flex items-center gap-2">
            <Button variant="ghost" onClick={cap.close}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" variant="primary" disabled={cap.busy || !hasContent}>
              {cap.busy ? t('capture.capturing') : t('capture.submit')}
            </Button>
          </div>
        </div>
      </form>
    </Modal>
  )
}
