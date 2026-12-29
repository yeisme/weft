import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Check, Copy, Download, FileCode2, FileText, Palette, Waypoints } from 'lucide-react'
import { exportPrototypeHandoff } from '../../api/endpoints/prototypes'
import { AsyncState } from '../../components/ui/AsyncState'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { host } from '../../host'
import { useI18nStore } from '../../i18n'
import { useProtoPlaybookT } from '../../i18n/protoPlaybookCopy'
import { useUIStore } from '../../state/ui'

/** In the order somebody reads them, with what each is for. The screens come after them. */
const FILES: readonly { name: string; Icon: typeof FileText; zh: string; en: string }[] = [
  { name: 'PROTOTYPE.md', Icon: FileText, zh: '从这里读起', en: 'Read this first' },
  { name: 'DESIGN.md', Icon: FileText, zh: '设计规范', en: 'The design system' },
  { name: 'tokens.css', Icon: Palette, zh: '颜色、字体和圆角', en: 'Colours, fonts and corners' },
  { name: 'flow.json', Icon: Waypoints, zh: '哪个按钮去哪个界面', en: 'Which button leads where' },
]
const rank = (name: string) => { const at = FILES.findIndex((file) => file.name === name); return at < 0 ? FILES.length : at }
const fileName = (raw: string) => raw.trim().replace(/[\\/:*?"<>|\s]+/g, '-').replace(/^-+|-+$/g, '') || 'prototype'

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

/** What whoever builds it gets: every file with what it is for, one at a time or all in one archive. */
export function HandoffExportModal({ open, prototypeId, title, screenSlug, screenName, onClose }: {
  open: boolean
  prototypeId: string
  title: string
  /** The screen somebody is at, so that its own file says so. */
  screenSlug: string
  screenName: string
  onClose: () => void
}) {
  const t = useProtoPlaybookT()
  const zh = useI18nStore((s) => s.locale) === 'zh-CN'
  const [chosen, setChosen] = useState('')
  const [copied, setCopied] = useState(false)
  const [packing, setPacking] = useState(false)
  const query = useQuery({ queryKey: ['prototype-handoff', prototypeId], queryFn: () => exportPrototypeHandoff(prototypeId), enabled: open && Boolean(prototypeId) })
  const files = query.data?.files ?? {}
  const names = Object.keys(files).sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
  const now = files[chosen] === undefined ? names[0] ?? '' : chosen
  const text = files[now] ?? ''

  const copy = async () => {
    await host.copyText(text).catch(() => {})
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1500)
  }
  const saveOne = () => download(new Blob([text], { type: now.endsWith('.html') ? 'text/html;charset=utf-8' : 'text/plain;charset=utf-8' }), now.split('/').pop() || 'prototype.html')
  const saveAll = async () => {
    setPacking(true)
    try {
      const { default: JSZip } = await import('jszip')
      const zip = new JSZip()
      for (const name of names) zip.file(name, files[name])
      download(await zip.generateAsync({ type: 'blob' }), `${fileName(title)}.zip`)
    } catch {
      useUIStore.getState().pushToast({ tone: 'error', title: zh ? '没有打包成功，请再试一次。' : 'The archive could not be made. Try again.' })
    }
    setPacking(false)
  }

  return (
    <Modal open={open} onClose={onClose} title={t('proto.handoffTitle')} subtitle={title} widthClass="max-w-4xl">
      <AsyncState isLoading={query.isPending} error={query.isError ? query.error : undefined} onRetry={() => void query.refetch()}>
        <div data-testid="proto-handoff-modal" className="weft-handoff">
          <ul>
            {names.map((name) => {
              const known = FILES.find((file) => file.name === name)
              const Icon = known?.Icon ?? FileCode2
              const about = known ? (zh ? known.zh : known.en) : name.endsWith(`-${screenSlug}.html`) || name.endsWith(`/${screenSlug}.html`) ? (zh ? `界面「${screenName}」，双击就能打开` : `The screen “${screenName}”, opens by itself`) : zh ? '一个界面，双击就能打开' : 'A screen, opens by itself'
              return (
                <li key={name}>
                  <button type="button" data-testid={`handoff-file-${name}`} aria-pressed={name === now} onClick={() => setChosen(name)}>
                    <Icon size={16} strokeWidth={1.8} /><span><b>{name.split('/').pop()}</b><small>{about}</small></span>
                  </button>
                </li>
              )
            })}
          </ul>
          <pre tabIndex={0} aria-label={now}>{text}</pre>
          <footer>
            <Button variant="ghost" data-testid="handoff-copy-btn" onClick={() => void copy()}>{copied ? <Check size={15} /> : <Copy size={15} />}{copied ? t('proto.copied') : t('proto.copyFile')}</Button>
            <Button data-testid="proto-download-html-btn" onClick={saveOne}><Download size={15} />{zh ? '只下载这个' : 'Only this one'}</Button>
            <Button variant="primary" data-testid="proto-download-all" loading={packing} onClick={() => void saveAll()}>{zh ? '全部下载' : 'Download all'}</Button>
          </footer>
        </div>
      </AsyncState>
    </Modal>
  )
}
