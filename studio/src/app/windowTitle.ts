import { useEffect } from 'react'

type Named = { depth: number; name: string }
const open: Named[] = []

function show() {
  const deepest = open.reduce<Named | undefined>((best, item) => (best && best.depth > item.depth ? best : item), undefined)
  document.title = deepest ? `${deepest.name} · Weft` : 'Weft'
}

/**
 * The name of what is open, for the tab of the browser. The deepest one counts: 1 is the page, 2 a folder or a document on
 * it, 3 the one thing somebody looks at.
 */
export function useWindowTitle(name: string | undefined, depth: 1 | 2 | 3): void {
  useEffect(() => {
    if (!name) return
    const item = { depth, name }
    open.push(item)
    show()
    return () => {
      open.splice(open.indexOf(item), 1)
      show()
    }
  }, [name, depth])
}
