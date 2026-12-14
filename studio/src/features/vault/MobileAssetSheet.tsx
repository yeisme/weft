import { useState } from 'react'
import { Maximize2, Pause, Play, Plus, Star } from 'lucide-react'
import { patchAsset, resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { AssetDTO, AssetStage } from '../../api/types.gen'
import { MobileBottomSheet } from '../../components/ui/MobileBottomSheet'
import { useI18n } from '../../i18n'
import { useGalleryT } from '../../i18n/m18GalleryCopy'
import { localizeMediaBadge, useLibraryCraftT } from '../../i18n/libraryCraftCopy'
import { useAudioPlayerStore } from '../../state/audioPlayerStore'
import { useUIStore } from '../../state/ui'
import { trackFromAsset } from '../music/audioPeaks'
import { clampAccent, tonalStyle } from '../music/musicTint'
import { AUDIO_TINT_BG } from './cardTokens'
import { ColorSwatchCopy } from './ColorSwatchCopy'
import { resolveAssetMediaKind } from './media/mediaKind'

const STAGES: readonly AssetStage[] = ['spark', 'curated', 'building', 'realized', 'monetized']

interface MobileAssetSheetProps {
  asset: AssetDTO | null
  readOnly: boolean
  onRate: (asset: AssetDTO, rating: number) => void
  onUpdated: (asset: AssetDTO) => void
  onOpenLightbox: (asset: AssetDTO) => void
  onClose: () => void
}

const CHIP = 'inline-flex min-h-11 items-center justify-center gap-1 rounded-full px-3.5 text-xs font-medium transition-colors'

/**
 * Phone asset details sheet (#45): hero preview, horizontal colour swatches, 44px tag chips,
 * rating, stage and play-to-mini-player. Mounted by LibraryPage below 768px only.
 */
export function MobileAssetSheet({
  asset,
  readOnly,
  onRate,
  onUpdated,
  onOpenLightbox,
  onClose,
}: MobileAssetSheetProps) {
  const { t } = useI18n()
  const g = useGalleryT()
  const { locale } = useLibraryCraftT()
  const pushToast = useUIStore((s) => s.pushToast)
  const [addingTag, setAddingTag] = useState(false)
  const [tagDraft, setTagDraft] = useState('')
  const [saving, setSaving] = useState(false)
  const isPlaying = useAudioPlayerStore((s) => Boolean(asset) && s.currentTrack()?.asset_id === asset?.id && s.playing)

  if (!asset) return null
  const kind = resolveAssetMediaKind(asset)
  const accent = clampAccent(asset.blob?.palette?.[0])
  const tagLabels = (asset.tags ?? []).map((tag) => (!tag.ns || tag.ns === 'tag' ? tag.value : `${tag.ns}:${tag.value}`))

  const save = async (patch: Parameters<typeof patchAsset>[1]) => {
    if (readOnly || saving) return false
    setSaving(true)
    try {
      onUpdated(await patchAsset(asset.id, patch, asset.etag))
      return true
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
      return false
    } finally {
      setSaving(false)
    }
  }

  const submitTag = async () => {
    const clean = tagDraft.trim().replace(/^#/, '')
    setTagDraft('')
    setAddingTag(false)
    if (!clean || tagLabels.includes(clean)) return
    await save({ tags: [...tagLabels, clean] })
  }

  const playInMiniPlayer = () => {
    const player = useAudioPlayerStore.getState()
    if (player.currentTrack()?.asset_id !== asset.id) player.playTrack(trackFromAsset(asset))
    else player.togglePlay()
  }

  return (
    <MobileBottomSheet
      open
      onClose={onClose}
      title={g('sheet.title')}
      closeLabel={g('sheet.close')}
      testId="mobile-asset-sheet"
    >
      <div className="space-y-4 pb-2">
        {/* Hero */}
        <div
          className="relative w-full overflow-hidden rounded-[16px] bg-[var(--bg-well)]"
          style={kind === 'audio' ? { backgroundColor: AUDIO_TINT_BG, ...tonalStyle(accent) } : undefined}
        >
          {kind === 'image' || kind === 'video' ? (
            <img
              src={asset.preview_url || resolveAssetMediaUrl(asset.id, 'preview1024')}
              alt={asset.title || asset.id}
              className="max-h-[50dvh] w-full object-cover"
            />
          ) : (
            <p className="line-clamp-6 p-4 text-[13px] leading-relaxed text-[var(--ink-2)]">
              {asset.summary || asset.excerpt || asset.note || asset.title}
            </p>
          )}
          <button
            type="button"
            aria-label={g('sheet.openQuickLook')}
            onClick={() => onOpenLightbox(asset)}
            className="absolute right-3 top-3 flex h-11 w-11 cursor-pointer items-center justify-center rounded-full bg-black/45 text-white"
          >
            <Maximize2 className="h-4 w-4" />
          </button>
        </div>

        <div className="min-w-0">
          <h3 className="truncate text-lg font-semibold leading-tight text-[var(--ink)]">{asset.title || asset.id}</h3>
          <div className="mt-1 flex items-center gap-1.5 text-[11px] text-[var(--ink-3)]">
            <span>{localizeMediaBadge(locale, kind)}</span>
            <span aria-hidden="true">·</span>
            <span className="truncate font-mono">{(asset.created_at ?? '').slice(0, 10)}</span>
          </div>
        </div>

        {(asset.blob?.palette ?? []).length > 0 && (
          <div className="-mx-4 overflow-x-auto px-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <ColorSwatchCopy palette={asset.blob?.palette ?? []} />
          </div>
        )}

        {/* Tags: every chip is at least 44px tall */}
        <div data-testid="mobile-asset-sheet-tags" className="flex flex-wrap items-center gap-2">
          {tagLabels.map((tag) => (
            <span key={tag} className={`${CHIP} bg-[var(--bg-well)] text-[var(--ink-2)]`}>
              #{tag}
            </span>
          ))}
          {!readOnly && !addingTag && (
            <button type="button" onClick={() => setAddingTag(true)} className={`${CHIP} bg-[var(--bg-well)] text-[var(--signal)]`}>
              <Plus className="h-3.5 w-3.5" />
              {g('sheet.addTag')}
            </button>
          )}
          {!readOnly && addingTag && (
            <form
              className="flex w-full items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                void submitTag()
              }}
            >
              <input
                autoFocus
                data-testid="mobile-asset-sheet-tag-input"
                value={tagDraft}
                onChange={(e) => setTagDraft(e.target.value)}
                placeholder={t('library.batchTagPlaceholder')}
                className="h-11 min-w-0 flex-1 rounded-[10px] bg-[var(--bg-well)] px-3 text-xs text-[var(--ink)] placeholder:text-[var(--ink-3)]"
              />
              <button type="submit" disabled={saving} className={`${CHIP} bg-[var(--accent)] text-[var(--accent-fg)] disabled:pointer-events-none disabled:opacity-50`}>
                {t('common.save')}
              </button>
            </form>
          )}
        </div>

        {/* Rating + stage */}
        <div className="flex items-center justify-between gap-3">
          <div role="group" aria-label={g('sheet.rating')} className="flex items-center">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                disabled={readOnly}
                aria-pressed={asset.rating >= n}
                aria-label={g('inspector.rate', { rating: n })}
                onClick={() => onRate(asset, asset.rating === n ? 0 : n)}
                className="flex h-11 w-11 cursor-pointer items-center justify-center disabled:opacity-40"
              >
                <Star className={`h-5 w-5 ${asset.rating >= n ? 'fill-[var(--star)] text-[var(--star)]' : 'text-[var(--line-strong)]'}`} />
              </button>
            ))}
          </div>
          <span className="text-[11px] text-[var(--ink-3)]">{g('sheet.stage')}</span>
        </div>
        <div role="group" aria-label={g('sheet.stage')} className="flex flex-wrap gap-2">
          {STAGES.map((stage) => (
            <button
              key={stage}
              type="button"
              disabled={readOnly || saving}
              aria-pressed={asset.stage === stage}
              onClick={() => void save({ stage })}
              className={`${CHIP} ${asset.stage === stage ? 'bg-[var(--ink)] text-[var(--accent-fg)]' : 'bg-[var(--bg-well)] text-[var(--ink-2)]'}`}
            >
              {t(`stage.${stage}` as const)}
            </button>
          ))}
        </div>

        {kind === 'audio' && (
          <button
            type="button"
            data-testid="mobile-asset-sheet-play"
            onClick={playInMiniPlayer}
            className="flex h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-[var(--ink)] text-sm font-medium text-[var(--accent-fg)] active:scale-[0.98]"
          >
            {isPlaying ? <Pause className="h-4 w-4 fill-current" /> : <Play className="h-4 w-4 translate-x-px fill-current" />}
            {g('sheet.playInMiniPlayer')}
          </button>
        )}
      </div>
    </MobileBottomSheet>
  )
}
