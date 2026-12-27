import { useId, useRef, useState, type KeyboardEvent } from 'react'
import { AlertCircle, Check, Copy, Download } from 'lucide-react'
import { formatActionError } from '../../api/errorMessage'
import type { ShareExportVisibility } from '../../api/endpoints/shareExports'
import type { CreatorProjectDTO } from '../../api/types.gen'
import { Say } from '../../components/page/Part'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'
import '../share/delivery.css'
import { auditWords, VISIBILITIES, visibilityHelp, visibilityName } from '../share/shareWords'
import { useShareExport, type ExportedShare } from '../share/useShareExport'
import { fileSize } from '../vault/FileCover'

interface ShareExportPanelProps {
  project: CreatorProjectDTO
  readOnly: boolean
  onClose: () => void
  onShowSent?: () => void
  onOpenBuild?: () => void
}

/** The sheet one work goes out from: who may see it, what goes along, and afterwards what was written. */
export function ShareExportPanel({ project, readOnly, onClose, onShowSent, onOpenBuild }: ShareExportPanelProps) {
  const { t, locale } = useI18n()
  const zh = locale === 'zh-CN'
  const id = useId()
  const group = useRef<HTMLDivElement>(null)
  const [visibility, setVisibility] = useState<ShareExportVisibility>('unlisted')
  const { audit, busy, phase, error, result, run, reset } = useShareExport(project, visibility)
  const check = audit.data
  const failed = error ? formatActionError(error, t('common.actionFailed')) : null
  const blocked = readOnly || busy || check?.ready !== true

  const choose = (value: ShareExportVisibility) => { setVisibility(value); reset() }
  const onKeyDown = (e: KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]
    if (!step || busy) return
    e.preventDefault()
    const next = (VISIBILITIES.indexOf(visibility) + step + VISIBILITIES.length) % VISIBILITIES.length
    choose(VISIBILITIES[next])
    group.current?.querySelectorAll<HTMLElement>('[role="radio"]')[next]?.focus()
  }
  const missing = (check?.warnings ?? []).map((warning) => auditWords(warning, zh)).filter(Boolean)

  return (
    <Modal open onClose={onClose} title={zh ? `导出《${project.title}》` : `Export “${project.title}”`} widthClass="max-w-md">
      <div className="grid gap-4" data-testid="share-export-panel">
        {!result && (
          <>
            <div ref={group} role="radiogroup" aria-label={t('monetize.shareVisibility')} className="weft-audience" onKeyDown={onKeyDown}>
              {VISIBILITIES.map((value) => (
                <button key={value} type="button" role="radio" aria-checked={value === visibility} tabIndex={value === visibility ? 0 : -1} disabled={busy} data-testid={`share-visibility-${value}`}
                  aria-labelledby={`${id}-${value}`} aria-describedby={`${id}-${value}-help`} onClick={() => { if (value !== visibility) choose(value) }}>
                  <i aria-hidden="true" />
                  <span><b id={`${id}-${value}`}>{visibilityName(t, value)}</b><small id={`${id}-${value}-help`}>{visibilityHelp(value, zh)}</small></span>
                </button>
              ))}
            </div>
            {audit.isError ? (
              <Say tone="bad" role="alert" testId="share-audit-error" icon={<AlertCircle size={15} />}>
                <span className="min-w-0 flex-1">{formatActionError(audit.error, t('common.actionFailed')).description ?? t('common.actionFailed')}</span>
                <button type="button" className="weft-tool" onClick={() => void audit.refetch()}>{t('monetize.retry')}</button>
              </Say>
            ) : !check ? (
              <Say role="status">{zh ? '正在检查能带上什么…' : 'Checking what can go along…'}</Say>
            ) : (
              <Say tone={check.ready ? 'good' : 'warn'} testId="share-audit" icon={check.ready ? <Check size={15} /> : <AlertCircle size={15} />}>
                <span className="min-w-0 flex-1">
                  {check.ready
                    ? (zh ? `带上 ${check.eligible_count} 件素材，${fileSize(check.total_bytes)}` : `${check.eligible_count} ${check.eligible_count === 1 ? 'asset goes' : 'assets go'} along, ${fileSize(check.total_bytes)}`)
                    : missing.length > 0 ? (zh ? `还不能导出，还差：${missing.join('、')}` : `Not ready yet. Still needs: ${missing.join(', ')}`) : t('monetize.shareAuditBlocked')}
                  {(check.excluded_count ?? 0) > 0 && (zh ? `。${check.excluded_count} 件私密或受限的不带` : `. ${check.excluded_count} private or restricted left out`)}
                  {check.ready && missing.map((line) => <span key={line} className="block">{line}</span>)}
                </span>
                {!check.ready && onOpenBuild && <button type="button" className="weft-tool" onClick={onOpenBuild}>{zh ? '打开正文' : 'Open the document'}</button>}
              </Say>
            )}
          </>
        )}

        {failed && <Say tone="bad" role="alert" testId="share-export-error" icon={<AlertCircle size={15} />}>{[failed.title, failed.description].filter(Boolean).join(' ')}</Say>}
        {result && <Exported result={result} zh={zh} onShowSent={onShowSent} />}
        {readOnly && <Say>{zh ? '现在是只读模式，不能导出。' : 'Read-only mode: nothing can be exported.'}</Say>}

        <div className="flex flex-wrap items-center justify-end gap-2">
          {busy && <span role="status" className="mr-auto text-[12px] text-[var(--ink-3)]">{phase === 'packed' || phase === 'completed' ? (zh ? '正在写文件…' : 'Writing the file…') : (zh ? '正在打包…' : 'Packing…')}</span>}
          {result ? (
            <>
              <Button variant="ghost" data-testid="share-export-again" loading={busy} disabled={blocked} onClick={() => void run()}>{zh ? '再导出一版' : 'Export again'}</Button>
              <Button variant="primary" onClick={onClose}>{zh ? '完成' : 'Done'}</Button>
            </>
          ) : (
            <>
              <Button variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
              <Button variant="primary" loading={busy} disabled={blocked} onClick={() => void run()}>{!busy && <Download size={14} />}{t('common.export')}</Button>
            </>
          )}
        </div>
      </div>
    </Modal>
  )
}

