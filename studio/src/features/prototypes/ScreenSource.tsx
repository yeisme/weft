import type { PrototypeScreenDTO } from '../../api/endpoints/prototypes'
import { Button } from '../../components/ui/Button'
import { useI18nStore } from '../../i18n'
import { useProtoPlaybookT } from '../../i18n/protoPlaybookCopy'

/** The file a screen is made of, with the whole width to read and to write it. Saving makes a new version. */
export function ScreenSource({ screen, draft, readOnly, saving, onDraft, onSave }: {
  screen: PrototypeScreenDTO
  /** What was written and not saved yet. */
  draft?: string
  readOnly: boolean
  saving: boolean
  onDraft: (html: string | undefined) => void
  onSave: (html: string) => void
}) {
  const t = useProtoPlaybookT()
  const zh = useI18nStore((s) => s.locale) === 'zh-CN'
  const saved = screen.html ?? ''
  const html = draft ?? saved
  const changed = html !== saved
  return (
    <div className="weft-bench-page" data-testid="proto-source">
      <div className="weft-bench-head">
        <p>{zh ? `第 ${screen.revision} 版 · ${html.length.toLocaleString()} 个字符` : `Version ${screen.revision} · ${html.length.toLocaleString()} characters`}</p>
        {changed && <Button variant="ghost" onClick={() => onDraft(undefined)}>{zh ? '撤掉改动' : 'Discard'}</Button>}
        {changed && <Button data-testid="proto-save-html-btn" loading={saving} onClick={() => onSave(html)}>{t('proto.saveHtml')}</Button>}
      </div>
      <textarea className="weft-filetext" data-testid="proto-html-editor" aria-label={t('proto.tabCode')} spellCheck={false} readOnly={readOnly} value={html}
        onChange={(e) => onDraft(e.target.value === saved ? undefined : e.target.value)}
        onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') { e.preventDefault(); if (changed && !saving) onSave(html) } }} />
    </div>
  )
}
