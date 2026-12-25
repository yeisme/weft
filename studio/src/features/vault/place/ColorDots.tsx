import { useEffect, useState } from 'react'
import { formatActionError } from '../../../api/errorMessage'
import { host } from '../../../host'
import { useI18n } from '../../../i18n'
import { useUIStore } from '../../../state/ui'
import './place.css'

/** Colours as overlapping dots. The one under the pointer says its number. A click finds more of it, with ⌥ it is copied. */
export function ColorDots({ colors, shares, onFind }: { colors: readonly string[]; shares?: readonly number[] | null; onFind?: (hex: string) => void }) {
  const zh = useI18n().locale === 'zh-CN'
  const [at, setAt] = useState(0)
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 1200)
    return () => clearTimeout(timer)
  }, [copied])
  if (!colors.length) return null
  const now = colors[Math.min(at, colors.length - 1)].toUpperCase()
  const copy = (hex: string) => void host.copyText(hex.toUpperCase()).then(() => setCopied(true)).catch((err: unknown) =>
    useUIStore.getState().pushToast({ tone: 'error', ...formatActionError(err, zh ? '没能复制' : 'Could not copy') }))
  return (
    <div className="weft-dots" role="group" aria-label={zh ? '颜色' : 'Colours'} data-testid="color-dots">
      {colors.map((hex, i) => (
        <button key={hex} type="button" style={{ '--c': hex } as React.CSSProperties} data-on={i === at || undefined} aria-label={onFind ? (zh ? `找相近颜色 ${hex}` : `Find colours like ${hex}`) : zh ? `复制 ${hex}` : `Copy ${hex}`}
          title={onFind ? (zh ? '点一下找相近颜色，按住 ⌥ 点复制' : 'Click to find similar, ⌥-click to copy') : undefined}
          onPointerEnter={() => setAt(i)} onFocus={() => setAt(i)} onClick={(e) => { setAt(i); if (onFind && !e.altKey) onFind(hex); else copy(hex) }} />
      ))}
      <output><button type="button" onClick={() => copy(now)} title={zh ? '复制' : 'Copy'} style={{ all: 'unset', cursor: 'pointer' }}>{copied ? (zh ? '已复制' : 'Copied') : now}</button>{shares && <small>{shares[Math.min(at, shares.length - 1)]}%</small>}</output>
    </div>
  )
}
