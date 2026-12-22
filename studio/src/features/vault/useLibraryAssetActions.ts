import { useCallback } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { isWeftAPIError } from '../../api/client'
import { canvasQueryKeys, createCanvasNode, deleteCanvasNode } from '../../api/endpoints/canvas'
import {
  addCollectionItem,
  batchAssets,
  deleteAsset,
  getAsset,
  patchAsset,
  removeCollectionItem,
} from '../../api/endpoints/vault'
import { formatActionError } from '../../api/errorMessage'
import type { AssetDTO, AssetStage, QAStatus } from '../../api/types.gen'
import { useI18n } from '../../i18n'
import { useLibraryCraftT } from '../../i18n/libraryCraftCopy'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { emitWeftUndo } from './undoEvent'

async function patchAssetWithRetry(
  asset: AssetDTO,
  body: Parameters<typeof patchAsset>[1],
): Promise<AssetDTO> {
  try {
    return await patchAsset(asset.id, body, asset.etag)
  } catch (err) {
    if (isWeftAPIError(err) && (err.status === 409 || err.status === 412)) {
      const fresh = await getAsset(asset.id)
      return await patchAsset(asset.id, body, fresh.etag ?? err.currentETag)
    }
    throw err
  }
}

export function useLibraryAssetActions() {
  const { t } = useI18n()
  const { lct } = useLibraryCraftT()
  const { st } = useM13SpatialT()
  const qc = useQueryClient()

  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const selectedAssetId = useUIStore((s) => s.selectedAssetId)
  const selectedAssetIds = useUIStore((s) => s.selectedAssetIds)
  const setSelectedAssetId = useUIStore((s) => s.setSelectedAssetId)
  const clearSelection = useUIStore((s) => s.clearSelection)
  const setUndoBanner = useUIStore((s) => s.setUndoBanner)
  const pushToast = useUIStore((s) => s.pushToast)

  const reportError = useCallback(
    (err: unknown) => pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) }),
    [pushToast, t],
  )

  const invalidateVault = useCallback(() => {
    void qc.invalidateQueries({ queryKey: queryKeys.vaultAssetsAll })
    void qc.invalidateQueries({ queryKey: queryKeys.vaultFacets })
    void qc.invalidateQueries({ queryKey: queryKeys.vaultCollectionsAll })
    void qc.invalidateQueries({ queryKey: queryKeys.tags })
  }, [qc])

  const handleQuickQA = useCallback(
    async (asset: AssetDTO, qa: QAStatus) => {
      if (daemonReadonly) return
      try {
        const next = await patchAssetWithRetry(asset, { qa_status: qa })
        qc.setQueryData(queryKeys.vaultAsset(next.id), next)
        invalidateVault()
      } catch (err) {
        reportError(err)
      }
    },
    [daemonReadonly, invalidateVault, qc, reportError],
  )

  const handleQuickRate = useCallback(
    async (asset: AssetDTO, rating: number) => {
      if (daemonReadonly) return
      const prevRating = asset.rating
      try {
        const next = await patchAssetWithRetry(asset, { rating })
        qc.setQueryData(queryKeys.vaultAsset(next.id), next)
        invalidateVault()
        pushToast({
          tone: 'success',
          title:
            rating > 0
              ? t('library.ratedToast', { rating, title: asset.title || asset.id })
              : t('library.ratingClearedToast', { title: asset.title || asset.id }),
        })
        emitWeftUndo({
          label: st('ctx.undoRate', { title: asset.title || asset.id }),
          undo: async () => {
            await patchAsset(asset.id, { rating: prevRating })
            invalidateVault()
          },
          redo: async () => {
            await patchAsset(asset.id, { rating })
            invalidateVault()
          },
        })
      } catch (err) {
        reportError(err)
      }
    },
    [daemonReadonly, invalidateVault, pushToast, qc, reportError, st, t],
  )

  const handleAdvanceStage = useCallback(
    async (asset: AssetDTO, nextStage: AssetStage) => {
      if (daemonReadonly) return
      const prevStage = asset.stage
      try {
        const next = await patchAssetWithRetry(asset, { stage: nextStage })
        qc.setQueryData(queryKeys.vaultAsset(next.id), next)
        invalidateVault()
        const stageLabel = t(`stage.${nextStage}` as const)
        pushToast({
          tone: 'success',
          title: lct('hover.stageAdvancedToast', {
            stage: stageLabel,
            title: asset.title || asset.id,
          }),
        })
        emitWeftUndo({
          label: st('ctx.undoStage', { title: asset.title || asset.id, stage: stageLabel }),
          undo: async () => {
            await patchAsset(asset.id, { stage: prevStage })
            invalidateVault()
          },
          redo: async () => {
            await patchAsset(asset.id, { stage: nextStage })
            invalidateVault()
          },
        })
      } catch (err) {
        reportError(err)
      }
    },
    [daemonReadonly, invalidateVault, lct, pushToast, qc, reportError, st, t],
  )

  const handleAddAssetToCanvas = useCallback(
    async (asset: AssetDTO) => {
      if (daemonReadonly) return
      try {
        const created = await createCanvasNode({
          board_id: 'default',
          kind: 'asset',
          ref_id: asset.id,
          title: asset.title || asset.id,
          body_md: asset.summary || asset.excerpt || '',
          x: 120 + Math.round(Math.random() * 140),
          y: 120 + Math.round(Math.random() * 120),
          w: 256,
          h: 196,
        })
        void qc.invalidateQueries({ queryKey: canvasQueryKeys.board('default') })
        pushToast({
          tone: 'success',
          title: st('ctx.addedToCanvasToast', { title: asset.title || asset.id }),
        })
        let currentNodeId = created.id
        emitWeftUndo({
          label: st('ctx.undoCanvasAdd', { title: asset.title || asset.id }),
          undo: async () => {
            await deleteCanvasNode(currentNodeId)
            void qc.invalidateQueries({ queryKey: canvasQueryKeys.board('default') })
          },
          redo: async () => {
            const recreated = await createCanvasNode({
              board_id: 'default',
              kind: 'asset',
              ref_id: asset.id,
              title: asset.title || asset.id,
              body_md: asset.summary || asset.excerpt || '',
              x: created.x,
              y: created.y,
              w: created.w,
              h: created.h,
            })
            currentNodeId = recreated.id
            void qc.invalidateQueries({ queryKey: canvasQueryKeys.board('default') })
          },
        })
      } catch (err) {
        reportError(err)
      }
    },
    [daemonReadonly, pushToast, qc, reportError, st],
  )

  const handleRemoveFromFolder = useCallback(
    async (asset: AssetDTO, folderId: string, folderName: string) => {
      if (daemonReadonly || !folderId) return
      try {
        await removeCollectionItem(folderId, asset.id)
        invalidateVault()
        void qc.invalidateQueries({ queryKey: queryKeys.vaultAsset(asset.id) })
        pushToast({ tone: 'success', title: t('folder.removedAssetToast', { name: folderName }) })
        emitWeftUndo({
          label: `${t('folder.removeAsset')}: ${asset.title || asset.id}`,
          undo: async () => {
            await addCollectionItem(folderId, asset.id)
            invalidateVault()
            void qc.invalidateQueries({ queryKey: queryKeys.vaultAsset(asset.id) })
          },
          redo: async () => {
            await removeCollectionItem(folderId, asset.id)
            invalidateVault()
            void qc.invalidateQueries({ queryKey: queryKeys.vaultAsset(asset.id) })
          },
        })
      } catch (err) {
        reportError(err)
      }
    },
    [daemonReadonly, invalidateVault, pushToast, qc, reportError, t],
  )

  const handleDeleteAsset = useCallback(
    async (asset: AssetDTO) => {
      if (daemonReadonly) return
      try {
        try {
          await deleteAsset(asset.id, asset.etag)
        } catch (err) {
          if (isWeftAPIError(err) && (err.status === 409 || err.status === 412)) {
            const fresh = await getAsset(asset.id)
            await deleteAsset(asset.id, fresh.etag ?? err.currentETag)
          } else {
            throw err
          }
        }
        if (selectedAssetId === asset.id) setSelectedAssetId(null)
        invalidateVault()
        pushToast({
          tone: 'success',
          title: st('ctx.deletedAssetToast', { title: asset.title || asset.id }),
        })
      } catch (err) {
        reportError(err)
      }
    },
    [daemonReadonly, invalidateVault, pushToast, reportError, selectedAssetId, setSelectedAssetId, st],
  )

  const runBatch = useCallback(
    async (body: Omit<Parameters<typeof batchAssets>[0], 'asset_ids'>, label: string) => {
      if (daemonReadonly || selectedAssetIds.length === 0) return
      try {
        const res = await batchAssets({ asset_ids: selectedAssetIds, ...body })
        invalidateVault()
        clearSelection()
        const count = res.deleted > 0 ? res.deleted : res.updated
        pushToast({ tone: 'success', title: t('library.batchApplied', { count }) })
        if (res.change_id) {
          setUndoBanner({ changeId: res.change_id, summary: `${label} (${count})` })
        }
      } catch (err) {
        reportError(err)
      }
    },
    [clearSelection, daemonReadonly, invalidateVault, pushToast, reportError, selectedAssetIds, setUndoBanner, t],
  )

  return {
    invalidateVault,
    handleQuickQA,
    handleQuickRate,
    handleAdvanceStage,
    handleAddAssetToCanvas,
    handleRemoveFromFolder,
    handleDeleteAsset,
    runBatch,
  }
}
