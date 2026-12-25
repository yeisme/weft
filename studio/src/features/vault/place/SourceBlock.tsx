import { ArrowUpRight, RefreshCw } from 'lucide-react'
import type { AssetDTO } from '../../../api/types.gen'
import { formatActionError } from '../../../api/errorMessage'
import { host } from '../../../host'
import { useI18n } from '../../../i18n'
import { useUIStore } from '../../../state/ui'
import { extractDomain } from '../cardHelpers'

/** Where it was taken from: the site, and the path below it. */
export function SourceBlock({ asset, readOnly, busy, onRefresh }: { asset: AssetDTO; readOnly: boolean; busy: boolean; onRefresh: () => void }) {
  const { t } = useI18n()
  const url = asset.source_url
  if (!url) return null
  const site = extractDomain(url, asset.source_label)
  const path = url.replace(/^[a-z]+:\/\/[^/]+/i, '')
  const open = () => void host.openExternal(url).catch((err: unknown) => useUIStore.getState().pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) }))
  return (
    <section>
      <h3>
        {t('inspector.source')}
        {!readOnly && <button type="button" className="weft-icon-btn" data-size="sm" data-testid="asset-inspector-refresh-url-btn" disabled={busy} aria-label={t('inspector.refreshUrl')} title={t('inspector.refreshUrl')} onClick={onRefresh}><RefreshCw size={13} strokeWidth={1.9} /></button>}
      </h3>
      <button type="button" className="weft-source" title={url} onClick={open}>
        <i aria-hidden="true">{site.replace(/^www\./, '').charAt(0).toUpperCase()}</i>
        <span className="min-w-0"><b>{site}</b>{path.length > 1 && <small>{decode(path)}</small>}</span>
        <ArrowUpRight size={15} strokeWidth={1.9} aria-hidden="true" />
      </button>
    </section>
  )
}

function decode(path: string) {
  try { return decodeURI(path) } catch { return path }
}
