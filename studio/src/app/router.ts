export type DesignerMode = 'prompt' | 'contract'

export interface LibraryUrlParams {
  repo?: string
  q?: string
  category?: string
  tag?: string
  maturity?: string
  consumer?: string
  modality?: string
}

export function buildLibraryUrl(params: LibraryUrlParams = {}): string {
  const sp = new URLSearchParams()
  if (params.repo) sp.set('repo', params.repo)
  if (params.q) sp.set('q', params.q)
  if (params.category) sp.set('category', params.category)
  if (params.tag) sp.set('tag', params.tag)
  if (params.maturity) sp.set('maturity', params.maturity)
  if (params.consumer) sp.set('consumer', params.consumer)
  if (params.modality) sp.set('modality', params.modality)
  const qs = sp.toString()
  return qs ? `/library?${qs}` : '/library'
}

export function parseLibraryUrlParams(search: URLSearchParams): LibraryUrlParams {
  const get = (key: string) => search.get(key)?.trim() || undefined
  return {
    repo: get('repo'),
    q: get('q'),
    category: get('category'),
    tag: get('tag'),
    maturity: get('maturity'),
    consumer: get('consumer'),
    modality: get('modality'),
  }
}

export function buildDesignerUrl(params: {
  repo: string
  pkg: string
  id: string
  role?: string
  mode?: DesignerMode
  locale?: string
  field?: string
}): string {
  const role = params.role || 'main'
  const base = `/s/${encodeURIComponent(params.repo)}/${encodeURIComponent(params.pkg)}/${encodeURIComponent(params.id)}/${encodeURIComponent(role)}`
  const sp = new URLSearchParams()
  if (params.mode) sp.set('mode', params.mode)
  if (params.locale) sp.set('locale', params.locale)
  if (params.field) sp.set('field', params.field)
  const qs = sp.toString()
  return qs ? `${base}?${qs}` : base
}

export function buildReposUrl(): string {
  return '/repos'
}
