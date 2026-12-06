import type { AssetDTO, AssetSlot, CollectionDTO } from '../../api/types.gen'
import {
  buildReferenceBindingsPayload,
  CANONICAL_SLOTS,
  DEFAULT_INHERIT_BY_ROLE,
  type BindingRole,
  type BindingTrait,
  type ReferenceBindingsPayload,
  type SlotAssignmentState,
} from './vaultConstants'

const BINDING_ROLE_TO_SLOT = new Map<string, AssetSlot>(
  CANONICAL_SLOTS.map((s) => [s.defaultBindingRole, s.id]),
)

export function createEmptySlotAssignments(): Record<AssetSlot, SlotAssignmentState> {
  const result = {} as Record<AssetSlot, SlotAssignmentState>
  for (const spec of CANONICAL_SLOTS) {
    result[spec.id] = {
      assetId: null,
      bindingRole: spec.defaultBindingRole,
      inherit: [...DEFAULT_INHERIT_BY_ROLE[spec.defaultBindingRole]],
    }
  }
  return result
}

export function buildAutoSlotAssignments(assets: AssetDTO[]): Record<AssetSlot, SlotAssignmentState> {
  const result = {} as Record<AssetSlot, SlotAssignmentState>
  for (const spec of CANONICAL_SLOTS) {
    const firstMatch =
      assets.find((a) => a.slot === spec.id) ??
      (spec.id === 'environment_shell'
        ? assets.find((a) => (a.slot as string | undefined) === 'environment_ref')
        : undefined)
    result[spec.id] = {
      assetId: firstMatch?.id ?? null,
      bindingRole: spec.defaultBindingRole,
      inherit: [...DEFAULT_INHERIT_BY_ROLE[spec.defaultBindingRole]],
    }
  }
  return result
}

export function collectionToSlotAssignments(
  collection: CollectionDTO,
  assetsById: ReadonlyMap<string, AssetDTO>,
): Record<AssetSlot, SlotAssignmentState> {
  const assignments = createEmptySlotAssignments()
  const sortedItems = [...(collection.items ?? [])].sort((a, b) => a.position - b.position)

  for (const item of sortedItems) {
    const asset = assetsById.get(item.asset_id)
    const role = (item.binding_role as BindingRole | undefined) ?? 'identity_source'
    const assetSlot = asset?.slot as AssetSlot | undefined
    const slot =
      (assetSlot && assignments[assetSlot] ? assetSlot : undefined) ||
      BINDING_ROLE_TO_SLOT.get(role) ||
      CANONICAL_SLOTS[0].id
    if (!assignments[slot]) continue

    const inheritArr = Array.isArray(item.inherit_json)
      ? (item.inherit_json as BindingTrait[])
      : [...(DEFAULT_INHERIT_BY_ROLE[role] ?? [])]

    assignments[slot] = {
      assetId: item.asset_id,
      bindingRole: role,
      inherit: inheritArr,
    }
  }

  return assignments
}

export function collectionToBindingsPayload(
  collection: CollectionDTO,
  assetsById: ReadonlyMap<string, AssetDTO>,
): ReferenceBindingsPayload {
  const assignments = collectionToSlotAssignments(collection, assetsById)
  return buildReferenceBindingsPayload(assignments, assetsById)
}
