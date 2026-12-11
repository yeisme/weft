import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { captureSnippet, captureThought, captureUrl } from '../../api/endpoints/capture'
import { ingestAsset } from '../../api/endpoints/vault'
import type { CaptureSnippetRequest, ThoughtKind, ThoughtSourceType } from '../../api/types.gen'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore, type CaptureTab } from '../../state/ui'

function parseTagList(raw: string): string[] {
  return raw
    .split(/[,，]/)
    .map((s) => s.trim().replace(/^#/, ''))
    .filter(Boolean)
}

const SNIPPET_MIME: Record<string, CaptureSnippetRequest['mime']> = {
  markdown: 'text/markdown',
  json: 'application/json',
  html: 'text/html',
}

/** Everything the three-source capture modal edits and submits, independent of its layout. */
export function useQuickCapture() {
  const { t } = useI18n()
  const qc = useQueryClient()
  const initialTab = useUIStore((s) => s.captureModalTab)
  const close = useUIStore((s) => s.closeCaptureModal)
  const pushToast = useUIStore((s) => s.pushToast)

  const [tab, setTab] = useState<CaptureTab>(initialTab)
  const [busy, setBusy] = useState(false)

  // Local / Snippet state
  const [snippetTitle, setSnippetTitle] = useState('')
  const [snippetLang, setSnippetLang] = useState('markdown')
  const [snippetContent, setSnippetContent] = useState('')

  // Web URL state
  const [urlValue, setUrlValue] = useState('')
  const [urlTitle, setUrlTitle] = useState('')
  const [urlNote, setUrlNote] = useState('')

  // AI Thought / Prompt state
  const [thoughtTitle, setThoughtTitle] = useState('')
  const [thoughtKind, setThoughtKind] = useState<ThoughtKind>('prompt')
  const [thoughtSource, setThoughtSource] = useState<ThoughtSourceType>('ai_chat')
  const [thoughtModel, setThoughtModel] = useState('')
  const [thoughtContent, setThoughtContent] = useState('')

  // Shared options
  const [tagsRaw, setTagsRaw] = useState('')
  const [autoTag, setAutoTag] = useState(true)
  const [autoSummarize, setAutoSummarize] = useState(false)
  const [pastedImage, setPastedImage] = useState<{ file: File; previewUrl: string } | null>(null)
  const [queuedCount, setQueuedCount] = useState(0)

  const invalidateAll = () => {
    void qc.invalidateQueries({ queryKey: queryKeys.vaultAssetsAll })
    void qc.invalidateQueries({ queryKey: queryKeys.vaultFacets })
    void qc.invalidateQueries({ queryKey: queryKeys.tags })
    void qc.invalidateQueries({ queryKey: queryKeys.insights })
  }

  const resetAndClose = () => {
    setSnippetTitle('')
    setSnippetContent('')
    setUrlValue('')
    setUrlTitle('')
    setUrlNote('')
    setThoughtTitle('')
    setThoughtContent('')
    setTagsRaw('')
    if (pastedImage?.previewUrl) URL.revokeObjectURL(pastedImage.previewUrl)
    setPastedImage(null)
    setQueuedCount(0)
    close()
  }

  const clearPastedImage = () => {
    if (pastedImage?.previewUrl) URL.revokeObjectURL(pastedImage.previewUrl)
    setPastedImage(null)
  }

  const handlePaste = (e: React.ClipboardEvent) => {
    const items = Array.from(e.clipboardData?.items ?? [])
    const imgItem = items.find((item) => item.type.startsWith('image/'))
    const file = imgItem?.getAsFile() ?? Array.from(e.clipboardData?.files ?? []).find((f) => f.type.startsWith('image/'))
    if (!file) return
    e.preventDefault()
    if (pastedImage?.previewUrl) URL.revokeObjectURL(pastedImage.previewUrl)
    const previewUrl = URL.createObjectURL(file)
    setPastedImage({ file, previewUrl })
  }

  const togglePresetTag = (tag: string) => {
    const existing = parseTagList(tagsRaw)
    const has = existing.includes(tag)
    const next = has ? existing.filter((tItem) => tItem !== tag) : [...existing, tag]
    setTagsRaw(next.join(', '))
  }

  const fail = (err: unknown) =>
    pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })

  const handleFilesSelected = async (files: FileList | null) => {
    if (!files || files.length === 0) return
    setQueuedCount(files.length)
    setBusy(true)
    const tags = parseTagList(tagsRaw)
    try {
      for (const file of Array.from(files)) {
        await ingestAsset({
          file,
          filename: file.name,
          title: file.name.replace(/\.[^/.]+$/, '').slice(0, 80),
          stage: 'spark',
          source_type: 'local',
          tags,
        })
      }
      invalidateAll()
      pushToast({ tone: 'success', title: t('library.importedMany', { count: files.length }) })
      resetAndClose()
    } catch (err) {
      fail(err)
    } finally {
      setBusy(false)
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (busy) return
    const tags = parseTagList(tagsRaw)
    setBusy(true)
    try {
      let importedTitle = ''
      let fetchNote: string | undefined
      if (pastedImage) {
        const res = await ingestAsset({
          file: pastedImage.file,
          filename: pastedImage.file.name || 'pasted-image.png',
          title: snippetTitle.trim() || pastedImage.file.name.replace(/\.[^/.]+$/, '') || 'Pasted image',
          stage: 'spark',
          source_type: 'local',
          tags,
        })
        importedTitle = res.asset.title
      } else if (tab === 'local') {
        if (!snippetContent.trim()) return
        const res = await captureSnippet({
          title: snippetTitle.trim() || `Snippet (${snippetLang})`,
          content: snippetContent,
          language: snippetLang,
          mime: SNIPPET_MIME[snippetLang] ?? 'text/plain',
          tags,
          stage: 'spark',
          auto_tag: autoTag,
        })
        importedTitle = res.asset.title
      } else if (tab === 'url') {
        if (!urlValue.trim()) return
        const res = await captureUrl({
          url: urlValue.trim(),
          title: urlTitle.trim() || undefined,
          note: urlNote.trim() || undefined,
          tags,
          stage: 'spark',
          auto_tag: autoTag,
        })
        importedTitle = res.asset.title
        fetchNote = res.fetch_note
      } else {
        if (!thoughtContent.trim()) return
        const res = await captureThought({
          title: thoughtTitle.trim() || undefined,
          content: thoughtContent,
          kind: thoughtKind,
          source_type: thoughtSource,
          model: thoughtModel.trim() || undefined,
          tags,
          stage: 'spark',
          auto_tag: autoTag,
          auto_summarize: autoSummarize,
        })
        importedTitle = res.asset.title
      }
      invalidateAll()
      pushToast({ tone: 'success', title: t('library.importedOne', { title: importedTitle }), description: fetchNote })
      resetAndClose()
    } catch (err) {
      fail(err)
    } finally {
      setBusy(false)
    }
  }

  return {
    tab, setTab, busy, tagsRaw, setTagsRaw, autoTag, setAutoTag, autoSummarize, setAutoSummarize,
    snippetTitle, setSnippetTitle, snippetLang, setSnippetLang, snippetContent, setSnippetContent,
    urlValue, setUrlValue, urlTitle, setUrlTitle, urlNote, setUrlNote,
    thoughtTitle, setThoughtTitle, thoughtKind, setThoughtKind, thoughtSource, setThoughtSource,
    thoughtModel, setThoughtModel, thoughtContent, setThoughtContent,
    pastedImage, clearPastedImage, queuedCount,
    handlePaste, togglePresetTag,
    handleSubmit, handleFilesSelected, close,
  }
}
