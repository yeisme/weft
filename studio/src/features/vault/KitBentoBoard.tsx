import { useMemo, useState } from 'react'
import { ArrowRight, Check, Code2, Copy, ImagePlus, SlidersHorizontal } from 'lucide-react'
import { resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { AssetDTO, AssetSlot } from '../../api/types.gen'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { JsonPayloadDrawer } from './JsonPayloadDrawer'
import { SlotAssetPickerPopover } from './SlotAssetPickerPopover'
import { SlotTraitPopover } from './SlotTraitPopover'
import {
  CANONICAL_SLOTS,
  buildReferenceBindingsPayload,
  evaluateSlotQA,
  getSlotLabel,
  getSlotQASummary,
  getTraitLabel,
  normalizeInheritForbid,
  type BindingRole,
  type BindingTrait,
  type SlotAssignmentState,
  type SlotQALight,
} from './vaultConstants'

interface BentoSlotLayout {
  slotId: AssetSlot
  spanClass: string
}

const BENTO_LAYOUT: readonly BentoSlotLayout[] = [
  { slotId: 'head_core', spanClass: 'md:col-span-6 lg:col-span-5 row-span-2' },
  { slotId: 'body_core', spanClass: 'md:col-span-3 lg:col-span-3 row-span-2' },
  { slotId: 'wearable', spanClass: 'md:col-span-3 lg:col-span-4 row-span-2' },
  { slotId: 'surface_coat', spanClass: 'md:col-span-3 lg:col-span-3 row-span-1' },
  { slotId: 'accessory', spanClass: 'md:col-span-3 lg:col-span-3 row-span-1' },
  { slotId: 'environment_shell', spanClass: 'md:col-span-6 lg:col-span-6 row-span-1' },
  { slotId: 'extension_part', spanClass: 'md:col-span-2 lg:col-span-4 row-span-1' },
  { slotId: 'semantic_object', spanClass: 'md:col-span-2 lg:col-span-4 row-span-1' },
  { slotId: 'preview', spanClass: 'md:col-span-2 lg:col-span-4 row-span-1' },
]

function qaDotClass(light: SlotQALight): string {
  switch (light) {
    case 'pass':
      return 'bg-[var(--emerald)]'
    case 'fail':
      return 'bg-[var(--danger)]'
    case 'warn':
      return 'bg-[var(--amber)]'
    default:
      return 'bg-[var(--text-muted)]'
  }
}

interface KitBentoBoardProps {
  assets: AssetDTO[]
  assignments: Record<AssetSlot, SlotAssignmentState>
  readOnly?: boolean
  saving?: boolean
  canSaveAs?: boolean
  embedded?: boolean
  onSelectAsset: (slot: AssetSlot, assetId: string | null) => void
  onChangeRole: (slot: AssetSlot, role: BindingRole) => void
  onToggleTrait: (slot: AssetSlot, trait: BindingTrait) => void
  onSaveKit: () => void | Promise<void>
  onSaveAsKit: (newName: string) => void | Promise<void>
  onSendToCompose: (jsonText: string) => void | Promise<void>
}

export function KitBentoBoard({
  assets,
  assignments,
  readOnly = false,
  saving = false,
  canSaveAs = false,
  embedded = false,
  onSelectAsset,
  onChangeRole,
  onToggleTrait,
  onSaveKit,
  onSaveAsKit,
  onSendToCompose,
}: KitBentoBoardProps) {
  const { locale, t } = useI18n()
  const pushToast = useUIStore((s) => s.pushToast)

  const [openPickerSlot, setOpenPickerSlot] = useState<AssetSlot | null>(null)
  const [openTraitSlot, setOpenTraitSlot] = useState<AssetSlot | null>(null)
  const [jsonDrawerOpen, setJsonDrawerOpen] = useState(false)
  const [saveAsOpen, setSaveAsOpen] = useState(false)
  const [saveAsName, setSaveAsName] = useState('')
  const [copied, setCopied] = useState(false)

  const assetsById = useMemo(() => {
    const map = new Map<string, AssetDTO>()
    for (const a of assets) map.set(a.id, a)
    return map
  }, [assets])

  const specById = useMemo(() => {
    const map = new Map(CANONICAL_SLOTS.map((s) => [s.id, s]))
    return map
  }, [])

  const payload = useMemo(
    () => buildReferenceBindingsPayload(assignments, assetsById),
    [assignments, assetsById],
  )
  const jsonText = useMemo(() => JSON.stringify(payload, null, 2), [payload])

  const handleCopyDelivery = async () => {
    await host.copyText(jsonText)
    setCopied(true)
    setTimeout(() => setCopied(false), 1600)
    pushToast({ tone: 'success', title: t('slots.copied') })
  }

  return (
    <>
      <section
        data-testid="kit-bento-board"
        className="grid grid-cols-1 gap-4 auto-rows-[205px] md:grid-cols-6 lg:grid-cols-12"
      >
        {BENTO_LAYOUT.map(({ slotId, spanClass }) => {
          const spec = specById.get(slotId)!
          const state = assignments[slotId]
          const assignedAsset = state?.assetId ? assetsById.get(state.assetId) : undefined
          const qa = evaluateSlotQA(slotId, assignedAsset)
          const { inherit } = normalizeInheritForbid(state?.inherit ?? [])
          const label = getSlotLabel(slotId, locale)
          const pickerOpen = openPickerSlot === slotId
          const traitOpen = openTraitSlot === slotId

          if (!assignedAsset) {
            return (
              <div
                key={slotId}
                data-testid={`slot-card-${slotId}`}
                className={`relative ${spanClass}`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setOpenTraitSlot(null)
                    setOpenPickerSlot(pickerOpen ? null : slotId)
                  }}
                  className="group flex h-full w-full flex-col items-center justify-center gap-2.5 rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-panel)]/45 p-4 text-center transition-all duration-200 hover:border-[var(--text-secondary)] hover:bg-[var(--bg-panel)]/85 cursor-pointer"
                >
                  <span
                    data-testid={`slot-qa-light-${slotId}`}
                    data-qa-light={qa.light}
                    className="text-xs font-medium text-[var(--text-secondary)] transition-colors group-hover:text-[var(--text-primary)]"
                  >
                    {label}
                  </span>
                  <span className="rounded-full bg-[var(--bg-elevated)] px-3.5 py-1 text-[11px] font-medium text-[var(--text-secondary)] transition-colors group-hover:bg-[var(--bg-hover)] group-hover:text-[var(--text-primary)]">
                    {t('kits.emptySlotCta')}
                  </span>
                </button>

                <SlotAssetPickerPopover
                  open={pickerOpen}
                  slotId={slotId}
                  selectedAssetId={state?.assetId ?? null}
                  assets={assets}
                  onSelect={(assetId) => onSelectAsset(slotId, assetId)}
                  onClose={() => setOpenPickerSlot(null)}
                />
              </div>
            )
          }

          return (
            <article
              key={slotId}
              data-testid={`slot-card-${slotId}`}
              className={`group relative ${spanClass}`}
            >
              <div className="weft-card relative h-full w-full overflow-hidden rounded-2xl">
                <img
                  src={resolveAssetMediaUrl(assignedAsset.id, 'preview1024')}
                  alt={assignedAsset.title || assignedAsset.id}
                  className={`h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03] ${
                    slotId === 'head_core' ? 'object-top' : 'object-center'
                  }`}
                />
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#090a0c]/90 via-[#090a0c]/15 to-transparent" />

                {/* Top-Left Slot Label & QA Dot */}
                <div
                  title={getSlotQASummary(qa, locale)}
                  className="weft-glass absolute left-3.5 top-3.5 flex items-center gap-2 rounded-full px-3 py-1"
                >
                  <span
                    data-testid={`slot-qa-light-${slotId}`}
                    data-qa-light={qa.light}
                    className={`h-1.5 w-1.5 rounded-full ${qaDotClass(qa.light)}`}
                  />
                  <span className="text-xs font-medium text-[#eceae6]">{label}</span>
                </div>

                {/* Top-Right Hover Micro-Actions */}
                <div
                  className={`absolute right-3.5 top-3.5 flex items-center gap-1.5 transition-opacity duration-200 ${
                    pickerOpen || traitOpen
                      ? 'opacity-100'
                      : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100'
                  }`}
                >
                  <button
                    type="button"
                    data-testid={`slot-pick-btn-${slotId}`}
                    onClick={() => {
                      setOpenTraitSlot(null)
                      setOpenPickerSlot(pickerOpen ? null : slotId)
                    }}
                    className="weft-glass inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium text-[#eceae6] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <ImagePlus className="h-3 w-3" />
                    <span>{t('kits.changeAsset')}</span>
                  </button>
                  <button
                    type="button"
                    data-testid={`slot-traits-toggle-${slotId}`}
                    aria-expanded={traitOpen}
                    onClick={() => {
                      setOpenPickerSlot(null)
                      setOpenTraitSlot(traitOpen ? null : slotId)
                    }}
                    className="weft-glass inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium text-[#eceae6] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <SlidersHorizontal className="h-3 w-3" />
                    <span>{t('kits.traitControl')}</span>
                  </button>
                </div>

                {/* Bottom Inherit Chips (3-5 clean green pills) */}
                <div className="pointer-events-none absolute inset-x-3.5 bottom-3.5 flex items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {inherit.slice(0, 4).map((trait) => (
                      <span
                        key={trait}
                        className="rounded-full bg-[var(--emerald-bg)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--emerald)] backdrop-blur-md"
                      >
                        {getTraitLabel(trait, locale)}
                      </span>
                    ))}
                    {inherit.length > 4 && (
                      <span className="rounded-full bg-black/50 px-2 py-0.5 text-[10px] text-[#c8c7be] backdrop-blur-md">
                        +{inherit.length - 4}
                      </span>
                    )}
                  </div>
                  {qa.light === 'fail' && (
                    <span className="rounded-full bg-[var(--danger-bg)] px-2.5 py-0.5 text-[10px] font-medium text-[var(--danger)] backdrop-blur-md">
                      {getSlotQASummary(qa, locale)}
                    </span>
                  )}
                </div>
              </div>

              <SlotAssetPickerPopover
                open={pickerOpen}
                slotId={spec.id}
                selectedAssetId={state.assetId}
                assets={assets}
                onSelect={(assetId) => onSelectAsset(slotId, assetId)}
                onClose={() => setOpenPickerSlot(null)}
              />

              <SlotTraitPopover
                open={traitOpen}
                slotId={spec.id}
                bindingRole={state.bindingRole}
                inherit={state.inherit}
                onChangeRole={(role) => onChangeRole(slotId, role)}
                onToggleTrait={(trait) => onToggleTrait(slotId, trait)}
                onClose={() => setOpenTraitSlot(null)}
              />
            </article>
          )
        })}
      </section>

      {/* Bottom-Center Floating Action Dock */}
      <div
        className={
          embedded
            ? 'sticky bottom-2 z-20 mt-4 flex justify-center'
            : 'fixed bottom-6 left-1/2 z-30 max-w-[94vw] -translate-x-1/2'
        }
      >
        {saveAsOpen && (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (!saveAsName.trim()) return
              void onSaveAsKit(saveAsName.trim())
              setSaveAsName('')
              setSaveAsOpen(false)
            }}
            className="weft-glass weft-float absolute bottom-full left-1/2 mb-3 flex w-72 -translate-x-1/2 items-center gap-2 rounded-full p-2"
          >
            <input
              autoFocus
              value={saveAsName}
              onChange={(e) => setSaveAsName(e.target.value)}
              placeholder={t('kits.saveAsPrompt')}
              className="weft-well h-8 min-w-0 flex-1 rounded-full px-3 text-xs placeholder:text-[var(--text-muted)]"
            />
            <button
              type="submit"
              disabled={!saveAsName.trim() || saving}
              className="rounded-full bg-[var(--accent)] px-3.5 py-1.5 text-xs font-semibold text-[var(--accent-fg)] disabled:opacity-40 cursor-pointer"
            >
              {t('slots.saveKit')}
            </button>
          </form>
        )}

        <div
          data-testid="kits-floating-dock"
          className="weft-glass weft-float flex items-center gap-1 rounded-full p-1.5 text-xs whitespace-nowrap"
        >
          <button
            type="button"
            disabled={readOnly || saving || payload.bindings.length === 0}
            onClick={() => void onSaveKit()}
            className="rounded-full px-4 py-2 font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)]/65 hover:text-[var(--text-primary)] disabled:opacity-40 cursor-pointer"
          >
            {t('slots.saveKit')}
          </button>

          {canSaveAs && (
            <>
              <span className="h-4 w-px bg-[var(--border-strong)]" />
              <button
                type="button"
                disabled={readOnly || saving || payload.bindings.length === 0}
                onClick={() => setSaveAsOpen((v) => !v)}
                className="rounded-full px-3.5 py-2 font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)]/65 hover:text-[var(--text-primary)] disabled:opacity-40 cursor-pointer"
              >
                {t('slots.saveAs')}
              </button>
            </>
          )}

          <span className="h-4 w-px bg-[var(--border-strong)]" />

          <button
            type="button"
            data-testid="kits-view-json-btn"
            onClick={() => setJsonDrawerOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-full px-4 py-2 font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)]/65 hover:text-[var(--text-primary)] cursor-pointer"
          >
            <Code2 className="h-3.5 w-3.5" />
            <span>{t('kits.viewJson')}</span>
          </button>

          <span className="h-4 w-px bg-[var(--border-strong)]" />

          <button
            type="button"
            onClick={() => void handleCopyDelivery()}
            className="inline-flex items-center gap-1.5 rounded-full px-4 py-2 font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)]/65 hover:text-[var(--text-primary)] cursor-pointer"
          >
            {copied ? (
              <Check className="h-3.5 w-3.5 text-[var(--emerald)]" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
            <span>{copied ? t('slots.copied') : t('kits.copyDelivery')}</span>
          </button>

          <button
            type="button"
            data-testid="kits-send-compose-btn"
            disabled={payload.bindings.length === 0}
            onClick={() => void onSendToCompose(jsonText)}
            className="ml-1 inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-5 py-2 font-semibold text-[var(--accent-fg)] transition-all hover:opacity-90 active:scale-95 disabled:opacity-40 cursor-pointer"
          >
            <span>{t('kits.sendToCompose').replace(/\s*→$/, '')}</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <JsonPayloadDrawer
        open={jsonDrawerOpen}
        jsonText={jsonText}
        boundCount={payload.bindings.length}
        onClose={() => setJsonDrawerOpen(false)}
      />
    </>
  )
}
