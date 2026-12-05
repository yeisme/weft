import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Copy, Layers, RotateCcw, Save } from 'lucide-react'
import {
  createCollection,
  listCollections,
  upsertCollectionItem,
} from '../../api/endpoints/vault'
import type { AssetDTO, AssetSlot } from '../../api/types.gen'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { host } from '../../host'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { SlotCard } from './SlotCard'
import {
  CANONICAL_SLOTS,
  DEFAULT_INHERIT_BY_ROLE,
  buildReferenceBindingsPayload,
  evaluateSlotQA,
  type BindingRole,
  type BindingTrait,
  type SlotAssignmentState,
} from './vaultConstants'

interface SlotBoardProps {
  assets: AssetDTO[]
  readOnly?: boolean
}

function buildInitialAssignments(assets: AssetDTO[]): Record<AssetSlot, SlotAssignmentState> {
  const result = {} as Record<AssetSlot, SlotAssignmentState>
  for (const spec of CANONICAL_SLOTS) {
    const firstMatch = assets.find((a) => a.slot === spec.id)
    result[spec.id] = {
      assetId: firstMatch?.id ?? null,
      bindingRole: spec.defaultBindingRole,
      inherit: [...DEFAULT_INHERIT_BY_ROLE[spec.defaultBindingRole]],
    }
  }
  return result
}

