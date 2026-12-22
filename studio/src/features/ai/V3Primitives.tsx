import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Check, Copy } from 'lucide-react'
import { formatActionError } from '../../api/errorMessage'
import { Button, type ButtonSize, type ButtonVariant } from '../../components/ui/Button'
import { host } from '../../host'
import { useV3InteropT } from '../../i18n/v3InteropCopy'
import { useUIStore } from '../../state/ui'
import { LED_TONE_CLASS, type LedState } from './v3InteropModel'

/** Small shared pieces of the V3 interop surfaces. Styles live in `v3InteropCraft.css`. */

export function SectionHead({
  kicker,
  title,
  standfirst,
  actions,
  as: Heading = 'h3',
}: {
  kicker: ReactNode
  title: ReactNode
  standfirst?: ReactNode
  actions?: ReactNode
  as?: 'h2' | 'h3' | 'h4'
}) {
  return (
    <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
      <div className="min-w-0 max-w-[62ch] space-y-1">
        <div className="at-kicker">{kicker}</div>
        <Heading className="at-title text-[15px]">{title}</Heading>
        {standfirst && <p className="at-caption">{standfirst}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-1.5">{actions}</div>}
    </header>
  )
}

export interface FilterChipOption<T extends string> {
  value: T
  label: ReactNode
  count?: number
}

/** Wrapping toggle chips (`aria-pressed`) for filters that must fit narrow columns. */
export function FilterChips<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
  testIdPrefix,
}: {
  value: T
  options: readonly FilterChipOption<T>[]
  onChange: (next: T) => void
  ariaLabel: string
  testIdPrefix: string
}) {
  return (
    <div role="group" aria-label={ariaLabel} className="flex flex-wrap items-center gap-1.5">
      {options.map((opt) => {
        const active = opt.value === value
        return (
          <button
            key={opt.value}
            type="button"
            aria-pressed={active}
            data-testid={`${testIdPrefix}-${opt.value}`}
            onClick={() => onChange(opt.value)}
            className={`v3-tint inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-medium ${
              active
                ? 'at-paper border-[var(--line-strong)] bg-[var(--bg-elevated)] text-[var(--ink)]'
                : 'border-[var(--line)] bg-transparent text-[var(--ink-2)]'
            }`}
          >
            <span>{opt.label}</span>
            {opt.count !== undefined && (
              <span className={`at-folio text-[10px] ${active ? 'text-[var(--ink-2)]' : ''}`}>{opt.count}</span>
            )}
          </button>
        )
      })}
    </div>
  )
}

export function StatusLed({ state, label, replayKey }: { state: LedState; label?: string; replayKey?: string }) {
  return (
    <span
      key={replayKey}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      data-state={state}
      className={`v3-led ${LED_TONE_CLASS[state]}`}
    />
  )
}

/** Copies text through the host bridge and flips to a check mark for a moment. */
export function CopyButton({
  text,
  label,
  testId,
  size = 'xs',
  variant = 'secondary',
  onCopied,
  className = '',
}: {
  text: string
  label?: string
  testId?: string
  size?: ButtonSize
  variant?: ButtonVariant
  onCopied?: () => void
  className?: string
}) {
  const t = useV3InteropT()
  const pushToast = useUIStore((s) => s.pushToast)
  const [copied, setCopied] = useState(false)
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current), [])

  const copy = async () => {
    try {
      await host.copyText(text)
      setCopied(true)
      onCopied?.()
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => setCopied(false), 1600)
    } catch (err) {
      pushToast({ tone: 'error', ...formatActionError(err, t('common.copyFailed')) })
    }
  }

  return (
    <Button
      size={size}
      variant={variant}
      data-testid={testId}
      aria-label={label ? undefined : t('common.copy')}
      disabled={!text}
      onClick={() => void copy()}
      className={className}
    >
      {copied ? <Check className="h-3 w-3 text-[var(--ok)]" /> : <Copy className="h-3 w-3" />}
      {label !== undefined && <span>{copied ? t('common.copied') : label}</span>}
    </Button>
  )
}
