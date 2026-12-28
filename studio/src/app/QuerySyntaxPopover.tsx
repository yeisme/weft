import type { RefObject } from 'react'
import { stepThrough } from '../components/page/useArrowFocus'
import { Popover } from '../components/ui/Popover'
import { SYNTAX_EXAMPLES } from '../features/vault/querySyntax'
import { useI18n } from '../i18n'
import '../components/ui/picker.css'

/** What can be written into the search field besides words. A press writes it. */
export function QuerySyntaxPopover({ open, anchorRef, onClose, onInsert }: {
  open: boolean
  anchorRef: RefObject<HTMLElement | null>
  onClose: () => void
  onInsert: (expr: string) => void
}) {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  return (
    <Popover open={open} anchorRef={anchorRef} onClose={onClose} name="query-syntax" label={t('query.syntaxTitle')} align="end" width={360} testId="query-syntax-popover" className="weft-syntax">
      <p>{t('query.syntaxHint')}</p>
      <div className="weft-picker-free" onKeyDown={stepThrough}>
        {SYNTAX_EXAMPLES.map(({ expr, descZh, descEn }) => (
          <button key={expr} type="button" className="weft-picker-row" data-testid={`syntax-${expr}`} onClick={() => onInsert(expr)}>
            <span><b>{zh ? descZh : descEn}</b></span><code>{expr}</code>
          </button>
        ))}
      </div>
    </Popover>
  )
}
