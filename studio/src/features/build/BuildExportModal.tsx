import { useEffect, useRef, useState, type ReactNode } from 'react'
import { AppWindow, Check, ClipboardCopy, FileText, Link2, ListTree, Loader2, Printer } from 'lucide-react'
import { getDocumentPage, previewDocumentOmissions } from '../../api/endpoints/projects'
import { computeMarkdownStats, countsWords } from '../../components/markdown/markdownBlocks'
import { extractMarkdownSections } from '../../components/markdown/markdownTokens'
import { findFrontmatterEnd } from '../../components/markdown/yamlFrontmatter'
import { Say } from '../../components/page/Part'
import { Checkbox } from '../../components/ui/Checkbox'
import { Modal } from '../../components/ui/Modal'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { documentLengthLabel, useDocsT } from '../../i18n/m18DocsCopy'
import { printDocumentPage } from './printDocumentPage'
import './export.css'

export function stripYamlFrontmatter(markdown: string): string {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n')
  const end = findFrontmatterEnd(lines)
  if (end === -1) return markdown
  return lines.slice(end + 1).join('\n').replace(/^\n+/, '')
}

/** The headings of a document one under the other, with a line about its length above them. */
export function buildOutlineSummaryText(title: string, markdown: string, zh = false): string {
  const stats = computeMarkdownStats(markdown)
  const count = documentLengthLabel(zh ? 'zh-CN' : 'en', stats.totalUnits, countsWords(stats, zh))
  const tasks = stats.tasksTotal > 0 && (zh ? `任务 ${stats.tasksDone}/${stats.tasksTotal}` : `${stats.tasksDone} of ${stats.tasksTotal} tasks done`)
  return [
    title,
    '='.repeat(Math.max(4, Math.min(40, title.length))),
    [count, zh ? `约 ${stats.readingMinutes} 分钟` : `${stats.readingMinutes} min`, tasks].filter(Boolean).join(' · '),
    '',
    ...extractMarkdownSections(markdown).map((h) => `${'  '.repeat(Math.max(0, h.level - 1))}- ${h.title}`),
  ].join('\n')
}

// Both clipboard formats must come from the same filtered fragment, including
// the fallback for browsers without ClipboardItem.
function plainFragment(html: string): string {
  const { body } = new DOMParser().parseFromString(html, 'text/html')
  for (const node of body.querySelectorAll('br, p, h1, h2, h3, h4, h5, h6, li, pre, tr, dt, dd, figcaption')) node.after('\n')
  for (const cell of body.querySelectorAll('td:not(:last-child), th:not(:last-child)')) cell.after('\t')
  return body.textContent?.trim() ?? ''
}

