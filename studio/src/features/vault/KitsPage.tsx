import { useEffect, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useOutletContext, useSearchParams } from 'react-router-dom'
import {
  createCollection,
  deleteCollection,
  getCollection,
  listAssets,
  listCollections,
  patchAsset,
  patchCollection,
  upsertCollectionItem,
} from '../../api/endpoints/vault'
import type { AssetDTO, AssetSlot, CollectionDTO, QAStatus, RepoDTO } from '../../api/types.gen'
import { buildLibraryUrl, parseKitsUrlParams } from '../../app/router'
import type { CustomSelectOption } from '../../components/ui/CustomSelect'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { ContactSheet } from './ContactSheet'
import { KitBentoBoard } from './KitBentoBoard'
import { KitHeaderBar } from './KitHeaderBar'
import {
  buildAutoSlotAssignments,
  collectionToSlotAssignments,
  createEmptySlotAssignments,
} from './kitHelpers'
import {
  CANONICAL_SLOTS,
  DEFAULT_INHERIT_BY_ROLE,
  buildReferenceBindingsPayload,
  evaluateSlotQA,
  type BindingRole,
  type BindingTrait,
  type SlotAssignmentState,
} from './vaultConstants'

interface ShellContext {
  activeRepoId?: string
  repos: RepoDTO[]
}

