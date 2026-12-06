import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  Copy,
  FolderOpen,
  Image as ImageIcon,
  Link2,
  Search,
  Trash2,
  Unlink,
} from 'lucide-react'
import {
  deleteAsset,
  deleteLink,
  formatWeftAssetRef,
  listLinks,
  resolveAssetMediaUrl,
} from '../../api/endpoints/vault'
import type { AssetDTO } from '../../api/types.gen'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { AssetMetadataForm } from './AssetMetadataForm'
import { EvidenceTimeline } from './EvidenceTimeline'
import { formatBytes } from './vaultConstants'

interface AssetInspectorProps {
  asset: AssetDTO
  readOnly?: boolean
  onUpdated: (asset: AssetDTO) => void
  onDeleted: (assetId: string) => void
  onFindSimilarColor?: (hex: string) => void
}

export function AssetInspector({
  asset,
  readOnly = false,
  onUpdated,
  onDeleted,
  onFindSimilarColor,
}: AssetInspectorProps) {
  const { t } = useI18n()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const linksQuery = useQuery({
    queryKey: queryKeys.vaultLinks({ asset_id: asset.id }),
    queryFn: ({ signal }) => listLinks({ asset_id: asset.id }, signal),
  })

  const ifMatch = asset.etag || `W/"${asset.revision}"`
  const blob = asset.blob
  const hasAlpha = Boolean(blob?.has_alpha || blob?.mime === 'image/png')
  const alphaPct =
    blob?.alpha_coverage !== undefined ? `${Math.round(blob.alpha_coverage * 100)}%` : '—'
  const fringePct =
    blob?.edge_fringe_ratio !== undefined ? `${(blob.edge_fringe_ratio * 100).toFixed(1)}%` : '—'

  const handleCopyHex = async (hex: string) => {
    await host.copyText(hex)
    pushToast({ tone: 'success', title: `Copied ${hex}` })
  }

  const handleCopyImage = async () => {
    try {
      await host.copyAsset(asset.id)
      pushToast({ tone: 'success', title: 'Copied image to clipboard', description: asset.id })
    } catch (err) {
      pushToast({
        tone: 'warning',
        title: 'Image clipboard copy unavailable',
        description: err instanceof Error ? err.message : String(err),
      })
    }
  }

  const handleReveal = async () => {
    if (!host.reveal) return
    try {
      await host.reveal({ kind: 'asset', assetId: asset.id })
    } catch (err) {
      pushToast({
        tone: 'error',
        title: 'Unable to reveal asset',
        description: err instanceof Error ? err.message : String(err),
      })
    }
  }

  const handleDelete = async () => {
    if (readOnly) return
    try {
      await deleteAsset(asset.id, ifMatch)
      onDeleted(asset.id)
      pushToast({ tone: 'info', title: 'Moved asset to soft-delete trash', description: asset.id })
    } catch (err) {
      pushToast({
        tone: 'error',
        title: 'Delete failed',
        description: err instanceof Error ? err.message : String(err),
      })
    }
  }

  const handleUnlink = async (linkId: string) => {
    try {
      await deleteLink(linkId)
      void qc.invalidateQueries({ queryKey: queryKeys.vaultLinksAll })
      pushToast({ tone: 'info', title: 'Removed template asset link' })
    } catch (err) {
      pushToast({
        tone: 'error',
        title: 'Unable to unlink template',
        description: err instanceof Error ? err.message : String(err),
      })
    }
  }

  const links = linksQuery.data?.items ?? []

  return (
    <aside className="flex w-80 shrink-0 flex-col overflow-y-auto border-l border-[var(--border-hairline)] bg-[var(--bg-panel)] p-4 text-xs">
      <div
        className={`relative mb-3 flex h-44 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[var(--border-hairline)] ${
          hasAlpha ? 'weft-checkerboard' : 'bg-[var(--bg-canvas)]'
        }`}
      >
        <img
          src={resolveAssetMediaUrl(asset.id, 'preview1024')}
          alt={asset.title || asset.id}
          className="max-h-full max-w-full object-contain p-2"
        />
      </div>

      {blob?.fake_alpha_suspect && (
        <div
          role="alert"
          className="mb-3 flex items-start gap-2 rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] p-2.5 text-[11px] text-[var(--danger)]"
        >
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <div>
            <div className="font-semibold">Fake Alpha Checkerboard Detected</div>
            <p className="mt-0.5 opacity-90">
              Opaque pixels resemble an 8–32px checkerboard. Re-cut with true RGBA transparency
              before character slot binding.
            </p>
          </div>
        </div>
      )}

      <div className="mb-3 flex flex-wrap gap-1.5">
        <Button
          size="xs"
          variant="secondary"
          onClick={() =>
            void host.copyText(formatWeftAssetRef(asset.id)).then(() =>
              pushToast({
                tone: 'success',
                title: 'Copied asset ref',
                description: formatWeftAssetRef(asset.id),
              }),
            )
          }
        >
          <Copy className="h-3 w-3" />
          Copy Ref
        </Button>
        <Button
          size="xs"
          variant="secondary"
          disabled={!host.caps.clipboardImage}
          title={
            host.caps.clipboardImage
              ? 'Copy image bytes to OS clipboard'
              : 'Copy Image requires MyGo desktop host'
          }
          onClick={() => void handleCopyImage()}
        >
          <ImageIcon className="h-3 w-3" />
          Copy Image
        </Button>
        {host.caps.reveal && host.reveal && (
          <Button size="xs" variant="secondary" onClick={() => void handleReveal()}>
            <FolderOpen className="h-3 w-3" />
            Reveal
          </Button>
        )}
      </div>

      <div className="mb-3 space-y-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-2.5">
        <div className="flex items-center justify-between text-[11px]">
          <span className="text-[var(--text-muted)]">Dimensions &amp; MIME</span>
          <span className="font-mono text-[var(--text-primary)]">
            {blob?.width && blob?.height ? `${blob.width}×${blob.height}` : '—'} ·{' '}
            {blob?.mime || 'unknown'}
          </span>
        </div>
        <div className="flex items-center justify-between text-[11px]">
          <span className="text-[var(--text-muted)]">Size · Source</span>
          <span className="font-mono text-[var(--text-secondary)]">
            {formatBytes(blob?.size)} · {asset.source_label || 'vault'}
          </span>
        </div>
        <div className="flex items-center justify-between text-[11px]">
          <span className="text-[var(--text-muted)]">Alpha Coverage</span>
          <span className="font-mono text-[var(--text-primary)]">
            {blob?.has_alpha === true
              ? `RGBA · ${alphaPct}`
              : blob?.has_alpha === false
                ? 'Opaque'
                : 'Pending'}
          </span>
        </div>
        <div className="flex items-center justify-between text-[11px]">
          <span className="text-[var(--text-muted)]">Edge Fringe Ratio</span>
          <span className="font-mono text-[var(--text-secondary)]">{fringePct}</span>
        </div>
      </div>

      {blob?.palette && blob.palette.length > 0 && (
        <div className="mb-4">
          <div className="mb-1.5 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            <span>Palette</span>
            <span className="font-normal normal-case">{t('vault.findSimilarColor')}</span>
          </div>
          <div className="grid grid-cols-5 gap-1.5">
            {blob.palette.slice(0, 5).map((hex, idx) => (
              <div
                key={`${hex}-${idx}`}
                className="flex flex-col items-center gap-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-1"
              >
                <button
                  type="button"
                  onClick={() => void handleCopyHex(hex)}
                  title={t('vault.copyHex', { hex: hex.toUpperCase() })}
                  className="group flex w-full flex-col items-center gap-1 cursor-pointer"
                >
                  <span
                    className="h-5 w-full rounded-sm border border-black/20"
                    style={{ backgroundColor: hex }}
                  />
                  <span className="font-mono text-[9px] text-[var(--text-secondary)] group-hover:text-[var(--text-primary)]">
                    {hex.toUpperCase()}
                  </span>
                </button>
                {onFindSimilarColor && (
                  <button
                    type="button"
                    onClick={() => onFindSimilarColor(hex.toUpperCase())}
                    title={`${t('vault.findSimilarColor')} (${hex.toUpperCase()})`}
                    aria-label={`${t('vault.findSimilarColor')} ${hex.toUpperCase()}`}
                    className="inline-flex w-full items-center justify-center rounded bg-[var(--bg-elevated)] py-0.5 text-[9px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--info)] cursor-pointer"
                  >
                    <Search className="h-2.5 w-2.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <AssetMetadataForm asset={asset} readOnly={readOnly} onUpdated={onUpdated} />

      <div className="mt-4 space-y-2 border-t border-[var(--border-hairline)] pt-3">
        <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
          <Link2 className="h-3 w-3" />
          Linked Templates ({links.length})
        </div>
        {links.length === 0 ? (
          <p className="text-[11px] text-[var(--text-muted)]">
            Not linked to any prompt solution yet.
          </p>
        ) : (
          <div className="space-y-1.5">
            {links.map((link) => (
              <div
                key={link.id}
                className="flex items-start justify-between gap-2 rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-2"
              >
                <div className="min-w-0">
                  <div className="truncate font-mono text-[10px] text-[var(--text-primary)]">
                    {link.solution_ref}
                  </div>
                  <div className="mt-1 flex flex-wrap gap-1">
                    <Badge tone="neutral">{link.purpose}</Badge>
                    {link.role && <Badge tone="info">{link.role}</Badge>}
                    {link.template_drifted && <Badge tone="amber">Drifted</Badge>}
                  </div>
                </div>
                {!readOnly && (
                  <button
                    type="button"
                    aria-label="Unlink template"
                    onClick={() => void handleUnlink(link.id)}
                    className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--danger)] cursor-pointer"
                  >
                    <Unlink className="h-3 w-3" />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <EvidenceTimeline assetId={asset.id} compact />

      {!readOnly && (
        <div className="mt-4 border-t border-[var(--border-hairline)] pt-3">
          {confirmDelete ? (
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-[var(--danger)]">Soft-delete this asset?</span>
              <div className="flex gap-1">
                <Button size="xs" variant="ghost" onClick={() => setConfirmDelete(false)}>
                  Cancel
                </Button>
                <Button size="xs" variant="danger" onClick={() => void handleDelete()}>
                  Confirm
                </Button>
              </div>
            </div>
          ) : (
            <Button
              size="xs"
              variant="ghost"
              className="text-[var(--danger)]"
              onClick={() => setConfirmDelete(true)}
            >
              <Trash2 className="h-3 w-3" />
              Delete Asset
            </Button>
          )}
        </div>
      )}
    </aside>
  )
}
