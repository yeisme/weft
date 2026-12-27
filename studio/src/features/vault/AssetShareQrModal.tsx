import { useEffect, useState } from 'react'
import { Copy, Download } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import QRCode from 'qrcode'
import { formatActionError } from '../../api/errorMessage'
import { Say } from '../../components/page/Part'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { useM20VaultT } from '../../i18n/m20VaultCopy'
import { useUIStore } from '../../state/ui'
import { settingsUrl } from '../settings/sections'
import { triggerBlobDownload } from './batchExportZip'

/** Whether this address means "this computer" wherever it is opened. */
export function onlyHere(origin: string): boolean {
  const name = /^https?:\/\/(\[[^\]]+\]|[^/:]+)/i.exec(origin)?.[1] ?? ''
  return /^(localhost|127(\.\d+){3}|0\.0\.0\.0|\[::1\])$/i.test(name)
}

/** The way to one thing on another device: a code to hold a phone at, and the same address to copy. */
export function AssetShareQrModal({ open, onClose, assetId, title, origin = window.location.origin }: { open: boolean; onClose: () => void; assetId: string; title: string; origin?: string }) {
  const v = useM20VaultT()
  const { t } = useI18n()
  const navigate = useNavigate()
  const pushToast = useUIStore((s) => s.pushToast)
  const [code, setCode] = useState('')
  const [failed, setFailed] = useState(false)
  const address = `${origin}/library?asset=${encodeURIComponent(assetId)}`
  const here = onlyHere(origin)

  useEffect(() => {
    if (!open || here) return
    let gone = false
    QRCode.toString(address, { type: 'svg', margin: 0, width: 216, color: { dark: '#18181b', light: '#ffffff' } })
      .then((svg) => { if (!gone) { setFailed(false); setCode(svg) } }, () => { if (!gone) setFailed(true) })
    return () => { gone = true }
  }, [address, here, open])

  const copy = () => void host.copyText(address).then(
    () => pushToast({ tone: 'success', title: v('qr.copiedLink') }),
    (err) => pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) }),
  )
  return (
    <Modal open={open} onClose={onClose} title={v('qr.title')} subtitle={here ? undefined : v('qr.subtitle')} widthClass="max-w-[340px]">
      <div data-testid="asset-share-qr-modal" className="grid gap-4">
        {here ? <Say testId="asset-share-qr-here">{v('qr.onlyHere')}</Say> : (
          // A code is read by its contrast, so it stays black on white in every theme.
          <div className="mx-auto grid h-[232px] w-[232px] place-items-center rounded-[var(--radius-plate)] bg-white p-4">
            {failed ? <p role="alert" className="text-center text-[13px] leading-5 text-[#8a2b1c]">{v('qr.error')}</p>
              : code && <div role="img" data-testid="asset-share-qr-svg" aria-label={v('qr.qrAlt', { title: title || assetId })} className="h-full w-full [&>svg]:h-full [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: code }} />}
          </div>
        )}
        <p className="text-[12px] leading-[18px] break-all text-[var(--ink-3)]">{address}</p>
        <div className="flex justify-end gap-2">
          {!here && <Button data-testid="qr-download-svg-btn" disabled={!code} onClick={() => triggerBlobDownload(new Blob([code], { type: 'image/svg+xml;charset=utf-8' }), `${(title || assetId).replace(/[\\/:*?"<>|\s]+/g, '-').slice(0, 60)}.svg`)}><Download className="h-3.5 w-3.5" />{v('qr.downloadSvg')}</Button>}
          {here && <Button data-testid="qr-devices-btn" onClick={() => { onClose(); navigate(settingsUrl('devices')) }}>{v('qr.devices')}</Button>}
          <Button variant="primary" data-testid="qr-copy-link-btn" onClick={copy}><Copy className="h-3.5 w-3.5" />{v('qr.copyLink')}</Button>
        </div>
      </div>
    </Modal>
  )
}
