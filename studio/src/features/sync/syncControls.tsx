import { useId, type InputHTMLAttributes, type ReactNode } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Field as UiField, Input, PasswordInput } from '../../components/ui/Input'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'

export const inputClass =
  'weft-field h-8 w-full min-w-0 rounded-[var(--radius-control,10px)] px-2.5 text-xs'
export const cardClass =
  'min-w-0 space-y-3.5 rounded-[var(--radius-card,14px)] border border-[var(--line)] bg-[var(--bg-surface)] p-4 sm:p-5 shadow-[var(--specular-top),var(--shadow-card)]'
export const metaClass = 'break-words text-xs text-[var(--ink-2)]'

export function StatusDot({
  tone,
  label,
  className = '',
}: {
  tone: 'ok' | 'danger' | 'signal' | 'neutral'
  label: ReactNode
  className?: string
}) {
  const textTone =
    tone === 'ok'
      ? 'text-[var(--ok)]'
      : tone === 'danger'
        ? 'text-[var(--danger)]'
        : tone === 'signal'
          ? 'text-[var(--signal)]'
          : 'text-[var(--ink-3)]'
  const dotTone = tone === 'neutral' ? 'bg-[var(--ink-3)]' : 'bg-current'
  return (
    <span
      className={`inline-flex items-center gap-1.5 text-[11px] font-medium ${textTone} ${className}`.trim()}
    >
      <span aria-hidden="true" className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotTone}`} />
      <span>{label}</span>
    </span>
  )
}

export function Card({
  title,
  subtitle,
  action,
  children,
}: {
  title: string
  subtitle?: string
  action?: ReactNode
  children: ReactNode
}) {
  return (
    <section aria-label={title} className={cardClass}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold tracking-tight text-[var(--ink)]">{title}</h2>
          {subtitle && <p className="mt-0.5 text-xs text-[var(--ink-2)]">{subtitle}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  )
}

export function Field({
  label,
  hint,
  mono,
  trailing,
  wrapperClassName = 'flex-1 min-w-0',
  type,
  id,
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> & {
  label: string
  hint?: ReactNode
  mono?: boolean
  trailing?: ReactNode
  wrapperClassName?: string
}) {
  const autoId = useId()
  const fieldId = id ?? autoId
  return (
    <UiField label={label} htmlFor={fieldId} hint={hint} className={wrapperClassName}>
      {type === 'password' ? (
        <PasswordInput id={fieldId} mono={mono} {...props} />
      ) : (
        <Input id={fieldId} type={type} mono={mono} trailing={trailing} {...props} />
      )}
    </UiField>
  )
}

export function QueryMessage({ error }: { error?: Error | null }) {
  const { t } = useI18n()
  return (
    <p role={error ? 'alert' : 'status'} className={metaClass}>
      {error ? t('sync.dataUnavailable') : t('common.loading')}
    </p>
  )
}

export function useSyncAction(mutationKey?: readonly string[]) {
  const toast = useUIStore((s) => s.pushToast)
  const { t } = useI18n()
  return useMutation({
    mutationKey,
    gcTime: 0,
    mutationFn: (action: () => Promise<string | void>) => action(),
    onSuccess: (title) => {
      if (title) toast({ tone: 'success', title })
    },
    onError: () => toast({ tone: 'error', title: t('common.actionFailed') }),
  })
}

export function httpUrl(raw: string): URL | null {
  try {
    const url = new URL(raw)
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url : null
  } catch {
    return null
  }
}

export function httpEndpoint(raw: string): URL | null {
  const url = httpUrl(raw)
  return url && url.pathname === '/' && !url.search && !url.hash ? url : null
}
