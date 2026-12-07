import { useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Code2, Globe, Sparkles, Upload } from 'lucide-react'
import { captureSnippet, captureThought, captureUrl } from '../../api/endpoints/capture'
import { ingestAsset } from '../../api/endpoints/vault'
import type { ThoughtKind, ThoughtSourceType } from '../../api/types.gen'
import { Button } from '../../components/ui/Button'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { Modal } from '../../components/ui/Modal'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore, type CaptureTab } from '../../state/ui'

function parseTagList(raw: string): string[] {
  return raw
    .split(/[,，]/)
    .map((s) => s.trim().replace(/^#/, ''))
    .filter(Boolean)
}

export function QuickCaptureModal() {
  const { t } = useI18n()
  const qc = useQueryClient()
  const open = useUIStore((s) => s.captureModalOpen)
  const initialTab = useUIStore((s) => s.captureModalTab)
  const close = useUIStore((s) => s.closeCaptureModal)
  const pushToast = useUIStore((s) => s.pushToast)

  const [tab, setTab] = useState<CaptureTab>(initialTab)
  const [busy, setBusy] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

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
    close()
  }

  const handleFilesSelected = async (files: FileList | null) => {
    if (!files || files.length === 0) return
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
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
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
      if (tab === 'local') {
        if (!snippetContent.trim()) return
        const mime =
          snippetLang === 'markdown'
            ? 'text/markdown'
            : snippetLang === 'json'
              ? 'application/json'
              : snippetLang === 'html'
                ? 'text/html'
                : 'text/plain'
        const res = await captureSnippet({
          title: snippetTitle.trim() || `Snippet (${snippetLang})`,
          content: snippetContent,
          language: snippetLang,
          mime,
          tags,
          stage: 'spark',
          auto_tag: autoTag,
        })
        invalidateAll()
        pushToast({ tone: 'success', title: t('library.importedOne', { title: res.asset.title }) })
        resetAndClose()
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
        invalidateAll()
        pushToast({
          tone: 'success',
          title: t('library.importedOne', { title: res.asset.title }),
          description: res.fetch_note,
        })
        resetAndClose()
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
        invalidateAll()
        pushToast({ tone: 'success', title: t('library.importedOne', { title: res.asset.title }) })
        resetAndClose()
      }
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    } finally {
      setBusy(false)
    }
  }

  const activeTab = open ? tab : initialTab

  return (
    <Modal
      open={open}
      onClose={close}
      title={t('capture.title')}
      subtitle={t('capture.subtitle')}
      widthClass="max-w-xl"
    >
      {/* 3-Source Tabs */}
      <div className="mb-4 grid grid-cols-3 gap-1 rounded-[6px] border border-[var(--line)] bg-[var(--bg-rail)] p-1 text-xs">
        {(
          [
            ['local', Code2, t('capture.tabLocal')],
            ['url', Globe, t('capture.tabUrl')],
            ['thought', Sparkles, t('capture.tabThought')],
          ] as const
        ).map(([id, Icon, label]) => (
          <button
            key={id}
            type="button"
            data-testid={`capture-tab-${id}`}
            onClick={() => setTab(id)}
            className={`inline-flex items-center justify-center gap-1.5 rounded-[5px] py-1.5 font-medium transition-colors cursor-pointer ${
              activeTab === id
                ? 'bg-[var(--bg-surface)] text-[var(--ink)] shadow-2xs'
                : 'text-[var(--ink-2)] hover:text-[var(--ink)]'
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3 text-xs">
        {activeTab === 'local' && (
          <>
            <div className="flex items-center justify-between gap-3 rounded-[6px] border border-dashed border-[var(--line-strong)] bg-[var(--bg-canvas)] px-3.5 py-3">
              <div className="flex items-center gap-2 text-[var(--ink-2)]">
                <Upload className="h-4 w-4 text-[var(--ink-3)]" />
                <span>{t('capture.dropFiles')}</span>
              </div>
              <input
                ref={fileRef}
                type="file"
                multiple
                className="hidden"
                onChange={(e) => void handleFilesSelected(e.target.files)}
              />
              <Button size="xs" variant="secondary" onClick={() => fileRef.current?.click()}>
                {t('capture.pickFiles')}
              </Button>
            </div>

            <div className="text-[11px] font-medium text-[var(--ink-3)]">{t('capture.orSnippet')}</div>

            <div className="grid grid-cols-[1fr_132px] gap-2">
              <input
                value={snippetTitle}
                onChange={(e) => setSnippetTitle(e.target.value)}
                placeholder={t('capture.snippetTitle')}
                className="h-8 rounded-[6px] border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:border-[var(--line-strong)] focus:outline-none"
              />
              <CustomSelect
                value={snippetLang}
                onChange={setSnippetLang}
                ariaLabel={t('capture.language')}
                options={[
                  { value: 'markdown', label: 'Markdown' },
                  { value: 'typescript', label: 'TypeScript' },
                  { value: 'go', label: 'Go' },
                  { value: 'python', label: 'Python' },
                  { value: 'json', label: 'JSON' },
                  { value: 'html', label: 'HTML' },
                  { value: 'css', label: 'CSS' },
                  { value: 'sql', label: 'SQL' },
                  { value: 'bash', label: 'Shell' },
                ]}
              />
            </div>

            <textarea
              rows={6}
              value={snippetContent}
              onChange={(e) => setSnippetContent(e.target.value)}
              placeholder={t('capture.snippetContent')}
              className="w-full rounded-[6px] border border-[var(--line)] bg-[var(--bg-surface)] p-2.5 font-mono text-xs text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:border-[var(--line-strong)] focus:outline-none"
            />
          </>
        )}

        {activeTab === 'url' && (
          <>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[var(--ink-2)]">
                {t('capture.urlLabel')}
              </label>
              <input
                type="url"
                required
                value={urlValue}
                onChange={(e) => setUrlValue(e.target.value)}
                placeholder={t('capture.urlPlaceholder')}
                className="h-8 w-full rounded-[6px] border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 font-mono text-xs text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:border-[var(--line-strong)] focus:outline-none"
              />
            </div>
            <input
              value={urlTitle}
              onChange={(e) => setUrlTitle(e.target.value)}
              placeholder={t('capture.optionalTitle')}
              className="h-8 w-full rounded-[6px] border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:border-[var(--line-strong)] focus:outline-none"
            />
            <textarea
              rows={3}
              value={urlNote}
              onChange={(e) => setUrlNote(e.target.value)}
              placeholder={t('capture.optionalNote')}
              className="w-full rounded-[6px] border border-[var(--line)] bg-[var(--bg-surface)] p-2.5 text-xs text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:border-[var(--line-strong)] focus:outline-none"
            />
          </>
        )}

        {activeTab === 'thought' && (
          <>
            <div className="grid grid-cols-2 gap-2">
              <CustomSelect
                value={thoughtKind}
                onChange={(v) => setThoughtKind(v as ThoughtKind)}
                ariaLabel={t('capture.thoughtKind')}
                options={[
                  { value: 'prompt', label: t('capture.kindPrompt') },
                  { value: 'thought', label: t('capture.kindThought') },
                  { value: 'transcript', label: t('capture.kindTranscript') },
                  { value: 'skill_output', label: t('capture.kindSkillOutput') },
                ]}
              />
              <CustomSelect
                value={thoughtSource}
                onChange={(v) => setThoughtSource(v as ThoughtSourceType)}
                ariaLabel={t('capture.thoughtSource')}
                options={[
                  { value: 'ai_chat', label: t('source.ai_chat') },
                  { value: 'cli', label: t('source.cli') },
                  { value: 'mcp', label: t('source.mcp') },
                  { value: 'skill', label: t('source.skill') },
                ]}
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input
                value={thoughtTitle}
                onChange={(e) => setThoughtTitle(e.target.value)}
                placeholder={t('capture.thoughtTitle')}
                className="h-8 rounded-[6px] border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:border-[var(--line-strong)] focus:outline-none"
              />
              <input
                value={thoughtModel}
                onChange={(e) => setThoughtModel(e.target.value)}
                placeholder={t('capture.thoughtModel')}
                className="h-8 rounded-[6px] border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 font-mono text-xs text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:border-[var(--line-strong)] focus:outline-none"
              />
            </div>
            <textarea
              rows={6}
              required
              value={thoughtContent}
              onChange={(e) => setThoughtContent(e.target.value)}
              placeholder={t('capture.thoughtContent')}
              className="w-full rounded-[6px] border border-[var(--line)] bg-[var(--bg-surface)] p-2.5 text-xs leading-relaxed text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:border-[var(--line-strong)] focus:outline-none"
            />
          </>
        )}

        {/* Tags & Options */}
        <input
          value={tagsRaw}
          onChange={(e) => setTagsRaw(e.target.value)}
          placeholder={t('capture.tagsPlaceholder')}
          className="h-8 w-full rounded-[6px] border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:border-[var(--line-strong)] focus:outline-none"
        />

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex items-center gap-4 text-[11px] text-[var(--ink-2)]">
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={autoTag}
                onChange={(e) => setAutoTag(e.target.checked)}
                className="rounded border-[var(--line-strong)] accent-[var(--ink)]"
              />
              <span>{t('capture.autoTag')}</span>
            </label>
            {activeTab === 'thought' && (
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoSummarize}
                  onChange={(e) => setAutoSummarize(e.target.checked)}
                  className="rounded border-[var(--line-strong)] accent-[var(--ink)]"
                />
                <span>{t('capture.autoSummarize')}</span>
              </label>
            )}
          </div>

          <div className="flex items-center gap-2">
            <Button variant="ghost" onClick={close}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" variant="primary" disabled={busy}>
              {busy ? t('capture.capturing') : t('capture.submit')}
            </Button>
          </div>
        </div>
      </form>
    </Modal>
  )
}
