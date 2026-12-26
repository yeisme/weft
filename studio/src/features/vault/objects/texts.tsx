import type { ReactNode } from 'react'
import { labelFor } from '../../../formats/registry'
import { useI18nStore } from '../../../i18n'
import { extractDomain } from '../cardHelpers'
import { languageSwatchHex } from '../CodeStageCard'
import { dropRepeatedTitle } from '../cardText'
import { fileSize } from '../FileCard'
import { pictureUrl } from '../media/mediaKind'
import { codeTokens } from './codeTokens'
import { objectPicture, useHoverPosition, vars, type ObjectProps } from './objectMedia'
import { objectText } from './objectKind'

const plain = (line: string) => line.replace(/[*_`~]+/g, '').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').trim()

/** The first lines of a note. Enough Markdown for a tile, nothing that can run. */
function lines(text: string): ReactNode[] {
  return text.split('\n').slice(0, 26).map((raw, i) => {
    const line = raw.trim()
    if (!line) return null
    const [, mark, rest] = /^(#{1,6}|[-*+]|\d+[.)]|>)\s+(.*)$/.exec(line) ?? []
    if (!mark) return <p key={i}>{plain(line)}</p>
    if (mark.startsWith('#')) return <h4 key={i}>{plain(rest)}</h4>
    if (mark === '>') return <blockquote key={i}>{plain(rest)}</blockquote>
    return <li key={i}><span>{plain(rest)}</span></li>
  })
}

/** The excerpt of a note that is one block of code starts with the name of the language, on a line of its own. */
const FENCE = /^(?:glsl|hlsl|wgsl|js|jsx|ts|tsx|javascript|typescript|python|py|go|rust|swift|kotlin|java|c|cpp|css|scss|html|json|yaml|toml|sql|bash|sh|zsh)$/i

const code = (text: string[]) => text.map((line, i) => (
  <span key={i} data-line={i + 1}>{codeTokens(line).map(([word, kind], n) => kind ? <span key={n} data-tok={kind}>{word}</span> : word)}</span>
))

/** Notes and documents: the title, then as much of the text as fits. */
export function NoteObject({ asset }: ObjectProps) {
  const text = dropRepeatedTitle(objectText(asset), asset.title).split('\n')
  if (text[0]?.trim() === asset.title.trim()) text.shift()
  while (text.length && !text[0].trim()) text.shift()
  if (FENCE.test(text[0]?.trim().replace(/^`+/, '') ?? '')) {
    const end = text.findIndex((line, i) => i > 0 && /^\s*`{3,}\s*$/.test(line))
    return <CodeObject asset={asset} language={text[0].trim().replace(/^`+/, '')} source={text.slice(1, end < 0 ? undefined : end)} />
  }
  return (
    <div className="obj-face obj-ground obj-note">
      <h3 className="line-clamp-2">{asset.title}</h3>
      <div className="obj-note-text">{lines(text.join('\n'))}</div>
    </div>
  )
}