/** What was written, the code that opens it if one was made, and what to do with both. */
function Exported({ result, zh, onShowSent }: { result: ExportedShare; zh: boolean; onShowSent?: () => void }) {
  const { t } = useI18n()
  const [copied, setCopied] = useState(false)
  const sealed = result.visibility === 'sealed'
  const facts: [string, string][] = [
    [zh ? '文件' : 'File', result.fileName],
    [zh ? '大小' : 'Size', fileSize(result.bytes)],
    ...(result.sha256 ? [[zh ? '校验' : 'Checksum', `SHA-256 ${result.sha256.slice(0, 12)}`] as [string, string]] : []),
  ]
  const copy = async (code: string) => {
    try {
      await host.copyText(code)
      setCopied(true)
    } catch (err) {
      useUIStore.getState().pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
    }
  }
  return (
    <div role="status" data-testid="share-export-summary" className="grid gap-2">
      <p className="text-[14px] leading-[21px] font-semibold text-[var(--ink)]">{t('monetize.shareExported')} · {result.version} · {visibilityName(t, result.visibility)}</p>
      <dl className="weft-pairs">
        {facts.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}
      </dl>
      {result.accessCode && (
        <div className="weft-access-code" data-testid="share-export-code">
          <code>{result.accessCode}</code>
          <button type="button" className="weft-tool" onClick={() => void copy(result.accessCode!)}>{copied ? <Check size={14} /> : <Copy size={14} />}<span>{copied ? t('common.copied') : zh ? '复制访问码' : 'Copy code'}</span></button>
          <p>{zh ? '这个码只在这次打开 Weft 时看得到，现在就存好。' : 'The code can only be read until Weft is closed. Keep it now.'}</p>
        </div>
      )}
      <p className="text-[13px] leading-5 text-pretty text-[var(--ink-2)]">
        {sealed
          ? (zh ? '文件和访问码分开发给对方。想做成网页，解压后整个传到 https 网站上，对方打开网页输入访问码。' : 'Send the file and the code separately. For a web page, unzip it and upload the whole folder to an https host; they open the page and type the code.')
          : (zh ? '把文件发给对方，对方在「打开别人给的」里就能看。想做成网页，解压后整个传到静态网站上。' : 'Send the file; they read it with “Open a share”. For a web page, unzip it and upload the whole folder to a static host.')}
      </p>
      {onShowSent && <button type="button" className="weft-tool -ml-3 justify-self-start" onClick={onShowSent}>{sealed ? (zh ? '管理接收人' : 'Manage recipients') : (zh ? '看看发出去的' : 'See what was sent')}</button>}
    </div>
  )
}
