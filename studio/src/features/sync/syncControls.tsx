import { useId, type InputHTMLAttributes, type ReactNode } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Field as UiField, Input, PasswordInput } from '../../components/ui/Input'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'

export function Field({ label, hint, mono, trailing, wrapperClassName = 'flex-1 min-w-0', type, id, ...props }: Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> & {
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
      {type === 'password' ? <PasswordInput id={fieldId} mono={mono} {...props} /> : <Input id={fieldId} type={type} mono={mono} trailing={trailing} {...props} />}
    </UiField>
  )
}

/** Still loading, or it could not be loaded. */
export function QueryMessage({ error }: { error?: Error | null }) {
  const { t } = useI18n()
  return <p role={error ? 'alert' : 'status'} className="weft-part-none">{error ? t('sync.dataUnavailable') : t('common.loading')}</p>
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
