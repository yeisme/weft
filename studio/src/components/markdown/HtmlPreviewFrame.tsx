import { useEffect, useMemo, useState } from 'react'
import { useEmbedsT } from '../../i18n/m19EmbedsCopy'
import { useUIStore } from '../../state/ui'
import { buildHtmlPreviewDoc, readThemeTokens } from './htmlPreviewDoc'

/** `value` once it has stopped changing for `ms` (the first value is immediate). */
function useSettledValue<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    if (Object.is(value, settled)) return undefined
    const timer = setTimeout(() => setSettled(value), ms)
    return () => clearTimeout(timer)
  }, [value, settled, ms])
  return settled
}

/**
 * The sandboxed preview surface. `sandbox="allow-scripts"` is the whole permission set — notably NOT
 * `allow-same-origin`, so the document gets an opaque origin and cannot reach this app's DOM, storage
 * or API. Updates are settled for 350 ms so a fence that is still streaming in does not reload the
 * frame on every token.
 */
export function HtmlPreviewFrame({ html, expanded }: { html: string; expanded: boolean }) {
  const et = useEmbedsT()
  const theme = useUIStore((s) => s.theme)
  const settled = useSettledValue(html, 350)
  const srcDoc = useMemo(
    () => buildHtmlPreviewDoc(settled, readThemeTokens(), theme === 'dark' || theme === 'midnight'),
    [settled, theme],
  )
  return (
    <iframe
      data-testid="weft-html-preview-frame"
      title={et('html.frameTitle')}
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      srcDoc={srcDoc}
      className={`block w-full border-0 bg-[var(--bg-surface)] ${expanded ? 'h-[min(80vh,640px)]' : 'h-60'}`}
    />
  )
}
