import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ClipboardPaste, FilterX, Images, Loader2, Sparkles, Upload } from 'lucide-react'
import { seedVaultSamples } from '../../api/endpoints/vault'
import { Button } from '../../components/ui/Button'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'

interface VaultEmptyStateProps {
  hasActiveFilters: boolean
  readOnly?: boolean
  onClearFilters: () => void
  onImportClick?: () => void
  onPasteClick?: () => void
  onSeeded?: (firstAssetId?: string) => void
}

export function VaultEmptyState({
  hasActiveFilters,
  readOnly = false,
  onClearFilters,
  onImportClick,
  onPasteClick,
  onSeeded,
}: VaultEmptyStateProps) {
  const { t } = useI18n()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
  const [seeding, setSeeding] = useState(false)

  const handleSeed = async () => {
    if (readOnly || seeding) return
    setSeeding(true)
    try {
      const res = await seedVaultSamples()
      void qc.invalidateQueries({ queryKey: queryKeys.vaultAssetsAll })
      void qc.invalidateQueries({ queryKey: queryKeys.vaultCollectionsAll })
      void qc.invalidateQueries({ queryKey: queryKeys.vaultFacets })
      pushToast({
        tone: 'success',
        title: t('vault.seededToast'),
        description: t('vault.seededToastDesc', {
          created: res.created_assets.length,
          reused: res.reused_count,
        }),
      })
      onSeeded?.(res.created_assets[0]?.id)
    } catch (err) {
      pushToast({
        tone: 'error',
        title: err instanceof Error ? err.message : String(err),
      })
    } finally {
      setSeeding(false)
    }
  }

  if (hasActiveFilters) {
    return (
      <div className="flex h-full min-h-[60vh] flex-1 items-center justify-center p-8">
        <div className="weft-card flex max-w-md flex-col items-center gap-4 rounded-3xl p-8 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--bg-elevated)] text-[var(--text-muted)]">
            <FilterX className="h-5 w-5" />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-[15px] font-semibold tracking-tight text-[var(--text-primary)]">
              {t('vault.emptyFilteredTitle')}
            </h2>
            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
              {t('vault.emptyFilteredHint')}
            </p>
          </div>
          <Button variant="primary" size="md" onClick={onClearFilters}>
            <FilterX className="h-3.5 w-3.5" />
            {t('vault.clearFilters')}
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="flex h-full min-h-[70vh] flex-1 items-center justify-center p-8">
      <div
        data-testid="vault-empty-onboarding"
        className="weft-card flex max-w-lg flex-col items-center gap-5 rounded-3xl p-10 text-center"
      >
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--bg-elevated)] text-[var(--text-primary)]">
          <Images className="h-6 w-6" />
        </div>

        <div className="space-y-2">
          <h2 className="text-[20px] font-semibold tracking-tight text-[var(--text-primary)]">
            {t('vault.emptyTitle')}
          </h2>
          <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
            {t('vault.emptySubtitle')}
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
          <Button
            variant="primary"
            size="md"
            disabled={readOnly || seeding}
            data-testid="seed-sample-pack-btn"
            onClick={() => void handleSeed()}
          >
            {seeding ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Sparkles className="h-4 w-4" />
            )}
            {seeding ? t('vault.seedingPack') : t('vault.seedPack')}
          </Button>

          {onImportClick && (
            <Button
              variant="secondary"
              size="md"
              disabled={readOnly}
              onClick={onImportClick}
            >
              <Upload className="h-3.5 w-3.5" />
              {t('vault.importFiles')}
            </Button>
          )}

          {onPasteClick && (
            <Button
              variant="ghost"
              size="md"
              disabled={readOnly}
              onClick={onPasteClick}
            >
              <ClipboardPaste className="h-3.5 w-3.5" />
              {t('vault.pasteClipboard')}
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}