export function KitsPage() {
  const { t } = useI18n()
  const { activeRepoId } = useOutletContext<ShellContext>()
  const [searchParams, setSearchParams] = useSearchParams()
  const navigate = useNavigate()
  const qc = useQueryClient()

  const pushToast = useUIStore((s) => s.pushToast)
  const lastSolutionRoute = useUIStore((s) => s.lastSolutionRoute)
  const setPendingKitBindingsJson = useUIStore((s) => s.setPendingKitBindingsJson)
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const authLocked = useUIStore((s) => s.authLocked)
  const writeDisabled = daemonReadonly || authLocked

  const urlState = useMemo(() => parseKitsUrlParams(searchParams), [searchParams])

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

  const [draftNewMode, setDraftNewMode] = useState(false)
  const [nameDraft, setNameDraft] = useState<string | null>(null)
  const [editingName, setEditingName] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [saving, setSaving] = useState(false)
  const [assignmentsDraft, setAssignmentsDraft] = useState<{
    sourceKey: string
    slots: Record<AssetSlot, SlotAssignmentState>
  } | null>(null)

  const selectedKitId = draftNewMode ? '' : urlState.kit || kits[0]?.id || ''

  const activeKitQuery = useQuery({
    queryKey: queryKeys.vaultCollection(selectedKitId),
    queryFn: ({ signal }) => getCollection(selectedKitId, signal),
    enabled: Boolean(selectedKitId),
  })

  const activeKit: CollectionDTO | null = draftNewMode ? null : (activeKitQuery.data ?? null)
  const sourceKey = draftNewMode ? '__new__' : activeKit ? `${activeKit.id}:${activeKit.revision}` : '__auto__'

  const baseAssignments = useMemo(() => {
    if (draftNewMode) return createEmptySlotAssignments()
    if (activeKit) return collectionToSlotAssignments(activeKit, assetsById)
    return buildAutoSlotAssignments(assets)
  }, [activeKit, assets, assetsById, draftNewMode])

  const assignments =
    assignmentsDraft && assignmentsDraft.sourceKey === sourceKey
      ? assignmentsDraft.slots
      : baseAssignments

  const kitName = nameDraft ?? activeKit?.name ?? t('kits.newKitDefault')

  useEffect(() => {
    let lastSeq = useUIStore.getState().studioActionSignal?.seq ?? 0
    return useUIStore.subscribe((state) => {
      const sig = state.studioActionSignal
      if (sig && sig.kind === 'kit-create' && sig.seq !== lastSeq) {
        lastSeq = sig.seq
        setDraftNewMode(true)
        setNameDraft(t('kits.newKitDefault'))
        setAssignmentsDraft(null)
        setConfirmDelete(false)
        setEditingName(true)
        const next = new URLSearchParams(window.location.search)
        next.delete('kit')
        next.delete('mode')
        setSearchParams(next, { replace: true })
      }
    })
  }, [setSearchParams, t])

  const kitOptions = useMemo<CustomSelectOption[]>(
    () =>
      kits.map((k) => ({
        value: k.id,
        label: k.name,
        badge: k.items ? String(k.items.length) : undefined,
      })),
    [kits],
  )

  const readyCount = useMemo(() => {
    let pass = 0
    for (const spec of CANONICAL_SLOTS) {
      const assigned = assignments[spec.id]?.assetId
      if (assigned && evaluateSlotQA(spec.id, assetsById.get(assigned)).light === 'pass') pass += 1
    }
    return pass
  }, [assignments, assetsById])

  const updateSlot = (slot: AssetSlot, patch: Partial<SlotAssignmentState>) => {
    setAssignmentsDraft({
      sourceKey,
      slots: { ...assignments, [slot]: { ...assignments[slot], ...patch } },
    })
  }

  const handleRenameSubmit = async () => {
    setEditingName(false)
    const trimmed = kitName.trim()
    if (!trimmed) {
      setNameDraft(null)
      return
    }
    if (!activeKit || trimmed === activeKit.name || writeDisabled) return
    try {
      const updated = await patchCollection(
        activeKit.id,
        { name: trimmed },
        activeKit.etag || `W/"${activeKit.revision}"`,
      )
      setNameDraft(null)
      qc.setQueryData(queryKeys.vaultCollection(updated.id), updated)
      void qc.invalidateQueries({ queryKey: queryKeys.vaultCollectionsAll })
      pushToast({ tone: 'success', title: t('kits.renamedToast', { name: updated.name }) })
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    }
  }

  const handleDeleteKit = async () => {
    if (!activeKit || writeDisabled) return
    try {
      await deleteCollection(activeKit.id, activeKit.etag || `W/"${activeKit.revision}"`)
      const deletedName = activeKit.name
      setDraftNewMode(true)
      setConfirmDelete(false)
      setNameDraft(null)
      setAssignmentsDraft(null)
      const next = new URLSearchParams(searchParams)
      next.delete('kit')
      setSearchParams(next, { replace: true })
      void qc.invalidateQueries({ queryKey: queryKeys.vaultCollectionsAll })
      pushToast({ tone: 'info', title: t('kits.deletedToast', { name: deletedName }) })
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    }
  }

  const persistKit = async (targetName: string, forceNew: boolean) => {
    if (writeDisabled || !targetName.trim()) return
    const payload = buildReferenceBindingsPayload(assignments, assetsById)
    if (payload.bindings.length === 0) return
    setSaving(true)
    try {
      let kit: CollectionDTO
      if (!forceNew && activeKit) {
        kit =
          targetName.trim() !== activeKit.name
            ? await patchCollection(
                activeKit.id,
                { name: targetName.trim() },
                activeKit.etag || `W/"${activeKit.revision}"`,
              )
            : activeKit
      } else {
        kit = await createCollection({
          kind: 'subject_kit',
          name: targetName.trim(),
          defaults_json: { undeclared_policy: 'forbid' },
        })
      }

      let pos = 1
      for (const entry of payload.bindings) {
        await upsertCollectionItem(
          kit.id,
          {
            asset_id: entry.asset_ref.replace(/^weft:\/\/asset\//, ''),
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
      setNameDraft(null)
      setAssignmentsDraft(null)
      qc.setQueryData(queryKeys.vaultCollection(refreshed.id), refreshed)
      const next = new URLSearchParams(searchParams)
      next.set('kit', refreshed.id)
      setSearchParams(next, { replace: true })
      void qc.invalidateQueries({ queryKey: queryKeys.vaultCollectionsAll })
      pushToast({ tone: 'success', title: t('kits.savedToast', { name: refreshed.name }) })
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    } finally {
      setSaving(false)
    }
  }

  const handleSendToCompose = async (jsonText: string) => {
    setPendingKitBindingsJson(jsonText, activeKit?.id ?? null)
    await host.copyText(jsonText).catch(() => {})
    pushToast({ tone: 'success', title: t('slots.sentToPreviewToast') })
    navigate(lastSolutionRoute || buildLibraryUrl({ repo: activeRepoId }))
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
    <div className="h-full overflow-y-auto bg-[var(--bg-canvas)]">
      <div className="mx-auto max-w-[1600px] px-6 pb-28 pt-20 sm:px-8">
        <KitHeaderBar
          kitName={kitName}
          editingName={editingName}
          activeKit={activeKit}
          kitOptions={kitOptions}
          mode={urlState.mode}
          readyCount={readyCount}
          confirmDelete={confirmDelete}
          writeDisabled={writeDisabled}
          onChangeName={setNameDraft}
          onStartEditName={() => {
            setNameDraft(kitName)
            setEditingName(true)
          }}
          onSubmitRename={handleRenameSubmit}
          onSwitchKit={(id) => {
            setDraftNewMode(false)
            setNameDraft(null)
            setAssignmentsDraft(null)
            setConfirmDelete(false)
            const next = new URLSearchParams(searchParams)
            if (id) next.set('kit', id)
            else next.delete('kit')
            setSearchParams(next, { replace: true })
          }}
          onRequestDelete={setConfirmDelete}
          onConfirmDelete={handleDeleteKit}
          onChangeMode={(mode) => {
            const next = new URLSearchParams(searchParams)
            if (mode === 'contact') next.set('mode', 'contact')
            else next.delete('mode')
            setSearchParams(next, { replace: true })
          }}
        />

        {urlState.mode === 'contact' ? (
          <ContactSheet assets={assets} readOnly={writeDisabled} onQuickQA={handleQuickQA} />
        ) : (
          <KitBentoBoard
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
            onSaveKit={() => void persistKit(kitName, false)}
            onSaveAsKit={(newName) => void persistKit(newName, true)}
            onSendToCompose={(json) => void handleSendToCompose(json)}
          />
        )}
      </div>
    </div>
  )
}
