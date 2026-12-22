import { useState, type CSSProperties } from 'react'
import { AppWindow, Check, FileCode2, Layers3, Lock, PenLine, ScrollText, ShieldAlert, ShieldCheck, Waypoints } from 'lucide-react'
import type { ConnectHostSpecDTO, ConnectPlanDTO } from '../../api/endpoints/v3Interop'
import type { V3InteropKey, V3InteropT } from '../../i18n/v3InteropCopy'
import { CopyButton } from './V3Primitives'
import { hostMonogram, splitConfigPath, type HostTier } from './v3InteropModel'

export const TIER_COPY: Record<HostTier, { label: V3InteropKey; hint: V3InteropKey; chip: V3InteropKey }> = {
  native: { label: 'connect.tierNative', hint: 'connect.tierNativeHint', chip: 'connect.uiNative' },
  bridge: { label: 'connect.tierBridge', hint: 'connect.tierBridgeHint', chip: 'connect.uiBridge' },
  fallback: { label: 'connect.tierFallback', hint: 'connect.tierFallbackHint', chip: 'connect.uiFallback' },
}
const TIER_ICON = { native: AppWindow, bridge: Waypoints, fallback: ScrollText } as const
const TIER_TONE: Record<HostTier, string> = {
  native: 'text-[var(--ok)]',
  bridge: 'text-[var(--signal)]',
  fallback: 'text-[var(--ink-3)]',
}

/** One patch bay of the switchboard: a department head for the UI tier, then its keys. */
export function HostBay({
  tier,
  hosts,
  selectedId,
  startIndex,
  t,
  onSelect,
}: {
  tier: HostTier
  hosts: ConnectHostSpecDTO[]
  selectedId?: string
  startIndex: number
  t: V3InteropT
  onSelect: (id: string) => void
}) {
  const Icon = TIER_ICON[tier]
  const headId = `connect-bay-${tier}-head`
  return (
    <div data-testid={`connect-bay-${tier}`} role="group" aria-labelledby={headId} className="space-y-2">
      <div className="space-y-0.5">
        <div className="flex items-center gap-2">
          <Icon aria-hidden="true" className={`h-3.5 w-3.5 shrink-0 ${TIER_TONE[tier]}`} />
          <h4 id={headId} className="text-[12px] font-semibold text-[var(--ink)]">
            {t(TIER_COPY[tier].label)}
          </h4>
          <span className="at-folio">{hosts.length}</span>
          <span aria-hidden="true" className="at-rule min-w-6 flex-1" />
        </div>
        <p className="at-caption pl-[22px]">{t(TIER_COPY[tier].hint)}</p>
      </div>
      <div className="grid grid-cols-1 gap-1.5 @min-[420px]:grid-cols-2 @min-[640px]:grid-cols-3 @min-[880px]:grid-cols-2 @min-[1180px]:grid-cols-3">
        {hosts.map((h, idx) => (
          <HostKey key={h.id} host={h} index={startIndex + idx} active={selectedId === h.id} onSelect={onSelect} />
        ))}
      </div>
    </div>
  )
}

/** One key on the switchboard: a pressed-in monogram that lights up while its host is on the bench. */
function HostKey({
  host,
  index,
  active,
  onSelect,
}: {
  host: ConnectHostSpecDTO
  index: number
  active: boolean
  onSelect: (id: string) => void
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      data-testid={`connect-host-${host.id}`}
      onClick={() => onSelect(host.id)}
      style={{ '--v3-i': index } as CSSProperties}
      className={`v3-rise v3-lift flex min-w-0 cursor-pointer items-center gap-2.5 rounded-[11px] border py-1.5 pl-1.5 pr-2.5 text-left ${
        active ? 'v3-selected border-[var(--signal-border)] bg-[var(--bg-elevated)]' : 'at-paper border-[var(--line)] bg-[var(--bg-surface)]'
      }`}
    >
      <span
        data-lit={active}
        className="v3-keycap flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] font-mono text-[10px] font-semibold"
      >
        {hostMonogram(host.name)}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[12px] font-semibold leading-tight text-[var(--ink)]">{host.name}</span>
        <span className="mt-0.5 flex min-w-0 items-center gap-1 font-mono text-[10px] text-[var(--ink-3)]">
          <span className="truncate">{host.id}</span>
          <span aria-hidden="true">·</span>
          <span className="shrink-0">{host.format.toUpperCase()}</span>
        </span>
      </span>
      {active && <span aria-hidden="true" className="v3-lamp h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--signal)]" />}
    </button>
  )
}