export function SlotBoard({ assets, readOnly = false }: SlotBoardProps) {
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)

  const [assignments, setAssignments] = useState<Record<AssetSlot, SlotAssignmentState>>(() =>
    buildInitialAssignments(assets),
  )
  const [kitName, setKitName] = useState('subject-kit-v2')
  const [savingKit, setSavingKit] = useState(false)
  const [copied, setCopied] = useState(false)

  const kitsQuery = useQuery({
    queryKey: queryKeys.vaultCollections('subject_kit'),
    queryFn: ({ signal }) => listCollections({ kind: 'subject_kit' }, signal),
  })

  const assetsById = useMemo(() => {
    const map = new Map<string, AssetDTO>()
    for (const a of assets) map.set(a.id, a)
    return map
  }, [assets])

  const payload = useMemo(
    () => buildReferenceBindingsPayload(assignments, assetsById),
    [assignments, assetsById],
  )
  const jsonText = useMemo(() => JSON.stringify(payload, null, 2), [payload])

  const qaSummary = useMemo(() => {
    let pass = 0
    let fail = 0
    let warn = 0
    for (const spec of CANONICAL_SLOTS) {
      const assigned = assignments[spec.id]?.assetId
      const qa = evaluateSlotQA(spec.id, assigned ? assetsById.get(assigned) : undefined)
      if (qa.light === 'pass') pass += 1
      else if (qa.light === 'fail') fail += 1
      else if (qa.light === 'warn') warn += 1
    }
    return { pass, fail, warn }
  }, [assignments, assetsById])

  const updateSlot = (slot: AssetSlot, patch: Partial<SlotAssignmentState>) => {
    setAssignments((prev) => ({
      ...prev,
      [slot]: { ...prev[slot], ...patch },
    }))
  }

  const handleRoleChange = (slot: AssetSlot, nextRole: BindingRole) => {
    updateSlot(slot, {
      bindingRole: nextRole,
      inherit: [...DEFAULT_INHERIT_BY_ROLE[nextRole]],
    })
  }

  const handleToggleTrait = (slot: AssetSlot, trait: BindingTrait) => {
    const current = assignments[slot].inherit
    const nextInherit = current.includes(trait)
      ? current.filter((t) => t !== trait)
      : [...current, trait]
    updateSlot(slot, { inherit: nextInherit })
  }

  const handleCopyJson = async () => {
    await host.copyText(jsonText)
    setCopied(true)
    setTimeout(() => setCopied(false), 1800)
    pushToast({ tone: 'success', title: 'Copied reference_bindings_json' })
  }

  const handleSaveKit = async () => {
    if (readOnly || !kitName.trim()) return
    setSavingKit(true)
    try {
      const existing = kitsQuery.data?.items.find((k) => k.name === kitName.trim())
      const kit =
        existing ??
        (await createCollection({
          kind: 'subject_kit',
          name: kitName.trim(),
          defaults_json: { undeclared_policy: 'forbid' },
        }))

      let position = 1
      for (const entry of payload.bindings) {
        const assetId = entry.asset_ref.replace(/^weft:\/\/asset\//, '')
        await upsertCollectionItem(
          kit.id,
          {
            asset_id: assetId,
            position,
            binding_role: entry.binding_role,
            inherit_json: entry.inherit,
            forbid_json: entry.forbid,
          },
          kit.etag,
        )
        position += 1
      }
      void qc.invalidateQueries({ queryKey: queryKeys.vaultCollectionsAll })
      pushToast({
        tone: 'success',
        title: `Saved Subject Kit "${kit.name}"`,
        description: `${payload.bindings.length} slot bindings persisted`,
      })
    } catch (err) {
      pushToast({
        tone: 'error',
        title: 'Failed to save Subject Kit',
        description: err instanceof Error ? err.message : String(err),
      })
    } finally {
      setSavingKit(false)
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row">
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-panel)] px-4 py-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
              <Layers className="h-3.5 w-3.5 text-[var(--text-muted)]" />
              9-Slot Assembly Board
            </span>
            <Badge tone="emerald">{qaSummary.pass} Pass</Badge>
            {qaSummary.warn > 0 && <Badge tone="amber">{qaSummary.warn} Warn</Badge>}
            {qaSummary.fail > 0 && <Badge tone="danger">{qaSummary.fail} Fail</Badge>}
            <Badge tone="info">Policy: undeclared = forbid</Badge>
          </div>

          <div className="flex items-center gap-1.5">
            <input
              aria-label="Subject kit name"
              value={kitName}
              onChange={(e) => setKitName(e.target.value)}
              className="h-7 w-40 rounded border border-[var(--border-strong)] bg-[var(--bg-input)] px-2 font-mono text-[11px] text-[var(--text-primary)]"
            />
            <Button
              size="xs"
              variant="secondary"
              disabled={readOnly || savingKit || payload.bindings.length === 0}
              onClick={() => void handleSaveKit()}
            >
              <Save className="h-3 w-3" />
              Save Kit
            </Button>
            <Button
              size="xs"
              variant="ghost"
              onClick={() => setAssignments(buildInitialAssignments(assets))}
              title="Reset to modular-visual-assets-v2 safe defaults"
            >
              <RotateCcw className="h-3 w-3" />
              Reset
            </Button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {CANONICAL_SLOTS.map((spec) => {
              const state = assignments[spec.id]
              const assignedAsset = state.assetId ? assetsById.get(state.assetId) : undefined
              return (
                <SlotCard
                  key={spec.id}
                  spec={spec}
                  state={state}
                  assignedAsset={assignedAsset}
                  assets={assets}
                  onSelectAsset={(assetId) => updateSlot(spec.id, { assetId })}
                  onChangeRole={(role) => handleRoleChange(spec.id, role)}
                  onToggleTrait={(trait) => handleToggleTrait(spec.id, trait)}
                />
              )
            })}
          </div>
        </div>
      </div>

      <aside className="flex w-full shrink-0 flex-col border-t border-[var(--border-hairline)] bg-[var(--bg-panel)] lg:w-96 lg:border-l lg:border-t-0">
        <div className="flex items-center justify-between border-b border-[var(--border-hairline)] px-4 py-2.5">
          <div>
            <div className="font-mono text-xs font-semibold text-[var(--text-primary)]">
              reference_bindings_json
            </div>
            <div className="text-[10px] text-[var(--text-muted)]">
              {payload.bindings.length} bound · undeclared traits explicitly forbidden
            </div>
          </div>
          <Button size="xs" variant="primary" onClick={() => void handleCopyJson()}>
            {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
            {copied ? 'Copied' : 'Copy JSON'}
          </Button>
        </div>
        <pre
          data-testid="reference-bindings-json"
          className="flex-1 overflow-auto bg-[var(--bg-canvas)] p-3.5 font-mono text-[11px] leading-relaxed text-[var(--text-secondary)]"
        >
          {jsonText}
        </pre>
      </aside>
    </div>
  )
}
