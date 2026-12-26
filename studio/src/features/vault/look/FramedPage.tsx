import { useEffect, useState } from 'react'
import { ExternalLink, Monitor, Smartphone } from 'lucide-react'
import { useI18n } from '../../../i18n'
import './look.css'

const SLOW_MS = 6000
/** Chromium's own PDF viewer leaves a dark strip around the pages. The frame reaches out by as much. */
const [SIDE, TOP] = typeof navigator !== 'undefined' && 'userAgentData' in navigator ? [15, 6] : [0, 0]

/**
 * A web page or a PDF, drawn by the browser itself. A page can run its scripts but never reaches Weft: the frame has no origin
 * (`allow-scripts` without `allow-same-origin`).
 */
export function FramedPage({ src, title, pdf = false }: { src: string; title: string; pdf?: boolean }) {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const [phone, setPhone] = useState(false)
  const [loaded, setLoaded] = useState('')
  const [slow, setSlow] = useState('')
  const waiting = loaded !== src

  useEffect(() => {
    if (!waiting) return
    const timer = setTimeout(() => setSlow(src), SLOW_MS)
    return () => clearTimeout(timer)
  }, [src, waiting])

  // Only the pages: the browser's own bars would sit inside ours. What they offer is in the menu above.
  const address = pdf ? `${src}#toolbar=0&navpanes=0&view=FitH` : src
  const outside = <a className="weft-tool" href={src} target="_blank" rel="noopener noreferrer"><ExternalLink size={15} strokeWidth={1.8} /><span>{t('lightbox.openNewTab')}</span></a>
  return (
    <div data-testid={pdf ? 'media-stage-pdf' : 'media-stage-interactive'} className="weft-look-frame">
      {!pdf && (
        <div className="weft-look-frame-bar">
          <div className="weft-seg" role="group" aria-label={zh ? '画面宽度' : 'Width'}>
            <button type="button" data-testid="interactive-viewport-desktop" aria-pressed={!phone} onClick={() => setPhone(false)}><Monitor size={14} />{t('lightbox.viewportDesktop')}</button>
            <button type="button" data-testid="interactive-viewport-vertical" aria-pressed={phone} onClick={() => setPhone(true)}><Smartphone size={14} />{zh ? '手机' : 'Phone'}</button>
          </div>
          {outside}
        </div>
      )}
      <div className="weft-look-frame-body">
        {waiting && (
          <div className="weft-look-lost" role="status" data-testid="document-stage-iframe-loader">
            <p>{slow === src ? (zh ? '比平时慢，可以再等等，或在新标签页里打开。' : 'This takes longer than usual. Wait, or open it in a new tab.') : t('common.loading')}</p>
            {slow === src && <div data-testid="document-stage-stall-banner">{outside}</div>}
          </div>
        )}
        <iframe data-testid={pdf ? undefined : 'sandboxed-media-iframe'} title={title} src={address} sandbox={pdf ? undefined : 'allow-scripts'} onLoad={() => setLoaded(src)} style={pdf ? { width: `calc(100% + ${SIDE * 2}px)`, height: `calc(100% + ${TOP}px)`, margin: `${-TOP}px ${-SIDE}px 0` } : { width: phone ? '390px' : '100%' }} data-waiting={waiting || undefined} />
      </div>
    </div>
  )
}
