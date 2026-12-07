import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Clapperboard, Plus, Sparkles, Trash2 } from 'lucide-react'
import { deleteTemplateDemo } from '../../api/endpoints/demos'
import type { TemplateDemoDTO } from '../../api/types.gen'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { DemoMediaPreview } from '../templates/DemoMediaPreview'

interface SolutionDrawerDemosTabProps {
  demos: TemplateDemoDTO[]
  writeDisabled: boolean
  onAddDemo?: () => void
  onRemixDemo?: (demo: TemplateDemoDTO) => void
}

export function SolutionDrawerDemosTab({
  demos,
  writeDisabled,
  onAddDemo,
  onRemixDemo,
}: SolutionDrawerDemosTabProps) {
  const { t } = useI18n()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
  const [selectedId, setSelectedId] = useState('')
  const [deleting, setDeleting] = useState(false)

  const activeDemo = demos.find((d) => d.id === selectedId) ?? demos[0]

  const handleDelete = async (demo: TemplateDemoDTO) => {
    if (writeDisabled || demo.source !== 'vault' || deleting) return
    setDeleting(true)
    try {
      await deleteTemplateDemo(demo.id)
      void qc.invalidateQueries({ queryKey: queryKeys.templateDemosAll })
      pushToast({ tone: 'info', title: t('demos.deletedToast') })
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    } finally {
      setDeleting(false)
    }
  }

  if (demos.length === 0) {
    return (
      <div className="space-y-4 rounded-2xl bg-[var(--bg-well)] p-5 text-center text-xs">
        <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-2xl bg-[var(--amber-bg)] text-[var(--amber)]">
          <Sparkles className="h-5 w-5" />
        </div>
        <div className="space-y-1">
          <div className="font-semibold text-[var(--text-primary)]">{t('demos.emptyTitle')}</div>
          <p className="text-[11px] leading-relaxed text-[var(--text-secondary)]">
            {t('demos.emptyDesc')}
          </p>
        </div>
        {onAddDemo && !writeDisabled && (
          <Button variant="primary" size="sm" data-testid="drawer-add-demo-btn" onClick={onAddDemo}>
            <Plus className="h-3.5 w-3.5" />
            <span>{t('demos.addDemo')}</span>
          </Button>
        )}
      </div>
    )
  }

  const varEntries = Object.entries(activeDemo.variables_json ?? {})

  return (
    <div data-testid="drawer-demos-tab" className="space-y-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {demos.map((demo) => (
            <button
              key={demo.id}
              type="button"
              onClick={() => setSelectedId(demo.id)}
              className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                demo.id === activeDemo.id
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                  : 'bg-[var(--bg-well)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {demo.title}
            </button>
          ))}
        </div>
        {onAddDemo && !writeDisabled && (
          <Button variant="secondary" size="xs" data-testid="drawer-add-demo-btn" onClick={onAddDemo}>
            <Plus className="h-3 w-3" />
            <span>{t('demos.addDemo')}</span>
          </Button>
        )}
      </div>

      <DemoMediaPreview demo={activeDemo} mode="stage" />

      <div className="space-y-2 rounded-2xl bg-[var(--bg-well)] p-3.5">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="font-semibold text-[var(--text-primary)]">{activeDemo.title}</div>
            {activeDemo.summary && (
              <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                {activeDemo.summary}
              </p>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {activeDemo.target_model && (
              <Badge tone="amber" className="font-mono uppercase">
                {activeDemo.target_model}
              </Badge>
            )}
            <Badge tone="neutral" className="font-mono uppercase">
              {activeDemo.source}
            </Badge>
          </div>
        </div>

        {varEntries.length > 0 && (
          <div className="space-y-1.5 border-t border-[var(--border-hairline)] pt-2.5">
            <div className="text-[10px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
              {t('demos.variablesSnapshot')}
            </div>
            <div className="space-y-1">
              {varEntries.map(([k, v]) => (
                <div
                  key={k}
                  className="flex items-start justify-between gap-2 rounded-xl bg-[var(--bg-panel)] px-2.5 py-1.5 text-[11px]"
                >
                  <span className="shrink-0 font-mono text-[var(--amber)]">{`{{${k}}}`}</span>
                  <span className="truncate text-right text-[var(--text-primary)]">
                    {typeof v === 'string' ? v : JSON.stringify(v)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
          {onRemixDemo && !writeDisabled ? (
            <Button
              variant="primary"
              size="sm"
              data-testid="drawer-remix-demo-btn"
              onClick={() => onRemixDemo(activeDemo)}
            >
              <Clapperboard className="h-3.5 w-3.5" />
              <span>{t('demos.remixIntoDrama')}</span>
            </Button>
          ) : (
            <span />
          )}
          {activeDemo.source === 'vault' && !writeDisabled && (
            <Button
              variant="ghost"
              size="xs"
              disabled={deleting}
              className="text-[var(--danger)]"
              onClick={() => void handleDelete(activeDemo)}
            >
              <Trash2 className="h-3 w-3" />
              <span>{t('library.delete')}</span>
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}
