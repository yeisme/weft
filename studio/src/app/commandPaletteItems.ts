import type { ComponentType } from 'react'
import { Globe, Plus, Search, Sparkles } from 'lucide-react'
import Fuse from 'fuse.js'
import type { AudioTrackDTO } from '../api/endpoints/audio'
import { normalizeSearchEntityKind, type SearchEntityKind, type SearchHitDTO } from '../api/endpoints/search'
import type { AssetDTO, CollectionDTO, CreatorProjectDTO, VaultFacetsResponse } from '../api/types.gen'
import { DocsIcon, FolderGlyph, MusicIcon, PrototypesIcon, RecentIcon, SmartFolderGlyph, SwatchIcon, TagsIcon, TasksIcon, TopicsIcon, TrashGlyph, TrayIcon } from '../components/icons/places'
import { NEW_THINGS, type NewThingId } from '../components/page/newThings'
import { trackArtist } from '../features/music/trackWords'
import { SETTINGS, settingsUrl } from '../features/settings/sections'
import { getFolderBreadcrumbLabel } from '../features/vault/folderTree'
import { labelFacts } from '../features/vault/objects/objectFacts'
import { localizeSmartFolderName, type TranslationKey } from '../i18n'
import { ago } from '../i18n/ago'
import { STUDIO_THEMES, type StudioTheme } from '../state/ui'
import { formatShortcutCombo, type DesktopPlatform } from './platform'
import { MAIN_PAGES, MORE_PAGES } from './rail/pages'
import { buildBuildUrl, buildLibraryUrl } from './router'

export type PaletteSection = 'assets' | 'documents' | 'tasks' | 'topics' | 'prototypes' | 'tracks' | 'folders' | 'tags' | 'pages' | 'actions' | 'everywhere'

export interface CommandItem {
  id: string
  section: PaletteSection
  label: string
  /** At the end of the line: what it is, where it lies, or the keys that do the same. */
  hint?: string
  /** A sentence for whoever is not sure that this is the one. */
  about?: string
  Sign?: ComponentType<{ size?: number; color?: string }>
  color?: string
  asset?: AssetDTO
  track?: AudioTrackDTO
  project?: CreatorProjectDTO
  copyRef?: string
  /** Does it without leaving the page: a song plays where one is. */
  staying?: () => void
  run: () => void
}

/** With the other names it goes by, in both languages. */
type Place = CommandItem & { words: string }

function fuzzy<T>(items: readonly T[], query: string, keys: { name: string; weight: number }[]): T[] {
  if (!query) return [...items]
  if (!items.length) return []
  return new Fuse(items, { threshold: 0.4, ignoreLocation: true, keys }).search(query).map(({ item }) => item)
}

/** How well a place answers to what is typed: its name begins like it, holds it, or it is another name of it. */
function rank({ label, words }: Place, q: string): number {
  const name = label.toLowerCase()
  if (name.startsWith(q)) return 0
  if (words.toLowerCase().split(' ').includes(q)) return 1
  if (name.includes(q)) return 2
  // Chinese is written without gaps, so there a word may stand anywhere.
  return (/[\u3400-\u9fff]/.test(q) ? words.includes(q) : words.toLowerCase().split(' ').some((word) => word.startsWith(q))) ? 3 : 9
}

/** Pages and what can be done. They are few and somebody means one of them, so a slip of the finger is only forgiven when none fits. */
function places(list: readonly Place[], q: string): Place[] {
  if (!q) return [...list]
  const fit = list.map((item) => ({ item, at: rank(item, q) })).filter(({ at }) => at < 9).sort((a, b) => a.at - b.at).map(({ item }) => item)
  return fit.length || q.length < 3 ? fit : fuzzy(list, q, [{ name: 'label', weight: 0.7 }, { name: 'words', weight: 0.3 }])
}

/** Kinds the server finds and that no list here has already. */
const HITS: Partial<Record<SearchEntityKind, { section: PaletteSection; Sign: CommandItem['Sign'] }>> = {
  task: { section: 'tasks', Sign: TasksIcon }, topic: { section: 'topics', Sign: TopicsIcon }, prototype: { section: 'prototypes', Sign: PrototypesIcon },
}
const THINGS: readonly PaletteSection[] = ['assets', 'documents', 'tasks', 'topics', 'prototypes', 'tracks', 'folders', 'tags']

