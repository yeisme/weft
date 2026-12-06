import { useEffect, useMemo, useState } from 'react'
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
import { CustomSelect, type CustomSelectOption } from '../../components/ui/CustomSelect'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { LINK_PURPOSES, getSlotLabel } from '../vault/vaultConstants'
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
  locale: templateLocale,
  currentTemplateDigest,
  readOnly = false,
  compact = false,
  hideWhenEmpty = false,
  pickerOpen: controlledPickerOpen,
  onPickerOpenChange,
  onCountChange,
}: LinkedAssetsStripProps) {
  const { locale, t } = useI18n()
  const isZh = locale === 'zh-CN'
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
    queryKey: queryKeys.vaultLinks({ solution_ref: solutionRef, role, locale: templateLocale }),
    queryFn: ({ signal }) =>
      listLinks({ solution_ref: solutionRef, role, locale: templateLocale }, signal),
    enabled: Boolean(solutionRef),
  })

  const assetsQuery = useQuery({
    queryKey: queryKeys.vaultAssets({}),
    queryFn: ({ signal }) => listAssets({}, signal),
    enabled: pickerOpen,
  })

  const links = linksQuery.data?.items ?? []
  const vaultAssets = useMemo(() => assetsQuery.data?.items ?? [], [assetsQuery.data?.items])
  const effectiveAssetId = selectedAssetId || vaultAssets[0]?.id || ''

  const assetOptions = useMemo<CustomSelectOption[]>(() => {
    if (vaultAssets.length === 0) {
      return [{ value: '', label: isZh ? '暗房暂无可选资产' : 'No Vault assets available', disabled: true }]
    }
    return vaultAssets.map((a) => ({
      value: a.id,
      label: a.title || a.id,
      badge: a.slot ? getSlotLabel(a.slot, locale) : undefined,
    }))
  }, [isZh, locale, vaultAssets])

  const purposeOptions = useMemo<CustomSelectOption[]>(
    () =>
      LINK_PURPOSES.map((p) => ({
        value: p,
        label:
          isZh
            ? p === 'cover'
              ? '封面图'
              : p === 'example'
                ? '示例图'
                : p === 'reference_binding'
                  ? '主体绑定'
                  : '用例配图'
            : p,
      })),
    [isZh],
  )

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
        locale: templateLocale,
        purpose,
        pinned_template_digest: currentTemplateDigest,
      })
      void qc.invalidateQueries({ queryKey: queryKeys.vaultLinksAll })
      setPickerOpen(false)
      pushToast({
        tone: 'success',
        title: isZh ? '已关联暗房资产' : `Linked asset as ${purpose}`,
      })
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    } finally {
      setBusy(false)
    }
  }

  const handleUnlink = async (linkId: string) => {
    if (readOnly) return
    try {
      await deleteLink(linkId)
      void qc.invalidateQueries({ queryKey: queryKeys.vaultLinksAll })
      pushToast({ tone: 'info', title: isZh ? '已解除资产关联' : 'Unlinked asset' })
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    }
  }

  return (
    <div
      className={
        compact
          ? 'border-b border-[var(--border-hairline)] bg-[var(--bg-panel)] px-4 py-2.5 text-xs'
          : 'space-y-2.5'
      }
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-secondary)]">
          <Link2 className="h-3.5 w-3.5" />
          <span>{t('library.linkedAssets', { count: links.length })}</span>
          <span className="font-mono text-[10px] text-[var(--text-muted)]">
            {role} · {templateLocale}
          </span>
        </div>

        {!readOnly && (
          <Button size="xs" variant="secondary" onClick={() => setPickerOpen(!pickerOpen)}>
            <Plus className="h-3 w-3" />
            {pickerOpen ? t('library.cancel') : t('library.linkAsset')}
          </Button>
        )}
      </div>

      {pickerOpen && !readOnly && (
        <div className="mt-2 flex flex-wrap items-center gap-2 rounded-2xl bg-[var(--bg-well)] p-2.5">
          <CustomSelect
            variant="compact"
            value={effectiveAssetId}
            options={assetOptions}
            onChange={setSelectedAssetId}
            ariaLabel={isZh ? '选择暗房资产' : 'Vault asset to link'}
            className="min-w-[160px] flex-1"
          />
          <CustomSelect
            variant="compact"
            value={purpose}
            options={purposeOptions}
            onChange={(val) => setPurpose(val as LinkPurpose)}
            ariaLabel={isZh ? '关联用途' : 'Link purpose'}
            className="w-32"
          />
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
                className="flex items-center gap-2 rounded-2xl bg-[var(--bg-well)] p-1.5 pr-2.5"
              >
                <div className="h-9 w-9 shrink-0 overflow-hidden rounded-xl bg-[var(--bg-canvas)]">
                  <img
                    src={resolveAssetMediaUrl(link.asset_id, 'thumb256')}
                    alt={link.asset_id}
                    className="h-full w-full object-cover"
                  />
                </div>
                <div className="min-w-0">
                  <div className="truncate font-mono text-[10px] text-[var(--text-primary)]">
                    {link.asset_id}
                  </div>
                  <div className="mt-0.5 flex items-center gap-1">
                    <Badge tone="neutral">{link.purpose}</Badge>
                    {drifted && (
                      <Badge tone="amber">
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
                    className="rounded-full p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--danger)] cursor-pointer"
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
            {isZh
              ? '当前角色尚未关联暗房资产（关联记录存放在本地暗房数据库，不污染 Git）。'
              : 'No Vault assets linked yet. Links live in local Vault SQLite, never in Git.'}
          </p>
        )
      )}
    </div>
  )
}
