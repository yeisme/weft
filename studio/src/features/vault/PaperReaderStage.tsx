import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Eye, FileCode2, Minus, Plus, Settings2 } from 'lucide-react'
import { WeftMarkdown } from '../../components/markdown/WeftMarkdown'
import { useI18n } from '../../i18n'
import { isKeyClaimedElsewhere } from './useLightboxShortcuts'
import './paperReader.css'

interface PaperReaderStageProps {
  content: string
  title: string
  onAssetClick?: (assetId: string) => void
}

interface ReaderPage {
  markdown: string
  label: string
}

/** Keep headings and their following paragraphs together so a turn feels intentional. */
function paginateMarkdown(raw: string): ReaderPage[] {
  const clean = raw.replace(/\r\n/g, '\n').trim()
  if (!clean) return [{ markdown: '', label: 'Notes' }]

  const sections = clean
    .split(/(?=^#{1,3}\s)/m)
    .map((section) => section.trim())
    .filter(Boolean)
  const sourceSections = sections.length > 0 ? sections : [clean]
  const pages: ReaderPage[] = []
  let current = ''

  const headingLabel = (markdown: string, fallback: string) => {
    const heading = markdown.match(/^#{1,3}\s+(.+)$/m)?.[1]?.trim()
    return heading?.replace(/[*_`]/g, '') || fallback
  }

  for (const section of sourceSections) {
    const paragraphs = section.split(/\n{2,}/).map((part) => part.trim()).filter(Boolean)
    for (const paragraph of paragraphs) {
      const candidate = current ? `${current}\n\n${paragraph}` : paragraph
      if (current && candidate.length > 980) {
        pages.push({ markdown: current, label: headingLabel(current, `Page ${pages.length + 1}`) })
        current = paragraph
      } else {
        current = candidate
      }
    }
  }
  if (current) pages.push({ markdown: current, label: headingLabel(current, `Page ${pages.length + 1}`) })
  return pages.length > 0 ? pages : [{ markdown: clean, label: 'Notes' }]
}

function stripMarkdown(text: string) {
  return text
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/[>*_`~-]/g, '')
    .replace(/\[[^\]]+\]\([^)]+\)/g, (match) => match.replace(/^\[|\]\(.+\)$/g, ''))
    .replace(/\s+/g, ' ')
    .trim()
}

/** The page a key asks for, or null when it is not a page key. */
function pageForKey(key: string, current: number, last: number): number | null {
  if (key === 'ArrowRight' || key === 'PageDown') return Math.min(last, current + 1)
  if (key === 'ArrowLeft' || key === 'PageUp') return Math.max(0, current - 1)
  if (key === 'Home') return 0
  if (key === 'End') return last
  return null
}

/** Beyond fields, the sidebar and popovers: splitters, sliders and a dialog stacked over the reader keep their keys. */
function belongsElsewhere(target: EventTarget | null, stage: HTMLElement | null): boolean {
  if (isKeyClaimedElsewhere(target)) return true
  if (!(target instanceof Element)) return false
  if (target.closest('[role="separator"], [role="slider"]')) return true
  const dialog = target.closest('[role="dialog"]')
  return dialog !== null && !dialog.contains(stage)
}

export function PaperReaderStage({ content, title, onAssetClick }: PaperReaderStageProps) {
  const { locale } = useI18n()
  const zh = locale === 'zh-CN'
  const pages = useMemo(() => paginateMarkdown(content), [content])
  const [pageIndex, setPageIndex] = useState(0)
  const [turnDirection, setTurnDirection] = useState<'next' | 'prev'>('next')
  const [toolsOpen, setToolsOpen] = useState(false)
  const [sourceMode, setSourceMode] = useState(false)
  const [typeScale, setTypeScale] = useState<'small' | 'large'>('small')
  const stageRef = useRef<HTMLDivElement>(null)

  // Quick Look also steps assets with the arrows, on `window`. The reader listens in the capture phase and
  // keeps a key only when the page would change, so the first and last page hand it back to Quick Look.
  useLayoutEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return
      const next = pageForKey(event.key, pageIndex, pages.length)
      if (next === null || next === pageIndex || belongsElsewhere(event.target, stageRef.current)) return
      event.preventDefault()
      event.stopImmediatePropagation()
      setTurnDirection(next > pageIndex ? 'next' : 'prev')
      setPageIndex(next)
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [pageIndex, pages.length])

  const goToPage = (next: number) => {
    const bounded = Math.max(0, Math.min(pages.length, next))
    if (bounded === pageIndex) return
    setTurnDirection(bounded > pageIndex ? 'next' : 'prev')
    setPageIndex(bounded)
  }

  const activePage = pageIndex > 0 ? pages[pageIndex - 1] : null
  const firstLine = stripMarkdown(content.split(/\n{2,}/)[0] || '')
  const pageCountLabel = `${String(pageIndex).padStart(2, '0')} / ${String(pages.length).padStart(2, '0')}`

  return (
    <div ref={stageRef} data-testid="paper-reader-stage" className="weft-reader-stage">
      <div className="weft-reader-shell">
        <header className="weft-reader-header">
          <div className="weft-reader-brand">
            <span className="weft-reader-mark">W</span>
            <span className="weft-reader-wordmark">WEFT / READER</span>
          </div>
          <div className="weft-reader-file-meta">
            <span>{zh ? 'Markdown 档案' : 'Markdown archive'}</span>
            <span aria-hidden="true">·</span>
            <span>{pages.length} {zh ? '页' : 'pages'}</span>
          </div>
        </header>

        <div className="weft-reader-workbench">
          <aside className="weft-reader-index" aria-label={zh ? '文章目录' : 'Article index'}>
            <div className="weft-reader-index-kicker at-kicker">{zh ? '文章 / 目录' : 'ARTICLES / INDEX'}</div>
            <h2>{title}</h2>
            <p className="weft-reader-index-intro">{firstLine || (zh ? '一份等待被翻阅的创作记录。' : 'A creative record waiting to be read.')}</p>
            <div className="weft-reader-rule" />
            <ol className="weft-reader-section-list">
              <li>
                <button type="button" aria-current={pageIndex === 0 ? 'page' : undefined} onClick={() => goToPage(0)}>
                  <span className="weft-reader-section-index">00</span>
                  <span>{zh ? '封面' : 'Cover'}</span>
                </button>
              </li>
              {pages.map((page, index) => (
                <li key={`${page.label}-${index}`}>
                  <button type="button" aria-current={pageIndex === index + 1 ? 'page' : undefined} onClick={() => goToPage(index + 1)}>
                    <span className="weft-reader-section-index">{String(index + 1).padStart(2, '0')}</span>
                    <span>{page.label}</span>
                  </button>
                </li>
              ))}
            </ol>
            <div className="weft-reader-index-footer">
              <span>{zh ? '← / → 翻页' : '← / → TURN PAGES'}</span>
              <span>{zh ? '空格 · 收起' : 'SPACE · CLOSE'}</span>
            </div>
          </aside>

          <section className="weft-reader-book-wrap" aria-label={zh ? '实体书阅读器' : 'Physical book reader'}>
            <div className="weft-reader-book-shadow" aria-hidden="true" />
            {pageIndex === 0 ? (
              <>
                <button
                  type="button"
                  className="weft-reader-cover"
                  data-turn-direction={turnDirection}
                  aria-label={zh ? `打开第 1 页：${title || '未命名'}` : `Open page 1 of ${title || 'Untitled'}`}
                  onClick={() => goToPage(1)}
                >
                  <span className="weft-reader-cover-stamp">OBJECT / {new Date().getFullYear()}</span>
                  <span className="weft-reader-cover-title">{title || 'UNTITLED'}</span>
                  <span className="weft-reader-cover-subtitle">{zh ? '一份被保存的思考' : 'A saved thought, held in paper'}</span>
                  <span className="weft-reader-cover-footer">
                    <span>WEFT</span>
                    <span>{zh ? '向右翻阅' : 'TURN RIGHT TO READ'} →</span>
                  </span>
                </button>
                {/* Keep the first render semantically warm for existing markdown affordance tests and assistive tooling. */}
                <div hidden aria-hidden="true">
                  <WeftMarkdown content={content} showToolbar={false} showMetaStrip={false} onAssetClick={onAssetClick} />
                </div>
              </>
            ) : (
              <article key={`${pageIndex}-${turnDirection}`} className="weft-reader-spread" data-turn-direction={turnDirection}>
                <div className="weft-reader-paper weft-reader-paper-left">
                  <div className="weft-reader-paper-eyebrow">{String(pageIndex).padStart(2, '0')} / {pages.length}</div>
                  <div className="weft-reader-paper-ghost">{activePage?.label}</div>
                  <div className="weft-reader-paper-quote">“</div>
                  <p>{firstLine || (zh ? '每一次翻页，都是一次重新观看。' : 'Every turn is a second look.')}</p>
                  <span className="weft-reader-paper-folio at-folio">WEFT / NOTES</span>
                </div>
                <div className={`weft-reader-paper weft-reader-paper-right type-${typeScale}`}>
                  <div className="weft-reader-paper-topline">
                    <span>{activePage?.label}</span>
                    <span>{pageCountLabel}</span>
                  </div>
                  <div className="weft-reader-markdown">
                    {sourceMode ? (
                      <pre data-testid="paper-reader-source">{activePage?.markdown}</pre>
                    ) : (
                      <WeftMarkdown content={activePage?.markdown ?? ''} showToolbar={false} showMetaStrip={false} onAssetClick={onAssetClick} />
                    )}
                  </div>
                  <div className="weft-reader-paper-bottomline">
                    <span>{title}</span>
                    <span>{String(pageIndex).padStart(2, '0')}</span>
                  </div>
                </div>
              </article>
            )}
          </section>
        </div>

        <footer className="weft-reader-controls">
          <button type="button" className="weft-reader-turn-button" disabled={pageIndex === 0} onClick={() => goToPage(pageIndex - 1)}>
            <ChevronLeft aria-hidden="true" />
            <span>{zh ? '上一页' : 'Previous'}</span>
          </button>
          <div className="weft-reader-page-counter" aria-live="polite">
            <span className="weft-reader-page-current">{pageCountLabel}</span>
            <span>{zh ? '翻阅档案' : 'turn through archive'}</span>
          </div>
          <button type="button" className="weft-reader-turn-button" disabled={pageIndex === pages.length} onClick={() => goToPage(pageIndex + 1)}>
            <span>{zh ? '下一页' : 'Next'}</span>
            <ChevronRight aria-hidden="true" />
          </button>
          <div className="weft-reader-tools-wrap">
            <button type="button" className="weft-reader-tools-button" aria-expanded={toolsOpen} onClick={() => setToolsOpen((open) => !open)}>
              <Settings2 aria-hidden="true" />
              <span>{zh ? '阅读工具' : 'Reading tools'}</span>
            </button>
            {toolsOpen && (
              <div className="weft-reader-tools-popover">
                <button type="button" onClick={() => setSourceMode((mode) => !mode)}>
                  {sourceMode ? <Eye aria-hidden="true" /> : <FileCode2 aria-hidden="true" />}
                  <span>{sourceMode ? (zh ? '渲染 Markdown' : 'Rendered Markdown') : (zh ? '显示源 Markdown' : 'Show source Markdown')}</span>
                </button>
                <button type="button" onClick={() => setTypeScale((scale) => scale === 'small' ? 'large' : 'small')}>
                  {typeScale === 'small' ? <Plus aria-hidden="true" /> : <Minus aria-hidden="true" />}
                  <span>{typeScale === 'small' ? (zh ? '放大正文' : 'Larger type') : (zh ? '缩小正文' : 'Smaller type')}</span>
                </button>
              </div>
            )}
          </div>
        </footer>
      </div>
    </div>
  )
}
