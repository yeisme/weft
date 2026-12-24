import type { ReactNode } from 'react'
import { labelFor } from '../../../formats/registry'
import { extractDomain } from '../cardHelpers'
import { languageSwatchHex } from '../CodeStageCard'
import { dropRepeatedTitle } from '../cardText'
import { codeTokens } from './codeTokens'
import { paperTint, useHoverPosition, vars, type ObjectProps } from './objectMedia'
import { objectText } from './objectKind'

const plain = (line: string) => line.replace(/[*_`~]+/g, '').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').trim()

/** The first lines of a note, set as it would be printed. Enough Markdown for a card, nothing that can run. */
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

/** Notes and documents are a sheet of paper that is as wide as the text needs. */
export function SheetObject({ asset }: ObjectProps) {
  const text = dropRepeatedTitle(objectText(asset), asset.title).split('\n')
  if (text[0]?.trim() === asset.title.trim()) text.shift()
  const body = text.join('\n')
  return (
    <>
      {(asset.blob?.facts?.words ?? body.length) > 300 && <i className="obj-leaf" />}
      <div className="obj-paper obj-face obj-sheet">
        <div className="obj-sheet-text"><h3>{asset.title}</h3>{lines(body)}</div>
      </div>
    </>
  )
}

/** A line or two goes on an index card, the same card the drawers are full of. */
export function CardObject({ asset }: ObjectProps) {
  const text = plain(objectText(asset).replace(/^[>#\-*\s]+/, ''))
  return (
    <div className="obj-paper obj-face obj-index" style={vars({ '--skip': text.length > 34 ? 1 : 2 })}>
      <div className="obj-index-head"><span className="truncate">{asset.title}</span><span className="tabular-nums">{asset.created_at.slice(5, 10).replace('-', '.')}</span></div>
      <p className="line-clamp-4">{text}</p>
    </div>
  )
}

const NUMBER = /^[\s¥$€£+-]*\d[\d.,\s]*%?$/

/** A table is a page of a ledger with its first real cells. The row and the column under the pointer light up. */
export function LedgerObject({ asset }: ObjectProps) {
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
    <div className="obj-paper obj-face obj-ledger">
      <div className="obj-ledger-grid" style={vars({ '--rows': rows, '--cols': cols })} {...hover}>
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
        <i className="obj-ledger-lane" data-lane="row" />
        <i className="obj-ledger-lane" data-lane="col" />
      </div>
      <div className="obj-tabs">{(tabs.length ? tabs : [asset.title]).slice(0, 3).map((name) => <span key={name}>{name}</span>)}</div>
    </div>
  )
}

export function CodeObject({ asset }: ObjectProps) {
  const source = objectText(asset)
  const name = asset.original_name || asset.title
  const language = asset.language || /\.([a-z0-9]+)$/i.exec(name)?.[1] || labelFor(asset.blob?.format)
  return (
    <div className="obj-code obj-face">
      <header style={vars({ '--dot': languageSwatchHex(language) })}><i /><b className="truncate font-medium">{name}</b><span>{language.toLowerCase()}</span></header>
      <pre>
        {source.split('\n').slice(0, 14).map((line, i) => (
          <span key={i} data-line={i + 1}>{codeTokens(line).map(([text, kind], n) => kind ? <span key={n} data-tok={kind}>{text}</span> : text)}</span>
        ))}
      </pre>
    </div>
  )
}

/** A saved page is a clipping: who wrote it, the headline, the first lines. */
export function ClippingObject({ asset }: ObjectProps) {
  const site = extractDomain(asset.source_url, asset.source_label)
  const text = plain(objectText(asset).replace(/\n+/g, ' '))
  return (
    <div className="obj-clip-shadow">
      <div className="obj-paper obj-clipping" data-long={text.length > 110} style={vars({ '--dot': paperTint(site).replace('34%', '88%') })}>
        <header><i aria-hidden="true">{site.slice(0, 1).toUpperCase()}</i><span className="truncate">{site}</span></header>
        <h3 className="line-clamp-3">{asset.title}</h3>
        <p>{text}</p>
      </div>
    </div>
  )
}
