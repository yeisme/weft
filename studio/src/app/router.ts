export type DesignerMode = 'compose' | 'author' | 'prompt' | 'contract' | 'evidence'
export type LibraryViewMode = 'gallery' | 'table'
export type VaultViewMode = 'grid' | 'slots' | 'contact'
export type KitsViewMode = 'board' | 'contact'
export type TemplateHubTab = 'local' | 'remotes' | 'packs'
export type TemplateSourceFilter = 'all' | 'local' | 'remote'

export interface OverviewUrlParams {
  repo?: string
}

export function buildOverviewUrl(params: OverviewUrlParams = {}): string {
  const sp = new URLSearchParams()
  if (params.repo) sp.set('repo', params.repo)
  const qs = sp.toString()
  return qs ? `/overview?${qs}` : '/overview'
}

export interface DramaUrlParams {
  project?: string
  stage?: string
  item?: string
  visualLock?: boolean
  exportModal?: boolean
}

export function buildDramaUrl(params: DramaUrlParams = {}): string {
  const sp = new URLSearchParams()
  if (params.project) sp.set('project', params.project)
  if (params.stage) sp.set('stage', params.stage)
  if (params.item) sp.set('item', params.item)
  if (params.visualLock) sp.set('visualLock', '1')
  if (params.exportModal) sp.set('export', '1')
  const qs = sp.toString()
  return qs ? `/drama?${qs}` : '/drama'
}

export function parseDramaUrlParams(search: URLSearchParams): DramaUrlParams {
  const get = (key: string) => search.get(key)?.trim() || undefined
  return {
    project: get('project'),
    stage: get('stage'),
    item: get('item'),
    visualLock: get('visualLock') === '1' || get('visualLock') === 'true',
    exportModal: get('export') === '1' || get('export') === 'true',
  }
}

export interface LibraryUrlParams {
  repo?: string
  q?: string
  category?: string
  tag?: string
  maturity?: string
  consumer?: string
  modality?: string
  view?: LibraryViewMode
  tab?: TemplateHubTab
  source?: TemplateSourceFilter
}

export function buildTemplatesUrl(params: LibraryUrlParams = {}): string {
  const sp = new URLSearchParams()
  if (params.repo) sp.set('repo', params.repo)
  if (params.q) sp.set('q', params.q)
  if (params.category) sp.set('category', params.category)
  if (params.tag) sp.set('tag', params.tag)
  if (params.maturity) sp.set('maturity', params.maturity)
  if (params.consumer) sp.set('consumer', params.consumer)
  if (params.modality) sp.set('modality', params.modality)
  if (params.view === 'table') sp.set('view', 'table')
  if (params.tab && params.tab !== 'local') sp.set('tab', params.tab)
  if (params.source && params.source !== 'all') sp.set('source', params.source)
  const qs = sp.toString()
  return qs ? `/templates?${qs}` : '/templates'
}

export function buildLibraryUrl(params: LibraryUrlParams = {}): string {
  return buildTemplatesUrl(params)
}

export function parseLibraryUrlParams(search: URLSearchParams): LibraryUrlParams {
  const get = (key: string) => search.get(key)?.trim() || undefined
  const rawView = get('view')
  const rawTab = get('tab')
  const rawSource = get('source')
  return {
    repo: get('repo'),
    q: get('q'),
    category: get('category'),
    tag: get('tag'),
    maturity: get('maturity'),
    consumer: get('consumer'),
    modality: get('modality'),
    view: rawView === 'table' ? 'table' : 'gallery',
    tab: rawTab === 'remotes' || rawTab === 'packs' ? rawTab : 'local',
    source: rawSource === 'local' || rawSource === 'remote' ? rawSource : 'all',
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
