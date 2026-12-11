import { useRef } from 'react'
import { Code2, Globe, Sparkles, X } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { useI18n } from '../../i18n'
import { useM20VaultT } from '../../i18n/m20VaultCopy'
import { useUIStore } from '../../state/ui'
import { CaptureLocalFields, CaptureThoughtFields, CaptureUrlFields } from './CaptureTabFields'
import { useQuickCapture } from './useQuickCapture'

const PRESET_TAGS = ['inspiration', 'reference', 'wip'] as const

export function QuickCaptureModal() {
  const { t } = useI18n()
  const v = useM20VaultT()
  const open = useUIStore((s) => s.captureModalOpen)
  const cap = useQuickCapture()
  const fileRef = useRef<HTMLInputElement>(null)
  const activeTab = open ? cap.tab : useUIStore.getState().captureModalTab

  return (
    <Modal
      open={open}
      onClose={cap.close}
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
            onClick={() => cap.setTab(id)}
            className={`inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-[5px] py-1.5 font-medium transition-colors ${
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

      {/* The hidden file input lives here so every tab can trigger it. */}
      <input
        ref={fileRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => void cap.handleFilesSelected(e.target.files)}
      />

      <form
        onSubmit={(e) => void cap.handleSubmit(e)}
        onPaste={cap.handlePaste}
        className="space-y-3 text-xs"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-[var(--ink-3)]">
          <span>{v('captureExt.pasteHint')}</span>
          {cap.queuedCount > 0 && (
            <span
              data-testid="capture-queued-badge"
              className="rounded-full bg-[var(--signal-bg)] px-2 py-0.5 font-mono text-[10px] font-medium text-[var(--signal)]"
            >
              {v('captureExt.queuedFiles', { count: cap.queuedCount })}
            </span>
          )}
        </div>

        {cap.pastedImage && (
          <div
            data-testid="capture-pasted-preview"
            className="flex items-center gap-2.5 rounded-[8px] border border-[var(--line)] bg-[var(--bg-rail)] p-2"
          >
            <img
              src={cap.pastedImage.previewUrl}
              alt={cap.pastedImage.file.name || 'pasted'}
              className="h-12 w-12 shrink-0 rounded-[6px] object-cover"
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
        {activeTab === 'local' && (
          <CaptureLocalFields
            title={cap.snippetTitle}
            onTitle={cap.setSnippetTitle}
            lang={cap.snippetLang}
            onLang={cap.setSnippetLang}
            content={cap.snippetContent}
            onContent={cap.setSnippetContent}
            onPickFiles={() => fileRef.current?.click()}
          />
        )}
        {activeTab === 'url' && (
          <CaptureUrlFields
            url={cap.urlValue}
            onUrl={cap.setUrlValue}
            title={cap.urlTitle}
            onTitle={cap.setUrlTitle}
            note={cap.urlNote}
            onNote={cap.setUrlNote}
          />
        )}
        {activeTab === 'thought' && (
          <CaptureThoughtFields
            kind={cap.thoughtKind}
            onKind={cap.setThoughtKind}
            source={cap.thoughtSource}
            onSource={cap.setThoughtSource}
            title={cap.thoughtTitle}
            onTitle={cap.setThoughtTitle}
            model={cap.thoughtModel}
            onModel={cap.setThoughtModel}
            content={cap.thoughtContent}
            onContent={cap.setThoughtContent}
          />
        )}

        {/* Tags & Options */}
        <div className="space-y-1.5">
          <input
            value={cap.tagsRaw}
            onChange={(e) => cap.setTagsRaw(e.target.value)}
            placeholder={t('capture.tagsPlaceholder')}
            className="h-8 w-full rounded-[6px] border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:border-[var(--line-strong)] focus:outline-none"
          />
          <div className="flex flex-wrap items-center gap-1">
            <span className="text-[10px] text-[var(--ink-3)]">{v('captureExt.presetTags')}:</span>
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
                  className={`cursor-pointer rounded-full border px-2 py-0.5 text-[10px] transition-colors ${
                    active
                      ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--accent-fg)]'
                      : 'border-[var(--line)] bg-[var(--bg-canvas)] text-[var(--ink-2)] hover:border-[var(--line-strong)] hover:text-[var(--ink)]'
                  }`}
                >
                  #{tag}
                </button>
              )
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex items-center gap-4 text-[11px] text-[var(--ink-2)]">
            <label className="inline-flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                checked={cap.autoTag}
                onChange={(e) => cap.setAutoTag(e.target.checked)}
                className="rounded border-[var(--line-strong)] accent-[var(--ink)]"
              />
              <span>{t('capture.autoTag')}</span>
            </label>
            {activeTab === 'thought' && (
              <label className="inline-flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={cap.autoSummarize}
                  onChange={(e) => cap.setAutoSummarize(e.target.checked)}
                  className="rounded border-[var(--line-strong)] accent-[var(--ink)]"
                />
                <span>{t('capture.autoSummarize')}</span>
              </label>
            )}
          </div>

          <div className="flex items-center gap-2">
            <Button variant="ghost" onClick={cap.close}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" variant="primary" disabled={cap.busy}>
              {cap.busy ? t('capture.capturing') : t('capture.submit')}
            </Button>
          </div>
        </div>
      </form>
    </Modal>
  )
}
