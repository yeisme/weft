import { useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { Drawer } from '../../components/ui/Drawer'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'

interface JsonPayloadDrawerProps {
  open: boolean
  jsonText: string
  boundCount: number
  onClose: () => void
}

export function JsonPayloadDrawer({
  open,
  jsonText,
  boundCount,
  onClose,
}: JsonPayloadDrawerProps) {
  const { t } = useI18n()
  const pushToast = useUIStore((s) => s.pushToast)
  const [copied, setCopied] = useState(false)

  const handleCopy = async () => {
    await host.copyText(jsonText)
    setCopied(true)
    setTimeout(() => setCopied(false), 1600)
    pushToast({ tone: 'success', title: t('slots.copied') })
  }

  return (
    <Drawer
      open={open}
      onClose={onClose}
      widthClass="max-w-lg"
      title={t('kits.jsonDrawerTitle')}
      subtitle={t('kits.jsonDrawerSubtitle')}
      headerActions={
        <Button size="xs" variant="primary" onClick={() => void handleCopy()}>
          {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
          {copied ? t('slots.copied') : t('slots.copyJson')}
        </Button>
      }
    >
      <div className="space-y-3 text-xs">
        <div className="text-[11px] text-[var(--text-secondary)]">
          {t('slots.boundSummary', { count: boundCount })}
        </div>
        <pre
          data-testid="reference-bindings-json"
          className="overflow-auto rounded-2xl bg-[var(--bg-canvas)] p-4 font-mono text-[11px] leading-relaxed text-[var(--text-secondary)]"
        >
          {jsonText}
        </pre>
      </div>
    </Drawer>
  )
}
