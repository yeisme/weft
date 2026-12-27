import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, RefreshCw } from 'lucide-react'
import { listPlugins, reloadPlugins, togglePlugin, v3InteropQueryKeys, type PluginsListDTO } from '../../api/endpoints/v3Interop'
import { formatActionError } from '../../api/errorMessage'
import { Part, Say } from '../../components/page/Part'
import { Skeleton } from '../../components/ui/Skeleton'
import { useI18n } from '../../i18n'
import { useV3InteropT } from '../../i18n/v3InteropCopy'
import { useUIStore } from '../../state/ui'
import { SettingsSection } from '../settings/SettingsSection'
import { PluginLine, PluginTemplate } from './PluginCartridge'
import { StyleGuideShelf } from './StyleGuideShelf'
import './connectPages.css'

/** Extensions: the plugins (`weft-plugin.json`), which run on their own once switched on, and the style guides. */
export function PluginsPacksPanel() {
  const t = useV3InteropT()
  const zh = useI18n().locale === 'zh-CN'
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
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
    <SettingsSection id="extensions" wide actions={
      <button type="button" className="weft-tool" data-testid="plugins-reload" aria-label={t('plugins.reload')} title={t('plugins.reload')} disabled={reloadMut.isPending} onClick={() => reloadMut.mutate()}>
        <RefreshCw size={15} className={reloadMut.isPending ? 'motion-safe:animate-spin' : ''} /><span>{t('plugins.reload')}</span>
      </button>
    }>
      <div data-testid="plugins-packs-panel">
        <Part name={zh ? '插件' : 'Plugins'} count={plugins.length || undefined} note={t('plugins.standfirst')} testId="plugins-section">
          {pluginsQuery.isError && (
            <Say tone="bad" role="status" testId="plugins-error" icon={<AlertTriangle size={15} aria-hidden="true" />}>
              <span>{t('common.unavailable')}</span>
              <button type="button" className="weft-tool" onClick={() => void pluginsQuery.refetch()}>{t('common.retry')}</button>
            </Say>
          )}
          {pluginsQuery.isLoading ? <div className="py-3" aria-busy="true"><Skeleton shape="line" lines={3} h={12} /></div> : (
            <>
              {plugins.map((p) => (
                <PluginLine key={p.id} plugin={p} t={t} busy={toggleMut.isPending && toggleMut.variables?.id === p.id} onToggle={(enabled) => toggleMut.mutate({ id: p.id, enabled })} />
              ))}
              {pluginsQuery.isSuccess && <PluginTemplate testId={plugins.length === 0 ? 'plugins-empty' : 'plugins-spare-slot'} t={t} />}
            </>
          )}
        </Part>
        <StyleGuideShelf allGuides={pluginsQuery.data?.style_guides ?? []} packs={pluginsQuery.data?.packs ?? []} />
      </div>
    </SettingsSection>
  )
}
