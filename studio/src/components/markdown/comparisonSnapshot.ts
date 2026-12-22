import { createContext, useContext, useLayoutEffect, type MutableRefObject } from 'react'
import type { UiSpec } from './generativeUiSpec'

type Comparison = Extract<UiSpec, { kind: 'asset-compare' }>

// Scoped to one assistant reply. Saving a card uses its visible pair without
// rewriting the original answer or dropping the remaining alternatives.
export const ComparisonSnapshot = createContext<MutableRefObject<string | null> | null>(null)

export function useComparisonSnapshot(spec: Comparison, pair: number[], diff: boolean) {
  const snapshotRef = useContext(ComparisonSnapshot)
  useLayoutEffect(() => {
    if (!snapshotRef || (pair[0] === 0 && pair[1] === 1 && diff === Boolean(spec.differencesOnly))) return
    const items = [...pair.map(index => spec.items[index]), ...spec.items.filter((_, i) => !pair.includes(i))]
    const json = JSON.stringify({ ...spec, items, differencesOnly: diff }).replaceAll('`', '\\u0060')
    snapshotRef.current = ['```weft-ui', json, '```'].join('\n')
    return () => { snapshotRef.current = null }
  }, [snapshotRef, spec, pair, diff])
}
