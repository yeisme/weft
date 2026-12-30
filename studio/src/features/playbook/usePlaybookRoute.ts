import { useSearchParams } from 'react-router-dom'
import type { Drawer } from './playbookPlaces'

type Changes = Partial<Record<'drawer' | 'item' | 'q' | 'ns' | 'tag', string>>

export function usePlaybookRoute() {
  const [params, setParams] = useSearchParams()
  const get = (key: string) => params.get(key) ?? ''
  const requested = get('drawer')
  const drawer: Drawer =
    requested === 'templates' || requested === 'prompts' || requested === 'taste' || requested === 'inbox' ? requested : 'patterns'
  const change = (patch: Changes) => {
    const next = new URLSearchParams(params)
    for (const [key, value] of Object.entries(patch)) {
      if (value) next.set(key, value)
      else next.delete(key)
    }
    return next
  }
  const replace = (patch: Changes) => setParams(change(patch), { replace: true })
  const item = get('item')
  return {
    drawer,
    item,
    search: get('q'),
    tag: get('tag'),
    ns: get('ns'),
    href: (slug: string) => '?' + change({ item: slug }).toString(),
    open: (slug: string) => setParams(change({ item: slug }), { replace: !!item }),
    close: () => replace({ item: '' }),
    switchDrawer: (drawer: Drawer) => replace({ drawer, item: '' }),
    filter: (patch: Changes) => replace({ ...patch, item: '' }),
  }
}
export type DeskRoute = ReturnType<typeof usePlaybookRoute>
