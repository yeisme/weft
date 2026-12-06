import { useMemo, type RefObject } from 'react'
import { Copy } from 'lucide-react'
import type { LocaleMirrorDTO, SolutionKeyDTO } from '../../api/types.gen'
import { useI18n } from '../../i18n'
import { MirrorPanel } from './MirrorPanel'
import { PromptEditor, type PromptEditorHandle } from './PromptEditor/editor'

interface PromptEditorPaneProps {
  editorRef: RefObject<PromptEditorHandle | null>
  solutionKey: SolutionKeyDTO
  relPath: string
  fullEtag: string
  text: string
  declaredNames: string[]
  lockedSectionIds: string[]
  readOnly: boolean
  showMirror: boolean
  mirror: LocaleMirrorDTO
  onChange: (nextText: string) => void
  onTokenClick: (tokenName: string) => void
  onBlockedEdit: () => void
  onSaveShortcut: () => void
  onCopyDigest: () => void
}

function formatShortDigest(etag: string): string {
  const clean = etag.replace(/^W\//, '').replace(/^"|"$/g, '')
  if (!clean) return ''
  if (clean.length <= 16) return clean
  return `${clean.slice(0, 15)}…`
}

function estimatePromptStats(text: string): { lines: number; chars: number; tokens: number } {
  const chars = text.length
  const lines = chars === 0 ? 0 : text.split('\n').length
  let cjk = 0
  for (let i = 0; i < text.length; i += 1) {
    if (text.charCodeAt(i) > 0x2e80) cjk += 1
  }
  const tokens = Math.max(0, Math.ceil(cjk / 1.5 + (chars - cjk) / 4))
  return { lines, chars, tokens }
}

export function PromptEditorPane({
  editorRef,
  solutionKey,
  relPath,
  fullEtag,
  text,
  declaredNames,
  lockedSectionIds,
  readOnly,
  showMirror,
  mirror,
  onChange,
  onTokenClick,
  onBlockedEdit,
  onSaveShortcut,
  onCopyDigest,
}: PromptEditorPaneProps) {
  const { t } = useI18n()
  const stats = useMemo(() => estimatePromptStats(text), [text])
  const shortDigest = formatShortDigest(fullEtag)

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <div className="flex items-center justify-between gap-3 border-b border-[var(--border-hairline)] bg-[var(--bg-panel)] px-3.5 py-1.5 text-[11px] text-[var(--text-muted)]">
        <span
          className="min-w-0 truncate font-mono text-[var(--text-secondary)]"
          title={relPath}
        >
          {relPath}
        </span>
        <div className="flex shrink-0 items-center gap-2 font-mono text-[10px] tabular-nums">
          {shortDigest && (
            <button
              type="button"
              onClick={onCopyDigest}
              title={fullEtag}
              className="inline-flex items-center gap-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-1.5 py-0.5 text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <span>{shortDigest}</span>
              <Copy className="h-2.5 w-2.5 opacity-60" />
            </button>
          )}
          <span>{t('designer.statsLines', { lines: stats.lines })}</span>
          <span>·</span>
          <span>{t('designer.statsChars', { chars: stats.chars })}</span>
          <span>·</span>
          <span className="text-[var(--text-secondary)]">
            {t('designer.statsTokens', { tokens: stats.tokens })}
          </span>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-hidden">
        <PromptEditor
          ref={editorRef}
          value={text}
          declaredNames={declaredNames}
          lockedSectionIds={lockedSectionIds}
          readOnly={readOnly}
          onChange={onChange}
          onTokenClick={onTokenClick}
          onBlockedEdit={onBlockedEdit}
          onSaveShortcut={onSaveShortcut}
        />
      </div>

      {showMirror && (
        <div className="h-[42%] shrink-0 overflow-hidden">
          <MirrorPanel solutionKey={solutionKey} canonicalText={text} mirror={mirror} />
        </div>
      )}
    </div>
  )
}
