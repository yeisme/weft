import { useState } from 'react'
import { ChevronDown, ChevronUp, ShieldCheck, ShieldX, SlidersHorizontal } from 'lucide-react'
import { resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { AssetDTO } from '../../api/types.gen'
import { Badge, type BadgeTone } from '../../components/ui/Badge'
import { useI18n } from '../../i18n'
import { SlotAssetPickerPopover } from './SlotAssetPickerPopover'
import {
  BINDING_ROLE_LABELS,
  BINDING_TRAITS,
  evaluateSlotQA,
  normalizeInheritForbid,
  type BindingRole,
  type BindingTrait,
  type SlotAssignmentState,
  type SlotQALight,
  type SlotSpec,
} from './vaultConstants'

interface SlotCardProps {
  spec: SlotSpec
  state: SlotAssignmentState
  assignedAsset?: AssetDTO
  assets: AssetDTO[]
  onSelectAsset: (assetId: string | null) => void
  onChangeRole: (role: BindingRole) => void
  onToggleTrait: (trait: BindingTrait) => void
}

const ROLE_OPTIONS = Object.keys(BINDING_ROLE_LABELS) as BindingRole[]

function qaDotClass(light: SlotQALight): string {
  switch (light) {
    case 'pass':
      return 'bg-[var(--emerald)] shadow-[0_0_8px_rgba(52,211,153,0.65)]'
    case 'fail':
      return 'bg-[var(--danger)] shadow-[0_0_8px_rgba(248,113,113,0.7)]'
    case 'warn':
      return 'bg-[var(--amber)] shadow-[0_0_8px_rgba(251,191,36,0.65)]'
    default:
      return 'bg-[var(--border-strong)]'
  }
}

function qaBadgeTone(light: SlotQALight): BadgeTone {
  if (light === 'pass') return 'emerald'
  if (light === 'fail') return 'danger'
  if (light === 'warn') return 'amber'
  return 'neutral'
}

export function SlotCard({
  spec,
  state,
  assignedAsset,
  assets,
  onSelectAsset,
  onChangeRole,
  onToggleTrait,
}: SlotCardProps) {
  const { t } = useI18n()
  const [traitsExpanded, setTraitsExpanded] = useState(false)
  const [pickerOpen, setPickerOpen] = useState(false)

  const qa = evaluateSlotQA(spec.id, assignedAsset)
  const { inherit, forbid } = normalizeInheritForbid(state.inherit)
  const inheritSet = new Set(inherit)
  const matchingFirst = [
    ...assets.filter((a) => a.slot === spec.id),
    ...assets.filter((a) => a.slot !== spec.id),
  ]

  const visibleTraits = traitsExpanded ? BINDING_TRAITS : inherit

  return (
    <section
      data-testid={`slot-card-${spec.id}`}
      className="weft-elevation flex flex-col gap-2.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-panel)] p-3 text-xs"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span
              data-testid={`slot-qa-light-${spec.id}`}
              data-qa-light={qa.light}
              className={`h-2.5 w-2.5 shrink-0 rounded-full ${qaDotClass(qa.light)}`}
              title={qa.summary}
            />
            <h3 className="truncate font-semibold text-[var(--text-primary)]">{spec.label}</h3>
          </div>
          <div className="mt-0.5 font-mono text-[10px] text-[var(--text-muted)]">
            {spec.id}
            {!spec.canonical ? ' · canonical=false' : ''}
          </div>
        </div>

        <Badge tone={qaBadgeTone(qa.light)} title={qa.summary}>
          {qa.light === 'fail' ? (
            <ShieldX className="h-3 w-3" />
          ) : qa.light === 'pass' ? (
            <ShieldCheck className="h-3 w-3" />
          ) : null}
          {qa.light === 'empty' ? 'Empty' : qa.light.toUpperCase()}
        </Badge>
      </div>

      <div className="relative flex items-center gap-2.5">
        <button
          type="button"
          title={t('slots.pickAsset')}
          aria-label={`${t('slots.pickAsset')} ${spec.id}`}
          onClick={() => setPickerOpen((v) => !v)}
          className={`flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg border transition-colors hover:border-[var(--info)] cursor-pointer ${
            pickerOpen ? 'border-[var(--info)] ring-1 ring-[var(--info)]' : 'border-[var(--border-hairline)]'
          } ${spec.alphaRequirement === 'requires_opaque' ? 'bg-[var(--bg-canvas)]' : 'weft-checkerboard'}`}
        >
          {assignedAsset ? (
            <img
              src={resolveAssetMediaUrl(assignedAsset.id, 'thumb256')}
              alt={assignedAsset.title || assignedAsset.id}
              className="h-full w-full object-contain p-1"
            />
          ) : (
            <span className="font-mono text-[9px] text-[var(--text-muted)]">
              {spec.alphaRequirement === 'requires_opaque' ? 'OPAQUE' : 'RGBA'}
            </span>
          )}
        </button>

        <SlotAssetPickerPopover
          open={pickerOpen}
          slotId={spec.id}
          selectedAssetId={state.assetId}
          assets={assets}
          onSelect={onSelectAsset}
          onClose={() => setPickerOpen(false)}
        />

        <div className="min-w-0 flex-1 space-y-1.5">
          <select
            aria-label={`Assign asset for ${spec.id}`}
            value={state.assetId ?? ''}
            onChange={(e) => onSelectAsset(e.target.value || null)}
            className="h-7 w-full rounded border border-[var(--border-strong)] bg-[var(--bg-input)] px-1.5 text-[11px] text-[var(--text-primary)]"
          >
            <option value="">{t('slots.unassigned')}</option>
            {matchingFirst.map((a) => (
              <option key={a.id} value={a.id}>
                {a.title || a.id}
                {a.slot === spec.id ? ' ★' : ''}
              </option>
            ))}
          </select>

          <select
            aria-label={`Binding role for ${spec.id}`}
            value={state.bindingRole}
            onChange={(e) => onChangeRole(e.target.value as BindingRole)}
            className="h-6 w-full rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-1.5 font-mono text-[10px] text-[var(--text-secondary)]"
          >
            {ROLE_OPTIONS.map((role) => (
              <option key={role} value={role}>
                {role}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div
        className={`rounded border px-2 py-1 text-[10px] ${
          qa.light === 'fail'
            ? 'border-[var(--danger-border)] bg-[var(--danger-bg)] text-[var(--danger)]'
            : qa.light === 'warn'
              ? 'border-[var(--amber-border)] bg-[var(--amber-bg)] text-[var(--amber)]'
              : qa.light === 'pass'
                ? 'border-[var(--emerald-border)] bg-[var(--emerald-bg)] text-[var(--emerald)]'
                : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-muted)]'
        }`}
      >
        {qa.summary}
      </div>

      {/* De-noised Trait Matrix: show ONLY green +inherit chips by default, expandable to all 17 traits */}
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center gap-1" data-testid={`slot-traits-list-${spec.id}`}>
          {visibleTraits.map((trait) => {
            const allowed = inheritSet.has(trait)
            return (
              <button
                key={trait}
                type="button"
                onClick={() => onToggleTrait(trait)}
                aria-pressed={allowed}
                title={
                  allowed
                    ? `Inherited: ${trait} (click to forbid)`
                    : `Forbidden: ${trait} (click to inherit)`
                }
                className={`rounded border px-1.5 py-0.5 font-mono text-[9px] transition-colors cursor-pointer ${
                  allowed
                    ? 'border-[var(--emerald-border)] bg-[var(--emerald-bg)] text-[var(--emerald)]'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-muted)] line-through decoration-[var(--danger)]/60 hover:text-[var(--text-secondary)]'
                }`}
              >
                {allowed ? '+' : '−'} {trait}
              </button>
            )
          })}
        </div>

        <button
          type="button"
          data-testid={`slot-traits-toggle-${spec.id}`}
          aria-expanded={traitsExpanded}
          onClick={() => setTraitsExpanded((v) => !v)}
          className="inline-flex items-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2 py-0.5 text-[10px] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] cursor-pointer"
        >
          <SlidersHorizontal className="h-2.5 w-2.5" />
          <span>
            {traitsExpanded
              ? t('slots.hideTraits', { inherit: inherit.length, forbid: forbid.length })
              : t('slots.editTraits', { inherit: inherit.length, forbid: forbid.length })}
          </span>
          {traitsExpanded ? <ChevronUp className="h-2.5 w-2.5" /> : <ChevronDown className="h-2.5 w-2.5" />}
        </button>
      </div>
    </section>
  )
}
