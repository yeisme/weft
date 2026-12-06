import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Grid2X2, LayoutGrid, Plus } from 'lucide-react'
import {
  createCollection,
  getCollection,
  listAssets,
  listCollections,
  patchAsset,
  upsertCollectionItem,
} from '../../api/endpoints/vault'
import type { AssetDTO, AssetSlot, CollectionDTO, QAStatus } from '../../api/types.gen'
import { Button } from '../../components/ui/Button'
import { CustomSelect, type CustomSelectOption } from '../../components/ui/CustomSelect'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { ContactSheet } from '../vault/ContactSheet'
import { KitBentoBoard } from '../vault/KitBentoBoard'
import {
  buildAutoSlotAssignments,
  collectionToSlotAssignments,
  createEmptySlotAssignments,
} from '../vault/kitHelpers'
import {
  DEFAULT_INHERIT_BY_ROLE,
  buildReferenceBindingsPayload,
  type BindingRole,
  type BindingTrait,
  type SlotAssignmentState,
} from '../vault/vaultConstants'

interface DramaCharacterVisualLockProps {
  characterTitle: string
  boundKitId?: string
  writeDisabled: boolean
  onSyncKitToItem: (payload: {
    kitCollectionId: string
    linkedAssetIds: string[]
    referenceBindingsJson: string
  }) => void | Promise<void>
}