export interface CommandSources {
  search: string
  /** What the lists of the server were asked for: a little behind what is typed. */
  asked: string
  assets: readonly AssetDTO[]
  hits: readonly SearchHitDTO[]
  tracks: readonly AudioTrackDTO[]
  projects: readonly CreatorProjectDTO[]
  collections: CollectionDTO[]
  facets?: VaultFacetsResponse
  zh: boolean
  platform: DesktopPlatform
  readOnly: boolean
  t: (key: TranslationKey, params?: Record<string, string | number>) => string
}

export interface CommandActs {
  navigate: (to: string) => void
  selectAsset: (id: string) => void
  play: (track: AudioTrackDTO) => void
  writeNote: () => void
  askAgent: () => void
  make: (id: NewThingId) => void
  setTheme: (theme: StudioTheme) => void
  toggleLocale: () => void
}

/** Everything that can be reached by its name. Without a word it offers what somebody most likely came for: the last documents, the pages, what can be made. */
export function buildCommandItems(from: CommandSources, act: CommandActs): CommandItem[] {
  const { asked, collections, platform, t, zh } = from
  const q = from.search.trim().toLowerCase()
  const say = (words: { zh: string; en: string }) => (zh ? words.zh : words.en)
  const go = (to: string) => () => act.navigate(to)
  const things: CommandItem[] = []

  if (q && asked) {
    for (const asset of from.assets) {
      things.push({
        id: `asset:${asset.id}`, section: 'assets', label: asset.title || (zh ? '未命名' : 'Untitled'), hint: labelFacts(asset, zh), asset, copyRef: `[[asset:${asset.id}]]`,
        run: () => { act.selectAsset(asset.id); act.navigate(buildLibraryUrl({ asset: asset.id })) },
      })
    }
    for (const hit of from.hits) {
      const kind = normalizeSearchEntityKind(hit.entity_kind)
      const as = HITS[kind]
      if (as) things.push({ id: `${kind}:${hit.id}`, ...as, label: hit.title || hit.id, about: hit.snippet, run: go(hit.route) })
    }
  }

  const documents = q
    ? fuzzy(from.projects, q, [{ name: 'title', weight: 0.7 }, { name: 'slug', weight: 0.3 }]).slice(0, 5)
    : [...from.projects].sort((a, b) => b.updated_at.localeCompare(a.updated_at)).slice(0, 3)
  for (const project of documents) {
    things.push({ id: `prj:${project.id}`, section: 'documents', label: project.title, hint: ago(project.updated_at, zh), Sign: DocsIcon, project, copyRef: `[[project:${project.id}]]`, run: go(buildBuildUrl(project.id)) })
  }

  if (q) {
    for (const track of fuzzy(from.tracks, q, [{ name: 'title', weight: 0.6 }, { name: 'artist', weight: 0.25 }, { name: 'album', weight: 0.15 }]).slice(0, 5)) {
      things.push({
        id: `track:${track.asset_id}`, section: 'tracks', label: track.title, hint: trackArtist(track), Sign: MusicIcon, track, copyRef: `[[asset:${track.asset_id}]]`,
        staying: () => act.play(track), run: () => { act.play(track); act.navigate('/music') },
      })
    }

    const smart = collections.filter((c) => c.kind === 'smart' && c.query_expr).map((c) => ({ c, label: localizeSmartFolderName(c, t), path: '' }))
    const plain = collections.filter((c) => c.kind === 'folder').map((c) => ({ c, label: c.name, path: getFolderBreadcrumbLabel(collections, c.id) || c.name }))
    for (const { c, label, path } of fuzzy([...plain, ...smart], q, [{ name: 'label', weight: 0.7 }, { name: 'path', weight: 0.3 }]).slice(0, 6)) {
      const rules = c.kind === 'smart'
      things.push({
        id: `${rules ? 'sf' : 'folder'}:${c.id}`, section: 'folders', label, hint: rules ? t('nav.smartFolders') : path === label ? undefined : path, Sign: rules ? SmartFolderGlyph : FolderGlyph, color: c.color || undefined,
        run: go(buildLibraryUrl(rules ? { q: c.query_expr } : { folder: c.id })),
      })
    }

    for (const tag of fuzzy(from.facets?.tags ?? [], q.replace(/^#/, ''), [{ name: 'value', weight: 1 }]).slice(0, 4)) {
      const name = tag.value.replace(/^tag:/, '')
      things.push({ id: `tag:${tag.value}`, section: 'tags', label: `#${name}`, hint: zh ? `${tag.count} 个素材` : `${tag.count} asset${tag.count === 1 ? '' : 's'}`, Sign: TagsIcon, copyRef: `#${name}`, run: go(buildLibraryUrl({ q: `tag:${name}` })) })
    }
  }

  const pages: Place[] = [...MAIN_PAGES, ...MORE_PAGES].map((page) => ({
    id: page.path === '/library' ? 'all' : page.path.slice(1), section: 'pages', label: say(page), words: `${page.zh} ${page.en} ${page.path}`, about: say(page.about),
    hint: page.path === '/settings' ? formatShortcutCombo(['mod', ','], platform) : undefined, Sign: page.Icon, run: go(page.path),
  }))
  const actions: Place[] = [
    { id: 'ai-dock', section: 'actions', label: zh ? '问 Agent' : 'Ask the Agent', words: '问 Agent ask ai 助手', about: zh ? '在当前页面上问它，或者交给它一件事。' : 'Ask about the page you are on, or hand something over.', hint: formatShortcutCombo(['mod', 'J'], platform), Sign: Sparkles, run: act.askAgent },
    ...(from.readOnly ? [] : NEW_THINGS.map(({ id, name, about, keys }): Place => ({
      id: `new-${id}`, section: 'actions', label: say(name), words: `${name.zh} ${name.en} 新建 添加 new`, about: say(about), hint: keys && formatShortcutCombo(keys, platform), Sign: Plus, run: () => act.make(id),
    }))),
  ]
  // The rest is only worth a line once somebody has asked for it.
  if (q) {
    const library = say(MAIN_PAGES[0])
    const inLibrary = (id: string, label: string, words: string, Sign: CommandItem['Sign'], to: string): Place => ({ id, section: 'pages', label, words: `${label} ${words}`, hint: library, Sign, run: go(to) })
    pages.push(
      inLibrary('unsorted', t('nav.unsorted'), 'unsorted 未整理', TrayIcon, buildLibraryUrl({ view: 'unsorted' })),
      inLibrary('recent', t('nav.recent'), 'recent 最近', RecentIcon, buildLibraryUrl({ sort: 'recent' })),
      inLibrary('untagged', zh ? '没有标签的' : 'Without tags', 'untagged 待打标', TagsIcon, buildLibraryUrl({ q: '-has:tag' })),
      inLibrary('tags', t('nav.tags'), 'tags 标签', TagsIcon, '/tags'),
      inLibrary('trash', t('nav.trash'), 'trash 回收站 删除', TrashGlyph, '/trash'),
      ...SETTINGS.flatMap((group) => group.sections).map(({ id, name, about, Icon }): Place => ({
        id: `settings-${id}`, section: 'pages', label: say(name), words: `${name.zh} ${name.en} ${about.zh} 设置 settings`, about: say(about), hint: t('nav.settings'), Sign: Icon, run: go(settingsUrl(id)),
      })),
    )
    if (!from.readOnly) actions.push({ id: 'note', section: 'actions', label: zh ? '写一条笔记' : 'Write a note', words: '笔记 note 想法 thought', about: zh ? '记下一个想法，收进素材库。' : 'Write down a thought. It goes into the library.', Sign: Plus, run: act.writeNote })
    actions.push(
      ...STUDIO_THEMES.map((theme): Place => {
        const name = t(`theme.${theme}` as TranslationKey)
        return { id: `theme-${theme}`, section: 'actions', label: zh ? `换成「${name}」` : `Switch to ${name}`, words: `${name} ${theme} 外观 主题 颜色 theme colour`, hint: t('theme.selectorTitle'), Sign: SwatchIcon, run: () => act.setTheme(theme) }
      }),
      { id: 'lang', section: 'actions', label: t('nav.switchLanguage'), words: '语言 中文 英文 language english chinese', hint: zh ? 'English' : '中文', Sign: Globe, run: act.toggleLocale },
    )
  }

  const found = [places(pages, q), places(actions, q)]
  if (!q) return [...things, ...found.flat()]
  // Somebody who types the beginning of a page's name wants the page, not what happens to hold the word.
  const named = found.filter(([best]) => best && rank(best, q) < 2)
  return [
    ...named.flat(),
    ...THINGS.flatMap((section) => things.filter((item) => item.section === section)),
    ...found.filter((list) => !named.includes(list)).flat(),
    { id: 'everywhere', section: 'everywhere', label: zh ? `在搜索页里找「${from.search.trim()}」` : `Look for “${from.search.trim()}” on the search page`, Sign: Search, run: go(`/search?q=${encodeURIComponent(from.search.trim())}`) },
  ]
}
