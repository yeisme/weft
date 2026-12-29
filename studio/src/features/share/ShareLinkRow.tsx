import { useEffect, useRef, useState } from 'react'
import { Check, Copy, Ellipsis, QrCode } from 'lucide-react'
import QRCode from 'qrcode'
import type { ProjectShareDTO } from '../../api/endpoints/shares'
import { Skeleton } from '../../components/ui/Skeleton'
import { Tooltip } from '../../components/ui/Tooltip'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { nearby, onlyHere, shortDay } from './shareWords'

export const addressOf = (share: ProjectShareDTO) => (/^https?:\/\//i.test(share.share_url) ? share.share_url : `${window.location.origin}/s/${share.token}`)

export const expired = (share: ProjectShareDTO, now: number) => !!share.expires_at && !(Date.parse(share.expires_at) > now)

/** What there is to know about a link, the things that matter to whoever sent it. */
function factsOf(share: ProjectShareDTO, zh: boolean, ended: boolean): string[] {
  const until = shortDay(share.expires_at, zh)
  return [
    share.revoked_at ? (zh ? '停用了' : 'Switched off') : ended ? (zh ? '已经到期' : 'Has run out') : '',
    share.view_count > 0 ? (zh ? `看过 ${share.view_count} 次` : `Seen ${share.view_count === 1 ? 'once' : `${share.view_count} times`}`) : (zh ? '还没人看过' : 'Not seen yet'),
    share.has_passcode ? (zh ? '要口令' : 'Asks for a passcode') : '',
    until && !ended ? (zh ? `${until}到期` : `Until ${until}`) : '',
    zh ? `${shortDay(share.created_at, zh)}生成` : `Made ${shortDay(share.created_at, zh)}`,
  ].filter(Boolean)
}

/** One link: where it leads, what became of it, and copying it as the thing one comes for. */
export function ShareLinkRow({ share, fresh, now, onMenu }: {
  share: ProjectShareDTO
  /** Made a moment ago: its code stands open, and the keyboard is on copying it. */
  fresh: boolean
  now: number
  onMenu?: (box: DOMRect) => void
}) {
  const zh = useI18n().locale === 'zh-CN'
  const ended = expired(share, now)
  const gone = ended || Boolean(share.revoked_at)
  const url = addressOf(share)
  const here = onlyHere(url)
  const [showing, setShowing] = useState(fresh)
  const [qr, setQr] = useState<{ url: string; code: string | null }>()
  const code = qr?.url === url ? qr.code : undefined
  const [said, setSaid] = useState<'copied' | 'failed' | null>(null)
  const copyButton = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (fresh) copyButton.current?.focus()
  }, [fresh])
  useEffect(() => {
    if (!showing || here || gone) return
    let live = true
    QRCode.toDataURL(url, { width: 296, margin: 0 }).then((data) => { if (live) setQr({ url, code: data }) }, () => { if (live) setQr({ url, code: null }) })
    return () => { live = false }
  }, [here, gone, showing, url])
  useEffect(() => {
    if (!said) return
    const timer = setTimeout(() => setSaid(null), 1800)
    return () => clearTimeout(timer)
  }, [said])

  const copy = () => void host.copyText(url).then(() => setSaid('copied'), () => setSaid('failed'))

  return (
    <li>
      <div className="weft-line" data-tall="" data-testid={`share-row-${share.token}`} data-off={gone || undefined}>
        <div className="weft-line-words">
          <b title={url}>{url.replace(/^https?:\/\//, '')}</b>
          <small data-wrap="">{factsOf(share, zh, ended).join(' · ')}</small>
        </div>
        <div className="weft-line-acts" data-on="">
          {!gone && (
            <button ref={copyButton} type="button" className="weft-tool" data-testid={`share-copy-${share.token}`} onClick={copy}>
              {said === 'copied' ? <Check size={15} /> : <Copy size={15} />}
              <span role="status">{said === 'copied' ? (zh ? '复制好了' : 'Copied') : said === 'failed' ? (zh ? '没能复制' : 'Not copied') : (zh ? '复制' : 'Copy')}</span>
            </button>
          )}
          {!gone && !here && (
            <Tooltip label={zh ? '二维码' : 'QR code'}>
              <button type="button" className="weft-icon-btn" data-testid={`share-qr-${share.token}`} aria-pressed={showing} aria-label={zh ? '二维码' : 'QR code'} onClick={() => setShowing(!showing)}>
                <QrCode size={16} />
              </button>
            </Tooltip>
          )}
          {onMenu && (
            <Tooltip label={zh ? '更多' : 'More'}>
              <button type="button" className="weft-icon-btn" data-testid={`share-more-${share.token}`} aria-haspopup="menu" aria-label={zh ? '更多' : 'More'} onClick={(e) => onMenu(e.currentTarget.getBoundingClientRect())}>
                <Ellipsis size={16} />
              </button>
            </Tooltip>
          )}
        </div>
      </div>
      {showing && !gone && !here && code === undefined && <Skeleton shape="block" w={148} h={148} />}
      {showing && !gone && !here && code === null && (
        <p role="alert" className="weft-say" data-tone="bad">{zh ? '二维码没有生成，请复制链接。' : 'Could not make the QR code. Copy the link instead.'}</p>
      )}
      {showing && !gone && !here && code && (
        <div className="weft-link-code">
          <img src={code} alt={zh ? '这个链接的二维码' : 'The QR code of this link'} />
          <p>{nearby(url) ? (zh ? '手机连着同一个网络，扫一下就能看，不用登录。' : 'A phone on the same network can scan it and read, without signing in.') : (zh ? '用手机扫一下就能看，不用登录。' : 'Scan it with a phone and read, without signing in.')}</p>
        </div>
      )}
    </li>
  )
}
