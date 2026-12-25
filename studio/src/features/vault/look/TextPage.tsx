import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronRight } from 'lucide-react'
import { WeftMarkdown } from '../../../components/markdown/WeftMarkdown'
import { Button } from '../../../components/ui/Button'
import { Skeleton } from '../../../components/ui/Skeleton'
import { useI18n } from '../../../i18n'
import { codeTokens } from '../objects/codeTokens'
import { isNumber, tableRows } from './tableText'
import './look.css'

export interface TextPageProps {
  src: string
  title: string
  mime?: string
  /** The language of code. Notes have none. */
  language?: string
  onAssetClick?: (assetId: string) => void
}

const PROSE = /^(markdown|md|text|plain|txt|)$/i
/** Colouring words is not worth a wait in a very long file. */
const COLOURED_LINES = 4000

function Tree({ label, value, depth = 0 }: { label?: string; value: unknown; depth?: number }) {
  const [open, setOpen] = useState(depth < 2)
  const name = label !== undefined && <b>{label}</b>
  if (value === null || typeof value !== 'object') return <p>{name}<span data-type={value === null ? 'null' : typeof value}>{JSON.stringify(value)}</span></p>
  const entries = Array.isArray(value) ? value.map((item, i) => [String(i), item] as const) : Object.entries(value)
  return (
    <div>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}><ChevronRight size={12} strokeWidth={2.2} />{name}<small>{Array.isArray(value) ? `[${entries.length}]` : `{${entries.length}}`}</small></button>
      {open && <div>{entries.map(([key, item]) => <Tree key={key} label={key} value={item} depth={depth + 1} />)}</div>}
    </div>
  )
}

function Table({ text }: { text: string }) {
  const zh = useI18n().locale === 'zh-CN'
  const { rows, more } = useMemo(() => tableRows(text), [text])
  const wide = Math.max(1, ...rows.slice(0, 50).map((row) => row.length))
  const [head, ...body] = rows
  const cells = (row: string[], Cell: 'th' | 'td') => Array.from({ length: wide }, (_, c) => <Cell key={c} data-number={isNumber(row[c] ?? '') || (Cell === 'th' && isNumber(body[0]?.[c] ?? '')) ? '' : undefined}>{row[c] ?? ''}</Cell>)
  return (
    <div className="weft-look-table" data-testid="table-viewer">
      <table><thead><tr>{cells(head ?? [], 'th')}</tr></thead><tbody>{body.map((row, i) => <tr key={i}>{cells(row, 'td')}</tr>)}</tbody></table>
      {more > 0 && <p>{zh ? `还有 ${more.toLocaleString()} 行，用默认应用打开可以看全` : `${more.toLocaleString()} more rows. Open the file to see them all.`}</p>}
    </div>
  )
}

/** Writing, set to be read: a note in one column, code with its lines numbered, a table as a table. */
export function TextPage({ src, title, mime = '', language = '', onAssetClick }: TextPageProps) {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const query = useQuery({
    queryKey: ['vault', 'text', src],
    queryFn: async ({ signal }) => {
      const res = await fetch(src, { signal, credentials: 'same-origin' })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return res.text()
    },
    staleTime: 60_000, retry: false,
  })
  const text = query.data ?? ''
  const kind = mime.toLowerCase().split(';')[0]
  const json = useMemo(() => {
    if (kind !== 'application/json' || !text) return undefined
    try { return { value: JSON.parse(text) as unknown } } catch { return undefined }
  }, [kind, text])

  let page
  if (query.isPending) page = <div className="weft-look-prose" aria-busy="true"><Skeleton shape="line" lines={9} /></div>
  else if (query.isError) {
    page = (
      <div className="weft-look-lost" role="status">
        <p>{zh ? '没能读出这份文件的内容。' : 'The text of this file could not be read.'}</p>
        <Button size="sm" variant="secondary" onClick={() => void query.refetch()}>{t('common.refresh')}</Button>
      </div>
    )
  } else if (!text.trim()) page = <div className="weft-look-lost"><p>{zh ? '这份文件是空的。' : 'This file is empty.'}</p></div>
  else if (json) page = <div className="weft-look-tree" data-testid="json-tree-viewer"><Tree value={json.value} /></div>
  else if (kind === 'text/csv' || kind === 'text/tab-separated-values') page = <Table text={text} />
  else if (kind === 'text/markdown') {
    // A page of its own has a heading. When the note does not bring one along, it gets the name of the file.
    const named = /^\s*#\s/.test(text) || /^\s*(`{3,}|<|---)/.test(text)
    page = <article className="weft-look-prose">{!named && <h1>{title}</h1>}<WeftMarkdown key={src} content={text} showToolbar={false} hideMeta uiMode="readonly" className="weft-look-md" onAssetClick={onAssetClick} /></article>
  } else if (PROSE.test(language) && !/json|xml|yaml|javascript|x-/.test(kind)) page = <article className="weft-look-prose"><pre>{text}</pre></article>
  else {
    const lines = text.replace(/\n$/, '').split('\n')
    page = (
      <pre className="weft-look-code" style={{ '--digits': String(lines.length).length } as React.CSSProperties}>
        {lines.map((line, i) => <span key={i} data-line={i + 1}>{lines.length > COLOURED_LINES ? line || ' ' : codeTokens(line).map(([word, tok], n) => (tok ? <i key={n} data-tok={tok}>{word}</i> : word))}{'\n'}</span>)}
      </pre>
    )
  }
  return <div data-testid="media-stage-document" className="weft-look-page">{page}</div>
}
