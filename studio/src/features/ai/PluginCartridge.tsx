import { ChevronRight, PenLine } from 'lucide-react'
import type { PluginInfoDTO } from '../../api/endpoints/v3Interop'
import { Switch } from '../../components/ui/Switch'
import { useI18n } from '../../i18n'
import type { V3InteropT } from '../../i18n/v3InteropCopy'
import { CopyButton } from './V3Primitives'
import { PLUGIN_DIR_HINT, PLUGIN_MANIFEST_SKELETON } from './v3InteropModel'

type Words = [zh: string, en: string]
/** The five things `yeisme.plugin-interop.v1` lets a plugin do, in the order of the contract. */
const CAPABILITIES: Record<string, Words> = {
  importer: ['导入', 'imports'],
  enricher: ['补充信息', 'adds details'],
  linter: ['检查', 'checks'],
  exporter: ['导出', 'exports'],
  view: ['加一个界面', 'adds a view'],
}
const PERMISSIONS: Record<string, Words> = { 'vault:read': ['读素材', 'read your library'], 'vault:write': ['改素材', 'change your library'] }
const RUNTIMES: Record<string, Words> = {
  builtin: ['内置', 'built in'],
  'stdio-jsonrpc': ['单独的进程', 'its own process'],
  'out-of-process-worker': ['单独的进程', 'its own process'],
  'wazero-wasm': ['WASM 沙箱', 'WASM sandbox'],
}

/** One plugin on a line: what it is, what it does and asks for, and whether it is on. */
export function PluginLine({ plugin, busy, t, onToggle }: { plugin: PluginInfoDTO; busy: boolean; t: V3InteropT; onToggle: (enabled: boolean) => void }) {
  const zh = useI18n().locale === 'zh-CN'
  const word = (words: Record<string, Words>, key: string) => words[key]?.[zh ? 0 : 1] ?? key
  const sep = zh ? '、' : ', '
  const declared = plugin.capabilities ?? []
  const can = [...Object.keys(CAPABILITIES).filter((c) => declared.includes(c)), ...declared.filter((c) => !(c in CAPABILITIES))]
  const permissions = plugin.permissions ?? []
  const env = plugin.env_allowlist ?? []
  return (
    <div className="weft-line" data-tall="" data-still="" data-testid={`plugin-row-${plugin.id}`} data-enabled={plugin.enabled}>
      <div className="weft-line-words">
        <b>{plugin.name}<em>v{plugin.version}</em>{!plugin.valid && <em data-tone="bad">{t('plugins.invalid')}</em>}</b>
        {plugin.description && <small data-wrap="">{plugin.description}</small>}
        {(can.length > 0 || permissions.length > 0) && (
          <small data-wrap="">
            {can.length > 0 && <>{t('plugins.capabilities')}{zh ? '：' : ': '}{can.map((c, i) => <span key={c}>{i > 0 && sep}<span data-capability={c}>{word(CAPABILITIES, c)}</span></span>)}</>}
            {can.length > 0 && permissions.length > 0 && ' · '}
            {permissions.length > 0 && `${t('plugins.permissions')}${zh ? '：' : ': '}${permissions.map((p) => word(PERMISSIONS, p)).join(sep)}`}
          </small>
        )}
        {env.length > 0 && <small data-wrap="">{t('plugins.env')}{zh ? '：' : ': '}<span className="font-mono">{env.join(sep)}</span></small>}
        {!plugin.valid && plugin.validation_error && <small data-wrap="" data-tone="bad">{plugin.validation_error.replace(/^[A-Z][A-Z_]+:\s*/, '')}</small>}
        <small data-wrap="">{[word(RUNTIMES, plugin.runtime), plugin.license].filter(Boolean).join(' · ')} · <span className="break-all font-mono">{plugin.source}</span></small>
      </div>
      <Switch checked={plugin.enabled} disabled={!plugin.valid || busy} onCheckedChange={onToggle} ariaLabel={t('plugins.toggleAria', { name: plugin.name })} dataTestId={`plugin-toggle-${plugin.id}`} />
    </div>
  )
}

/** How to write one: where it goes and what to put there. */
export function PluginTemplate({ testId, t }: { testId: string; t: V3InteropT }) {
  const zh = useI18n().locale === 'zh-CN'
  const steps = [t('plugins.step1'), t('plugins.step2'), t('plugins.step3')]
  return (
    <div data-testid={testId}>
      {testId === 'plugins-empty' && <p className="weft-part-none">{t('plugins.emptyTitle')}</p>}
      <details className="weft-opens">
        <summary className="weft-more"><PenLine size={14} aria-hidden="true" />{zh ? '自己写一个插件' : 'Write your own'}<ChevronRight size={14} aria-hidden="true" /></summary>
        <div className="weft-opened">
          <ol className="weft-steps">
            {steps.map((step, i) => <li key={step}><b>{i + 1}</b><span>{step}{i === 0 && <code className="block break-all font-mono text-[12px] text-[var(--ink-3)]">{PLUGIN_DIR_HINT}</code>}</span></li>)}
          </ol>
          <div className="weft-path-bar">
            <span className="weft-path"><span>weft-plugin.json</span></span>
            <CopyButton text={PLUGIN_MANIFEST_SKELETON} label={t('plugins.copyManifest')} testId="plugins-copy-manifest" />
          </div>
          <pre className="weft-snippet">{PLUGIN_MANIFEST_SKELETON}</pre>
        </div>
      </details>
    </div>
  )
}
