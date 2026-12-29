import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Download, Globe, ListTree, Palette } from 'lucide-react'
import { WeftIconDisplay } from '../components/icons/IconPicker'
import { computeMarkdownStats, readDocFrontmatter } from '../components/markdown/markdownBlocks'
import { activeHeadingIndex, byId, collectHeadings, HEADING_SELECTOR, prefersReducedMotion, type OutlineHeading } from '../components/markdown/outlineRailUtils'
import { findFrontmatterEnd } from '../components/markdown/yamlFrontmatter'
import { shortDay } from '../features/share/shareWords'
import { dropRepeatedTitle } from '../features/vault/cardText'
import { ShareMarkdown, shownInText } from './markdown'
import { Files } from './media'
import { Menu } from './menu'
import { saveFile, type PackView } from './pack'
import '../features/share/reading.css'

export type Locale = 'zh-CN' | 'en'
export const THEMES = ['light', 'dark', 'sage', 'sand', 'midnight'] as const
export type Theme = (typeof THEMES)[number]
const THEME_NAMES: Record<Theme, [string, string]> = { light: ['画廊白', 'Gallery White'], dark: ['石墨黑', 'Graphite'], sage: ['鼠尾草', 'Sage'], sand: ['暖砂', 'Sand'], midnight: ['午夜蓝', 'Midnight'] }

/** The text without a first heading that only repeats its title. What is written about the text above that heading stays. */
function underTitle(markdown: string, title: string) {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n')
  const end = findFrontmatterEnd(lines)
  const head = end === -1 ? '' : `${lines.slice(0, end + 1).join('\n')}\n`
  return head + dropRepeatedTitle(lines.slice(end + 1).join('\n'), title)
}

/** A language is named in itself, so that whoever reads it finds it. */
function languageName(id: string) {
  if (id === 'zh-CN') return '中文'
  if (id === 'en') return 'English'
  try {
    return new Intl.DisplayNames([id], { type: 'language' }).of(id) ?? id
  } catch {
    return id
  }
}

