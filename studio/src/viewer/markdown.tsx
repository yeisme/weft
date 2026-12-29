import { Fragment, useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import { AlertTriangle, Check, ChevronRight, Copy, CornerUpLeft, Info, Lightbulb, ShieldAlert } from 'lucide-react'
import { listTree, type ListNode } from '../components/markdown/listSyntax'
import { parseMarkdownBlocks, stripMarkdownToPlainText, type MdBlock } from '../components/markdown/markdownBlocks'
import { slugifyHeading, tokenizeCodeLine, type AlertKind } from '../components/markdown/markdownTokens'
import { ReadOnlyUi } from '../components/markdown/ReadOnlyUi'
import { svgDisplayCap, svgTitle, svgUsesDarkInk } from '../components/markdown/svgExport'
import { readUiSpecs } from '../components/markdown/uiDocument'
import { isUiLanguage } from '../components/markdown/uiSource'
import { goTo, inline, type Context } from './inline'
import { AssetBlock } from './media'
import type { PackAsset } from './pack'
import { Formula } from './tex'

interface Page extends Context {
  /** The headings of the text, for a contents list written into it. */
  toc: { id: string; level: number; title: string }[]
  ids: ReadonlyMap<MdBlock, string>
}

/** The exporter writes these words where the text pointed at a file that is not part of the document. */
const GONE = 'Unavailable asset'
const isGone = (block?: MdBlock) => block?.type === 'paragraph' && block.text.trim() === GONE
const goneWords = (n: number, zh: boolean) => (zh
  ? `这里原有${n > 1 ? ` ${n} 个` : '一个'}文件，没有随分享带上。`
  : n > 1 ? `${n} files stood here; they did not come with the share.` : 'A file stood here; it did not come with the share.')

type Tone = 'note' | 'tip' | 'warn' | 'important' | 'caution'
const SIGNS = { note: Info, tip: Lightbulb, warn: AlertTriangle, important: ShieldAlert, caution: ShieldAlert }
const TONES: Record<AlertKind | 'note' | 'tip' | 'warn', Tone> = { NOTE: 'note', TIP: 'tip', IMPORTANT: 'important', WARNING: 'warn', CAUTION: 'caution', note: 'note', tip: 'tip', warn: 'warn' }
const NAMES: Record<Tone, [string, string]> = { note: ['说明', 'Note'], tip: ['提示', 'Tip'], warn: ['注意', 'Warning'], important: ['重要', 'Important'], caution: ['警示', 'Caution'] }

/** A remark set apart from the text by a tint of its tone. One that can be folded folds. */
function Remark({ tone, name, fold, children }: { tone: Tone; name: ReactNode; fold?: 'open' | 'closed' | null; children: ReactNode }) {
  const Sign = SIGNS[tone]
  const head = <><Sign size={14} aria-hidden="true" /><span>{name}</span></>
  if (!fold) return <div className="weft-share-remark" data-tone={tone}><p className="weft-share-remark-name">{head}</p>{children}</div>
  return (
    <details className="weft-share-remark" data-tone={tone} open={fold === 'open'}>
      <summary className="weft-share-remark-name">{head}<ChevronRight size={14} aria-hidden="true" className="weft-share-turn" /></summary>
      {children}
    </details>
  )
}

/** A window of code with its language and a way to copy it. A long one shows its beginning first. */
function Code({ code, language, zh }: { code: string; language: string; zh: boolean }) {
  const [copied, setCopied] = useState(false)
  const [all, setAll] = useState(false)
  const lines = code.replace(/\n$/, '').split('\n')
  const long = lines.length > 16
  const shown = long && !all ? lines.slice(0, 12) : lines
  return (
    <div className="weft-share-code">
      <div className="weft-share-code-bar">
        <span>{language}</span>
        {typeof navigator !== 'undefined' && navigator.clipboard && (
          <button type="button" onClick={() => void navigator.clipboard.writeText(code).then(() => setCopied(true), () => setCopied(false))} onBlur={() => setCopied(false)}>
            {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}{copied ? (zh ? '已复制' : 'Copied') : (zh ? '复制' : 'Copy')}
          </button>
        )}
      </div>
      <pre>
        <code>
          {shown.map((line, i) => (
            <span key={i} className="weft-share-line">
              {language ? tokenizeCodeLine(line, language).map((token, j) => <span key={j} data-syn={token.type}>{token.text}</span>) : line}
              {'\n'}
            </span>
          ))}
        </code>
      </pre>
      {long && !all && <button type="button" className="weft-share-code-more" onClick={() => setAll(true)}>{zh ? `展开全部 ${lines.length} 行` : `Show all ${lines.length} lines`}</button>}
    </div>
  )
}

/**
 * A drawing is shown as a picture, where whatever it may carry besides lines and colours stays asleep. It is as large as in the
 * Studio: a small one is not blown up to the width of the text. Unless it says light colours only, it was drawn for white, and
 * on a dark page gets paper under it.
 */
function Drawing({ code, zh }: { code: string; zh: boolean }) {
  if (!/<svg[\s>]/i.test(code)) return <Code code={code} language="svg" zh={zh} />
  const source = code.trim().replace(/^<\?xml[^>]*>\s*/, '')
  const svg = /\sxmlns=/.test(source) ? source : source.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"')
  const cap = svgDisplayCap(svg)
  const light = /(?:stroke|fill)\s*=\s*"(?:#f{3}(?:f{3})?|white)"/i.test(svg) && !svgUsesDarkInk(svg)
  return <img className="weft-share-drawing" data-paper={light ? undefined : true} style={cap ? ({ '--svg-width': `min(100%, ${cap}px)` } as CSSProperties) : undefined}
    src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`} alt={svgTitle(svg) ?? (zh ? '图' : 'Drawing')} />
}

function Result({ lang, code, unclosed, zh }: { lang: string; code: string; unclosed?: boolean; zh: boolean }) {
  const specs = readUiSpecs({ lang, code, unclosed: Boolean(unclosed) })
  if (specs.length === 0) return <p role="note" className="weft-share-missing">{zh ? '这段内容暂时无法显示。' : 'This block could not be displayed.'}</p>
  return <ReadOnlyUi specs={specs} locale={zh ? 'zh-CN' : 'en'} />
}

function list(node: ListNode, page: Page, key: string): ReactNode {
  const Tag = node.ordered ? 'ol' : 'ul'
  const tasks = !node.ordered && node.items.some(({ item }) => item.checked !== undefined)
  return (
    <Tag key={key} className={tasks ? 'weft-task-list' : undefined} start={node.start && node.start !== 1 ? node.start : undefined}>
      {node.items.map(({ item, inner }) => {
        const k = `${key}.${item.lineIndex}`
        const words = <span className={item.checked ? 'weft-share-done' : item.text === GONE ? 'weft-share-missing' : undefined}>{item.text === GONE ? goneWords(1, page.zh) : inline(item.text, page, k)}</span>
        const nested = inner.map((child, i) => list(child, page, `${k}.${i}`))
        if (item.checked === undefined) return <li key={k}>{words}{nested}</li>
        return (
          <li key={k} className="task-list-item">
            <input type="checkbox" checked={item.checked} readOnly tabIndex={-1} aria-label={item.text} onClick={(e) => e.preventDefault()} />
            {nested.length > 0 ? <div>{words}{nested}</div> : words}
          </li>
        )
      })}
    </Tag>
  )
}

function Contents({ page }: { page: Page }) {
  const highest = Math.min(...page.toc.map((h) => h.level))
  return (
    <nav className="weft-embed weft-toc" aria-label={page.zh ? '目录' : 'Contents'}>
      <div className="weft-contents-name">{page.zh ? '目录' : 'Contents'}</div>
      {page.toc.map((h) => (
        <button key={h.id} type="button" className="weft-toc-item" data-top={h.level === highest || undefined} style={{ '--toc-depth': h.level - highest } as CSSProperties} onClick={() => goTo(h.id)}>{h.title}</button>
      ))}
    </nav>
  )
}

function one(block: MdBlock, page: Page, key: string): ReactNode {
  const { zh } = page
  const nested = (body: string) => all(parseMarkdownBlocks(body, 1), page, `${key}.n`)
  switch (block.type) {
    case 'frontmatter':
      return block.entries.length === 0 ? null : <dl className="weft-share-props">{block.entries.map((entry) => <div key={`${entry.key}-${entry.value}`}><dt>{entry.key}</dt><dd>{entry.value}</dd></div>)}</dl>
    case 'heading': {
      const Tag = `h${block.level}` as 'h1' | 'h2' | 'h3' | 'h4'
      return <Tag id={page.ids.get(block) ?? `${key}-h`}>{inline(block.text, page, key)}</Tag>
    }
    case 'code': {
      const language = block.language.trim().toLowerCase()
      if (isUiLanguage(language)) return <Result lang={language} code={block.code} unclosed={block.unclosed} zh={zh} />
      if (language === 'svg' || language === 'weft-svg') return <Drawing code={block.code} zh={zh} />
      return <Code code={block.code} language={language === 'html-preview' ? 'html' : language} zh={zh} />
    }
    case 'mdx_ui':
      return <Result lang="mdx-ui" code={block.source} unclosed={block.unclosed} zh={zh} />
    case 'math':
      return <Formula formula={block.formula} zh={zh} />
    case 'hr':
      return <hr />
    case 'asset_card': {
      const asset = page.assets.get(block.assetId)
      if (asset) return <AssetBlock asset={asset} zh={zh} id={`file-${asset.id}`} />
      const gone = zh ? '这个文件没有随分享带上' : 'this file did not come with the share'
      return <p className="weft-share-missing">{block.label ? (zh ? `${block.label}（${gone}）` : `${block.label} (${gone})`) : (zh ? gone : 'This file did not come with the share')}</p>
    }
    case 'callout':
      return <Remark tone={TONES[block.kind]} name={block.title || NAMES[TONES[block.kind]][zh ? 0 : 1]}>{nested(block.body)}</Remark>
    case 'alert': {
      const tone = TONES[block.kind]
      return (
        <Remark tone={tone} fold={block.fold} name={block.title ? inline(block.title, page, `${key}.t`) : NAMES[tone][zh ? 0 : 1]}>
          {block.body.trim() ? nested(block.body) : null}
        </Remark>
      )
    }
    case 'details':
      return (
        <details className="weft-md-details">
          <summary><ChevronRight size={14} aria-hidden="true" className="weft-share-turn" /><span>{inline(block.summary, page, `${key}.s`)}</span></summary>
          <div className="weft-share-indent">{nested(block.body)}</div>
        </details>
      )
    case 'blockquote':
      return <blockquote>{block.text.split(/\n\s*\n/).map((part, i) => <p key={i}>{inline(part, page, `${key}.${i}`)}</p>)}</blockquote>
    case 'toc':
      return page.toc.length > 0 ? <Contents page={page} /> : null
    case 'footnotes':
      return (
        <section className="weft-footnotes weft-share-notes" aria-label={zh ? '脚注' : 'Footnotes'}>
          <ol>
            {block.items.map((item) => (
              <li key={item.id} id={`fn-${item.id}`}>
                <span className="weft-share-note-id">{item.id}</span>
                <span>
                  {inline(item.text, page, `${key}.${item.id}`)}
                  <button type="button" className="weft-share-back" aria-label={zh ? '回到正文' : 'Back to the text'} title={zh ? '回到正文' : 'Back to the text'} onClick={() => goTo(`fnref-${item.id}`)}><CornerUpLeft size={13} aria-hidden="true" /></button>
                </span>
              </li>
            ))}
          </ol>
        </section>
      )
    case 'table': {
      const set = (i: number) => (block.aligns?.[i] ? { textAlign: block.aligns[i] } : undefined)
      return (
        <div className="weft-share-table">
          <table>
            <thead><tr>{block.headers.map((head, i) => <th key={i} style={set(i)}>{inline(head, page, `${key}.h${i}`)}</th>)}</tr></thead>
            <tbody>{block.rows.map((row, r) => <tr key={r}>{block.headers.map((_, c) => <td key={c} style={set(c)}>{inline(row[c] ?? '', page, `${key}.${r}.${c}`)}</td>)}</tr>)}</tbody>
          </table>
        </div>
      )
    }
    case 'list':
      return list(listTree(block.ordered, block.start, block.items), page, key)
    default:
      return <p>{inline(block.text, page, key)}</p>
  }
}

/** Several files missing one after the other are said once, with their number. */
function all(blocks: MdBlock[], page: Page, key: string): ReactNode {
  return blocks.map((block, i) => {
    const k = `${key}.${i}`
    if (!isGone(block)) return <Fragment key={k}>{one(block, page, k)}</Fragment>
    if (isGone(blocks[i - 1])) return null
    let n = 1
    while (isGone(blocks[i + n])) n += 1
    return <p key={k} className="weft-share-missing">{goneWords(n, page.zh)}</p>
  })
}

const noAssets: ReadonlyMap<string, PackAsset> = new Map()

/** The text of a shared document, set as it is set in the Studio. */
export function ShareMarkdown({ content, locale = 'zh-CN', assets = noAssets }: { content: string; locale?: string; assets?: ReadonlyMap<string, PackAsset> }) {
  const zh = locale === 'zh-CN'
  const blocks = useMemo(() => parseMarkdownBlocks(content), [content])
  const { toc, ids, notes } = useMemo(() => {
    const toc: Page['toc'] = []
    const ids = new Map<MdBlock, string>()
    const notes = new Map<string, string>()
    for (const block of blocks) {
      if (block.type === 'heading') {
        const title = stripMarkdownToPlainText(block.text)
        const id = slugifyHeading(title, toc.length)
        ids.set(block, id)
        toc.push({ id, level: block.level, title })
      } else if (block.type === 'footnotes') for (const item of block.items) notes.set(item.id, stripMarkdownToPlainText(item.text))
    }
    return { toc, ids, notes }
  }, [blocks])
  return <div className="weft-prose share-markdown">{all(blocks, { zh, assets, notes, toc, ids }, 'b')}</div>
}

/** The files the text shows where they belong, so that they are not listed once more underneath it. */
export function shownInText(content: string): Set<string> {
  const shown = new Set<string>()
  const look = (blocks: MdBlock[]) => {
    for (const block of blocks) {
      if (block.type === 'asset_card') shown.add(block.assetId)
      else if (block.type === 'callout' || block.type === 'alert' || block.type === 'details') look(parseMarkdownBlocks(block.body, 1))
      else if (block.type === 'paragraph' || block.type === 'list' || block.type === 'blockquote' || block.type === 'table') {
        const text = block.type === 'list' ? block.items.map((item) => item.text).join('\n') : block.type === 'table' ? [block.headers, ...block.rows].flat().join('\n') : block.text
        for (const [, id] of text.matchAll(/!\[[^\]]*\]\(weft:\/\/asset\/([\w-]+(?:\.[\w-]+)*)\)/g)) shown.add(id)
      }
    }
  }
  look(parseMarkdownBlocks(content))
  return shown
}