/** The bench header's stamps: format, UI tier and the two safety guarantees, said once instead of on every key. */
export function CapabilityStamps({ host, t }: { host: ConnectHostSpecDTO; t: V3InteropT }) {
  const tier: HostTier = host.ui_support in TIER_COPY ? host.ui_support : 'fallback'
  const stamp = 'v3-stamp-chip inline-flex items-center gap-1 px-2 py-1.5'
  return (
    <ul aria-label={t('connect.capabilities')} className="flex flex-wrap gap-1.5">
      <li className={`${stamp} text-[var(--ink-2)]`}>{host.format}</li>
      <li className={`${stamp} ${TIER_TONE[tier]}`}>{t(TIER_COPY[tier].chip)}</li>
      {host.approval_support && (
        <li className={`${stamp} text-[var(--ink-2)]`}>
          <ShieldCheck aria-hidden="true" className="h-3 w-3 text-[var(--ok)]" />
          {t('connect.approval')}
        </li>
      )}
      {host.fallback_support && (
        <li className={`${stamp} text-[var(--ink-2)]`}>
          <Layers3 aria-hidden="true" className="h-3 w-3 text-[var(--ok)]" />
          {t('connect.fallback')}
        </li>
      )}
    </ul>
  )
}

const DSH_PROFILES = ['web', 'acp', 'console', 'headless'] as const

