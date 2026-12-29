import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Download, Globe, ListTree, Palette } from 'lucide-react'
import { fetchSharedMarkdown, sharedMarkdownPath, type PublicShareAssetDTO, type PublicShareViewResponse } from '../../api/endpoints/shares'
import { useWindowTitle } from '../../app/windowTitle'
import { WeftIconDisplay } from '../../components/icons/IconPicker'
import type { AssetPreviewMeta } from '../../components/markdown/AssetRefChip'
import { computeMarkdownStats, readDocFrontmatter } from '../../components/markdown/markdownBlocks'
import { activeHeadingIndex, byId, collectHeadings, HEADING_SELECTOR, prefersReducedMotion, type OutlineHeading } from '../../components/markdown/outlineRailUtils'
import { WeftMarkdown } from '../../components/markdown/WeftMarkdown'
import { findFrontmatterEnd } from '../../components/markdown/yamlFrontmatter'
import { ToolMenu } from '../../components/page/PageTools'
import { Popover } from '../../components/ui/Popover'
import { useI18n } from '../../i18n'
import { STUDIO_THEMES, useUIStore } from '../../state/ui'
import { dropRepeatedTitle } from '../vault/cardText'
import { shortDay } from './shareWords'
import { useSharedPictures } from './useSharedPictures'

/** The text without a first heading that only repeats its title. What is written about the text above that heading stays. */
function underTitle(markdown: string, title: string) {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n')
  const end = findFrontmatterEnd(lines)
  const head = end === -1 ? '' : `${lines.slice(0, end + 1).join('\n')}\n`
  return head + dropRepeatedTitle(lines.slice(end + 1).join('\n'), title)
}

/** What the text may show of an asset. A share gives out pictures and nothing else; without one an image is a file with a name. */
function givenOut(asset: PublicShareAssetDTO, resolve: (url?: string) => string | undefined): AssetPreviewMeta {
  const picture = resolve(asset.preview_url || asset.content_url)
  return {
    title: asset.title, summary: asset.summary,
    media_kind: asset.media_kind === 'image' && !picture ? 'file' : asset.media_kind,
    thumb_url: resolve(asset.thumb_url) ?? picture, preview_url: picture,
  }
}

/** A language is named in itself, so that whoever reads it finds it. */
function languageName(id: string, zh: boolean) {
  if (id === 'original') return zh ? '原文' : 'Original'
  if (id === 'zh-CN') return '中文'
  try {
    return new Intl.DisplayNames([id], { type: 'language' }).of(id) ?? id
  } catch {
    return id
  }
}

