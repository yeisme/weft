import type { CSSProperties, ReactNode } from 'react'
import { ArrowDownToLine, ArrowUpFromLine, Eye, KeyRound, Lock, PlugZap, ScanSearch, Sparkles } from 'lucide-react'
import type { PluginInfoDTO } from '../../api/endpoints/v3Interop'
import { Badge } from '../../components/ui/Badge'
import { Switch } from '../../components/ui/Switch'
import type { V3InteropT } from '../../i18n/v3InteropCopy'
import { CopyButton } from './V3Primitives'
import { PLUGIN_DIR_HINT, PLUGIN_MANIFEST_SKELETON } from './v3InteropModel'

/** The five capabilities `yeisme.plugin-interop.v1` allows, in contract order. */
const CAPABILITIES = ['importer', 'enricher', 'linter', 'exporter', 'view'] as const
const CAPABILITY_ICON: Record<string, ReactNode> = {
  importer: <ArrowDownToLine className="h-3 w-3" aria-hidden="true" />,
  enricher: <Sparkles className="h-3 w-3" aria-hidden="true" />,
  linter: <ScanSearch className="h-3 w-3" aria-hidden="true" />,
  exporter: <ArrowUpFromLine className="h-3 w-3" aria-hidden="true" />,
  view: <Eye className="h-3 w-3" aria-hidden="true" />,
}

/**
 * One L3 plugin as a cartridge: a moulded grip that lights along its edge when the plugin is switched
 * on, the label (name, version, runtime), a five-slot capability matrix with the declared slots lit,
 * and the security pills (permissions, env allowlist) it was granted.
 */
export function PluginCartridge({
  plugin,
  index,
  busy,
  t,
  onToggle,
}: {
  plugin: PluginInfoDTO
  index: number
  busy: boolean
  t: V3InteropT
  onToggle: (enabled: boolean) => void
}) {
  const declared = new Set(plugin.capabilities ?? [])
  const extra = (plugin.capabilities ?? []).filter((c) => !(CAPABILITIES as readonly string[]).includes(c))
  const permissions = plugin.permissions ?? []
  const env = plugin.env_allowlist ?? []
  return (
    <li
      data-testid={`plugin-row-${plugin.id}`}
      data-enabled={plugin.enabled}
      style={{ '--v3-i': index } as CSSProperties}
      className="v3-rise at-paper flex min-w-0 overflow-hidden rounded-[12px] border border-[var(--line)] bg-[var(--bg-surface)]"
    >
      <span aria-hidden="true" data-on={plugin.enabled && plugin.valid} className="v3-spine w-3 shrink-0" />
      <div className="min-w-0 flex-1 space-y-2.5 p-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
              <span className="at-title text-[14px]">{plugin.name}</span>
              <span className="at-folio">v{plugin.version}</span>
              {!plugin.valid && <Badge tone="danger">{t('plugins.invalid')}</Badge>}
            </div>
            {plugin.description && <p className="at-caption line-clamp-2">{plugin.description}</p>}
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1">
            <Switch
              checked={plugin.enabled}
              disabled={!plugin.valid || busy}
              onCheckedChange={onToggle}
              ariaLabel={t('plugins.toggleAria', { name: plugin.name })}
              dataTestId={`plugin-toggle-${plugin.id}`}
            />
            <span className={`font-mono text-[10px] ${plugin.enabled ? 'text-[var(--ok)]' : 'text-[var(--ink-3)]'}`}>
              {plugin.enabled ? t('plugins.on') : t('plugins.off')}
            </span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="v3-stamp-chip px-2 py-1.5 text-[var(--ink-2)]">{plugin.runtime}</span>
          {plugin.license && <span className="v3-stamp-chip px-2 py-1.5 text-[var(--ink-3)]">{plugin.license}</span>}
        </div>
        {/* A manifest that failed to parse declares nothing; five dark cells would only add noise. */}
        <ul aria-label={t('plugins.capabilities')} hidden={declared.size === 0} className="grid grid-cols-5 gap-1 [&[hidden]]:hidden">
          {CAPABILITIES.map((cap) => {
            const on = declared.has(cap)
            return (
              <li
                key={cap}
                data-on={on}
                className={`flex min-w-0 flex-col items-center gap-1 rounded-[8px] border px-1 py-1.5 text-[10px] ${
                  on ? 'border-[var(--ok-border)] bg-[var(--ok-bg)] text-[var(--ok)]' : 'border-[var(--line)] text-[var(--ink-3)]'
                }`}
              >
                {CAPABILITY_ICON[cap]}
                <span className="max-w-full truncate">{cap}</span>
                {!on && <span className="sr-only"> ({t('plugins.notDeclared')})</span>}
              </li>
            )
          })}
        </ul>
        {extra.length > 0 && <div className="font-mono text-[10px] text-[var(--ink-3)]">+ {extra.join(' · ')}</div>}
        {(permissions.length > 0 || env.length > 0) && (
          <div className="flex flex-wrap items-center gap-1">
            {permissions.map((p) => (
              <Pill key={`p-${p}`} icon={<KeyRound className="h-2.5 w-2.5" aria-hidden="true" />} label={t('plugins.permissions')} value={p} />
            ))}
            {env.map((key) => (
              <Pill key={`e-${key}`} icon={<Lock className="h-2.5 w-2.5" aria-hidden="true" />} label={t('plugins.env')} value={key} />
            ))}
          </div>
        )}
        {!plugin.valid && plugin.validation_error && (
          <p className="text-[11px] leading-snug text-[var(--danger)]" title={plugin.validation_error}>
            {plugin.validation_error.replace(/^[A-Z][A-Z_]+:\s*/, '')}
          </p>
        )}
        <div className="truncate font-mono text-[10px] text-[var(--ink-3)]" title={plugin.source}>
          {plugin.source}
        </div>
      </div>
    </li>
  )
}

