import { useState, type ReactNode } from 'react'
import { Check, Copy, FileSpreadsheet } from 'lucide-react'
import { host } from '../../host'
import { useM20EditorT } from '../../i18n/m20EditorCopy'

interface MarkdownTableBlockProps {
  headers: string[]
  rows: string[][]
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

export function MarkdownTableBlock({
  headers,
  rows,
  renderInline,
  compact = false,
}: MarkdownTableBlockProps) {
  const mt = useM20EditorT()
  const [copiedMode, setCopiedMode] = useState<'csv' | 'md' | null>(null)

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
    <div
      data-testid="weft-md-table"
      className="group relative my-3 overflow-x-auto rounded-[10px] border border-[var(--line)] bg-[var(--bg-surface)] shadow-[var(--shadow-card)]"
    >
      <div className="flex items-center justify-end gap-1 border-b border-[var(--line)] bg-[var(--bg-rail)] px-2 py-1 opacity-85 transition-opacity group-hover:opacity-100">
        <button
          type="button"
          data-testid="md-table-copy-csv"
          onClick={() => void handleCopy('csv')}
          className="inline-flex items-center gap-1 rounded-[4px] px-1.5 py-0.5 text-[10px] font-medium text-[var(--ink-2)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
        >
          {copiedMode === 'csv' ? (
            <Check className="h-2.5 w-2.5 text-[var(--ok)]" />
          ) : (
            <FileSpreadsheet className="h-2.5 w-2.5" />
          )}
          <span>{copiedMode === 'csv' ? mt('table.copied') : mt('table.copyCsv')}</span>
        </button>
        <button
          type="button"
          data-testid="md-table-copy-md"
          onClick={() => void handleCopy('md')}
          className="inline-flex items-center gap-1 rounded-[4px] px-1.5 py-0.5 text-[10px] font-medium text-[var(--ink-2)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
        >
          {copiedMode === 'md' ? (
            <Check className="h-2.5 w-2.5 text-[var(--ok)]" />
          ) : (
            <Copy className="h-2.5 w-2.5" />
          )}
          <span>{copiedMode === 'md' ? mt('table.copied') : mt('table.copyMd')}</span>
        </button>
      </div>
      <table className={`w-full border-collapse text-left ${compact ? 'text-[11px]' : 'text-[12px]'}`}>
        <thead>
          <tr className="border-b border-[var(--line)] bg-[var(--bg-rail)]">
            {headers.map((h, hIdx) => (
              <th
                key={`th-${hIdx}`}
                className="px-2.5 py-1.5 font-semibold text-[var(--ink)]"
              >
                {renderInline(h, `th-${hIdx}`)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--line)]">
          {rows.map((row, rIdx) => (
            <tr key={`tr-${rIdx}`} className="hover:bg-[var(--bg-hover)]/45">
              {headers.map((_, cIdx) => (
                <td key={`td-${rIdx}-${cIdx}`} className="px-2.5 py-1.5 text-[var(--ink-2)]">
                  {renderInline(row[cIdx] ?? '', `td-${rIdx}-${cIdx}`)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