/** A line or two is set as large as it can be. */
export function QuoteObject({ asset }: ObjectProps) {
  return (
    <div className="obj-face obj-ground obj-quote">
      <p className="line-clamp-4">{plain(dropRepeatedTitle(objectText(asset), asset.title).replace(/^[>#\-*\s]+/, ''))}</p>
    </div>
  )
}

const NUMBER = /^[\s¥$€£+-]*\d[\d.,\s]*%?$/

/** A table shows its first real cells. The row and the column under the pointer light up. */
export function TableObject({ asset }: ObjectProps) {
  const facts = asset.blob?.facts
  const grid = facts?.grid ?? []
  const rows = grid.length
  const cols = Math.max(1, ...grid.map((row) => row.length))
  const hover = useHoverPosition((el, x, y) => {
    el.style.setProperty('--col', String(Math.min(cols - 1, Math.floor(x * cols))))
    el.style.setProperty('--row', String(Math.min(rows - 1, Math.floor(y * rows))))
  }, () => { /* the lanes fade out by themselves */ })
  const tabs = (facts?.sheets ?? []).map((sheet) => sheet.name).filter(Boolean)
  return (
    <div className="obj-face obj-table">
      <div className="obj-table-grid" style={vars({ '--rows': rows, '--cols': cols })} {...hover}>
        <table><tbody>
          {grid.map((row, r) => (
            <tr key={r}>
              {Array.from({ length: cols }, (_, c) => {
                const value = row[c] ?? ''
                const Cell = r === 0 ? 'th' : 'td'
                return <Cell key={c} data-number={NUMBER.test(value) || (r === 0 && NUMBER.test(grid[1]?.[c] ?? '')) ? '' : undefined}>{value}</Cell>
              })}
            </tr>
          ))}
        </tbody></table>
        <i className="obj-lane" data-lane="row" />
        <i className="obj-lane" data-lane="col" />
      </div>
      {tabs.length > 1 && <div className="obj-tabs">{tabs.slice(0, 3).map((name) => <span key={name}>{name}</span>)}</div>}
    </div>
  )
}

export function CodeObject({ asset, language, source }: Pick<ObjectProps, 'asset'> & { language?: string; source?: string[] }) {
  const name = source ? asset.title : asset.original_name || asset.title
  const kind = language || asset.language || /\.([a-z0-9]+)$/i.exec(name)?.[1] || labelFor(asset.blob?.format)
  return (
    <div className="obj-face obj-code">
      <header style={vars({ '--dot': languageSwatchHex(kind) })}><i /><b className="truncate">{name}</b><span>{kind.toLowerCase()}</span></header>
      <pre>{code((source ?? objectText(asset).split('\n')).slice(0, 14))}</pre>
    </div>
  )
}

/** The page title without the name of the site, which stands next to it anyway. */
export function pageTitle(title: string, site: string): string {
  const parts = title.split(/\s+[|·—–-]\s+/)
  if (parts.length < 2) return title
  const name = site.replace(/^www\./, '').split('.')[0].replace(/[^a-z0-9]/gi, '').toLowerCase()
  const last = parts[parts.length - 1].replace(/[^a-z0-9]/gi, '').toLowerCase()
  return last && (last.startsWith(name) || name.startsWith(last)) ? parts.slice(0, -1).join(' | ') : title
}

/** A saved page: its cover when it has one, the headline, and where it is from. */
export function LinkObject({ asset, height }: ObjectProps) {
  const site = extractDomain(asset.source_url, asset.source_label)
  const cover = pictureUrl(asset) ? objectPicture(asset, height) : ''
  const title = pageTitle(asset.title, site)
  const text = plain(dropRepeatedTitle(objectText(asset), asset.title).replace(/\n+/g, ' '))
  return (
    <div className="obj-face obj-ground obj-link" data-cover={cover ? '' : undefined}>
      {cover && <div className="obj-link-cover"><img className="obj-fill" src={cover} alt="" loading="lazy" decoding="async" draggable={false} /></div>}
      <div className="obj-link-words">
        <h3 className={cover ? 'line-clamp-1' : 'line-clamp-3'}>{title}</h3>
        {!cover && text && <p>{text}</p>}
        <footer><i aria-hidden="true">{site.slice(0, 1).toUpperCase()}</i><span className="truncate">{site}</span></footer>
      </div>
    </div>
  )
}

/** Everything Weft keeps without being able to look inside: what it is, large, and its name. */
export function FileObject({ asset }: ObjectProps) {
  const zh = useI18nStore((s) => s.locale) === 'zh-CN'
  const name = asset.original_name || asset.title
  const ext = /\.([a-z0-9]{1,6})$/i.exec(name)?.[1] ?? labelFor(asset.blob?.format)
  const entries = asset.blob?.facts?.entries
  return (
    <div className="obj-face obj-ground obj-file">
      <b>{ext.toUpperCase()}</b>
      <p className="line-clamp-2">{name}</p>
      <span>{[fileSize(asset.blob?.size ?? 0), entries ? (zh ? `${entries} 个文件` : `${entries} files`) : ''].filter(Boolean).join(' · ')}</span>
    </div>
  )
}
