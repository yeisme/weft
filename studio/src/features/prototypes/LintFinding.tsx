import { useState } from 'react'
import { Crosshair, Sparkles, Wrench } from 'lucide-react'
import { DiffRows } from '../../components/page/DiffRows'
import { Button } from '../../components/ui/Button'
import { useI18nStore } from '../../i18n'
import type { Finding } from './designLintModel'
import type { SourceFix } from './lintFixes'

export interface FindingActions {
  busy: boolean
  /** The change that would mend it, worked out beforehand. */
  fixOf?: (finding: Finding) => SourceFix | null
  onFix?: (finding: Finding, fix: SourceFix) => void
  onPoint?: (selector: string) => void
  onAskAgent?: (finding: Finding) => void
}

/** What is wrong, what would help, and what can be done: point at it, mend it after a look at the change, or ask the Agent. */
export function LintFinding({ finding, busy, fixOf, onFix, onPoint, onAskAgent }: { finding: Finding } & FindingActions) {
  const zh = useI18nStore((s) => s.locale) === 'zh-CN'
  const [open, setOpen] = useState(false)
  const fix = onFix ? fixOf?.(finding) ?? null : null
  const { id, selector, colors, rule } = finding
  return (
    <li className="weft-finding" data-testid={`lint-issue-${id}`} data-weight={finding.weight}>
      <b title={rule}>{finding.title}</b>
      {finding.help && <p>{finding.help}</p>}
      {colors.length > 0 && <ul className="weft-swatches">{colors.map((color) => <li key={color}><i style={{ background: color }} /><small>{color}</small></li>)}</ul>}
      <div className="weft-under">
        {selector && onPoint && <button type="button" className="weft-tool" data-testid={`lint-locate-${id}`} title={selector} onClick={() => onPoint(selector)}><Crosshair size={14} /><span>{zh ? '看在哪里' : 'Show where'}</span></button>}
        {fix && <button type="button" className="weft-tool" data-testid={`lint-autofix-toggle-${id}`} aria-expanded={open} onClick={() => setOpen(!open)}><Wrench size={14} /><span>{zh ? '改好它' : 'Mend it'}</span></button>}
        {onAskAgent && !open && <button type="button" className="weft-tool" data-testid={`lint-ask-agent-${id}`} onClick={() => onAskAgent(finding)}><Sparkles size={14} /><span>{zh ? '让 Agent 改' : 'Ask the Agent'}</span></button>}
      </div>
      {fix && open && (
        <div className="weft-finding-fix" data-testid={`lint-autofix-${id}`}>
          <DiffRows label={zh ? '会改的地方' : 'What would change'} rows={fix.changes.slice(0, 12).flatMap(({ from, to }) => [...(from ? [{ kind: 'del' as const, text: from }] : []), ...(to ? [{ kind: 'add' as const, text: to }] : [])])} />
          <p>{fix.changes.length > 12 && (zh ? `一共 ${fix.changes.length} 处。` : `${fix.changes.length} places in all. `)}{zh ? '会存成新的一版，随时能回到现在。' : 'It becomes a new version, and you can go back at any time.'}</p>
          <footer>
            <Button size="sm" loading={busy} data-testid={`lint-approve-${id}`} onClick={() => onFix?.(finding, fix)}>{zh ? '就这样改' : 'Change it'}</Button>
            <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>{zh ? '先不改' : 'Not now'}</Button>
          </footer>
        </div>
      )}
    </li>
  )
}