/** A shared document as it is read. */
export function SharedReader({ token, data, code }: { token: string; data: PublicShareViewResponse; code: string }) {
  const { t, locale } = useI18n()
  const zh = locale === 'zh-CN'
  const theme = useUIStore((s) => s.theme)
  const setTheme = useUIStore((s) => s.setTheme)
  const scroller = useRef<HTMLDivElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const contentsButton = useRef<HTMLButtonElement>(null)
  const [language, setLanguage] = useState<string | null>(null)
  const [headings, setHeadings] = useState<OutlineHeading[]>([])
  const [current, setCurrent] = useState(0)
  const [past, setPast] = useState(false)
  const [open, setOpen] = useState(false)

  const translations = data.translations ?? []
  const shown = language ?? (translations.some((tr) => tr.locale === data.share.locale) ? data.share.locale : 'original')
  const translation = translations.find((tr) => tr.locale === shown)
  const title = translation?.title?.trim() || data.title
  const summary = translation?.summary?.trim() || data.summary
  const source = translation?.markdown_doc?.trim() || data.markdown_doc
  const markdown = useMemo(() => underTitle(source, title), [source, title])
  const looks = useMemo(() => readDocFrontmatter(data.markdown_doc), [data.markdown_doc])
  const minutes = useMemo(() => computeMarkdownStats(markdown).readingMinutes, [markdown])

  const picture = useSharedPictures(token, code, data)
  const cover = picture(data.cover_url)
  const assets = useMemo(() => Object.fromEntries(data.assets.map((asset) => [asset.asset_id, givenOut(asset, picture)])), [data.assets, picture])
  const titles = useMemo(() => Object.fromEntries(data.assets.map((asset) => [asset.asset_id, asset.title])), [data.assets])
  const [download, setDownload] = useState<'busy' | 'failed' | null>(null)
  const pending = useRef<AbortController | null>(null)
  useEffect(() => () => pending.current?.abort(), [])
  const saveMarkdown = async () => {
    if (pending.current) return
    const controller = new AbortController()
    pending.current = controller
    setDownload('busy')
    try {
      const blob = await fetchSharedMarkdown(token, code, controller.signal)
      if (controller.signal.aborted) return
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = (data.slug.replace(/[\\/:*?"<>|]+/g, '-').slice(0, 80) || 'document') + '.md'
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      setDownload(null)
    } catch {
      if (!controller.signal.aborted) setDownload('failed')
    } finally {
      pending.current = null
    }
  }
  const downloadLabel = <><Download size={15} /><span>{zh ? '下载' : 'Download'}</span></>
  const downloadTitle = zh ? '下载 Markdown 文件' : 'Download as a Markdown file'

  useEffect(() => setHeadings(collectHeadings(scroller.current)), [markdown])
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

  const contents = data.share.show_toc && headings.length > 1
  const highest = Math.min(...headings.map((h) => h.level))
  const entries = headings.map((h, i) => (
    <button key={h.id} type="button" className="weft-contents-entry" style={{ '--toc-depth': h.level - highest } as CSSProperties} title={h.text}
      aria-current={i === current ? 'location' : undefined}
      onClick={() => {
        setOpen(false)
        if (scroller.current) byId(scroller.current, h.id)?.scrollIntoView?.({ block: 'start', behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
      }}>{h.text}</button>
  ))
  const contentsName = zh ? '目录' : 'Contents'
  const day = shortDay(data.share.created_at, zh)
  useWindowTitle(title, 2)

  return (
    <div ref={scroller} className="weft-reading" data-testid="shared-document-page">
      <header className="weft-reading-bar" data-past={past || undefined}>
        {past && <span className="weft-reading-here"><span>{title}</span></span>}
        <div className="weft-reading-tools">
          {contents && (
            <button ref={contentsButton} type="button" className="weft-tool weft-reading-toc" data-testid="share-contents" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)}>
              <ListTree size={15} /><span>{contentsName}</span>
            </button>
          )}
          {translations.length > 0 && (
            <ToolMenu name="reading-language" label={zh ? '语言' : 'Language'} icon={<Globe size={15} />} text={languageName(shown, zh)} testId="share-language"
              items={['original', ...translations.map((tr) => tr.locale)].map((id) => ({ id, label: languageName(id, zh), checked: id === shown, onSelect: () => setLanguage(id) }))} />
          )}
          <ToolMenu name="reading-look" label={zh ? '外观' : 'Appearance'} icon={<Palette size={16} />} testId="share-look"
            items={STUDIO_THEMES.map((id) => ({ id, label: t(`theme.${id}`), checked: theme === id, onSelect: () => setTheme(id) }))} />
          {data.share.allow_download && (code ? (
            <button type="button" className="weft-tool" data-testid="share-download-md" aria-label={downloadTitle}
              disabled={download === 'busy'} aria-busy={download === 'busy'} onClick={() => void saveMarkdown()}>{downloadLabel}</button>
          ) : (
            <a className="weft-tool" data-testid="share-download-md" aria-label={downloadTitle} href={sharedMarkdownPath(token)}>{downloadLabel}</a>
          ))}
        </div>
      </header>
      {download === 'failed' && <p className="weft-say mx-auto max-w-[720px] px-4" role="alert" data-tone="bad">{zh ? '下载失败，请确认链接仍然有效。' : 'The download failed. Check that the link is still active.'}</p>}
      {contents && (
        <Popover open={open} anchorRef={contentsButton} onClose={() => setOpen(false)} name="reading-contents" label={contentsName} width={280} className="weft-contents-sheet p-1.5">
          {entries}
        </Popover>
      )}

      <div className="weft-reading-page">
        {contents && (
          <nav className="weft-reading-contents" aria-label={contentsName}>
            <p className="weft-contents-name">{contentsName}</p>
            {entries}
          </nav>
        )}
        <main className="weft-reading-column">
          {cover && <img className="weft-reading-cover" src={cover} alt="" style={{ objectPosition: `center ${looks.coverY ?? 50}%` }} />}
          {looks.icon && <span className="weft-reading-icon"><WeftIconDisplay icon={looks.icon} iconClassName="h-8 w-8" emojiClassName="text-[36px] leading-none" /></span>}
          <h1 ref={heading} className="weft-reading-title">{title}</h1>
          {summary && <p className="weft-reading-summary">{summary}</p>}
          <p className="weft-reading-when">
            {day && <span>{zh ? `${day}分享` : `Shared ${day}`}</span>}
            {minutes > 0 && <span>{zh ? `约 ${minutes} 分钟读完` : `${minutes} min read`}</span>}
            {data.tags.map((tag) => <span key={tag}>#{tag}</span>)}
          </p>
          <WeftMarkdown content={markdown} uiMode="readonly" handedOut assetTitleMap={titles} assetMetaMap={assets} showToolbar={false} />
        </main>
      </div>
    </div>
  )
}
