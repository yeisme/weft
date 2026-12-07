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
} from '../../api/endpoints/vault'
import type { AssetDTO } from '../../api/types.gen'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { FloatingRightRail, type FloatingRailTab } from '../../components/ui/FloatingRightRail'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { AssetMetadataForm } from './AssetMetadataForm'
import { EvidenceTimeline } from './EvidenceTimeline'
import { formatDurationMs, resolveAssetMediaKind } from './media/mediaKind'
import { formatBytes } from './vaultConstants'

interface LightboxInspectorPaneProps {
  asset: AssetDTO
  readOnly: boolean
  onClose: () => void
  onUpdated: (asset: AssetDTO) => void
  onDeleted: (assetId: string) => void
  onFindSimilarColor: (hex: string) => void
}

type InspectorTab = 'overview' | 'metadata' | 'evidence'

export function LightboxInspectorPane({
  asset,
  readOnly,
  onClose,
  onUpdated,
  onDeleted,
  onFindSimilarColor,
}: LightboxInspectorPaneProps) {
  const { locale, t } = useI18n()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
  const [activeTab, setActiveTab] = useState<InspectorTab>('overview')
  const [confirmDelete, setConfirmDelete] = useState(false)

  const linksQuery = useQuery({
    queryKey: queryKeys.vaultLinks({ asset_id: asset.id }),
    queryFn: ({ signal }) => listLinks({ asset_id: asset.id }, signal),
  })

  const blob = asset.blob
  const mediaKind = resolveAssetMediaKind(asset)
  const ifMatch = asset.etag || `W/"${asset.revision}"`
  const alphaPct =
    blob?.alpha_coverage !== undefined ? `${Math.round(blob.alpha_coverage * 100)}%` : '—'
  const fringePct =
    blob?.edge_fringe_ratio !== undefined ? `${(blob.edge_fringe_ratio * 100).toFixed(1)}%` : '—'
  const links = linksQuery.data?.items ?? []

  const tabs: FloatingRailTab[] = [
    { id: 'overview', label: t('lightbox.tabOverview') },
    { id: 'metadata', label: t('lightbox.tabMetadata') },
    { id: 'evidence', label: t('lightbox.tabEvidence'), badge: links.length || undefined },
  ]

  const handleCopyHex = async (hex: string) => {
    await host.copyText(hex)
    pushToast({ tone: 'success', title: t('vault.copyHex', { hex }) })
  }

  const handleCopyImage = async () => {
    try {
      await host.copyAsset(asset.id)
      pushToast({
        tone: 'success',
        title: t('lightbox.copyImage'),
        description: asset.title || asset.id,
      })
    } catch (err) {
      pushToast({ tone: 'warning', title: err instanceof Error ? err.message : String(err) })
    }
  }

  const handleDelete = async () => {
    if (readOnly) return
    try {
      await deleteAsset(asset.id, ifMatch)
      onDeleted(asset.id)
      pushToast({
        tone: 'info',
        title: locale === 'zh-CN' ? '已移至暗房回收站' : 'Moved asset to trash',
        description: asset.title || asset.id,
      })
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    }
  }

  const handleUnlink = async (linkId: string) => {
    try {
      await deleteLink(linkId)
      void qc.invalidateQueries({ queryKey: queryKeys.vaultLinksAll })
      pushToast({ tone: 'info', title: locale === 'zh-CN' ? '已解除配方关联' : 'Unlinked recipe' })
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    }
  }

  return (
    <FloatingRightRail
      open
      embedded
      testId="lightbox-inspector-rail"
      initialWidth={400}
      minWidth={380}
      maxWidth={560}
      onClose={onClose}
      title={asset.title || asset.id}
      subtitle={<span className="font-mono">{asset.id}</span>}
      tabs={tabs}
      activeTab={activeTab}
      onSelectTab={(id) => setActiveTab(id as InspectorTab)}
    >
      <div className="space-y-4 text-xs">
        {activeTab === 'overview' && (
          <>
            {blob?.fake_alpha_suspect && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-2xl bg-[var(--danger-bg)] p-3.5 text-[11px] text-[var(--danger)]"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <div className="font-semibold">{t('lightbox.fakeAlphaTitle')}</div>
                  <p className="mt-0.5 leading-relaxed opacity-90">{t('lightbox.fakeAlphaDesc')}</p>
                </div>
              </div>
            )}

            <div className="flex flex-wrap gap-1.5">
              <Button
                size="xs"
                variant="secondary"
                onClick={() =>
                  void host.copyText(formatWeftAssetRef(asset.id)).then(() =>
                    pushToast({
                      tone: 'success',
                      title: t('lightbox.copyRef'),
                      description: formatWeftAssetRef(asset.id),
                    }),
                  )
                }
              >
                <Copy className="h-3 w-3" />
                {t('lightbox.copyRef')}
              </Button>
              {mediaKind === 'image' && (
                <Button
                  size="xs"
                  variant="secondary"
                  disabled={!host.caps.clipboardImage}
                  onClick={() => void handleCopyImage()}
                >
                  <ImageIcon className="h-3 w-3" />
                  {t('lightbox.copyImage')}
                </Button>
              )}
              {host.caps.reveal && host.reveal && (
                <Button
                  size="xs"
                  variant="secondary"
                  onClick={() => void host.reveal?.({ kind: 'asset', assetId: asset.id })}
                >
                  <FolderOpen className="h-3 w-3" />
                  {t('lightbox.reveal')}
                </Button>
              )}
            </div>

            <div className="space-y-2 rounded-2xl bg-[var(--bg-well)] p-3.5 text-[11px]">
              <div className="flex items-center justify-between">
                <span className="text-[var(--text-muted)]">{t('lightbox.mediaKind')}</span>
                <Badge tone="info" className="font-mono uppercase">
                  {mediaKind}
                </Badge>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[var(--text-muted)]">{t('lightbox.dimensions')}</span>
                <span className="font-mono text-[var(--text-primary)]">
                  {blob?.width && blob?.height ? `${blob.width}×${blob.height}` : '—'} ·{' '}
                  {blob?.mime || '—'}
                </span>
              </div>
              {blob?.duration_ms !== undefined && blob.duration_ms > 0 && (
                <div className="flex items-center justify-between">
                  <span className="text-[var(--text-muted)]">{t('lightbox.duration')}</span>
                  <span className="font-mono text-[var(--text-primary)]">
                    {formatDurationMs(blob.duration_ms)}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between">
                <span className="text-[var(--text-muted)]">{t('lightbox.sizeSource')}</span>
                <span className="font-mono text-[var(--text-secondary)]">
                  {formatBytes(blob?.size)} · {asset.source_label || 'vault'}
                </span>
              </div>
              {mediaKind === 'image' && (
                <>
                  <div className="flex items-center justify-between">
                    <span className="text-[var(--text-muted)]">{t('lightbox.alphaCoverage')}</span>
                    <span className="font-mono text-[var(--text-primary)]">
                      {blob?.has_alpha === true
                        ? t('lightbox.rgbaValue', { pct: alphaPct })
                        : blob?.has_alpha === false
                          ? t('lightbox.opaqueValue')
                          : t('lightbox.pendingAnalysis')}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[var(--text-muted)]">{t('lightbox.edgeFringe')}</span>
                    <span className="font-mono text-[var(--text-secondary)]">{fringePct}</span>
                  </div>
                </>
              )}
            </div>

            {blob?.palette && blob.palette.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-medium text-[var(--text-secondary)]">
                    {t('lightbox.palette')}
                  </span>
                  <span className="text-[var(--text-muted)]">{t('vault.findSimilarColor')}</span>
                </div>
                <div className="grid grid-cols-5 gap-1.5">
                  {blob.palette.slice(0, 5).map((hex, idx) => (
                    <div
                      key={`${hex}-${idx}`}
                      className="flex flex-col items-center gap-1 rounded-xl bg-[var(--bg-well)] p-1.5"
                    >
                      <button
                        type="button"
                        onClick={() => void handleCopyHex(hex.toUpperCase())}
                        title={t('vault.copyHex', { hex: hex.toUpperCase() })}
                        className="flex w-full flex-col items-center gap-1 cursor-pointer"
                      >
                        <span
                          className="h-5 w-full rounded-md ring-1 ring-white/10"
                          style={{ backgroundColor: hex }}
                        />
                        <span className="font-mono text-[9px] text-[var(--text-secondary)]">
                          {hex.toUpperCase()}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onFindSimilarColor(hex.toUpperCase())
                          onClose()
                        }}
                        aria-label={`${t('vault.findSimilarColor')} ${hex.toUpperCase()}`}
                        className="flex w-full items-center justify-center rounded-md bg-[var(--bg-elevated)] py-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                      >
                        <Search className="h-2.5 w-2.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}

        {activeTab === 'metadata' && (
          <>
            <AssetMetadataForm
              key={`${asset.id}:${asset.revision}`}
              asset={asset}
              readOnly={readOnly}
              onUpdated={onUpdated}
            />
            {!readOnly && (
              <div className="border-t border-[var(--border-hairline)] pt-4">
                {confirmDelete ? (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-[var(--danger)]">
                      {t('lightbox.confirmDelete')}
                    </span>
                    <div className="flex gap-1.5">
                      <Button size="xs" variant="ghost" onClick={() => setConfirmDelete(false)}>
                        {t('library.cancel')}
                      </Button>
                      <Button size="xs" variant="danger" onClick={() => void handleDelete()}>
                        {t('lightbox.confirm')}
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
                    <Trash2 className="h-3.5 w-3.5" />
                    {t('lightbox.deleteAsset')}
                  </Button>
                )}
              </div>
            )}
          </>
        )}

        {activeTab === 'evidence' && (
          <>
            <div className="space-y-2">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-secondary)]">
                <Link2 className="h-3.5 w-3.5" />
                <span>{t('lightbox.linkedTemplates', { count: links.length })}</span>
              </div>
              {links.length === 0 ? (
                <p className="text-[11px] text-[var(--text-muted)]">
                  {t('lightbox.noLinkedTemplates')}
                </p>
              ) : (
                <div className="space-y-1.5">
                  {links.map((link) => (
                    <div
                      key={link.id}
                      className="flex items-start justify-between gap-2 rounded-xl bg-[var(--bg-well)] p-2.5"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-mono text-[10px] text-[var(--text-primary)]">
                          {link.solution_ref}
                        </div>
                        <div className="mt-1 flex flex-wrap gap-1">
                          <Badge tone="neutral">{link.purpose}</Badge>
                          {link.role && <Badge tone="info">{link.role}</Badge>}
                          {link.template_drifted && (
                            <Badge tone="amber">{t('library.drifted')}</Badge>
                          )}
                        </div>
                      </div>
                      {!readOnly && (
                        <button
                          type="button"
                          onClick={() => void handleUnlink(link.id)}
                          aria-label="Unlink"
                          className="rounded-full p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--danger)] cursor-pointer"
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
          </>
        )}
      </div>
    </FloatingRightRail>
  )
}
