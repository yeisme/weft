import { useState, type ReactNode } from 'react'
import { Check, Copy, FileSpreadsheet } from 'lucide-react'
import { host } from '../../host'
import { useM20EditorT } from '../../i18n/m20EditorCopy'
import type { MdAlign } from './markdownBlocks'

interface MarkdownTableBlockProps {
  headers: string[]
  rows: string[][]
  aligns?: MdAlign[]
  renderInline: (text: string, keyPrefix: string) => ReactNode
  compact?: boolean
}

function escapeCsvCell(cell: string): string {
  if (/[",\n\r]/.test(cell)) {
    return `"${cell.replace(/"/g, '""')}"`
  }
  return cell
}

export function tableToCsv(headers: string[], rows: string[][]): string {
  const allRows = [headers, ...rows]
  return allRows.map((row) => row.map(escapeCsvCell).join(',')).join('\n')
}

export function tableToMarkdown(headers: string[], rows: string[][]): string {
  const head = `| ${headers.join(' | ')} |`
  const sep = `| ${headers.map(() => '---').join(' | ')} |`
  const body = rows.map((row) => `| ${headers.map((_, i) => row[i] ?? '').join(' | ')} |`)
  return [head, sep, ...body].join('\n')
}

/** A table lies on the page like the text does: hairlines between rows, and its two ways out appear under the pointer. */
export function MarkdownTableBlock({
  headers,
  rows,
  aligns,
  renderInline,
  compact = false,
}: MarkdownTableBlockProps) {
  const mt = useM20EditorT()
  const [copiedMode, setCopiedMode] = useState<'csv' | 'md' | null>(null)

  const setAs = (column: number) => (aligns?.[column] ? { textAlign: aligns[column] } : undefined)

  const handleCopy = async (mode: 'csv' | 'md') => {
    const text = mode === 'csv' ? tableToCsv(headers, rows) : tableToMarkdown(headers, rows)
    try {
      await host.copyText(text)
      setCopiedMode(mode)
      setTimeout(() => setCopiedMode(null), 1400)
    } catch {
      // Keep the table action neutral when clipboard access is unavailable.
    }
  }

  return (
    <div data-testid="weft-md-table" className="weft-md-table">
      <div className="weft-md-table-tools">
        <button type="button" data-testid="md-table-copy-csv" onClick={() => void handleCopy('csv')}>
          {copiedMode === 'csv' ? <Check size={13} /> : <FileSpreadsheet size={13} />}{copiedMode === 'csv' ? mt('table.copied') : mt('table.copyCsv')}
        </button>
        <button type="button" data-testid="md-table-copy-md" onClick={() => void handleCopy('md')}>
          {copiedMode === 'md' ? <Check size={13} /> : <Copy size={13} />}{copiedMode === 'md' ? mt('table.copied') : mt('table.copyMd')}
        </button>
      </div>
      <div className="overflow-x-auto">
        <table className={compact ? '!text-[12px]' : undefined}>
          <thead>
            <tr>{headers.map((h, i) => <th key={i} style={setAs(i)}>{renderInline(h, `th-${i}`)}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map((row, r) => (
              <tr key={r}>{headers.map((_, c) => <td key={c} style={setAs(c)}>{renderInline(row[c] ?? '', `td-${r}-${c}`)}</td>)}</tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
