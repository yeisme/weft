import { useCallback, useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  createAssetRegion,
  deleteAssetRegion,
  listAssetRegions,
  regionQueryKeys,
  updateAssetRegion,
} from '../../../api/endpoints/regions'
import type {
  AssetRegionDTO,
  CreateAssetRegionRequest,
  UpdateAssetRegionRequest,
} from '../../../api/types.gen'
import { useRegionCompanionT } from '../../../i18n/regionCompanionCopy'
import { useUIStore } from '../../../state/ui'
import type { SampledColor } from './colorSpace'
import type { ImageStageToolMode } from './ImageStage'

function isEditableTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
  )
}

interface UseLightboxRegionsOptions {
  assetId: string
  isImageStage: boolean
  shortcutsEnabled: boolean
  /** Off where nothing is marked: in the trash the marks cannot be asked for either. */
  marks?: boolean
}

/** Coordinates image stage tool mode (`R` region pin, `I` pixel loupe), region CRUD, and focus state. */
export function useLightboxRegions({
  assetId,
  isImageStage,
  shortcutsEnabled,
  marks = true,
}: UseLightboxRegionsOptions) {
  const rc = useRegionCompanionT()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)

  const [toolState, setToolState] = useState<{ id: string; mode: ImageStageToolMode }>({ id: '', mode: 'view' })
  const [focusedRegionId, setFocusedRegionId] = useState<string | null>(null)
  const [focusRequest, setFocusRequest] = useState<{ region: AssetRegionDTO; nonce: number } | null>(null)

  const toolMode: ImageStageToolMode = isImageStage && toolState.id === assetId ? toolState.mode : 'view'
  const setToolMode = useCallback(
    (mode: ImageStageToolMode) => {
      if (assetId) setToolState({ id: assetId, mode })
    },
    [assetId],
  )

  const regionsQuery = useQuery({
    queryKey: regionQueryKeys.byAsset(assetId),
    queryFn: ({ signal }) => listAssetRegions(assetId, signal),
    enabled: Boolean(assetId) && isImageStage && marks,
    retry: false,
    staleTime: 15_000,
  })

  useEffect(() => {
    if (!assetId || !isImageStage || !shortcutsEnabled || !marks) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (isEditableTarget(e.target) || e.metaKey || e.ctrlKey || e.altKey) return
      if (e.key.toLowerCase() === 'r') {
        e.preventDefault()
        setToolState((prev) => ({
          id: assetId,
          mode: prev.id === assetId && prev.mode === 'region' ? 'view' : 'region',
        }))
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [assetId, isImageStage, marks, shortcutsEnabled])

  const createRegion = async (req: CreateAssetRegionRequest, opts?: { toastTitle?: string }) => {
    if (!assetId) return undefined
    try {
      const created = await createAssetRegion(assetId, req)
      qc.setQueryData<AssetRegionDTO[]>(regionQueryKeys.byAsset(assetId), (prev) => {
        const list = prev ?? []
        return list.some((r) => r.id === created.id) ? list : [...list, created]
      })
      void qc.invalidateQueries({ queryKey: regionQueryKeys.byAsset(assetId) })
      setFocusedRegionId(created.id)
      // A new mark is seen on the picture. Only one that is made elsewhere needs a word.
      if (opts?.toastTitle) pushToast({ tone: 'success', title: opts.toastTitle })
      return created
    } catch {
      pushToast({ tone: 'error', title: rc('region.saveFailed') })
      return undefined
    }
  }

  const updateRegion = async (regionId: string, req: UpdateAssetRegionRequest) => {
    if (!assetId) return undefined
    try {
      const updated = await updateAssetRegion(assetId, regionId, req)
      qc.setQueryData<AssetRegionDTO[]>(regionQueryKeys.byAsset(assetId), (prev) =>
        (prev ?? []).map((r) => (r.id === updated.id ? updated : r)),
      )
      void qc.invalidateQueries({ queryKey: regionQueryKeys.byAsset(assetId) })
      return updated
    } catch {
      pushToast({ tone: 'error', title: rc('region.saveFailed') })
      return undefined
    }
  }

  const deleteRegion = async (regionId: string) => {
    if (!assetId) return
    try {
      await deleteAssetRegion(assetId, regionId)
      qc.setQueryData<AssetRegionDTO[]>(regionQueryKeys.byAsset(assetId), (prev) =>
        (prev ?? []).filter((r) => r.id !== regionId),
      )
      void qc.invalidateQueries({ queryKey: regionQueryKeys.byAsset(assetId) })
      setFocusedRegionId((prev) => (prev === regionId ? null : prev))
      pushToast({ tone: 'info', title: rc('region.deleted') })
    } catch {
      pushToast({ tone: 'error', title: rc('region.deleteFailed') })
    }
  }

  const saveSwatch = async (color: SampledColor, pos: { x: number; y: number }) => {
    await createRegion(
      {
        kind: 'pin',
        x: pos.x,
        y: pos.y,
        w: 0,
        h: 0,
        label: color.hex,
        color_hex: color.hex,
        note: `${color.oklchCss} · ${color.rgbCss}`,
        tags: ['swatch'],
      },
      { toastTitle: rc('loupe.swatchSaved', { hex: color.hex }) },
    )
  }

  const focusRegion = (region: AssetRegionDTO) => {
    setFocusedRegionId(region.id)
    setFocusRequest((prev) => ({ region, nonce: (prev?.nonce ?? 0) + 1 }))
  }

  return {
    regions: regionsQuery.data ?? [],
    toolMode,
    setToolMode,
    focusedRegionId,
    setFocusedRegionId,
    focusRequest,
    focusRegion,
    createRegion,
    updateRegion,
    deleteRegion,
    saveSwatch,
  }
}
