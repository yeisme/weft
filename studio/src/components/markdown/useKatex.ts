import { useEffect, useState } from 'react'

type KatexRuntime = typeof import('./katexRuntime')

let runtime: KatexRuntime | null = null
let pending: Promise<KatexRuntime> | null = null

/** Starts (once) the dynamic import of the KaTeX engine + stylesheet. A failed load may be retried. */
export function loadKatex(): Promise<KatexRuntime> {
  pending ??= import('./katexRuntime').then(
    (mod) => (runtime = mod),
    (err: unknown) => {
      pending = null
      throw err
    },
  )
  return pending
}

/** The KaTeX runtime once it is loaded, `null` while it is on its way (callers show the TeX source meanwhile). */
export function useKatex(): KatexRuntime | null {
  const [ready, setReady] = useState<KatexRuntime | null>(runtime)
  useEffect(() => {
    if (ready) return undefined
    let live = true
    loadKatex().then(
      (mod) => {
        if (live) setReady(mod)
      },
      () => undefined, // stays on the source fallback; the next mount retries
    )
    return () => {
      live = false
    }
  }, [ready])
  return ready
}
