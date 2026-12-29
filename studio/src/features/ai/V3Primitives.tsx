import { useEffect, useRef, useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { formatActionError } from '../../api/errorMessage'
import { Button, type ButtonSize, type ButtonVariant } from '../../components/ui/Button'
import { host } from '../../host'
import { useV3InteropT } from '../../i18n/v3InteropCopy'
import { useUIStore } from '../../state/ui'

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
