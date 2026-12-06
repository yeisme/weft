import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Link2, Plus, Unlink } from 'lucide-react'
import {
  createLink,
  deleteLink,
  listAssets,
  listLinks,
  resolveAssetMediaUrl,
} from '../../api/endpoints/vault'
import type { LinkPurpose } from '../../api/types.gen'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { LINK_PURPOSES } from '../vault/vaultConstants'
import { isLinkDrifted } from './GalleryGrid'

interface LinkedAssetsStripProps {
  repoId: string
  solutionRef: string
  role: string
  locale: string
  currentTemplateDigest?: string
  readOnly?: boolean
  compact?: boolean
  hideWhenEmpty?: boolean
  pickerOpen?: boolean
  onPickerOpenChange?: (open: boolean) => void
  onCountChange?: (count: number) => void
}

export function LinkedAssetsStrip({
  repoId,
  solutionRef,
  role,
  locale,
  currentTemplateDigest,
  readOnly = false,
  compact = false,
  hideWhenEmpty = false,
  pickerOpen: controlledPickerOpen,
  onPickerOpenChange,
  onCountChange,
}: LinkedAssetsStripProps) {
  const { t } = useI18n()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
  const [internalPickerOpen, setInternalPickerOpen] = useState(false)
  const [selectedAssetId, setSelectedAssetId] = useState('')
  const [purpose, setPurpose] = useState<LinkPurpose>('cover')
  const [busy, setBusy] = useState(false)

  const pickerOpen = controlledPickerOpen ?? internalPickerOpen
  const setPickerOpen = (next: boolean) => {
    setInternalPickerOpen(next)
    onPickerOpenChange?.(next)
  }

  const linksQuery = useQuery({
    queryKey: queryKeys.vaultLinks({ solution_ref: solutionRef, role, locale }),
    queryFn: ({ signal }) => listLinks({ solution_ref: solutionRef, role, locale }, signal),
    enabled: Boolean(solutionRef),
  })

  const assetsQuery = useQuery({
    queryKey: queryKeys.vaultAssets({}),
    queryFn: ({ signal }) => listAssets({}, signal),
    enabled: pickerOpen,
  })

  const links = linksQuery.data?.items ?? []
  const vaultAssets = assetsQuery.data?.items ?? []
  const effectiveAssetId = selectedAssetId || vaultAssets[0]?.id || ''

  useEffect(() => {
    onCountChange?.(links.length)
  }, [links.length, onCountChange])

  if (hideWhenEmpty && links.length === 0 && !pickerOpen) {
    return null
  }

  const handleLink = async () => {
    if (readOnly || !effectiveAssetId) return
    setBusy(true)
    try {
      await createLink({
        asset_id: effectiveAssetId,
        repo_id: repoId,
        solution_ref: solutionRef,
        role,
        locale,
        purpose,
        pinned_template_digest: currentTemplateDigest,
      })
      void qc.invalidateQueries({ queryKey: queryKeys.vaultLinksAll })
      setPickerOpen(false)
      pushToast({
        tone: 'success',
        title: `Linked asset as ${purpose}`,
        description: `${role} (${locale})`,
      })
    } catch (err) {
      pushToast({
        tone: 'error',
        title: 'Failed to link Vault asset',
        description: err instanceof Error ? err.message : String(err),
      })
    } finally {
      setBusy(false)
    }
  }

  const handleUnlink = async (linkId: string) => {
    if (readOnly) return
    try {
      await deleteLink(linkId)
      void qc.invalidateQueries({ queryKey: queryKeys.vaultLinksAll })
      pushToast({ tone: 'info', title: 'Unlinked asset from template' })
    } catch (err) {
      pushToast({
        tone: 'error',
        title: 'Failed to unlink asset',
        description: err instanceof Error ? err.message : String(err),
      })
    }
  }

  return (
    <div
      className={
        compact
          ? 'border-b border-[var(--border-hairline)] bg-[var(--bg-panel)] px-3.5 py-2 text-xs'
          : 'space-y-2'
      }
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
          <Link2 className="h-3.5 w-3.5" />
          <span>{t('library.linkedAssets', { count: links.length })}</span>
          <span className="font-mono text-[10px] font-normal normal-case">
            {role} · {locale}
          </span>
        </div>

        {!readOnly && (
          <Button
            size="xs"
            variant="secondary"
            onClick={() => setPickerOpen(!pickerOpen)}
          >
            <Plus className="h-3 w-3" />
            {pickerOpen ? t('library.cancel') : t('library.linkAsset')}
          </Button>
        )}
      </div>

      {pickerOpen && !readOnly && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] p-2">
          <select
            aria-label="Vault asset to link"
            value={effectiveAssetId}
            onChange={(e) => setSelectedAssetId(e.target.value)}
            className="h-7 min-w-[160px] flex-1 rounded border border-[var(--border-strong)] bg-[var(--bg-input)] px-2 text-xs text-[var(--text-primary)]"
          >
            {vaultAssets.length === 0 ? (
              <option value="">No Vault assets available</option>
            ) : (
              vaultAssets.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.title || a.id} {a.slot ? `(${a.slot})` : ''}
                </option>
              ))
            )}
          </select>

          <select
            aria-label="Link purpose"
            value={purpose}
            onChange={(e) => setPurpose(e.target.value as LinkPurpose)}
            className="h-7 rounded border border-[var(--border-strong)] bg-[var(--bg-input)] px-2 text-xs text-[var(--text-primary)]"
          >
            {LINK_PURPOSES.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>

          <Button
            size="xs"
            variant="primary"
            disabled={busy || !effectiveAssetId}
            onClick={() => void handleLink()}
          >
            {t('library.attach')}
          </Button>
        </div>
      )}

      {links.length > 0 ? (
        <div className="mt-2 flex flex-wrap gap-2">
          {links.map((link) => {
            const drifted = isLinkDrifted(link, currentTemplateDigest)
            return (
              <div
                key={link.id}
                className="flex items-center gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-1.5 pr-2"
              >
                <div className="h-9 w-9 shrink-0 overflow-hidden rounded border border-[var(--border-hairline)] weft-checkerboard">
                  <img
                    src={resolveAssetMediaUrl(link.asset_id, 'thumb256')}
                    alt={link.asset_id}
                    className="h-full w-full object-contain"
                  />
                </div>
                <div className="min-w-0">
                  <div className="truncate font-mono text-[10px] text-[var(--text-primary)]">
                    {link.asset_id}
                  </div>
                  <div className="mt-0.5 flex items-center gap-1">
                    <Badge tone="neutral">{link.purpose}</Badge>
                    {drifted && (
                      <Badge tone="amber" title="Pinned template digest drifted">
                        <AlertTriangle className="h-2.5 w-2.5" />
                        {t('library.drifted')}
                      </Badge>
                    )}
                  </div>
                </div>
                {!readOnly && (
                  <button
                    type="button"
                    aria-label={`Unlink ${link.asset_id}`}
                    onClick={() => void handleUnlink(link.id)}
                    className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--danger)] cursor-pointer"
                  >
                    <Unlink className="h-3 w-3" />
                  </button>
                )}
              </div>
            )
          })}
        </div>
      ) : (
        !compact && (
          <p className="text-[11px] text-[var(--text-muted)]">
            No Vault assets linked to this role/locale yet. Links live in Vault SQLite, never in Git.
          </p>
        )
      )}
    </div>
  )
}
