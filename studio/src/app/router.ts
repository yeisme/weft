export type DesignerMode = 'compose' | 'author' | 'prompt' | 'contract' | 'evidence'
export type LibraryViewMode = 'gallery' | 'table'
export type VaultViewMode = 'grid' | 'slots' | 'contact'
export type KitsViewMode = 'board' | 'contact'

export interface LibraryUrlParams {
  repo?: string
  q?: string
  category?: string
  tag?: string
  maturity?: string
  consumer?: string
  modality?: string
  view?: LibraryViewMode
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
  if (params.view === 'table') sp.set('view', 'table')
  const qs = sp.toString()
  return qs ? `/library?${qs}` : '/library'
}

export function parseLibraryUrlParams(search: URLSearchParams): LibraryUrlParams {
  const get = (key: string) => search.get(key)?.trim() || undefined
  const rawView = get('view')
  return {
    repo: get('repo'),
    q: get('q'),
    category: get('category'),
    tag: get('tag'),
    maturity: get('maturity'),
    consumer: get('consumer'),
    modality: get('modality'),
    view: rawView === 'table' ? 'table' : 'gallery',
  }
}

export interface VaultUrlParams {
  q?: string
  slot?: string
  qa?: string
  color?: string
  aspect?: string
  alpha?: string
  collection?: string
  kit?: string
  view: VaultViewMode
  asset?: string
}

export function buildVaultUrl(params: Partial<VaultUrlParams> = {}): string {
  const sp = new URLSearchParams()
  if (params.q) sp.set('q', params.q)
  if (params.slot) sp.set('slot', params.slot)
  if (params.qa) sp.set('qa', params.qa)
  if (params.color) sp.set('color', params.color)
  if (params.aspect) sp.set('aspect', params.aspect)
  if (params.alpha) sp.set('alpha', params.alpha)
  if (params.collection) sp.set('collection', params.collection)
  if (params.kit) sp.set('kit', params.kit)
  if (params.view && params.view !== 'grid') sp.set('view', params.view)
  if (params.asset) sp.set('asset', params.asset)
  const qs = sp.toString()
  return qs ? `/vault?${qs}` : '/vault'
}

export function parseVaultUrlParams(search: URLSearchParams): VaultUrlParams {
  const get = (key: string) => search.get(key)?.trim() || undefined
  const rawView = get('view')
  const view: VaultViewMode =
    rawView === 'slots' || rawView === 'contact' ? rawView : 'grid'
  return {
    q: get('q'),
    slot: get('slot'),
    qa: get('qa'),
    color: get('color'),
    aspect: get('aspect'),
    alpha: get('alpha'),
    collection: get('collection'),
    kit: get('kit'),
    view,
    asset: get('asset'),
  }
}

export interface KitsUrlParams {
  kit?: string
  mode: KitsViewMode
}

export function buildKitsUrl(params: Partial<KitsUrlParams> = {}): string {
  const sp = new URLSearchParams()
  if (params.kit) sp.set('kit', params.kit)
  if (params.mode === 'contact') sp.set('mode', 'contact')
  const qs = sp.toString()
  return qs ? `/kits?${qs}` : '/kits'
}

export function parseKitsUrlParams(search: URLSearchParams): KitsUrlParams {
  const get = (key: string) => search.get(key)?.trim() || undefined
  return {
    kit: get('kit'),
    mode: get('mode') === 'contact' ? 'contact' : 'board',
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
  if (params.mode && params.mode !== 'compose') sp.set('mode', params.mode)
  if (params.locale) sp.set('locale', params.locale)
  if (params.field) sp.set('field', params.field)
  const qs = sp.toString()
  return qs ? `${base}?${qs}` : base
}

export function buildReposUrl(): string {
  return '/repos'
}

export function buildRecipesUrl(params?: { repo?: string; id?: string }): string {
  if (params?.repo && params?.id) {
    return `/recipes/${encodeURIComponent(params.repo)}/${encodeURIComponent(params.id)}`
  }
  if (params?.repo) {
    return `/recipes?repo=${encodeURIComponent(params.repo)}`
  }
  return '/recipes'
}
