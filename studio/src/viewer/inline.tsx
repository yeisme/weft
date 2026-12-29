import { Fragment, type MouseEvent, type ReactNode } from 'react'
import { Image as ImageIcon } from 'lucide-react'
import { parseInlineMath } from '../components/markdown/mathSyntax'
import { parseInlineWeftTokens, type NonAssetEntityKind } from '../components/markdown/markdownTokens'
import { scanInlineFormats } from '../components/markdown/richBlockModel'
import type { PackAsset } from './pack'
import { Tex } from './tex'

export interface Context {
  zh: boolean
  assets: ReadonlyMap<string, PackAsset>
  /** What each footnote says, by its number. */
  notes: ReadonlyMap<string, string>
}

/** Goes to something on this page without touching the address, which may have held a code. */
export function goTo(id: string) {
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  document.getElementById(id)?.scrollIntoView?.({ block: 'center', behavior: reduced ? 'auto' : 'smooth' })
}

const jump = (id: string) => (event: MouseEvent) => {
  event.preventDefault()
  goTo(id)
}

/** Only addresses that lead out of the page become links: a path would point at whatever host the folder lies on. */
const leadsOut = (url: string) => /^(https?:\/\/|mailto:)/i.test(url)

const KINDS: Record<NonAssetEntityKind, [string, string]> = {
  task: ['任务', 'a task'], topic: ['话题', 'a topic'], module: ['模块', 'a module'], project: ['文档', 'a document'],
  prototype: ['原型', 'a prototype'], tag: ['标签', 'a tag'], canvas: ['画布', 'a canvas'], digest: ['简报', 'a digest'],
}

function ExternalPicture({ address, alt, zh }: { address: string; alt: string; zh: boolean }) {
  return (
    <a href={address} target="_blank" rel="noopener noreferrer">
      <ImageIcon aria-hidden="true" className="weft-share-inline-sign" />{alt || (zh ? '图片' : 'Picture')}
    </a>
  )
}

/** Links between notes, names of assets and other things of the vault: words here, and a way to the file if it came along. */
function words(text: string, ctx: Context, key: string): ReactNode[] {
  return parseInlineWeftTokens(text).map((token, i) => {
    const k = `${key}.${i}`
    if (token.kind === 'text') return <Fragment key={k}>{ctx.zh ? token.value.replaceAll('Unavailable asset', '（文件没有带上）') : token.value}</Fragment>
    if (token.kind === 'highlight') return <mark key={k}>{words(token.value, ctx, k)}</mark>
    if (token.kind === 'wikilink') return <Fragment key={k}>{token.label}</Fragment>
    if (token.kind === 'var') return <span key={k} className="weft-blank weft-share-blank">{token.raw}</span>
    if (token.kind === 'tag') return <span key={k} className="weft-share-tag">{token.raw}</span>
    if (token.kind === 'math') return <Tex key={k} formula={token.formula} display={token.display} />
    if (token.kind === 'dollar') return <Fragment key={k}>$</Fragment>
    if (token.kind === 'entity') return <Fragment key={k}>{token.label?.trim() || KINDS[token.entityKind][ctx.zh ? 0 : 1]}</Fragment>
    if (token.kind === 'footnote') {
      return (
        <sup key={k} id={`fnref-${token.id}`} className="weft-fn">
          <button type="button" title={ctx.notes.get(token.id)} aria-label={`${ctx.zh ? '脚注' : 'Footnote'} ${token.id}`} onClick={jump(`fn-${token.id}`)}>{token.id}</button>
        </sup>
      )
    }
    const asset = ctx.assets.get(token.assetId)
    const name = token.label?.trim() || asset?.title || (ctx.zh ? '一份素材' : 'a file')
    if (!asset) return <Fragment key={k}>{name}</Fragment>
    return <a key={k} href={`#file-${asset.id}`} className="weft-share-ref" onClick={jump(`file-${asset.id}`)}>{name}</a>
  })
}

/** One line of Markdown: emphasis, code, pictures, links, formulas and the marks of the vault. */
export function inline(text: string, ctx: Context, key = 'i'): ReactNode[] {
  const out: ReactNode[] = []
  let last = 0
  for (const { start, end, raw } of scanInlineFormats(text)) {
    const k = `${key}.${start}`
    if (start > last) out.push(...words(text.slice(last, start), ctx, `${key}.${last}`))
    last = end
    if (raw === '\\$') out.push(<Fragment key={k}>$</Fragment>)
    else if (raw.startsWith('$')) {
      const math = parseInlineMath(raw)
      if (math) out.push(<Tex key={k} formula={math.formula} display={math.display} />)
    } else if (raw.startsWith('==')) out.push(<mark key={k}>{inline(raw.slice(2, -2), ctx, k)}</mark>)
    else if (raw.startsWith('`')) out.push(<code key={k}>{raw.slice(1, -1)}</code>)
    else if (raw.startsWith('@[')) out.push(...words(raw, ctx, k))
    else if (raw.startsWith('![')) {
      const held = /^!\[([^\]]*)\]\(weft:\/\/asset\/([\w-]+(?:\.[\w-]+)*)\)$/.exec(raw)
      const away = /^!\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)$/.exec(raw)
      const asset = held ? ctx.assets.get(held[2]) : undefined
      if (asset?.url && asset.kind === 'image') out.push(<img key={k} id={`file-${asset.id}`} data-file={asset.id} className="weft-inline-picture" src={asset.url} alt={held?.[1] || asset.title} />)
      else if (away) out.push(<ExternalPicture key={k} address={away[2]} alt={away[1]} zh={ctx.zh} />)
      else out.push(<Fragment key={k}>{held?.[1] || (ctx.zh ? '图片' : 'Picture')}</Fragment>)
    } else if (raw.startsWith('**')) out.push(<strong key={k}>{words(raw.slice(2, -2), ctx, k)}</strong>)
    else if (raw.startsWith('~~')) out.push(<del key={k}>{words(raw.slice(2, -2), ctx, k)}</del>)
    else if (raw.startsWith('*')) out.push(<em key={k}>{words(raw.slice(1, -1), ctx, k)}</em>)
    else if (raw.startsWith('[![')) {
      const badge = /^\[!\[([^\]]*)\]\([^\s)]+\)\]\(([^)]+)\)$/.exec(raw)
      out.push(badge && leadsOut(badge[2].trim()) ? <ExternalPicture key={k} address={badge[2].trim()} alt={badge[1]} zh={ctx.zh} /> : <Fragment key={k}>{raw}</Fragment>)
    } else {
      const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(raw)
      const url = link?.[2].trim() ?? ''
      out.push(link && leadsOut(url)
        ? <a key={k} href={url} target="_blank" rel="noopener noreferrer">{words(link[1], ctx, k)}</a>
        : <Fragment key={k}>{link ? link[1] : raw}</Fragment>)
    }
  }
  if (last < text.length) out.push(...words(text.slice(last), ctx, `${key}.${last}`))
  return out
}
