import { useEffect, useState } from 'react'
import { Check, Copy, Download } from 'lucide-react'
import QRCode from 'qrcode'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { host } from '../../host'
import { useM20VaultT } from '../../i18n/m20VaultCopy'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { triggerBlobDownload } from './batchExportZip'

interface AssetShareQrModalProps {
  open: boolean
  onClose: () => void
  assetId: string
  title: string
}

export function buildAssetShareUrl(assetId: string): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    return `${window.location.origin}/library?asset=${encodeURIComponent(assetId)}`
  }
  return `/library?asset=${encodeURIComponent(assetId)}`
}

export function AssetShareQrModal({ open, onClose, assetId, title }: AssetShareQrModalProps) {
  const v = useM20VaultT()
  const { t } = useI18n()
  const pushToast = useUIStore((s) => s.pushToast)
  const [svgMarkup, setSvgMarkup] = useState<string>('')
  const [error, setError] = useState(false)
  const [copied, setCopied] = useState(false)

  const shareUrl = buildAssetShareUrl(assetId)

  useEffect(() => {
    if (!open) return
    let cancelled = false
    QRCode.toString(shareUrl, {
      type: 'svg',
      margin: 2,
      width: 216,
      color: { dark: '#18181b', light: '#ffffff' },
    })
      .then((svg) => {
        if (!cancelled) {
          setError(false)
          setSvgMarkup(svg)
        }
      })
      .catch(() => {
        if (!cancelled) setError(true)
      })
    return () => {
      cancelled = true
    }
  }, [open, shareUrl])

  const handleCopy = async () => {
    try {
      await host.copyText(shareUrl)
      setCopied(true)
      pushToast({ tone: 'success', title: v('qr.copiedLink') })
      setTimeout(() => setCopied(false), 1800)
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    }
  }

  const handleDownloadSvg = () => {
    if (!svgMarkup) return
    const blob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' })
    const safeName = (title || assetId).replace(/[^a-zA-Z0-9_-]+/g, '-').slice(0, 40)
    triggerBlobDownload(blob, `${safeName}-qr.svg`)
    pushToast({ tone: 'success', title: v('qr.downloadedSvg') })
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={v('qr.title')}
      subtitle={v('qr.subtitle')}
      widthClass="max-w-sm"
    >
      <div data-testid="asset-share-qr-modal" className="flex flex-col items-center gap-3 text-xs">
        <div className="flex h-[232px] w-[232px] items-center justify-center rounded-[14px] border border-[var(--line)] bg-white p-2 shadow-2xs">
          {error ? (
            <span className="text-center text-[11px] text-[var(--danger)]">{v('qr.error')}</span>
          ) : svgMarkup ? (
            <div
              role="img"
              data-testid="asset-share-qr-svg"
              aria-label={v('qr.qrAlt', { title: title || assetId })}
              className="h-full w-full [&>svg]:h-full [&>svg]:w-full"
              dangerouslySetInnerHTML={{ __html: svgMarkup }}
            />
          ) : (
            <span className="text-[11px] text-[var(--ink-3)]">{v('qr.generating')}</span>
          )}
        </div>

        <div className="w-full truncate rounded-[8px] border border-[var(--line)] bg-[var(--bg-rail)] px-2.5 py-1.5 font-mono text-[10.5px] text-[var(--ink-2)]">
          {shareUrl}
        </div>

        <div className="flex w-full items-center justify-end gap-2">
          <Button
            variant="secondary"
            size="sm"
            data-testid="qr-copy-link-btn"
            onClick={() => void handleCopy()}
          >
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{v('qr.copyLink')}</span>
          </Button>
          <Button
            variant="primary"
            size="sm"
            data-testid="qr-download-svg-btn"
            disabled={!svgMarkup}
            onClick={handleDownloadSvg}
          >
            <Download className="h-3.5 w-3.5" />
            <span>{v('qr.downloadSvg')}</span>
          </Button>
        </div>
      </div>
    </Modal>
  )
}