/** A shared document as it is read: the same column, title and quiet line as a document shared from a running Weft. */
export function Reader({ view, locale, onLocale, theme, onTheme, sealed, pack, packName, saved }: {
  view: PackView
  locale: Locale
  onLocale: (next: Locale) => void
  theme: Theme
  onTheme: (next: Theme) => void
  sealed: boolean
  pack: Blob
  packName: string
  /** The pack was saved without being asked for, so the page says so. */
  saved: boolean
}) {
  const zh = locale === 'zh-CN'
  const scroller = useRef<HTMLDivElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const [other, setOther] = useState<string | null>(null)
  const [headings, setHeadings] = useState<OutlineHeading[]>([])
  const [current, setCurrent] = useState(0)
  const [past, setPast] = useState(false)

  const shownLanguage = other ?? locale
  const translation = view.translations.find((tr) => tr.locale === shownLanguage) ?? (shownLanguage === 'zh-CN' ? view.translations.find((tr) => tr.locale.startsWith('zh')) : undefined)
  const title = translation?.title || view.original.title || (zh ? '一篇分享的文档' : 'A shared document')
  const summary = translation?.summary || view.original.summary
  const source = translation?.markdown || view.original.markdown
  const markdown = useMemo(() => underTitle(source, title), [source, title])
  const looks = useMemo(() => readDocFrontmatter(view.original.markdown), [view])
  const minutes = useMemo(() => computeMarkdownStats(markdown).readingMinutes, [markdown])

  const assets = useMemo(() => new Map(view.assets.map((asset) => {
    const named = translation?.assets[asset.id]
    return [asset.id, named ? { ...asset, title: named.title || asset.title, summary: named.summary || asset.summary } : asset]
  })), [view, translation])
  const rest = useMemo(() => {
    const shown = shownInText(markdown)
    return [...assets.values()].filter((asset) => !shown.has(asset.id))
  }, [assets, markdown])
  const cover = assets.get(view.coverId)

  useEffect(() => { document.title = title }, [title])
  useEffect(() => setHeadings(collectHeadings(scroller.current)), [markdown, rest, zh])
  useEffect(() => {
    const root = scroller.current
    if (!root) return
    const look = () => {
      const top = root.getBoundingClientRect().top
      setPast(root.scrollTop > 0 && (heading.current?.getBoundingClientRect().bottom ?? top) - top < 52)
      const offsets = Array.from(root.querySelectorAll<HTMLElement>(HEADING_SELECTOR), (el) => el.getBoundingClientRect().top - top)
      setCurrent(activeHeadingIndex(offsets, root.clientHeight))
    }
    look()
    root.addEventListener('scroll', look, { passive: true })
    return () => root.removeEventListener('scroll', look)
  }, [headings])

  const contents = headings.length > 1
  const highest = Math.min(...headings.map((h) => h.level))
  const contentsName = zh ? '目录' : 'Contents'
  const entries = (close?: () => void) => headings.map((h, i) => (
    <button key={h.id} type="button" className="weft-contents-entry" style={{ '--toc-depth': h.level - highest } as CSSProperties} title={h.text}
      aria-current={i === current ? 'location' : undefined}
      onClick={() => {
        close?.()
        if (scroller.current) byId(scroller.current, h.id)?.scrollIntoView?.({ block: 'start', behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
      }}>{h.text}</button>
  ))

  const languages = [...new Set(['zh-CN', 'en', ...view.translations.map((tr) => (tr.locale.startsWith('zh') ? 'zh-CN' : tr.locale))])]
  const choose = (id: string) => {
    if (id === 'zh-CN' || id === 'en') {
      setOther(null)
      onLocale(id)
    } else setOther(id)
  }
  const day = shortDay(view.sharedAt, zh)
  const fileName = `${title.replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 80) || 'document'}.md`

  return (
    <div ref={scroller} className="weft-reading" data-testid="shared-document-page">
      <header className="weft-reading-bar" data-past={past || undefined}>
        {past && <span className="weft-reading-here"><span>{title}</span></span>}
        <div className="weft-reading-tools">
          {contents && (
            <Menu label={contentsName} icon={<ListTree size={15} />} text={contentsName} testId="share-contents" className="weft-reading-toc" sheetClassName="weft-contents-sheet">
              {entries}
            </Menu>
          )}
          <Menu label={zh ? '语言' : 'Language'} icon={<Globe size={15} />} text={languageName(shownLanguage)} testId="share-language"
            items={languages.map((id) => ({ id, label: languageName(id), checked: id === shownLanguage, onSelect: () => choose(id) }))} />
          <Menu label={zh ? '外观' : 'Appearance'} icon={<Palette size={16} />} testId="share-look"
            items={THEMES.map((id) => ({ id, label: THEME_NAMES[id][zh ? 0 : 1], checked: theme === id, onSelect: () => onTheme(id) }))} />
          <Menu label={zh ? '下载' : 'Download'} icon={<Download size={15} />} text={zh ? '下载' : 'Download'} testId="share-download"
            items={[
              { id: 'text', label: zh ? '这篇文档' : 'This document', hint: zh ? 'Markdown 文件' : 'A Markdown file', onSelect: () => saveFile(fileName, new Blob([source], { type: 'text/markdown' })) },
              { id: 'all', label: zh ? '全部内容' : 'Everything', hint: zh ? 'Weft 包，用 Weft 打开' : 'A Weft pack, opens in Weft', onSelect: () => saveFile(packName, pack) },
            ]} />
        </div>
      </header>

      <div className="weft-reading-page">
        {contents && (
          <nav className="weft-reading-contents" aria-label={contentsName}>
            <p className="weft-contents-name">{contentsName}</p>
            {entries()}
          </nav>
        )}
        <main className="weft-reading-column">
          {cover?.url && cover.kind === 'image' && <img className="weft-reading-cover" src={cover.url} alt="" style={{ objectPosition: `center ${looks.coverY ?? 50}%` }} />}
          {looks.icon && <span className="weft-reading-icon"><WeftIconDisplay icon={looks.icon} iconClassName="weft-share-icon-drawn" emojiClassName="weft-share-icon" /></span>}
          <h1 ref={heading} className="weft-reading-title">{title}</h1>
          {summary && <p className="weft-reading-summary">{summary}</p>}
          <p className="weft-reading-when">
            {day && <span>{zh ? `${day}分享` : `Shared ${day}`}</span>}
            {minutes > 0 && <span>{zh ? `约 ${minutes} 分钟读完` : `${minutes} min read`}</span>}
            {sealed && <span>{zh ? '加密分享' : 'Sealed share'}</span>}
            {view.tags.map((tag) => <span key={tag}>#{tag}</span>)}
          </p>
          {saved && <p className="weft-share-saved">{zh ? `整份内容也保存到了这台设备（${packName}），用 Weft 可以导入。` : `All of it was saved to this device too (${packName}). Weft can import it.`}</p>}
          <ShareMarkdown content={markdown} locale={locale} assets={assets} />
          <Files assets={rest} zh={zh} />
        </main>
      </div>
    </div>
  )
}
