import { useEffect, useId, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ExternalLink, Pause, Play, Plus, Trash2 } from 'lucide-react'
import { formatActionError } from '../../api/errorMessage'
import { createProjectShare, deleteProjectShare, listProjectShares, patchProjectShare, type ProjectShareDTO } from '../../api/endpoints/shares'
import { Say, SetRow } from '../../components/page/Part'
import { Question } from '../../components/page/Question'
import { Button } from '../../components/ui/Button'
import { ContextMenu, useContextMenu, type ContextMenuItem } from '../../components/ui/ContextMenu'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { Input } from '../../components/ui/Input'
import { Modal } from '../../components/ui/Modal'
import { Skeleton } from '../../components/ui/Skeleton'
import { Switch } from '../../components/ui/Switch'
import { useI18n } from '../../i18n'
import { addressOf, expired, ShareLinkRow } from './ShareLinkRow'
import { onlyHere } from './shareWords'
import './links.css'

interface BuildShareModalProps {
  open: boolean
  projectId: string
  projectTitle: string
  /** Whether there is another language to choose. */
  translated?: boolean
  readOnly?: boolean
  /** Opens the ways to take the document out: the one that is left where a link leads nowhere for others. */
  onExport?: () => void
  onSave?: () => Promise<void>
  onClose: () => void
}

const keyOf = (projectId: string) => ['project', projectId, 'shares'] as const

/** What a new link is made with. */
function NewLink({ projectId, translated, onSave, onMade }: { projectId: string; translated: boolean; onSave?: () => Promise<void>; onMade: (share: ProjectShareDTO) => void }) {
  const { locale: speaks } = useI18n()
  const zh = speaks === 'zh-CN'
  const id = useId()
  const [locale, setLocale] = useState('auto')
  const [hours, setHours] = useState('0')
  const [passcode, setPasscode] = useState('')
  const [toc, setToc] = useState(true)
  const [download, setDownload] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const code = passcode.trim()
  const short = code.length > 0 && Array.from(code).length < 4
  const tooLong = new TextEncoder().encode(code).length > 32
  const invalid = short || tooLong

  const make = async () => {
    if (busy || invalid) return
    setBusy(true)
    setError('')
    try {
      await onSave?.()
    } catch {
      setError(zh ? '文档还没有保存，请先保存再分享。' : 'Save the document before sharing it.')
      setBusy(false)
      return
    }
    try {
      onMade(await createProjectShare(projectId, {
        locale, show_toc: toc, allow_download: download,
        expires_in_hours: Number(hours) || undefined,
        passcode: code || undefined,
      }))
    } catch (err) {
      setError(formatActionError(err, zh ? '链接没有生成' : 'The link was not made', speaks).description || (zh ? '链接没有生成，请再试一次。' : 'The link was not made. Try again.'))
      setBusy(false)
    }
  }

  return (
    <form className="weft-link-new" aria-busy={busy} onKeyDown={(e) => {
      if (e.key === 'Enter' && (e.nativeEvent.isComposing || e.keyCode === 229)) e.preventDefault()
    }} onSubmit={(e) => { e.preventDefault(); void make() }}>
      <SetRow name={zh ? '多久有效' : 'How long it works'}>
        <CustomSelect disabled={busy} className="w-40" menuClassName="!z-[var(--z-nested-popover)]" ariaLabel={zh ? '多久有效' : 'How long it works'} value={hours} onChange={setHours} dataTestId="share-expiry" options={[
          { value: '0', label: zh ? '一直有效' : 'Always' }, { value: '24', label: zh ? '一天' : 'One day' }, { value: '168', label: zh ? '七天' : 'Seven days' }, { value: '720', label: zh ? '三十天' : 'Thirty days' },
        ]} />
      </SetRow>
      <SetRow name={zh ? '口令' : 'Passcode'} htmlFor={`${id}-code`} help={tooLong ? (zh ? '口令太长，最多 32 字节。' : 'Use at most 32 bytes for the passcode.') : short ? (zh ? '至少四位。' : 'Four characters or more.') : (zh ? '不填的话，拿到链接就能看。' : 'Without one, the link is enough to read it.')}>
        <Input id={`${id}-code`} className="!w-40" data-testid="share-passcode-input" type="password" autoComplete="new-password" readOnly={busy} spellCheck={false} maxLength={32} invalid={invalid} value={passcode} onChange={(e) => setPasscode(e.target.value)} placeholder={zh ? '不用' : 'None'} />
      </SetRow>
      {translated && (
        <SetRow name={zh ? '先看到哪种语言' : 'Language it opens in'} help={zh ? '对方可以换。' : 'Readers can change it.'}>
          <CustomSelect disabled={busy} className="w-40" menuClassName="!z-[var(--z-nested-popover)]" ariaLabel={zh ? '先看到哪种语言' : 'Language it opens in'} value={locale} onChange={setLocale} dataTestId="share-locale" options={[
            { value: 'auto', label: zh ? '原文' : 'Original' }, { value: 'zh-CN', label: '中文' }, { value: 'en', label: 'English' },
          ]} />
        </SetRow>
      )}
      <SetRow name={zh ? '显示目录' : 'Show the contents'}><Switch tone="accent" className="min-w-11 justify-center" disabled={busy} ariaLabel={zh ? '显示目录' : 'Show the contents'} checked={toc} onCheckedChange={setToc} /></SetRow>
      <SetRow name={zh ? '可以下载 Markdown' : 'Can be downloaded as Markdown'}><Switch tone="accent" className="min-w-11 justify-center" disabled={busy} ariaLabel={zh ? '可以下载 Markdown' : 'Can be downloaded as Markdown'} checked={download} onCheckedChange={setDownload} /></SetRow>
      {error && <p role="alert" className="weft-say" data-tone="bad">{error}</p>}
      <div className="flex justify-end pt-3">
        <Button type="submit" variant="primary" size="md" loading={busy} disabled={invalid} data-testid="build-share-create-btn">{zh ? '生成链接' : 'Make the link'}</Button>
      </div>
    </form>
  )
}

