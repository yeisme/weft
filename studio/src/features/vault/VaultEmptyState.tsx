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
  onSeeded?: (firstAssetId?: string) => void
}

export function VaultEmptyState({
  hasActiveFilters,
  readOnly = false,
  onClearFilters,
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
        title: 'Failed to load sample pack',
        description: err instanceof Error ? err.message : String(err),
      })
    } finally {
      setSeeding(false)
    }
  }

  if (hasActiveFilters) {
    return (
      <div className="flex flex-1 items-center justify-center p-8">
        <div className="weft-elevation flex max-w-md flex-col items-center gap-3 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-panel)] p-7 text-center text-xs">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--text-muted)]">
            <FilterX className="h-5 w-5" />
          </div>
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              {t('vault.emptyFilteredTitle')}
            </h2>
            <p className="text-[var(--text-secondary)]">{t('vault.emptyFilteredHint')}</p>
          </div>
          <Button variant="secondary" size="sm" onClick={onClearFilters}>
            <FilterX className="h-3.5 w-3.5" />
            {t('vault.clearFilters')}
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="flex flex-1 items-center justify-center p-8">
      <div
        data-testid="vault-empty-onboarding"
        className="weft-elevation flex max-w-lg flex-col items-center gap-4 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-panel)] p-8 text-center text-xs"
      >
        <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--info)]">
          <Images className="h-6 w-6" />
        </div>

        <div className="space-y-1.5">
          <h2 className="text-sm font-semibold tracking-tight text-[var(--text-primary)]">
            {t('vault.emptyTitle')}
          </h2>
          <p className="leading-relaxed text-[var(--text-secondary)]">{t('vault.emptySubtitle')}</p>
        </div>

        <div className="grid w-full grid-cols-3 gap-2 pt-1 text-[11px] text-[var(--text-muted)]">
          <div className="flex flex-col items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-2.5">
            <Upload className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
            <span>Drag &amp; Drop</span>
          </div>
          <div className="flex flex-col items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-2.5">
            <ClipboardPaste className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
            <span>⌘V Paste</span>
          </div>
          <div className="flex flex-col items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-2.5">
            <Sparkles className="h-3.5 w-3.5 text-[var(--amber)]" />
            <span>9-Slot Ready</span>
          </div>
        </div>

        <Button
          variant="primary"
          size="md"
          disabled={readOnly || seeding}
          data-testid="seed-sample-pack-btn"
          onClick={() => void handleSeed()}
          className="mt-1"
        >
          {seeding ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Sparkles className="h-3.5 w-3.5" />
          )}
          {seeding ? t('vault.seedingPack') : t('vault.seedPack')}
        </Button>
      </div>
    </div>
  )
}