function save(name: string, content: string, mime: string) {
  const url = URL.createObjectURL(new Blob([content], { type: `${mime};charset=utf-8` }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

interface BuildExportModalProps {
  open: boolean
  projectId: string
  title: string
  slug: string
  markdown: string
  /** Only a clean draft can use the count for the saved revision. */
  savedRevision?: number
  /** Writes down what has not been saved yet: the page is made from the document as it is kept. */
  onSave?: () => Promise<void>
  onOpenShare?: () => void
  onClose: () => void
}

type Way = 'page' | 'print' | 'markdown' | 'outline' | 'copy'

/** One way to take the document along. The line itself does it, and says when it is done. */
function Line({ icon, name, help, testId, busy, disabled, done, onClick }: { icon: ReactNode; name: string; help: string; testId: string; busy?: boolean; disabled?: boolean; done?: string; onClick: () => void }) {
  // A native disabled button drops keyboard focus as soon as the save starts.
  return (
    <button type="button" className="weft-line" data-tall="" data-testid={testId}
      disabled={disabled && !busy} aria-disabled={busy || undefined} aria-busy={busy || undefined} onClick={busy ? undefined : onClick}>
      <span className="weft-line-sign">{icon}</span>
      <span className="weft-line-words">
        <b>{name}</b>
        <small data-wrap="">{help}</small>
      </span>
      <span className="weft-line-facts" role="status">{busy ? <Loader2 size={15} className="motion-safe:animate-spin" /> : done && <span><Check size={14} />{done}</span>}</span>
    </button>
  )
}

function OmissionPreview({ projectId }: { projectId: string }) {
  const { t, locale } = useI18n()
  const dt = useDocsT()
  const [count, setCount] = useState<number | null>()
  useEffect(() => {
    const job = new AbortController()
    void previewDocumentOmissions(projectId, locale, job.signal).catch(() => null).then((value) => {
      if (!job.signal.aborted) setCount(value)
    })
    return () => job.abort()
  }, [locale, projectId])
  if (count === undefined || count === 0) return null
  return (
    <div className="pb-2"><Say tone="warn" role="status" testId="build-export-preview">
      {count === null ? dt('skipUnknown') : dt(count === 1 ? 'skipOne' : 'skipMany', { count, rights: t('inspector.rightsLabel') })}
    </Say></div>
  )
}

function ExportWindow({ projectId, title, slug, markdown, savedRevision, onSave, onOpenShare, onClose }: Omit<BuildExportModalProps, 'open'>) {
  const { t, locale } = useI18n()
  const dt = useDocsT()
  const printJob = useRef<AbortController | null>(null)
  useEffect(() => () => printJob.current?.abort(), [])
  const zh = locale === 'zh-CN'
  const body = stripYamlFrontmatter(markdown)
  const hasProperties = body !== markdown
  const [withProperties, setWithProperties] = useState(true)
  const [busy, setBusy] = useState<Way | null>(null)
  const [done, setDone] = useState<{ way: Way; words: string } | null>(null)
  const [error, setError] = useState('')
  // An actual response (even with no count) supersedes the saved-draft preview.
  const [withheld, setWithheld] = useState<number | null>()
  const name = (title || slug || 'document').replace(/[\\/:*?"<>|\n]+/g, ' ').trim().slice(0, 80) || 'document'
  const saved = zh ? '已下载' : 'Downloaded'

  useEffect(() => {
    if (!done) return
    const timer = setTimeout(() => setDone(null), 2400)
    return () => clearTimeout(timer)
  }, [done])

  const run = async (way: Way, work: () => Promise<string>) => {
    if (busy) return
    setBusy(way)
    setError('')
    setDone(null)
    if (way === 'markdown' || way === 'outline') setWithheld(undefined)
    else if (withheld !== undefined) setWithheld(null)
    try {
      setDone({ way, words: await work() })
    } catch {
      if (way === 'print') setError(dt('printFailed'))
      else if (way === 'copy') setError(zh ? '没能复制，请再试一次。' : 'It could not be copied. Try again.')
      else setError(zh ? '网页没有做出来，请再试一次。' : 'Could not export the page. Try again.')
    } finally {
      setBusy(null)
    }
  }
  const page = async (part?: 'text') => {
    await onSave?.()
    const made = await getDocumentPage(projectId, locale, part)
    setWithheld(made.withheld)
    return made.html
  }

  const printPage = async () => {
    printJob.current?.abort()
    const job = new AbortController()
    printJob.current = job
    await printDocumentPage(await page(), dt('printPage'), job.signal)
    return dt('printRequested')
  }

  /** With its headings and marks where the browser allows it, and always as plain text beside that. */
  const copy = async () => {
    const fragment = page('text')
    const plain = fragment.then(plainFragment)
    if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
      // Start the write in the click handler so Safari still sees the user gesture.
      const htmlBlob = fragment.then((text) => new Blob([text], { type: 'text/html' }))
      const textBlob = plain.then((text) => new Blob([text], { type: 'text/plain' }))
      try {
        const item = new ClipboardItem({ 'text/html': htmlBlob, 'text/plain': textBlob })
        await Promise.all([navigator.clipboard.write([item]), htmlBlob, textBlob])
        return zh ? '复制好了' : 'Copied'
      } catch {
        // Some browsers reject the item before consuming either promise.
        await Promise.allSettled([htmlBlob, textBlob])
      }
    }
    await host.copyText(await plain)
    return zh ? '复制了纯文本' : 'Copied as plain text'
  }

  const at = (way: Way) => ({ busy: busy === way, disabled: busy !== null, done: done?.way === way ? done.words : undefined })
  return (
    <Modal open onClose={onClose} title={zh ? '导出' : 'Export'} subtitle={title && <span className="line-clamp-2">{title}</span>} widthClass="max-w-md">
      <div data-testid="build-export-modal" className="weft-export">
        {error && <Say tone="bad" role="alert">{error}</Say>}
        {withheld === undefined && savedRevision !== undefined && (
          <OmissionPreview key={`${locale}-${savedRevision}`} projectId={projectId} />
        )}
        {withheld === null && !busy && !error && (
          <div className="pb-2"><Say tone="warn" role="status" testId="build-export-count-unknown">
            {dt('skipResultUnknown')}
          </Say></div>
        )}
        {withheld != null && withheld > 0 && (
          <div className="pb-2"><Say tone="warn" role="status" testId="build-export-withheld">
            {zh ? `${withheld} 件私密的素材没有放进去。要放进去，在素材的「${t('inspector.rightsLabel')}」里改。` : `${withheld} private ${withheld === 1 ? 'asset was' : 'assets were'} left out. To include ${withheld === 1 ? 'it' : 'them'}, change ${t('inspector.rightsLabel')} on ${withheld === 1 ? 'the asset' : 'each asset'}.`}
          </Say></div>
        )}
        <Line icon={<AppWindow size={17} strokeWidth={1.7} />} name={zh ? '网页' : 'Web page'} help={zh ? '文字和图片放在一个文件里，双击就能看' : 'Keep the text and pictures in one offline file.'} testId="build-export-download-html" {...at('page')}
          onClick={() => void run('page', async () => { save(`${name}.html`, await page(), 'text/html'); return saved })} />
        <Line icon={<Printer size={17} strokeWidth={1.7} />} name={dt('printPage')} help={dt('printHint')} testId="build-export-print" {...at('print')}
          onClick={() => void run('print', printPage)} />
        <Line icon={<FileText size={17} strokeWidth={1.7} />} name="Markdown" help={zh ? '保留原文和素材引用，别的编辑器也能打开' : 'Keep the original text and asset references.'} testId="build-export-download-md" {...at('markdown')}
          onClick={() => void run('markdown', async () => { save(`${name}.md`, withProperties ? markdown : body, 'text/markdown'); return saved })} />
        {hasProperties && (
          <div className="pb-2 pl-8 max-md:pt-2">
            <Checkbox dataTestId="build-export-include-fm" disabled={busy !== null} checked={withProperties} onCheckedChange={setWithProperties} label={zh ? '带上开头的属性' : 'Include document properties'} />
          </div>
        )}
        <Line icon={<ListTree size={17} strokeWidth={1.7} />} name={zh ? '大纲' : 'Outline'} help={zh ? '标题层级、字数和任务进度，纯文本' : 'Headings and reading stats in a text file'} testId="build-export-download-outline" {...at('outline')}
          onClick={() => void run('outline', async () => { save(`${name}-${zh ? '大纲' : 'outline'}.txt`, buildOutlineSummaryText(title, markdown, zh), 'text/plain'); return saved })} />
        <Line icon={<ClipboardCopy size={17} strokeWidth={1.7} />} name={zh ? '复制全文' : 'Copy the text'} help={zh ? '粘贴到 Word、飞书、Notion 里，标题和加粗都还在' : 'Keep headings and bold text in Word, Notion or email.'} testId="build-export-copy-rich" {...at('copy')}
          onClick={() => void run('copy', copy)} />
        {onOpenShare && (
          <Line icon={<Link2 size={17} strokeWidth={1.7} />} name={zh ? '分享链接…' : 'Share a link…'} help={zh ? 'Weft 开着的时候能看，之后还能收回' : 'Readers need Weft to stay online. You can revoke access later.'} testId="build-export-open-share" disabled={busy !== null}
            onClick={() => { onClose(); onOpenShare() }} />
        )}
      </div>
    </Modal>
  )
}

/** The ways to take a document out of Weft. */
export function BuildExportModal({ open, ...props }: BuildExportModalProps) {
  return open ? <ExportWindow key={props.projectId} {...props} /> : null
}
