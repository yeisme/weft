import { useRef, type KeyboardEvent } from 'react'
import { Search, X } from 'lucide-react'
import { useI18n } from '../../i18n'

export interface PageSearch {
  value: string
  onChange: (value: string) => void
  /** What is searched, such as "Search tasks". */
  label: string
  testId?: string
  autoFocus?: boolean
  /** Hears of every key first. What it prevents is not done here. */
  onKeyDown?: (e: KeyboardEvent<HTMLInputElement>) => void
}

/** The field in the top bar, for as long as it searches the page below it and not the library. */
export function PageSearchField({ value, onChange, label, testId = 'page-search-input', autoFocus, onKeyDown }: PageSearch) {
  const { t } = useI18n()
  const input = useRef<HTMLInputElement>(null)
  return (
    <div className="weft-page-search">
      <div className="weft-search" onClick={() => input.current?.focus()}>
        <Search size={16} strokeWidth={1.9} aria-hidden="true" />
        <input ref={input} data-page-search="" data-testid={testId} aria-label={label} placeholder={label} value={value} autoFocus={autoFocus} className="weft-bare-input"
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            onKeyDown?.(e)
            if (e.defaultPrevented || e.key !== 'Escape' || e.nativeEvent.isComposing || e.keyCode === 229) return
            e.preventDefault()
            if (value) onChange('')
            else e.currentTarget.blur()
          }} />
        {value && <button type="button" className="weft-icon-btn -mr-2" data-size="sm" aria-label={t('query.clearAll')} onClick={() => onChange('')}><X size={14} /></button>}
      </div>
    </div>
  )
}
