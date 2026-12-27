import { Fragment, useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { AlertTriangle, Check, Radio, ShieldAlert } from 'lucide-react'
import {
  checkConnectHost,
  previewConnectHost,
  v3InteropQueryKeys,
  type ConnectHostCheckDTO,
  type ConnectHostSpecDTO,
  type ConnectPlanDTO,
  type ConnectPreviewOptions,
} from '../../api/endpoints/v3Interop'
import { formatActionError } from '../../api/errorMessage'
import { Say, SetRow } from '../../components/page/Part'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { Skeleton } from '../../components/ui/Skeleton'
import { Switch } from '../../components/ui/Switch'
import { useI18n } from '../../i18n'
import { useV3InteropT, type V3InteropT } from '../../i18n/v3InteropCopy'
import { useUIStore } from '../../state/ui'
import { CopyButton } from './V3Primitives'
import { hostState, STATE_CLASS } from './hostWords'
import { splitConfigPath } from './v3InteropModel'

/** What opens under a tool: what to switch, the text to put into its file, and a check. */
export function HostDetails({ host, opts, onOpts, check, onCheck }: {
  host: ConnectHostSpecDTO
  opts: ConnectPreviewOptions
  onOpts: (next: ConnectPreviewOptions) => void
  check?: ConnectHostCheckDTO
  onCheck: (result: ConnectHostCheckDTO) => void
}) {
  const t = useV3InteropT()
  const zh = useI18n().locale === 'zh-CN'
  const pushToast = useUIStore((s) => s.pushToast)
  const preview = useQuery({
    queryKey: v3InteropQueryKeys.connectPreview(host.id, opts),
    queryFn: ({ signal }) => previewConnectHost(host.id, opts, signal),
    placeholderData: (prev) => prev,
    retry: false,
  })
  const checkMut = useMutation({
    mutationFn: () => checkConnectHost(host.id),
    onSuccess: (result) => onCheck(result),
    onError: (err) => pushToast({ tone: 'error', ...formatActionError(err, t('connect.checkFailed')) }),
  })
  const plan = preview.data
  const isForm = host.format === 'form'
  // Over HTTP the entry is only an address: no token, so the service lets it read and nothing else.
  const httpOnly = host.transport === 'http'
  const overHttp = httpOnly || Boolean(opts.http_mode)
  const readsOnly = zh ? '走 HTTP 时配置里只有网址、没带令牌，照这样它只能看，不能改。' : 'Over HTTP the entry has no token, so as copied it can look but not change anything.'
  const noToolset = zh ? '走 HTTP 时配置里只有网址，这一项不起作用。' : 'Over HTTP the entry is only an address, so this changes nothing.'
  const state = hostState(check?.status, zh)
  const facts = [
    host.category === 'domestic' ? t('connect.filterDomestic') : t('connect.filterOverseas'),
    isForm ? (zh ? '手动填写' : 'Filled in by hand') : `${host.transport} · ${host.format.toUpperCase()}`,
    host.approval_support && (zh ? '支持先确认再执行' : 'Can ask before acting'),
    host.fallback_support && (zh ? '显示不了应用时给文字' : 'Text where apps cannot show'),
  ]

  return (
    <section data-testid="connect-detail" aria-label={host.name} className="weft-opened" data-indent="">
      <p className="weft-fine">{facts.filter(Boolean).join(' · ')}</p>
      {host.id === 'dsh' && <DshSafeguard t={t} />}
      {!isForm && (
        <div>
          <SetRow name={t('connect.httpMode')} help={httpOnly ? (zh ? '它只走 HTTP。' : 'This one works over HTTP only.') : t('connect.httpModeHint')}>
            <Switch checked={httpOnly || Boolean(opts.http_mode)} disabled={httpOnly} ariaLabel={t('connect.httpMode')} dataTestId="connect-http-mode" onCheckedChange={(http_mode) => onOpts({ ...opts, http_mode })} />
          </SetRow>
          <SetRow name={t('connect.allowWrite')} help={overHttp ? readsOnly : t('connect.allowWriteHint')}>
            <Switch checked={Boolean(opts.allow_write)} ariaLabel={t('connect.allowWrite')} dataTestId="connect-allow-write" onCheckedChange={(allow_write) => onOpts({ ...opts, allow_write })} />
          </SetRow>
          <SetRow name={t('connect.toolset')} help={overHttp ? noToolset : undefined}>
            <CustomSelect value={opts.toolset ?? 'full'} onChange={(toolset) => onOpts({ ...opts, toolset })} size="sm" className="w-52" ariaLabel={t('connect.toolset')} dataTestId="connect-toolset"
              options={[
                { value: 'full', label: t('connect.toolsetFull') },
                { value: 'core', label: t('connect.toolsetCore') },
                { value: 'creator', label: t('connect.toolsetCreator') },
              ]} />
          </SetRow>
        </div>
      )}

      {preview.isError && !plan && (
        <Say tone="bad" role="status" testId="connect-preview-error" icon={<AlertTriangle size={15} aria-hidden="true" />}>
          <span>{formatActionError(preview.error, t('connect.previewFailed')).description ?? t('connect.previewFailed')}</span>
          <button type="button" className="weft-tool" onClick={() => void preview.refetch()}>{t('common.retry')}</button>
        </Say>
      )}
      {!plan && preview.isLoading && <div className="py-3" aria-busy="true"><Skeleton shape="line" lines={4} h={11} /></div>}
      {plan && (isForm || (plan.print_form_fields?.length ?? 0) > 0
        ? <FormFields plan={plan} t={t} />
        : <><ConfigText plan={plan} path={host.config_path_hint || plan.config_path_hint} t={t} />{!plan.cannot_merge && <InstallCommand host={host} opts={opts} />}</>)}

      <div className="weft-tail-line">
        <button type="button" className="weft-tool -ml-3" data-testid="connect-host-check-btn" disabled={checkMut.isPending} onClick={() => checkMut.mutate()}>
          <Radio size={14} /><span>{checkMut.isPending ? t('connect.checking') : t('connect.check')}</span>
        </button>
        <div aria-live="polite" data-testid={!checkMut.isPending && check ? 'connect-check-result' : undefined} className="min-w-0 py-1">
          {!checkMut.isPending && check && state ? (
            <>
              <p><span className={STATE_CLASS[state.tone]}>{state.word}</span> · {t('connect.protocol')} {check.protocol} · {t('connect.version')} {check.version}</p>
              {check.status !== 'ready' && <p>{check.hint}</p>}
            </>
          ) : !checkMut.isPending && <p>{t('connect.probeIdle')}</p>}
        </div>
      </div>
    </section>
  )
}

/** The same thing done by Weft itself, from a terminal: the only way that writes the tool's file, after a backup. */
function InstallCommand({ host, opts }: { host: ConnectHostSpecDTO; opts: ConnectPreviewOptions }) {
  const zh = useI18n().locale === 'zh-CN'
  const overHttp = host.transport === 'http' || Boolean(opts.http_mode)
  const command = [
    `weft connect ${host.id} --install`,
    !overHttp && opts.allow_write && '--allow-write',
    opts.http_mode && '--http',
    !overHttp && opts.toolset && opts.toolset !== 'full' && `--toolset ${opts.toolset}`,
    overHttp && /^https?:$/.test(window.location.protocol) && `--endpoint ${window.location.origin}/api/v1/mcp`,
  ].filter(Boolean).join(' ')
  return (
    <div className="pt-3">
      <p className="weft-fine">{zh ? '也可以让 Weft 自己写进去：在终端里运行下面这行，原来的文件会先备份。' : 'Or let Weft write it: run this in a terminal. The old file is backed up first.'}</p>
      <div className="weft-path-bar">
        <code data-testid="connect-command" className="min-w-0 flex-1 basis-80 font-mono text-[12px] leading-[18px] text-[var(--ink)] [overflow-wrap:anywhere]">
          {command.split(' ').map((word, i) => <Fragment key={i}>{i > 0 && ' '}<span className={word.startsWith('-') ? 'whitespace-nowrap' : undefined}>{word}</span></Fragment>)}
        </code>
        <CopyButton text={command} label={zh ? '复制命令' : 'Copy command'} testId="connect-copy-command" />
      </div>
    </div>
  )
}

/** The entry for the tool's own file, under the name of that file. What else the file holds is not shown. */
function ConfigText({ plan, path, t }: { plan: ConnectPlanDTO; path: string; t: V3InteropT }) {
  const { dir, file } = splitConfigPath(path)
  return (
    <div>
      <div className="weft-path-bar">
        <span className="weft-path" title={path}>
          <span className="sr-only">{t('connect.configFile')}: </span>
          <span>{dir}</span><b className="flex-none font-semibold text-[var(--ink)]">{file}</b>
        </span>
        <CopyButton text={plan.preview} label={t('connect.copyConfig')} testId="connect-copy-config" />
      </div>
      <pre data-testid="connect-preview" aria-label={`${plan.format.toUpperCase()} · ${plan.transport}`} className="weft-snippet">{plan.preview}</pre>
      <p className="weft-fine">{plan.cannot_merge ? t('connect.byHand') : plan.exists ? t('connect.existing', { name: plan.backup_hint ?? '.bak' }) : t('connect.fresh')}</p>
    </div>
  )
}

/** A tool without a file (Doubao): each value copied on its own, and ticked off. */
function FormFields({ plan, t }: { plan: ConnectPlanDTO; t: V3InteropT }) {
  const fields = plan.print_form_fields ?? []
  const [copied, setCopied] = useState<ReadonlySet<string>>(() => new Set())
  const done = fields.filter((f) => copied.has(f.key)).length
  const allDone = fields.length > 0 && done === fields.length
  return (
    <div data-testid="connect-form-sheet" className="pt-2">
      <p className="weft-fine">{allDone ? t('connect.formAllDone') : t('connect.formHint')}</p>
      <p data-testid="connect-form-progress" aria-live="polite" className="weft-fine pb-1.5">{t('connect.formProgress', { done, total: fields.length })}</p>
      <div className="weft-meter" data-full={allDone || undefined} aria-hidden="true"><i style={{ transform: `scaleX(${fields.length ? done / fields.length : 0})` }} /></div>
      {fields.map((f, idx) => {
        const isDone = copied.has(f.key)
        return (
          <div key={f.key} className="weft-line" data-tall="" data-still="" data-testid={`connect-form-field-${f.key}`} data-copied={isDone}>
            <span className="weft-line-sign text-[12px] tabular-nums">{isDone ? <Check size={15} className="text-[var(--ok)]" aria-hidden="true" /> : idx + 1}</span>
            <div className="weft-line-words">
              <b>{f.label}{f.required && <em>{t('connect.required')}</em>}{isDone && <span className="sr-only"> · {t('connect.stepCopied')}</span>}</b>
              <small data-wrap="" className="break-all font-mono">{f.value}</small>
              {f.hint && <small data-wrap="">{f.hint}</small>}
            </div>
            <CopyButton text={f.value} testId={`connect-form-copy-${f.key}`} variant="ghost" onCopied={() => setCopied((prev) => new Set(prev).add(f.key))} />
          </div>
        )
      })}
    </div>
  )
}

/** DSH keeps four profiles and only the web one takes Weft. */
function DshSafeguard({ t }: { t: V3InteropT }) {
  const zh = useI18n().locale === 'zh-CN'
  const profile = (name: string, what: string) => <span data-testid={`connect-dsh-profile-${name}`}>{name}<span className="sr-only"> ({what})</span></span>
  return (
    <div data-testid="connect-dsh-safeguard" role="note" className="py-2">
      <Say tone="warn" icon={<ShieldAlert size={15} aria-hidden="true" />}>
        <span className="break-words"><b className="font-semibold text-[var(--ink)]">{t('connect.dshTitle')}</b>{zh ? '：' : ': '}{t('connect.dshBody')}</span>
      </Say>
      <p className="weft-fine mt-1 pl-6">
        {zh ? '要改的：' : 'Changes: '}{profile('web', t('connect.dshWrites'))}
        {zh ? '。不动的：' : '. Left alone: '}
        {['acp', 'console', 'headless'].map((name, i) => <Fragment key={name}>{i > 0 && (zh ? '、' : ', ')}{profile(name, t('connect.dshLocked'))}</Fragment>)}
      </p>
    </div>
  )
}
