import type { ReactNode } from 'react'
import { useI18n } from '../../i18n'
import './diff.css'

export interface DiffRow {
  /** `gap` stands for lines that are the same and were left out. */
  kind: 'add' | 'del' | 'same' | 'gap'
  no?: number
  text: ReactNode
}

const SIGN = { add: '+', del: '−', same: '', gap: '' } as const

/** Two versions of the same text, one below the other. `prose` is for words, without it the lines are set as code. */
export function DiffRows({ rows, label, prose = false, testId, rowTestId }: { rows: readonly DiffRow[]; label: string; prose?: boolean; testId?: string; rowTestId?: string }) {
  const zh = useI18n().locale === 'zh-CN'
  const spoken = { add: zh ? '新增' : 'Added', del: zh ? '删去' : 'Removed' }
  return (
    <ol className="weft-diff" data-prose={prose || undefined} data-numbered={rows.some((row) => row.no !== undefined) || undefined} aria-label={label} data-testid={testId}>
      {rows.map((row, at) => (
        <li key={at} data-kind={row.kind} data-testid={rowTestId}>
          <small aria-hidden="true">{row.no}</small>
          <i aria-hidden="true">{SIGN[row.kind]}</i>
          <span>{(row.kind === 'add' || row.kind === 'del') && <span className="sr-only">{spoken[row.kind]}{zh ? '：' : ': '}</span>}{row.text || '\u00a0'}</span>
        </li>
      ))}
    </ol>
  )
}