/** DSH writes one file only: an inked seal plus the four profiles, one writable and three locked. */
export function DshSafeguard({ t }: { t: V3InteropT }) {
  return (
    <div data-testid="connect-dsh-safeguard" role="note" className="at-well flex gap-3 rounded-[12px] p-3">
      <span className="v3-seal flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[var(--star)]">
        <ShieldAlert className="h-5 w-5" aria-hidden="true" />
      </span>
      <div className="min-w-0 space-y-1.5">
        <div className="text-xs font-semibold text-[var(--ink)]">
          {t('connect.dshTitle')} · <code className="font-mono text-[11px]">profiles/web/package.json</code>
        </div>
        <p className="at-caption">{t('connect.dshBody')}</p>
        <ul className="flex flex-wrap gap-1">
          {DSH_PROFILES.map((p) => {
            const writable = p === 'web'
            return (
              <li
                key={p}
                data-testid={`connect-dsh-profile-${p}`}
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px] ${
                  writable
                    ? 'border-[var(--ok-border)] bg-[var(--ok-bg)] text-[var(--ok)]'
                    : 'border-[var(--line)] bg-[var(--bg-surface)] text-[var(--ink-3)]'
                }`}
              >
                {writable ? <PenLine aria-hidden="true" className="h-2.5 w-2.5" /> : <Lock aria-hidden="true" className="h-2.5 w-2.5" />}
                {p}
                <span className="sr-only"> ({writable ? t('connect.dshWrites') : t('connect.dshLocked')})</span>
              </li>
            )
          })}
        </ul>
      </div>
    </div>
  )
}

/** The generated JSON / TOML config in a debossed well under a file tab that names where it goes. */
export function ConfigWell({ plan, path, t }: { plan: ConnectPlanDTO; path: string; t: V3InteropT }) {
  const { dir, file } = splitConfigPath(path || plan.config_path_hint)
  return (
    <div>
      <div className="flex items-end justify-between gap-2">
        <span
          title={path || plan.config_path_hint}
          aria-label={t('connect.configFile')}
          className="v3-filetab flex min-w-0 max-w-[78%] items-center gap-1.5 px-2.5 pb-1.5 pt-1.5 font-mono text-[10.5px]"
        >
          <FileCode2 aria-hidden="true" className="h-3 w-3 shrink-0 text-[var(--ink-3)]" />
          <span className="min-w-0 truncate text-[var(--ink-3)]">{dir}</span>
          <span className="shrink-0 font-semibold text-[var(--ink)]">{file}</span>
        </span>
        <span className="pb-1">
          <CopyButton text={plan.preview} label={t('connect.copyConfig')} testId="connect-copy-config" />
        </span>
      </div>
      <pre
        data-testid="connect-preview"
        aria-label={`${plan.format.toUpperCase()} · ${plan.transport}`}
        className="at-well max-h-72 overflow-auto rounded-[12px] rounded-tl-none p-3 font-mono text-[11px] leading-relaxed text-[var(--ink)]"
      >
        {plan.preview}
      </pre>
      <p className="at-caption mt-1.5">
        {plan.exists ? t('connect.existing', { name: plan.backup_hint ?? '.bak' }) : t('connect.fresh')}
      </p>
    </div>
  )
}

/** Hosts without a config file (Doubao): numbered steps, each value copied on its own and ticked off. */
export function FormFieldSheet({ plan, t }: { plan: ConnectPlanDTO; t: V3InteropT }) {
  const fields = plan.print_form_fields ?? []
  const [copied, setCopied] = useState<ReadonlySet<string>>(() => new Set())
  const done = fields.filter((f) => copied.has(f.key)).length
  const allDone = fields.length > 0 && done === fields.length
  return (
    <div data-testid="connect-form-sheet" className="at-paper overflow-hidden rounded-[12px] border border-[var(--line)] bg-[var(--bg-surface)]">
      <div className="space-y-1.5 px-3 pb-2.5 pt-3">
        <div className="flex items-center justify-between gap-2">
          <span className="at-kicker">{t('connect.formTitle')}</span>
          <span data-testid="connect-form-progress" aria-live="polite" className="at-folio">
            {t('connect.formProgress', { done, total: fields.length })}
          </span>
        </div>
        <p className="at-caption">{allDone ? t('connect.formAllDone') : t('connect.formHint')}</p>
        <div aria-hidden="true" className="h-[3px] overflow-hidden rounded-full bg-[var(--bg-well)]">
          <div
            className="v3-progress h-full rounded-full bg-[var(--ok)]"
            style={{ '--v3-progress': fields.length ? done / fields.length : 0 } as CSSProperties}
          />
        </div>
      </div>
      <ol className="l8-ai-ledger">
        {fields.map((f, idx) => {
          const isDone = copied.has(f.key)
          return (
            <li
              key={f.key}
              data-testid={`connect-form-field-${f.key}`}
              data-copied={isDone}
              style={{ '--v3-i': idx } as CSSProperties}
              className="v3-rise flex items-start gap-2.5 px-3 py-2"
            >
              <span
                aria-hidden="true"
                className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full font-mono text-[10px] font-semibold ${
                  isDone ? 'v3-pop bg-[var(--ok)] text-[var(--bg-surface)]' : 'v3-keycap'
                }`}
              >
                {isDone ? <Check className="h-3 w-3" /> : idx + 1}
              </span>
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="text-[11px] font-medium text-[var(--ink-2)]">
                  {f.label}
                  {f.required && <span className="sr-only"> ({t('connect.required')})</span>}
                  {f.required && (
                    <span aria-hidden="true" className="text-[var(--danger)]">
                      {' '}
                      *
                    </span>
                  )}
                  {isDone && <span className="sr-only"> · {t('connect.stepCopied')}</span>}
                </div>
                <div className="break-all font-mono text-[11px] text-[var(--ink)]">{f.value}</div>
                {f.hint && <div className="at-caption">{f.hint}</div>}
              </div>
              <CopyButton
                text={f.value}
                testId={`connect-form-copy-${f.key}`}
                variant="ghost"
                onCopied={() => setCopied((prev) => new Set(prev).add(f.key))}
              />
            </li>
          )
        })}
      </ol>
    </div>
  )
}
