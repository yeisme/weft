import type { InputHTMLAttributes, ReactNode } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'

export const inputClass =
  'w-full min-w-0 rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--ink)] focus-visible:outline-[var(--signal)]'
export const cardClass =
  'min-w-0 space-y-3 rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)] p-4 shadow-[var(--shadow-card)]'
export const metaClass = 'break-words text-xs text-[var(--ink-2)]'

export function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className={cardClass}>
      <h2 className="text-sm font-semibold">{title}</h2>
      {children}
    </section>
  )
}

export function Field({
  label,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  return (
    <label className="grid min-w-0 gap-1 text-xs text-[var(--ink-2)]">
      {label}
      <input className={inputClass} {...props} />
    </label>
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
