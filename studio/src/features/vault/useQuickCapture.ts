import { clipboardFiles } from './media/mediaKind'
import { formatCopy } from '../../i18n/formatCopy'
import { isWeftAPIError } from '../../api/client'
import { useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { captureSnippet, captureThought, captureUrl } from '../../api/endpoints/capture'
import { ingestAsset } from '../../api/endpoints/vault'
import { formatActionError } from '../../api/errorMessage'
import type { AssetStage, CaptureSnippetRequest } from '../../api/types.gen'
import { useI18n } from '../../i18n'
import { useDecisionStore } from '../../state/decisionStore'
import { queryKeys } from '../../state/queryClient'
import { useUIStore, type CaptureTab } from '../../state/ui'
import { openResearch, useResearchSettings, useStartResearch } from '../ai/layer/useStartResearch'
import {
  analyzeCaptureInput, evaluateWithOverrides, useDecisionModelSync,
  type DecisionWeightPreset,
} from '../ai/decisionModels'

const parseTagList = (raw: string) =>
  raw.split(/[,，]/).map((s) => s.trim().replace(/^#/, '')).filter(Boolean)

const SNIPPET_MIME: Record<string, CaptureSnippetRequest['mime']> = {
  markdown: 'text/markdown', json: 'application/json', html: 'text/html',
}

interface CaptureDecisionDraft {
  expanded: boolean
  attach: boolean
  attachTouched: boolean
  scores: Record<string, number>
  preset: DecisionWeightPreset
  rationale: string
}

const EMPTY_DRAFT: CaptureDecisionDraft = {
  expanded: false, attach: false, attachTouched: false, scores: {}, preset: 'balanced', rationale: '',
}

/** Unified smart omnibox state for Quick Capture (URL / Note / Code / Files + Calm Decision Triage). */
export function useQuickCapture() {
  const { locale, t } = useI18n()
  const qc = useQueryClient()
  const initialTab = useUIStore((s) => s.captureModalTab)
  const close = useUIStore((s) => s.closeCaptureModal)
  const pushToast = useUIStore((s) => s.pushToast)
  const { evalModel, setEvalModel } = useDecisionModelSync()

  const [overrideState, setOverrideState] = useState<{ forTab: CaptureTab; mode: CaptureTab | 'auto' } | null>(null)
  const [rawInput, setRawInputState] = useState('')
  const [customTitle, setCustomTitle] = useState('')
  const [tagsRaw, setTagsRaw] = useState('')
  const [selectedStage, setSelectedStage] = useState<AssetStage | null>(null)
  const [draft, setDraft] = useState<CaptureDecisionDraft>(EMPTY_DRAFT)
  const [autoTag, setAutoTag] = useState(true)
  const [autoSummarize, setAutoSummarize] = useState(false)
  const [readOn, setReadOn] = useState<boolean | null>(null)
  const settings = useResearchSettings().data
  const readsOn = readOn ?? settings?.auto ?? false
  const startResearch = useStartResearch()
  const [pastedImage, setPastedImage] = useState<{ file: File; previewUrl: string } | null>(null)
  const [queuedFiles, setQueuedFiles] = useState<File[]>([])
  const [appliedSuggestions, setAppliedSuggestions] = useState(false)
  const [busy, setBusy] = useState(false)

  const defaultMode: CaptureTab | 'auto' = initialTab === 'url' || initialTab === 'thought' ? initialTab : 'auto'
  const modeOverride: CaptureTab | 'auto' = overrideState?.forTab === initialTab ? overrideState.mode : defaultMode
  const analysis = useMemo(
    () => analyzeCaptureInput(rawInput, queuedFiles.length, Boolean(pastedImage), evalModel, locale),
    [rawInput, queuedFiles.length, pastedImage, evalModel, locale],
  )
  const liveEvaluation = useMemo(
    () => evaluateWithOverrides(analysis.evaluation, { scores: draft.scores, preset: draft.preset, rationale: draft.rationale }, locale),
    [analysis.evaluation, draft.scores, draft.preset, draft.rationale, locale],
  )
  const tab: CaptureTab = modeOverride === 'auto' ? analysis.detectedTab : modeOverride

  const invalidateAll = () => {
    for (const qk of [queryKeys.vaultAssetsAll, queryKeys.vaultFacets, queryKeys.tags, queryKeys.insights]) {
      void qc.invalidateQueries({ queryKey: qk })
    }
  }
  const clearPastedImage = () => {
    if (pastedImage?.previewUrl) URL.revokeObjectURL(pastedImage.previewUrl)
    setPastedImage(null)
  }
  const resetAndClose = () => {
    setRawInputState(''); setCustomTitle(''); setTagsRaw(''); setSelectedStage(null)
    setDraft(EMPTY_DRAFT); setAppliedSuggestions(false); setOverrideState(null)
    clearPastedImage(); setQueuedFiles([]); close()
  }

  const handlePaste = (e: React.ClipboardEvent) => {
    const files = clipboardFiles(e.clipboardData)
    const file = files[0]
    if (!file) return
    e.preventDefault()
    if (files.length > 1 || queuedFiles.length || !/^image\/(png|jpeg|webp|gif)$/i.test(file.type)) return handleFilesSelected(files)
    clearPastedImage()
    setPastedImage({ file, previewUrl: URL.createObjectURL(file) })
  }
  const handleFilesSelected = (files: FileList | File[] | null) => {
    if (!files?.length) return
    const extra = pastedImage ? [pastedImage.file] : []
    clearPastedImage()
    setQueuedFiles(prev => [...prev, ...extra, ...Array.from(files)])
  }
  const removeQueuedFile = (idx: number) => setQueuedFiles((prev) => prev.filter((_, i) => i !== idx))
  const togglePresetTag = (tag: string) => {
    const existing = parseTagList(tagsRaw)
    setTagsRaw((existing.includes(tag) ? existing.filter((i) => i !== tag) : [...existing, tag]).join(', '))
  }
  const applySuggestedMeta = (tags: string[], stage: AssetStage) => {
    setTagsRaw(Array.from(new Set([...parseTagList(tagsRaw), ...tags])).join(', '))
    setSelectedStage(stage)
    setAppliedSuggestions(true)
  }
  const persistOverrideIfTuned = (assetId: string | undefined) => {
    if (!assetId || !liveEvaluation.isOverridden) return
    useDecisionStore.getState().setOverride(assetId, evalModel, {
      scores: draft.scores, preset: draft.preset, rationale: draft.rationale,
    })
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (busy) return
    const tags = parseTagList(tagsRaw)
    const stage: AssetStage = selectedStage ?? 'spark'
    const evalNote = draft.attach ? liveEvaluation.summaryMarkdown : ''
    const mergedNote = [rawInput.trim(), evalNote].filter(Boolean).join('\n\n') || undefined
    let filename = pastedImage?.file.name
    setBusy(true)
    try {
      let importedTitle = ''
      let importedId: string | undefined
      let fetchNote: string | undefined
      if (pastedImage) {
        const res = await ingestAsset({
          file: pastedImage.file, filename: pastedImage.file.name || 'pasted-image.png',
          title: customTitle.trim() || analysis.suggestedTitle || 'Pasted image',
          note: mergedNote, stage, source_type: 'local', tags,
        })
        importedTitle = res.asset.title; importedId = res.asset.id
      } else if (queuedFiles.length > 0) {
        for (const file of queuedFiles) {
          filename = file.name
          const fallbackName = file.name.replace(/\.[^/.]+$/, '').slice(0, 80)
          const res = await ingestAsset({
            file, filename: file.name,
            title: queuedFiles.length === 1 && customTitle.trim() ? customTitle.trim() : fallbackName,
            note: mergedNote, stage, source_type: 'local', tags,
          })
          persistOverrideIfTuned(res.asset?.id)
        }
        invalidateAll()
        pushToast({ tone: 'success', title: t('library.importedMany', { count: queuedFiles.length }) })
        resetAndClose(); return
      } else if (tab === 'url') {
        const url = analysis.extractedUrl ?? rawInput.trim()
        if (!url) return
        // The Agent keeps the page by itself. Only what a person wrote about it needs the card first.
        const about = [analysis.extractedNote, evalNote].filter(Boolean).join('\n\n')
        const reading = readsOn ? await startResearch({ urls: [url], origin: 'capture', question: analysis.extractedNote || undefined, tags }).catch(() => null) : null
        if (reading && !customTitle.trim() && !evalNote && stage === 'spark') {
          invalidateAll()
          pushToast({ tone: 'success', title: locale === 'zh-CN' ? '收到，Agent 去读了' : 'Got it, the Agent is reading', description: locale === 'zh-CN' ? '报告会挂在链接下面。' : 'The report will be under the link.', action: { label: locale === 'zh-CN' ? '看看' : 'Look', run: () => openResearch(reading) } })
          resetAndClose(); return
        }
        const res = await captureUrl({
          url, title: customTitle.trim() || undefined,
          note: about || undefined,
          tags, stage, auto_tag: autoTag,
        })
        importedTitle = res.asset.title; importedId = res.asset.id; fetchNote = res.fetch_note
      } else if (tab === 'local') {
        if (!rawInput.trim()) return
        const lang = analysis.detectedLanguage ?? 'markdown'
        const res = await captureSnippet({
          title: customTitle.trim() || analysis.suggestedTitle || `Snippet (${lang})`,
          content: rawInput, language: lang, mime: SNIPPET_MIME[lang] ?? 'text/plain',
          note: evalNote || undefined, tags, stage, auto_tag: autoTag,
        })
        importedTitle = res.asset.title; importedId = res.asset.id
      } else {
        if (!rawInput.trim()) return
        const res = await captureThought({
          title: customTitle.trim() || analysis.suggestedTitle || undefined,
          content: evalNote ? `${rawInput.trim()}\n\n---\n\n${evalNote}` : rawInput,
          kind: 'thought', source_type: 'ai_chat', tags, stage, auto_tag: autoTag, auto_summarize: autoSummarize,
        })
        importedTitle = res.asset.title; importedId = res.asset.id
      }
      persistOverrideIfTuned(importedId)
      invalidateAll()
      pushToast({ tone: fetchNote ? 'warning' : 'success', title: t('library.importedOne', { title: importedTitle }), description: fetchNote })
      resetAndClose()
    } catch (err) {
      if (filename && isWeftAPIError(err) && (err.status === 413 || err.code === 'PAYLOAD_TOO_LARGE')) {
        pushToast({ tone: 'error', title: formatCopy(locale).tooLarge(filename) })
      } else pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
    } finally { setBusy(false) }
  }

  return {
    tab, modeOverride,
    setTab: (next: CaptureTab) => setOverrideState({ forTab: initialTab, mode: next }),
    resetAutoMode: () => setOverrideState({ forTab: initialTab, mode: 'auto' }),
    rawInput, setRawInput: (v: string) => { setRawInputState(v); setAppliedSuggestions(false) },
    customTitle, setCustomTitle, tagsRaw, setTagsRaw, selectedStage, setSelectedStage,
    decisionExpanded: draft.expanded,
    setDecisionExpanded: (next: boolean | ((p: boolean) => boolean)) =>
      setDraft((d) => ({ ...d, expanded: typeof next === 'function' ? next(d.expanded) : next })),
    attachEval: draft.attach,
    setAttachEval: (checked: boolean) => setDraft((d) => ({ ...d, attach: checked, attachTouched: true })),
    weightPreset: draft.preset,
    setWeightPreset: (preset: DecisionWeightPreset) =>
      setDraft((d) => ({ ...d, preset, attach: !d.attachTouched && preset !== 'balanced' ? true : d.attach })),
    rationale: draft.rationale,
    setRationale: (rationale: string) =>
      setDraft((d) => ({ ...d, rationale, attach: !d.attachTouched && rationale.trim() ? true : d.attach })),
    setCriterionScore: (key: string, score: number) =>
      setDraft((d) => ({ ...d, scores: { ...d.scores, [key]: score }, attach: d.attachTouched ? d.attach : true })),
    resetDecisionDraft: () =>
      setDraft((d) => ({ ...d, scores: {}, preset: 'balanced', rationale: '', attach: d.attachTouched ? d.attach : false })),
    autoTag, setAutoTag, autoSummarize, setAutoSummarize, readsOn, setReadOn, pastedImage, clearPastedImage,
    queuedFiles, removeQueuedFile, queuedCount: queuedFiles.length,
    evalModel, setEvalModel: (next: typeof evalModel) => { setEvalModel(next); setDraft((d) => ({ ...d, scores: {} })) },
    analysis, liveEvaluation, appliedSuggestions, applySuggestedMeta,
    busy, handlePaste, togglePresetTag, handleSubmit, handleFilesSelected, close,
  }
}