export function DramaCharacterVisualLock({
  characterTitle,
  boundKitId,
  writeDisabled,
  onSyncKitToItem,
}: DramaCharacterVisualLockProps) {
  const { locale, t } = useI18n()
  const isZh = locale === 'zh-CN'
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)

  const [viewMode, setViewMode] = useState<'board' | 'contact'>('board')
  const [selectedKitIdOverride, setSelectedKitIdOverride] = useState<string | null>(null)
  const [draftNewMode, setDraftNewMode] = useState(false)
  const [saving, setSaving] = useState(false)
  const [assignmentsDraft, setAssignmentsDraft] = useState<{
    sourceKey: string
    slots: Record<AssetSlot, SlotAssignmentState>
  } | null>(null)

  const assetsQuery = useQuery({
    queryKey: queryKeys.vaultAssets({}),
    queryFn: ({ signal }) => listAssets({}, signal),
  })
  const kitsQuery = useQuery({
    queryKey: queryKeys.vaultCollections('subject_kit'),
    queryFn: ({ signal }) => listCollections({ kind: 'subject_kit' }, signal),
  })

  const assets = useMemo(() => assetsQuery.data?.items ?? [], [assetsQuery.data?.items])
  const kits = useMemo(() => kitsQuery.data?.items ?? [], [kitsQuery.data?.items])
  const assetsById = useMemo(() => new Map(assets.map((a) => [a.id, a])), [assets])

  const effectiveKitId = draftNewMode
    ? ''
    : (selectedKitIdOverride ?? boundKitId ?? kits[0]?.id ?? '')

  const activeKitQuery = useQuery({
    queryKey: queryKeys.vaultCollection(effectiveKitId),
    queryFn: ({ signal }) => getCollection(effectiveKitId, signal),
    enabled: Boolean(effectiveKitId),
  })
  const activeKit: CollectionDTO | null = draftNewMode ? null : (activeKitQuery.data ?? null)
  const sourceKey = draftNewMode
    ? '__new__'
    : activeKit
      ? `${activeKit.id}:${activeKit.revision}`
      : '__auto__'

  const baseAssignments = useMemo(() => {
    if (draftNewMode) return createEmptySlotAssignments()
    if (activeKit) return collectionToSlotAssignments(activeKit, assetsById)
    return buildAutoSlotAssignments(assets)
  }, [activeKit, assets, assetsById, draftNewMode])

  const assignments =
    assignmentsDraft && assignmentsDraft.sourceKey === sourceKey
      ? assignmentsDraft.slots
      : baseAssignments

  const kitOptions = useMemo<CustomSelectOption[]>(
    () =>
      kits.map((k) => ({
        value: k.id,
        label: k.name,
        badge: k.items ? String(k.items.length) : undefined,
      })),
    [kits],
  )

  const updateSlot = (slot: AssetSlot, patch: Partial<SlotAssignmentState>) => {
    setAssignmentsDraft({
      sourceKey,
      slots: { ...assignments, [slot]: { ...assignments[slot], ...patch } },
    })
  }

  const persistKitAndBind = async (targetName: string, forceNew: boolean) => {
    if (writeDisabled || !targetName.trim()) return
    const payload = buildReferenceBindingsPayload(assignments, assetsById)
    if (payload.bindings.length === 0) return
    setSaving(true)
    try {
      const kit: CollectionDTO =
        !forceNew && activeKit
          ? activeKit
          : await createCollection({
              kind: 'subject_kit',
              name: targetName.trim(),
              defaults_json: { undeclared_policy: 'forbid' },
            })

      let pos = 1
      const linkedAssetIds: string[] = []
      for (const entry of payload.bindings) {
        const assetId = entry.asset_ref.replace(/^weft:\/\/asset\//, '')
        linkedAssetIds.push(assetId)
        await upsertCollectionItem(
          kit.id,
          {
            asset_id: assetId,
            position: pos++,
            binding_role: entry.binding_role,
            inherit_json: entry.inherit,
            forbid_json: entry.forbid,
          },
          kit.etag,
        )
      }
      const refreshed = await getCollection(kit.id)
      setDraftNewMode(false)
      setSelectedKitIdOverride(refreshed.id)
      setAssignmentsDraft(null)
      qc.setQueryData(queryKeys.vaultCollection(refreshed.id), refreshed)
      void qc.invalidateQueries({ queryKey: queryKeys.vaultCollectionsAll })
      await onSyncKitToItem({
        kitCollectionId: refreshed.id,
        linkedAssetIds,
        referenceBindingsJson: JSON.stringify(payload, null, 2),
      })
      pushToast({ tone: 'success', title: t('kits.savedToast', { name: refreshed.name }) })
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    } finally {
      setSaving(false)
    }
  }

  const handleApplyToCharacterCard = async (jsonText: string) => {
    const payload = buildReferenceBindingsPayload(assignments, assetsById)
    const linkedAssetIds = payload.bindings.map((b) => b.asset_ref.replace(/^weft:\/\/asset\//, ''))
    await onSyncKitToItem({
      kitCollectionId: activeKit?.id ?? boundKitId ?? '',
      linkedAssetIds,
      referenceBindingsJson: jsonText,
    })
    pushToast({ tone: 'success', title: t('drama.visualLockSynced') })
  }

  const handleQuickQA = async (asset: AssetDTO, qa: QAStatus) => {
    if (writeDisabled) return
    try {
      await patchAsset(asset.id, { qa_status: qa }, asset.etag || `W/"${asset.revision}"`)
      void qc.invalidateQueries({ queryKey: queryKeys.vaultAssetsAll })
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    }
  }

  return (
    <div data-testid="drama-character-visual-lock" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl bg-[var(--bg-well)] px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <CustomSelect
            variant="compact"
            value={effectiveKitId}
            options={kitOptions}
            placeholder={t('kits.switchKit')}
            ariaLabel={t('kits.switchKit')}
            onChange={(id) => {
              setDraftNewMode(false)
              setSelectedKitIdOverride(id)
              setAssignmentsDraft(null)
            }}
            className="w-48"
          />
          <Button
            variant="ghost"
            size="xs"
            disabled={writeDisabled}
            onClick={() => {
              setDraftNewMode(true)
              setAssignmentsDraft(null)
            }}
          >
            <Plus className="h-3 w-3" />
            <span>{t('nav.newKit')}</span>
          </Button>
        </div>

        <div className="inline-flex rounded-full bg-[var(--bg-panel)] p-0.5 text-[11px]">
          <button
            type="button"
            onClick={() => setViewMode('board')}
            className={`inline-flex items-center gap-1 rounded-full px-3 py-1 font-medium transition-colors cursor-pointer ${
              viewMode === 'board'
                ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <LayoutGrid className="h-3 w-3" />
            <span>{t('kits.modeBoard')}</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('contact')}
            className={`inline-flex items-center gap-1 rounded-full px-3 py-1 font-medium transition-colors cursor-pointer ${
              viewMode === 'contact'
                ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Grid2X2 className="h-3 w-3" />
            <span>{t('kits.modeContact')}</span>
          </button>
        </div>
      </div>

      {viewMode === 'contact' ? (
        <ContactSheet assets={assets} readOnly={writeDisabled} onQuickQA={handleQuickQA} />
      ) : (
        <KitBentoBoard
          embedded
          assets={assets}
          assignments={assignments}
          readOnly={writeDisabled}
          saving={saving}
          canSaveAs={Boolean(activeKit)}
          onSelectAsset={(slot, assetId) => updateSlot(slot, { assetId })}
          onChangeRole={(slot: AssetSlot, role: BindingRole) =>
            updateSlot(slot, { bindingRole: role, inherit: [...DEFAULT_INHERIT_BY_ROLE[role]] })
          }
          onToggleTrait={(slot: AssetSlot, trait: BindingTrait) => {
            const curr = assignments[slot].inherit
            updateSlot(slot, {
              inherit: curr.includes(trait) ? curr.filter((x) => x !== trait) : [...curr, trait],
            })
          }}
          onSaveKit={() =>
            void persistKitAndBind(
              activeKit?.name || `${characterTitle || (isZh ? '角色套件' : 'Character Kit')}`,
              false,
            )
          }
          onSaveAsKit={(newName) => void persistKitAndBind(newName, true)}
          onSendToCompose={(json) => void handleApplyToCharacterCard(json)}
        />
      )}
    </div>
  )
}
