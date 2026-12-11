import type { AudioTrackDTO } from '../api/endpoints/audio'
import { formatTagLabel } from '../api/endpoints/vault'
import type {
  AssetDTO,
  CollectionDTO,
  CreatorProjectDTO,
  VaultFacetsResponse,
} from '../api/types.gen'
import { localizeSmartFolderName, type TranslationKey } from '../i18n'
import { STUDIO_THEMES, type StudioTheme } from '../state/ui'
import { buildBuildUrl, buildLibraryUrl } from './router'

export type PaletteSection = 'assets' | 'tracks' | 'projects' | 'smartFolders' | 'tags' | 'actions'

export interface CommandItem {
  id: string
  section: PaletteSection
  label: string
  hint?: string
  icon: 'asset-img' | 'asset-doc' | 'track' | 'project' | 'smart' | 'tag' | 'action'
  asset?: AssetDTO
  track?: AudioTrackDTO
  project?: CreatorProjectDTO
  copyRef?: string
  primaryRun?: () => void
  run: () => void
}

export interface BuildCommandItemsParams {
  search: string
  debounced: string
  assets: AssetDTO[]
  tracks: AudioTrackDTO[]
  projects: CreatorProjectDTO[]
  collections: CollectionDTO[]
  facets?: VaultFacetsResponse
  t: (key: TranslationKey, params?: Record<string, string | number>) => string
  navigate: (to: string) => void
  setSelectedAssetId: (id: string | null) => void
  playTrack: (track: AudioTrackDTO) => void
  openCaptureModal: (tab: 'local' | 'url' | 'thought') => void
  openAiDock: () => void
  setTheme: (theme: StudioTheme) => void
  toggleLocale: () => void
}

