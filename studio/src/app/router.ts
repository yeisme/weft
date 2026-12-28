import type { AssetSortMode } from '../api/types.gen'

export interface LibraryUrlParams {
  q?: string
  folder?: string
  sort?: AssetSortMode
  /** The same order from the other end. */
  reverse?: boolean
  /** A fixed part of the library: what lies in no folder yet. */
  view?: 'unsorted'
  /** With a folder: everything below it as well. */
  deep?: boolean
  asset?: string
}

export function buildLibraryUrl(params: LibraryUrlParams = {}): string {
  const sp = new URLSearchParams()
  if (params.q) sp.set('q', params.q)
  if (params.folder) sp.set('folder', params.folder)
  if (params.view) sp.set('view', params.view)
  if (params.folder && params.deep) sp.set('deep', '1')
  if (params.sort && params.sort !== 'newest') sp.set('sort', params.sort)
  if (params.reverse) sp.set('reverse', '1')
  if (params.asset) sp.set('asset', params.asset)
  const qs = sp.toString()
  return qs ? `/library?${qs}` : '/library'
}

export function parseLibraryUrlParams(search: URLSearchParams): LibraryUrlParams {
  const get = (key: string) => search.get(key)?.trim() || undefined
  const rawSort = get('sort')
  const sort: AssetSortMode | undefined =
    rawSort === 'updated' || rawSort === 'rating' || rawSort === 'title' || rawSort === 'recent' || rawSort === 'size' || rawSort === 'format'
      ? rawSort
      : rawSort === 'newest'
        ? 'newest'
        : undefined
  return {
    q: get('q'),
    folder: get('folder'),
    view: get('view') === 'unsorted' ? 'unsorted' : undefined,
    deep: get('deep') === '1' || undefined,
    sort,
    reverse: get('reverse') === '1' || undefined,
    asset: get('asset'),
  }
}

export function buildBuildUrl(projectId?: string): string {
  return projectId ? `/build/${encodeURIComponent(projectId)}` : '/build'
}

/** Routes whose right drawer supports the contextual `details` panel alongside `ai`. */
export function hasRightDetailsPanel(pathname: string): boolean {
  return (
    pathname === '/' ||
    pathname === '/library' ||
    pathname === '/trash' ||
    pathname === '/tags' ||
    pathname === '/tasks' ||
    pathname === '/build' ||
    pathname.startsWith('/build/')
  )
}

/** A visible Details tab can still be empty. Only open it by default for useful content. */
export function canOpenRightDetails(pathname: string, hasSelection: boolean): boolean {
  if (pathname === '/tasks' || pathname === '/tags') return hasSelection
  return hasRightDetailsPanel(pathname)
}
