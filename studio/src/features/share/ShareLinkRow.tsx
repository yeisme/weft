import { Check, Copy, Download, ExternalLink, Eye, Link2, Lock, QrCode, RotateCcw, Trash2 } from 'lucide-react'
import type { ProjectShareDTO } from '../../api/endpoints/shares'

export function resolveShareUrl(share: ProjectShareDTO): string {
  if (share.share_url?.startsWith('http')) return share.share_url
  if (typeof window !== 'undefined' && window.location.origin) {
    return `${window.location.origin}/s/${share.token}`
  }
  return `/s/${share.token}`
}

interface ShareLinkRowProps {
  share: ProjectShareDTO
  isZh: boolean
  readOnly: boolean
  copied: boolean
  showingQr: boolean
  qrDataUrl: string
  onCopy: () => void
  onToggleQr: () => void
  onToggleRevoke: () => void
  onDelete: () => void
}

export function ShareLinkRow({
  share,
  isZh,
  readOnly,
  copied,
  showingQr,
  qrDataUrl,
  onCopy,
  onToggleQr,
  onToggleRevoke,
  onDelete,
}: ShareLinkRowProps) {
  const url = resolveShareUrl(share)
  const isRevoked = Boolean(share.revoked_at)

  return (
    <div
      data-testid={`share-row-${share.token}`}
      className={`rounded-[12px] border p-3 transition-colors ${
        isRevoked ? 'border-[var(--line)] bg-[var(--bg-well)] opacity-70' : 'border-[var(--line)] bg-[var(--bg-canvas)]'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <Link2 className="h-3.5 w-3.5 shrink-0 text-[var(--signal)]" />
          <span className="truncate font-mono text-[11px] text-[var(--ink)]">{url}</span>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            data-testid={`share-copy-${share.token}`}
            title={isZh ? '复制链接' : 'Copy link'}
            onClick={onCopy}
            className="inline-flex h-6 items-center gap-1 rounded-[6px] border border-[var(--line)] bg-[var(--bg-surface)] px-2 text-[10.5px] font-medium text-[var(--ink)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            {copied ? <Check className="h-3 w-3 text-[var(--ok)]" /> : <Copy className="h-3 w-3" />}
            <span>{copied ? (isZh ? '已复制' : 'Copied') : (isZh ? '复制' : 'Copy')}</span>
          </button>
          <button
            type="button"
            title={isZh ? '二维码' : 'QR Code'}
            onClick={onToggleQr}
            className={`flex h-6 w-6 items-center justify-center rounded-[6px] border cursor-pointer ${
              showingQr
                ? 'border-[var(--signal-border)] bg-[var(--signal-bg)] text-[var(--signal)]'
                : 'border-[var(--line)] bg-[var(--bg-surface)] text-[var(--ink-2)] hover:text-[var(--ink)]'
            }`}
          >
            <QrCode className="h-3.5 w-3.5" />
          </button>
          {!isRevoked && (
            <a
              href={`/s/${encodeURIComponent(share.token)}`}
              target="_blank"
              rel="noopener noreferrer"
              title={isZh ? '新标签页打开' : 'Open in new tab'}
              className="flex h-6 w-6 items-center justify-center rounded-[6px] border border-[var(--line)] bg-[var(--bg-surface)] text-[var(--ink-2)] hover:text-[var(--ink)]"
            >
              <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
      </div>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-[var(--ink-3)]">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-surface)] px-2 py-0.5 tabular-nums">
            <Eye className="h-3 w-3" />
            {share.view_count}
          </span>
          {share.has_passcode && (
            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--star-bg)] px-2 py-0.5 text-[var(--star)]">
              <Lock className="h-2.5 w-2.5" />
              {isZh ? '口令保护' : 'Passcode'}
            </span>
          )}
          {share.allow_download && (
            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-surface)] px-2 py-0.5">
              <Download className="h-2.5 w-2.5" />
              .md
            </span>
          )}
          {isRevoked && (
            <span className="rounded-full bg-[var(--danger-bg)] px-2 py-0.5 text-[var(--danger)]">
              {isZh ? '已撤销' : 'Revoked'}
            </span>
          )}
        </div>

        {!readOnly && (
          <div className="flex items-center gap-1">
            <button
              type="button"
              data-testid={`share-toggle-revoke-${share.token}`}
              onClick={onToggleRevoke}
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" />
              <span>{isRevoked ? (isZh ? '恢复' : 'Restore') : (isZh ? '撤销' : 'Revoke')}</span>
            </button>
            <button
              type="button"
              data-testid={`share-delete-${share.token}`}
              onClick={onDelete}
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] text-[var(--danger)] hover:bg-[var(--danger-bg)] cursor-pointer"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          </div>
        )}
      </div>

      {showingQr && qrDataUrl && !isRevoked && (
        <div className="mt-2.5 flex items-center gap-3 rounded-[10px] border border-[var(--line)] bg-[var(--bg-surface)] p-2.5">
          <img
            src={qrDataUrl}
            alt="Share QR Code"
            className="h-24 w-24 shrink-0 rounded-[6px] bg-white p-1"
          />
          <div className="min-w-0 text-[11px] text-[var(--ink-2)]">
            <div className="font-medium text-[var(--ink)]">
              {isZh ? '手机扫码阅读' : 'Scan with phone on LAN'}
            </div>
            <p className="mt-0.5 text-[10.5px] text-[var(--ink-3)]">
              {isZh
                ? '同一局域网 / Tailscale 设备可直接扫码免登录浏览本文档。'
                : 'Devices on the same LAN or Tailscale can scan to read without logging in.'}
            </p>
          </div>
        </div>
      )}
    </div>
  )
}
