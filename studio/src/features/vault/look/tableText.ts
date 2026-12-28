/** Splits CSV or TSV into rows. Quoted fields may hold separators, quotes and line breaks. */
export function tableRows(text: string, limit = 1000): { rows: string[][]; more: number } {
  const head = text.slice(0, 2000).split('\n', 1)[0] ?? ''
  const mark = ['\t', ';', ','].map((c) => [c, head.split(c).length] as const).sort((a, b) => b[1] - a[1])[0][0]
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  let more = 0
  const end = () => {
    row.push(cell)
    if (row.length > 1 || row[0].trim()) { if (rows.length < limit) rows.push(row); else more += 1 }
    row = []
    cell = ''
  }
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i]
    if (quoted) {
      if (c !== '"') cell += c
      else if (text[i + 1] === '"') { cell += '"'; i += 1 } else quoted = false
    } else if (c === '"' && !cell) quoted = true
    else if (c === mark) { row.push(cell); cell = '' }
    else if (c === '\n') end()
    else if (c !== '\r') cell += c
  }
  if (cell || row.length) end()
  return { rows, more }
}

export const isNumber = (value: string) => /^[\s¥$€£+-]*\d[\d.,\s]*%?$/.test(value)
