import { factRows } from '../../i18n/formatCopy'
import { labelFor } from '../../formats/registry'
import { useState } from 'react'
import { Check, ChevronRight, Copy } from 'lucide-react'
import type { AssetDTO } from '../../api/types.gen'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { useM20VaultT } from '../../i18n/m20VaultCopy'
import { useUIStore } from '../../state/ui'
import { resolveAssetMediaKind } from './media/mediaKind'

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '—'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function formatDate(raw?: string): string {
  if (!raw) return '—'
  const d = new Date(raw)
  if (Number.isNaN(d.getTime())) return raw
  return d.toISOString().slice(0, 16).replace('T', ' ')
}

function truncateHash(hash?: string): string {
  if (!hash) return '—'
  if (hash.length <= 16) return hash
  return `${hash.slice(0, 8)}…${hash.slice(-6)}`
}

interface AssetInspectorSpecCardProps {
  asset: AssetDTO
}

export function AssetInspectorSpecCard({ asset }: AssetInspectorSpecCardProps) {
  const { t, locale } = useI18n()
  const v = useM20VaultT()
  const pushToast = useUIStore((s) => s.pushToast)
  const [copiedHash, setCopiedHash] = useState(false)

  const kind = resolveAssetMediaKind(asset)
  const sha = asset.blob?.sha256 || asset.blob_sha256 || ''
  const dims =
    asset.blob?.width && asset.blob?.height ? `${asset.blob.width} × ${asset.blob.height}` : '—'

  const copySha = async () => {
    if (!sha) return
    try {
      await host.copyText(sha)
      setCopiedHash(true)
      pushToast({ tone: 'success', title: v('spec.hashCopied') })
      setTimeout(() => setCopiedHash(false), 1600)
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    }
  }

  return (
    <details
      data-testid="asset-spec-card"
      className="group/spec border-y border-[var(--line)] text-[11px] open:pb-3"
    >
      <summary className="flex min-h-9 cursor-pointer list-none items-center gap-2 hover:text-[var(--signal)] [&::-webkit-details-marker]:hidden">
        <ChevronRight className="size-3.5 text-[var(--ink-3)] group-open/spec:rotate-90" />
        <span className="text-xs font-medium">
          {v('spec.title')}
        </span>
        <span
          data-testid="spec-kind-pill"
          className="ml-auto text-[11px] font-medium text-[var(--ink-2)]"
        >
          {asset.blob?.format ? labelFor(asset.blob.format) : t(`media.${kind}` as 'media.image')}
        </span>
      </summary>

      <dl className="grid grid-cols-2 gap-2 @min-[480px]:grid-cols-4">
        <div>
          <dt className="text-[11px] text-[var(--ink-3)]">{v('spec.dimensions')}</dt>
          <dd data-testid="spec-dimensions" className="font-mono text-[11px] tabular-nums text-[var(--ink)]">
            {dims}
          </dd>
        </div>
        <div>
          <dt className="text-[11px] text-[var(--ink-3)]">{v('spec.size')}</dt>
          <dd data-testid="spec-size" className="font-mono text-[11px] tabular-nums text-[var(--ink)]">
            {formatBytes(asset.blob?.size)}
          </dd>
        </div>
        <div>
          <dt className="text-[11px] text-[var(--ink-3)]">{v('spec.mime')}</dt>
          <dd title={asset.blob?.mime} className="truncate font-mono text-[11px] text-[var(--ink)]">
            {asset.blob?.mime || '—'}
          </dd>
        </div>
        <div>
          <dt className="text-[11px] text-[var(--ink-3)]">{v('spec.created')}</dt>
          <dd title={asset.blob?.mime} className="truncate font-mono text-[11px] tabular-nums text-[var(--ink)]">
            {formatDate(asset.created_at)}
          </dd>
        </div>
        {factRows(asset.blob?.facts, locale).map(({ label, text }) => (
          <div key={label} className="min-w-0">
            <dt className="text-[11px] text-[var(--ink-3)]">{label}</dt>
            <dd className="whitespace-pre-wrap break-words">{text}</dd>
          </div>
        ))}
      </dl>

      {sha && (
        <div className="mt-2 flex items-center justify-between gap-2 border-t border-[var(--line)] pt-1.5">
          <div className="min-w-0">
            <span className="mr-1.5 text-[11px] text-[var(--ink-3)]">{v('spec.sha256')}</span>
            <code data-testid="spec-sha256" className="font-mono text-[10px] text-[var(--ink-2)]">
              {truncateHash(sha)}
            </code>
          </div>
          <button
            type="button"
            data-testid="spec-copy-sha-btn"
            aria-label={v('spec.copyHash')}
            title={v('spec.copyHash')}
            onClick={() => void copySha()}
            className="inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-[5px] border border-[var(--line)] bg-[var(--bg-surface)] px-1.5 text-[10px] text-[var(--ink-2)] hover:border-[var(--line-strong)] hover:text-[var(--ink)]"
          >
            {copiedHash ? <Check className="h-3 w-3 text-[var(--ok)]" /> : <Copy className="h-3 w-3" />}
          </button>
        </div>
      )}
    </details>
  )
}