function Pill({ icon, label, value }: { icon: ReactNode; label: string; value: string }) {
  return (
    <code
      title={label}
      className="inline-flex items-center gap-1 rounded-[var(--radius-chip)] border border-[var(--line)] bg-[var(--bg-well)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--ink-2)]"
    >
      <span className="text-[var(--ink-3)]">{icon}</span>
      <span className="sr-only">{label}: </span>
      {value}
    </code>
  )
}

/** No cartridge yet: an empty slot with the three steps, and the manifest printed on its label beside them. */
export function PluginSlotEmpty({ t }: { t: V3InteropT }) {
  const steps = [t('plugins.step1'), t('plugins.step2'), t('plugins.step3')]
  return (
    <div
      data-testid="plugins-empty"
      className="v3-slot grid grid-cols-1 gap-4 rounded-[14px] p-4 @min-[720px]:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] @min-[720px]:gap-6 @min-[720px]:p-5"
    >
      <div className="min-w-0 space-y-3">
        <div className="flex items-center gap-2">
          <PlugZap className="h-4 w-4 text-[var(--signal)]" aria-hidden="true" />
          <span className="at-title text-[15px]">{t('plugins.emptyTitle')}</span>
        </div>
        <ol className="space-y-2.5">
          {steps.map((step, i) => (
            <li key={step} className="flex items-start gap-2.5">
              <span
                aria-hidden="true"
                className="v3-keycap flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--bg-surface)] font-mono text-[10px] font-semibold"
              >
                {i + 1}
              </span>
              <div className="min-w-0 space-y-0.5 pt-0.5">
                <div className="text-[12px] text-[var(--ink)]">{step}</div>
                {i === 0 && <code className="block break-all font-mono text-[11px] text-[var(--ink-2)]">{PLUGIN_DIR_HINT}</code>}
              </div>
            </li>
          ))}
        </ol>
      </div>
      <div className="at-paper min-w-0 self-start overflow-hidden rounded-[10px] border border-[var(--line)] bg-[var(--bg-surface)]">
        <div className="flex items-center justify-between gap-2 border-b border-[var(--line)] px-3 py-1.5">
          <span className="font-mono text-[11px] font-semibold text-[var(--ink)]">weft-plugin.json</span>
          <CopyButton text={PLUGIN_MANIFEST_SKELETON} label={t('plugins.copyManifest')} testId="plugins-copy-manifest" />
        </div>
        <pre className="max-h-60 overflow-auto p-3 font-mono text-[10.5px] leading-relaxed text-[var(--ink-2)]">{PLUGIN_MANIFEST_SKELETON}</pre>
      </div>
    </div>
  )
}

/** Columns left in the last row of the rack (the whole next row when it is full), for two and three columns. */
const SPAN_2 = ['@min-[720px]:col-span-2', '@min-[720px]:col-span-1'] as const
const SPAN_3 = ['@min-[1080px]:col-span-3', '@min-[1080px]:col-span-2', '@min-[1080px]:col-span-1'] as const

/** The slot after the last cartridge, as wide as the rest of its row: where the next plugin goes, and its manifest. */
export function PluginSlotSpare({ installed, t }: { installed: number; t: V3InteropT }) {
  return (
    <li
      data-testid="plugins-spare-slot"
      style={{ '--v3-i': installed } as CSSProperties}
      className={`v3-rise v3-slot flex min-w-0 flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-[12px] px-4 py-3 ${SPAN_2[installed % 2]} ${SPAN_3[installed % 3]}`}
    >
      <div className="min-w-0 space-y-1">
        <div className="flex items-center gap-2">
          <PlugZap className="h-3.5 w-3.5 text-[var(--ink-3)]" aria-hidden="true" />
          <span className="text-[12px] font-semibold text-[var(--ink-2)]">{t('plugins.slotEmpty')}</span>
        </div>
        <p className="at-caption">{t('plugins.emptyBody')}</p>
        <code className="block break-all font-mono text-[10px] text-[var(--ink-3)]">{PLUGIN_DIR_HINT}</code>
      </div>
      <div>
        <CopyButton text={PLUGIN_MANIFEST_SKELETON} label={t('plugins.copyManifest')} testId="plugins-copy-manifest" />
      </div>
    </li>
  )
}