export function buildCommandItems({
  search,
  debounced,
  assets,
  tracks,
  projects,
  collections,
  facets,
  t,
  navigate,
  setSelectedAssetId,
  playTrack,
  openCaptureModal,
  openAiDock,
  setTheme,
  toggleLocale,
}: BuildCommandItemsParams): CommandItem[] {
  const q = search.trim().toLowerCase()
  const out: CommandItem[] = []

  if (debounced.length > 0) {
    for (const asset of assets) {
      const openAsset = () => {
        setSelectedAssetId(asset.id)
        navigate(buildLibraryUrl({ asset: asset.id }))
      }
      out.push({
        id: `asset:${asset.id}`,
        section: 'assets',
        label: asset.title || asset.id,
        hint: `${t(`stage.${asset.stage}` as TranslationKey)} · ${(asset.tags ?? [])
          .slice(0, 2)
          .map((tg) => `#${formatTagLabel(tg)}`)
          .join(' ')}`,
        icon: asset.blob?.media_kind === 'image' ? 'asset-img' : 'asset-doc',
        asset,
        copyRef: `[[asset:${asset.id}]]`,
        primaryRun: openAsset,
        run: openAsset,
      })
    }
  }

  const matchedTracks = tracks.filter(
    (tr) =>
      !q ||
      tr.title.toLowerCase().includes(q) ||
      (tr.artist ?? '').toLowerCase().includes(q) ||
      (tr.album ?? '').toLowerCase().includes(q),
  )
  for (const track of matchedTracks.slice(0, q ? 5 : 2)) {
    out.push({
      id: `track:${track.asset_id}`,
      section: 'tracks',
      label: track.title,
      hint: track.artist || track.album || undefined,
      icon: 'track',
      track,
      copyRef: `[[asset:${track.asset_id}]]`,
      primaryRun: () => playTrack(track),
      run: () => {
        playTrack(track)
        navigate('/music')
      },
    })
  }

  const matchedProjects = projects.filter(
    (p) => !q || p.title.toLowerCase().includes(q) || p.slug.toLowerCase().includes(q),
  )
  for (const p of matchedProjects.slice(0, q ? 5 : 3)) {
    const openProj = () => navigate(buildBuildUrl(p.id))
    out.push({
      id: `prj:${p.id}`,
      section: 'projects',
      label: p.title,
      hint: t(`stage.${p.stage}` as TranslationKey),
      icon: 'project',
      project: p,
      copyRef: `[[project:${p.id}]]`,
      primaryRun: openProj,
      run: openProj,
    })
  }

  const smartFolders = collections
    .filter((c) => c.kind === 'smart' && Boolean(c.query_expr))
    .filter((c) => {
      const localized = localizeSmartFolderName(c, t).toLowerCase()
      return (
        !q ||
        localized.includes(q) ||
        c.name.toLowerCase().includes(q) ||
        (c.query_expr ?? '').toLowerCase().includes(q)
      )
    })
  for (const sf of smartFolders.slice(0, q ? 5 : 3)) {
    out.push({
      id: `sf:${sf.id}`,
      section: 'smartFolders',
      label: localizeSmartFolderName(sf, t),
      hint: sf.query_expr,
      icon: 'smart',
      run: () => navigate(buildLibraryUrl({ q: sf.query_expr })),
    })
  }

  if (q) {
    const tags = (facets?.tags ?? []).filter((tg) =>
      tg.value.toLowerCase().includes(q.replace(/^#/, '')),
    )
    for (const tg of tags.slice(0, 4)) {
      const clean = tg.value.replace(/^tag:/, '')
      out.push({
        id: `tag:${tg.value}`,
        section: 'tags',
        label: `#${clean}`,
        hint: `${tg.count}`,
        icon: 'tag',
        copyRef: `#${clean}`,
        run: () => navigate(buildLibraryUrl({ q: `tag:${clean}` })),
      })
    }
  }

  const actions: CommandItem[] = [
    { id: 'all', section: 'actions', label: t('nav.all'), hint: '/library', icon: 'action', run: () => navigate('/library') },
    { id: 'music', section: 'actions', label: t('media.audio'), hint: '/music', icon: 'action', run: () => navigate('/music') },
    { id: 'sparks', section: 'actions', label: t('nav.sparks'), hint: 'stage:spark', icon: 'action', run: () => navigate(buildLibraryUrl({ q: 'stage:spark' })) },
    { id: 'untagged', section: 'actions', label: t('tags.untagged'), hint: '-has:tag', icon: 'action', run: () => navigate(buildLibraryUrl({ q: '-has:tag' })) },
    { id: 'tags', section: 'actions', label: t('nav.tags'), hint: '/tags', icon: 'action', run: () => navigate('/tags') },
    { id: 'tasks', section: 'actions', label: t('nav.tasks'), hint: '/tasks', icon: 'action', run: () => navigate('/tasks') },
    { id: 'topics', section: 'actions', label: t('nav.topics'), hint: '/topics', icon: 'action', run: () => navigate('/topics') },
    { id: 'build', section: 'actions', label: t('nav.build'), hint: '/build', icon: 'action', run: () => navigate('/build') },
    { id: 'monetize', section: 'actions', label: t('nav.monetize'), hint: '/monetize', icon: 'action', run: () => navigate('/monetize') },
    { id: 'insights', section: 'actions', label: t('nav.insights'), hint: '/insights', icon: 'action', run: () => navigate('/insights') },
    { id: 'ai', section: 'actions', label: t('nav.aiMcp'), hint: '/ai', icon: 'action', run: () => navigate('/ai') },
    { id: 'capture-local', section: 'actions', label: `${t('capture.title')} · ${t('capture.tabLocal')}`, hint: '⌘N', icon: 'action', run: () => openCaptureModal('local') },
    { id: 'capture-url', section: 'actions', label: `${t('capture.title')} · ${t('capture.tabUrl')}`, icon: 'action', run: () => openCaptureModal('url') },
    { id: 'capture-thought', section: 'actions', label: `${t('capture.title')} · ${t('capture.tabThought')}`, icon: 'action', run: () => openCaptureModal('thought') },
    { id: 'ai-dock', section: 'actions', label: t('shortcuts.aiDock'), hint: '⌘J', icon: 'action', run: () => openAiDock() },
    ...STUDIO_THEMES.map((themeId) => ({
      id: `theme-${themeId}`,
      section: 'actions' as const,
      label: `${t('theme.selectorTitle')} · ${t(`theme.${themeId}` as TranslationKey)}`,
      hint: themeId,
      icon: 'action' as const,
      run: () => setTheme(themeId),
    })),
    { id: 'lang', section: 'actions', label: t('nav.switchLanguage'), icon: 'action', run: () => toggleLocale() },
  ]

  for (const act of actions) {
    if (!q || act.label.toLowerCase().includes(q) || (act.hint ?? '').toLowerCase().includes(q)) {
      out.push(act)
    }
  }
  return out
}