function ShareWindow({ projectId, projectTitle, translated = false, readOnly = false, onSave, onExport, onClose }: Omit<BuildShareModalProps, 'open'>) {
  const { locale } = useI18n()
  const zh = locale === 'zh-CN'
  const qc = useQueryClient()
  const [now, setNow] = useState(() => Date.now())
  const [making, setMaking] = useState(false)
  const [fresh, setFresh] = useState('')
  const [error, setError] = useState('')
  const [deleting, setDeleting] = useState<ProjectShareDTO | null>(null)
  const menu = useContextMenu<ProjectShareDTO>()
  const query = useQuery({ queryKey: keyOf(projectId), queryFn: ({ signal }) => listProjectShares(projectId, signal), enabled: Boolean(projectId), staleTime: 10_000, retry: false })
  const shares = query.data?.items ?? []
  const nextExpiry = shares.reduce((next, link) => {
    const end = Date.parse(link.expires_at ?? '')
    return end > now ? Math.min(next, end) : next
  }, Infinity)
  useEffect(() => {
    if (!Number.isFinite(nextExpiry)) return
    const timer = setTimeout(() => setNow(Date.now()), Math.max(1, Math.min(nextExpiry - Date.now(), 2_147_483_647)))
    return () => clearTimeout(timer)
  }, [nextExpiry, now])
  const refresh = () => qc.invalidateQueries({ queryKey: keyOf(projectId) })

  const change = (work: Promise<unknown>) => {
    setError('')
    void work.then(refresh, (err) => setError(formatActionError(err, zh ? '没有改成' : 'Nothing was changed', locale).description || (zh ? '没有改成，请再试一次。' : 'Nothing was changed. Try again.')))
  }
  const chosen = shares.find((one) => one.id === menu.menu.data?.id)
  const ended = chosen && expired(chosen, now)
  const items: ContextMenuItem[] = chosen ? [
    ...(chosen.revoked_at || ended ? [] : [{ id: 'open', label: zh ? '在新标签页打开' : 'Open in a new tab', icon: <ExternalLink size={16} />, onSelect: () => window.open(addressOf(chosen), '_blank', 'noopener') }]),
    ...(!ended ? [chosen.revoked_at
      ? { id: 'on', label: zh ? '重新启用' : 'Switch it on again', icon: <Play size={16} />, onSelect: () => change(patchProjectShare(projectId, chosen.id, { revoked: false })) }
      : { id: 'off', label: zh ? '停用' : 'Switch it off', icon: <Pause size={16} />, onSelect: () => change(patchProjectShare(projectId, chosen.id, { revoked: true })) }] : []),
    { id: 'delete', label: zh ? '删除…' : 'Delete…', icon: <Trash2 size={16} />, danger: true, onSelect: () => setDeleting(chosen) },
  ] : []

  if (deleting) {
    return <Question testId="share-delete" title={zh ? '删除这个链接？' : 'Delete this link?'} yes={zh ? '删除' : 'Delete'} body={zh ? '拿到它的人再也打不开，也恢复不了。想先收回来，停用就行。' : 'Whoever has it can no longer open it, and it cannot come back. To take it back for a while, switch it off.'}
      onNo={() => setDeleting(null)} onYes={() => { const { id } = deleting; setDeleting(null); change(deleteProjectShare(projectId, id)) }} />
  }

  const base = query.data && (query.data.base_url || shares[0]?.share_url || window.location.origin)
  const created = (share: ProjectShareDTO) => {
    setFresh(share.id)
    setMaking(false)
    qc.setQueryData(keyOf(projectId), { ...query.data, items: [share, ...shares.filter((one) => one.id !== share.id)] })
    void refresh()
  }
  const showNew = !readOnly && !!query.data && (making || shares.length === 0)
  return (
    <Modal open onClose={onClose} title={zh ? '分享链接' : 'Share a link'} subtitle={<span className="line-clamp-2">{projectTitle || (zh ? '未命名文档' : 'Untitled document')}</span>} widthClass="max-w-lg">
      <div data-testid="build-share-modal" className="grid grid-cols-[minmax(0,1fr)] gap-3">
        {base && (onlyHere(base) ? (
          <Say tone="warn" testId="share-only-here">
            <span>{zh ? '这个 Weft 只在这台电脑上运行，链接也只有这台电脑打得开。要给别人看，导出成网页发过去。' : 'This Weft runs for this computer alone, and so do its links. For somebody else, export a web page and send them that.'}</span>
            {onExport && <button type="button" className="weft-tool" data-testid="share-export-instead" onClick={() => { onClose(); onExport() }}>{zh ? '导出…' : 'Export…'}</button>}
          </Say>
        ) : (
          <p className="text-[13px] leading-5 text-pretty text-[var(--ink-2)]">
            {zh ? '对方打开链接就能看这篇文档，不用装 Weft，也不用登录。私密的素材不会给出去。Weft 开着的时候才打得开。' : 'Whoever has the link can read this document without Weft and without signing in. Private assets are not given out. It opens while Weft is running.'}
          </p>
        ))}
        {error && <Say tone="bad" role="alert">{error}</Say>}

        {query.isLoading ? <Skeleton lines={4} />
          : query.isError && !query.data ? <p className="weft-part-none" role="alert">{zh ? '没读出来。' : 'Could not be read.'} <button type="button" className="weft-tool" onClick={() => void query.refetch()}>{zh ? '再试一次' : 'Try again'}</button></p>
            : shares.length > 0 ? (
              <ul className="weft-links">
                {shares.map((share) => <ShareLinkRow key={share.id} share={share} fresh={fresh === share.id} now={now} onMenu={readOnly ? undefined : (box) => menu.openAt(box.right - 208, box.bottom + 4, share)} />)}
              </ul>
            ) : readOnly && <p className="weft-part-none" data-testid="build-share-empty">{zh ? '还没有分享链接。现在是只读的，不能生成。' : 'There is no link yet, and none can be made in read-only mode.'}</p>}

        {showNew
          ? <NewLink projectId={projectId} translated={translated} onSave={onSave} onMade={created} />
          : !readOnly && !!query.data && <button type="button" className="weft-more justify-self-start" data-testid="build-share-another" onClick={() => setMaking(true)}><Plus size={15} />{zh ? '再做一个链接' : 'Make another link'}</button>}
      </div>
      <ContextMenu open={menu.menu.open && items.length > 0} x={menu.menu.x} y={menu.menu.y} items={items} onClose={menu.closeMenu} ariaLabel={zh ? '这个链接' : 'This link'} testId="share-link-menu" />
    </Modal>
  )
}

/** Links to a document for people who do not have Weft: those there are, and making one. */
export function BuildShareModal({ open, ...props }: BuildShareModalProps) {
  return open ? <ShareWindow key={props.projectId} {...props} /> : null
}
