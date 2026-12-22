import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { RefreshCw } from 'lucide-react'
import { listPlugins, reloadPlugins, togglePlugin, v3InteropQueryKeys, type PluginsListDTO } from '../../api/endpoints/v3Interop'
import { formatActionError } from '../../api/errorMessage'
import { Button } from '../../components/ui/Button'
import { PartialDataNotice } from '../../components/ui/PartialDataNotice'
import { Skeleton } from '../../components/ui/Skeleton'
import { useV3InteropT } from '../../i18n/v3InteropCopy'
import { useUIStore } from '../../state/ui'
import { PluginCartridge, PluginSlotEmpty, PluginSlotSpare } from './PluginCartridge'
import { StyleGuideShelf } from './StyleGuideShelf'
import { SectionHead } from './V3Primitives'
import './v3InteropCraft.css'

/**
 * `/ai?tab=extensions`: a rack of L3 sandboxed plugins (`weft-plugin.json`, yeisme.plugin-interop.v1)
 * above the gallery of L1 style-guide specimens. Both run the full width: the rack is short and the
 * gallery long, so side by side one column would always stand empty. After the last cartridge there is
 * always a spare slot with the manifest template. A hot reload runs a light along the section rule and
 * re-seats every cartridge.
 */
export function PluginsPacksPanel() {
  const t = useV3InteropT()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
  const [reloadGen, setReloadGen] = useState(0)
  const pluginsQuery = useQuery({
    queryKey: v3InteropQueryKeys.plugins,
    queryFn: ({ signal }) => listPlugins(signal),
    retry: false,
  })
  const plugins = pluginsQuery.data?.plugins ?? []

  const reloadMut = useMutation({
    mutationFn: reloadPlugins,
    onSuccess: (res) => {
      qc.setQueryData<PluginsListDTO>(v3InteropQueryKeys.plugins, {
        plugins: res.plugins ?? [],
        packs: res.packs ?? [],
        style_guides: res.style_guides ?? [],
      })
      void qc.invalidateQueries({ queryKey: ['v3-packs'] })
      setReloadGen((n) => n + 1)
      pushToast({ tone: 'success', title: t('plugins.reloaded', { count: res.plugins?.length ?? 0 }) })
    },
    onError: (err) => pushToast({ tone: 'error', ...formatActionError(err, t('plugins.reloadFailed')) }),
  })

  const toggleMut = useMutation({
    mutationFn: (vars: { id: string; enabled: boolean }) => togglePlugin(vars.id, vars.enabled),
    onSuccess: ({ plugin }) => {
      qc.setQueryData<PluginsListDTO>(v3InteropQueryKeys.plugins, (prev) =>
        prev ? { ...prev, plugins: prev.plugins.map((p) => (p.id === plugin.id ? plugin : p)) } : prev,
      )
      const key = plugin.enabled ? 'plugins.enabledToast' : 'plugins.disabledToast'
      pushToast({ tone: 'success', title: t(key, { name: plugin.name }) })
    },
    onError: (err) => pushToast({ tone: 'error', ...formatActionError(err, t('plugins.toggleFailed')) }),
  })

  return (
    <div data-testid="plugins-packs-panel" className="@container">
      <div className="space-y-4">
        <section
          data-testid="plugins-section"
          className="l8-ai-module min-w-0 space-y-3 rounded-[var(--radius-card)] border border-[var(--line)] bg-[var(--bg-surface)] p-4"
        >
          <SectionHead
            kicker={t('plugins.kicker')}
            title={t('plugins.title')}
            standfirst={t('plugins.standfirst')}
            actions={
              <Button size="xs" data-testid="plugins-reload" disabled={reloadMut.isPending} onClick={() => reloadMut.mutate()}>
                <RefreshCw className={`h-3 w-3 ${reloadMut.isPending ? 'motion-safe:animate-spin' : ''}`} />
                <span>{t('plugins.reload')}</span>
              </Button>
            }
          />
          <span aria-hidden="true" data-active={reloadMut.isPending} className="v3-sweep block h-px bg-[var(--line)]" />
          {pluginsQuery.isError && (
            <PartialDataNotice
              testId="plugins-error"
              body={t('common.unavailable')}
              retryLabel={t('common.retry')}
              onRetry={() => void pluginsQuery.refetch()}
            />
          )}
          {pluginsQuery.isLoading ? (
            <Skeleton shape="block" h={160} radius={12} />
          ) : plugins.length === 0 ? (
            !pluginsQuery.isError && <PluginSlotEmpty key={reloadGen} t={t} />
          ) : (
            <ul key={reloadGen} className="grid grid-cols-1 gap-2.5 @min-[720px]:grid-cols-2 @min-[1080px]:grid-cols-3">
              {plugins.map((p, idx) => (
                <PluginCartridge
                  key={p.id}
                  plugin={p}
                  index={idx}
                  busy={toggleMut.isPending && toggleMut.variables?.id === p.id}
                  t={t}
                  onToggle={(enabled) => toggleMut.mutate({ id: p.id, enabled })}
                />
              ))}
              <PluginSlotSpare installed={plugins.length} t={t} />
            </ul>
          )}
        </section>
        <StyleGuideShelf allGuides={pluginsQuery.data?.style_guides ?? []} packs={pluginsQuery.data?.packs ?? []} />
      </div>
    </div>
  )
}
