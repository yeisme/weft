import type { ReactNode } from 'react'
import { Upload } from 'lucide-react'
import type { ThoughtKind, ThoughtSourceType } from '../../api/types.gen'
import { Button } from '../../components/ui/Button'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { useI18n } from '../../i18n'

const FIELD_CLASS =
  'h-8 rounded-[6px] border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:border-[var(--line-strong)] focus:outline-none'

function Field({ placeholder, value, onChange, mono = false, className = '' }: {
  placeholder: string
  value: string
  onChange: (value: string) => void
  mono?: boolean
  className?: string
}) {
  return (
    <input
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      className={`${FIELD_CLASS} ${mono ? 'font-mono' : ''} ${className}`}
    />
  )
}

function Labeled({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <label className="mb-1 block text-[11px] font-medium text-[var(--ink-2)]">{label}</label>
      {children}
    </div>
  )
}

/** Local tab: file picker plus a code/markdown snippet. */
export function CaptureLocalFields({
  title, onTitle, lang, onLang, content, onContent, onPickFiles,
}: {
  title: string
  onTitle: (v: string) => void
  lang: string
  onLang: (v: string) => void
  content: string
  onContent: (v: string) => void
  onPickFiles: () => void
}) {
  const { t } = useI18n()
  return (
    <>
      <div className="flex items-center justify-between gap-3 rounded-[6px] border border-dashed border-[var(--line-strong)] bg-[var(--bg-canvas)] px-3.5 py-3">
        <div className="flex items-center gap-2 text-[var(--ink-2)]">
          <Upload className="h-4 w-4 text-[var(--ink-3)]" />
          <span>{t('capture.dropFiles')}</span>
        </div>
        <Button size="xs" variant="secondary" onClick={onPickFiles}>
          {t('capture.pickFiles')}
        </Button>
      </div>

      <div className="text-[11px] font-medium text-[var(--ink-3)]">{t('capture.orSnippet')}</div>

      <div className="grid grid-cols-[1fr_132px] gap-2">
        <Field placeholder={t('capture.snippetTitle')} value={title} onChange={onTitle} />
        <CustomSelect
          value={lang}
          onChange={onLang}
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
        value={content}
        onChange={(e) => onContent(e.target.value)}
        placeholder={t('capture.snippetContent')}
        className="w-full rounded-[6px] border border-[var(--line)] bg-[var(--bg-surface)] p-2.5 font-mono text-xs text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:border-[var(--line-strong)] focus:outline-none"
      />
    </>
  )
}

/** URL tab: link, optional title and note. */
export function CaptureUrlFields({
  url, onUrl, title, onTitle, note, onNote,
}: {
  url: string
  onUrl: (v: string) => void
  title: string
  onTitle: (v: string) => void
  note: string
  onNote: (v: string) => void
}) {
  const { t } = useI18n()
  return (
    <>
      <Labeled label={t('capture.urlLabel')}>
        <input
          type="url"
          required
          value={url}
          onChange={(e) => onUrl(e.target.value)}
          placeholder={t('capture.urlPlaceholder')}
          className={`${FIELD_CLASS} w-full font-mono`}
        />
      </Labeled>
      <Field placeholder={t('capture.optionalTitle')} value={title} onChange={onTitle} className="w-full" />
      <textarea
        rows={3}
        value={note}
        onChange={(e) => onNote(e.target.value)}
        placeholder={t('capture.optionalNote')}
        className="w-full rounded-[6px] border border-[var(--line)] bg-[var(--bg-surface)] p-2.5 text-xs text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:border-[var(--line-strong)] focus:outline-none"
      />
    </>
  )
}

/** Thought tab: kind, source, title, model and the prompt or transcript body. */
export function CaptureThoughtFields({
  kind, onKind, source, onSource, title, onTitle, model, onModel, content, onContent,
}: {
  kind: ThoughtKind
  onKind: (v: ThoughtKind) => void
  source: ThoughtSourceType
  onSource: (v: ThoughtSourceType) => void
  title: string
  onTitle: (v: string) => void
  model: string
  onModel: (v: string) => void
  content: string
  onContent: (v: string) => void
}) {
  const { t } = useI18n()
  return (
    <>
      <div className="grid grid-cols-2 gap-2">
        <CustomSelect
          value={kind}
          onChange={(v) => onKind(v as ThoughtKind)}
          ariaLabel={t('capture.thoughtKind')}
          options={[
            { value: 'prompt', label: t('capture.kindPrompt') },
            { value: 'thought', label: t('capture.kindThought') },
            { value: 'transcript', label: t('capture.kindTranscript') },
            { value: 'skill_output', label: t('capture.kindSkillOutput') },
          ]}
        />
        <CustomSelect
          value={source}
          onChange={(v) => onSource(v as ThoughtSourceType)}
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
        <Field placeholder={t('capture.thoughtTitle')} value={title} onChange={onTitle} />
        <Field placeholder={t('capture.thoughtModel')} value={model} onChange={onModel} mono />
      </div>
      <textarea
        rows={6}
        required
        value={content}
        onChange={(e) => onContent(e.target.value)}
        placeholder={t('capture.thoughtContent')}
        className="w-full rounded-[6px] border border-[var(--line)] bg-[var(--bg-surface)] p-2.5 text-xs leading-relaxed text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:border-[var(--line-strong)] focus:outline-none"
      />
    </>
  )
}
