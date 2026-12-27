import type { ReactNode } from 'react'

export interface Ranked {
  id: string
  name: ReactNode
  /** What it is called for whoever cannot see it, when the name is more than words. */
  words?: string
  count: number
  /** Said in small beside the number. */
  note?: ReactNode
}

/** Things by how many there are. The line under each is in ink as far as its share of the largest goes. */
export function RankedList({ title, items, empty, testId, onPick }: { title?: string; items: readonly Ranked[]; empty: string; testId?: string; onPick?: (id: string) => void }) {
  const most = Math.max(1, ...items.map((item) => item.count))
  return (
    <div className="weft-ranked" data-testid={testId}>
      {title && <h3>{title}</h3>}
      {!items.length && <p className="weft-part-none">{empty}</p>}
      {items.map((item) => {
        const inside = <><span>{item.name}</span>{item.note && <small>{item.note}</small>}<b>{item.count.toLocaleString()}</b><i aria-hidden="true" style={{ width: `${(item.count / most) * 100}%` }} /></>
        return onPick
          ? <button key={item.id} type="button" aria-label={item.words && `${item.words} ${item.count}`} data-testid={testId && `${testId}-${item.id}`} onClick={() => onPick(item.id)}>{inside}</button>
          : <div key={item.id} data-testid={testId && `${testId}-${item.id}`}>{inside}</div>
      })}
    </div>
  )
}
