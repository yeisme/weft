import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { Search, X } from 'lucide-react'
import { audioLibraryQuery } from '../api/endpoints/audio'
import { listProjects } from '../api/endpoints/projects'
import { globalSearch, searchQueryKeys } from '../api/endpoints/search'
import { getVaultFacets, listAssets, listCollections } from '../api/endpoints/vault'
import { formatActionError } from '../api/errorMessage'
import { useMakeNew } from '../components/page/newThings'
import { Modal } from '../components/ui/Modal'
import { KindMark } from '../features/vault/objects/KindMark'
import { pictureUrl } from '../features/vault/media/mediaKind'
import { host } from '../host'
import { useI18n } from '../i18n'
import { useAudioPlayerStore } from '../state/audioPlayerStore'
import { queryKeys } from '../state/queryClient'
import { useUIStore } from '../state/ui'
import { buildCommandItems, type CommandItem, type PaletteSection } from './commandPaletteItems'
import { CommandPalettePreview } from './CommandPalettePreview'
import { usePlatformInfo } from './platform'
import '../components/ui/picker.css'
import './palette.css'

const NAMES: Record<Exclude<PaletteSection, 'everywhere'>, { zh: string; en: string }> = {
  assets: { zh: '素材', en: 'Library' }, documents: { zh: '文档', en: 'Documents' }, tasks: { zh: '任务', en: 'Tasks' }, topics: { zh: '话题', en: 'Topics' }, prototypes: { zh: '原型', en: 'Prototypes' },
  tracks: { zh: '音乐', en: 'Music' }, folders: { zh: '文件夹', en: 'Folders' }, tags: { zh: '标签', en: 'Tags' }, pages: { zh: '去', en: 'Go to' }, actions: { zh: '做', en: 'Do' },
}

function Row({ item, id, active, onPoint, onRun }: { item: CommandItem; id: string; active: boolean; onPoint: () => void; onRun: () => void }) {
  const { asset, track, Sign, color } = item
  const picture = asset ? pictureUrl(asset) : track?.cover_url
  return (
    <button type="button" id={id} role="option" tabIndex={-1} aria-selected={active} data-active={active || undefined} data-testid={`palette-item-${item.id}`} className="weft-picker-row"
      onPointerMove={() => { if (!active) onPoint() }} onMouseDown={(e) => e.preventDefault()} onClick={onRun}>
      <em aria-hidden="true">{picture ? <img src={picture} alt="" /> : asset ? <KindMark asset={asset} size={17} /> : Sign && <Sign size={18} {...(color && { color })} />}</em>
      <span><b>{item.label}</b></span>
      {item.hint && <i>{item.hint}</i>}
    </button>
  )
}

/** ⌘K: everything by its name. Mounted while it is open, so it always begins with an empty line. */
function PaletteSheet({ onClose }: { onClose: () => void }) {
  const { locale, t, toggleLocale } = useI18n()
  const zh = locale === 'zh-CN'
  const navigate = useNavigate()
  const listId = useId()
  const { platform } = usePlatformInfo()
  const openCapture = useUIStore((s) => s.openCaptureModal)
  const askAgent = useUIStore((s) => s.openAiDock)
  const setTheme = useUIStore((s) => s.setTheme)
  const selectAsset = useUIStore((s) => s.setSelectedAssetId)
  const readOnly = useUIStore((s) => s.daemonReadonly)
  const pushToast = useUIStore((s) => s.pushToast)
  const play = useAudioPlayerStore((s) => s.playTrack)
  const make = useMakeNew()

  const [search, setSearch] = useState('')
  const [asked, setAsked] = useState('')
  const [at, setAt] = useState(0)
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const id = setTimeout(() => setAsked(search.trim()), 120)
    return () => clearTimeout(id)
  }, [search])

  const looking = asked.length > 0
  const still = { staleTime: 20_000, retry: false } as const
  // What was found for the last letters stays until the next answer is there, so the list does not blink.
  const assets = useQuery({ queryKey: queryKeys.vaultAssets({ q: asked, limit: 6 }), queryFn: ({ signal }) => listAssets({ q: asked, limit: 6 }, signal), enabled: looking, placeholderData: keepPreviousData, ...still })
  const hits = useQuery({ queryKey: searchQueryKeys.query({ q: asked, limit: 12 }), queryFn: ({ signal }) => globalSearch({ q: asked, limit: 12 }, signal), enabled: looking, placeholderData: keepPreviousData, ...still })
  const audio = useQuery({ ...audioLibraryQuery, retry: false })
  const projects = useQuery({ queryKey: queryKeys.projectsAll, queryFn: ({ signal }) => listProjects(undefined, signal), ...still })
  const collections = useQuery({ queryKey: queryKeys.vaultCollectionsAll, queryFn: ({ signal }) => listCollections(undefined, signal), ...still })
  const facets = useQuery({ queryKey: queryKeys.vaultFacets, queryFn: ({ signal }) => getVaultFacets(signal), ...still })
  const lost = [audio, projects, collections, facets, ...(looking ? [assets, hits] : [])].filter((query) => query.isError)

  const items = useMemo(
    () => buildCommandItems(
      {
        search, asked, assets: assets.data?.items ?? [], hits: hits.data?.hits ?? [], tracks: audio.data?.tracks ?? [], projects: projects.data?.items ?? [],
        collections: collections.data?.items ?? [], facets: facets.data, zh, platform, readOnly, t,
      },
      { navigate, selectAsset, play, make, setTheme, toggleLocale, askAgent: () => askAgent(), writeNote: () => openCapture('thought') },
    ),
    [askAgent, asked, assets.data, audio.data, collections.data, facets.data, hits.data, make, navigate, openCapture, platform, play, projects.data, readOnly, search, selectAsset, setTheme, t, toggleLocale, zh],
  )
  const now = Math.min(at, items.length - 1)
  const chosen: CommandItem | undefined = items[now]
  const option = (item: CommandItem) => `palette-opt-${item.id}`

  useEffect(() => { listRef.current?.querySelector('[data-active="true"]')?.scrollIntoView?.({ block: 'nearest' }) }, [now, search])

  const run = (item: CommandItem | undefined, staying = false) => {
    if (!item) return
    onClose()
    ;(staying && item.staying ? item.staying : item.run)()
  }
  const copyReference = (item: CommandItem | undefined) => {
    if (!item?.copyRef) return
    void host.copyText(item.copyRef).then(
      () => pushToast({ tone: 'success', title: zh ? `已复制「${item.label}」的引用，可以贴进文档` : `Copied a reference to “${item.label}”. Paste it into a document.` }),
      (err) => pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) }),
    )
  }
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    // Enter that ends a word in an input method is not meant for the list.
    if (e.nativeEvent.isComposing) return
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key]
    if (step) { e.preventDefault(); setAt((now + step + items.length) % items.length) }
    else if (e.key === 'Enter') { e.preventDefault(); run(chosen, e.metaKey || e.ctrlKey) }
    else if (e.altKey && e.code === 'KeyC') { e.preventDefault(); copyReference(chosen) }
  }

  return (
    <div data-testid="command-palette" className="weft-palette" data-looking={search.trim() ? '' : undefined}>
      <label className="weft-palette-field">
        <Search size={18} strokeWidth={1.9} aria-hidden="true" />
        <input autoFocus role="combobox" aria-expanded="true" aria-controls={listId} aria-autocomplete="list" aria-activedescendant={chosen && option(chosen)} aria-label={t('palette.placeholder')} data-testid="command-palette-input"
          value={search} placeholder={t('palette.placeholder')} spellCheck={false} onChange={(e) => { setSearch(e.target.value); setAt(0) }} onKeyDown={onKeyDown} />
        {search && <button type="button" className="weft-icon-btn" data-size="sm" aria-label={t('query.clearAll')} onClick={() => { setSearch(''); setAt(0) }}><X size={15} /></button>}
      </label>
      {lost.length > 0 && (
        <p data-testid="command-palette-query-error" role="status" className="weft-palette-lost">
          {t('palette.dataUnavailable')}<button type="button" onClick={() => lost.forEach((query) => void query.refetch())}>{t('palette.retryData')}</button>
        </p>
      )}
      <div className="weft-palette-body">
        <div ref={listRef} id={listId} role="listbox" aria-label={t('shortcuts.palette')} className="weft-picker-list">
          {items[0]?.section === 'everywhere' && <p role="presentation">{zh ? '这里没有找到' : 'Nothing found here'}</p>}
          {items.map((item, i) => (
            <div key={item.id} role="presentation" data-last={(item.section === 'everywhere' && i > 0) || undefined}>
              {item.section !== 'everywhere' && item.section !== items[i - 1]?.section && <p>{zh ? NAMES[item.section].zh : NAMES[item.section].en}</p>}
              <Row item={item} id={option(item)} active={i === now} onPoint={() => setAt(i)} onRun={() => run(item)} />
            </div>
          ))}
        </div>
        {search.trim() && items[0]?.section !== 'everywhere' && <CommandPalettePreview item={chosen} />}
      </div>
      <footer className="weft-palette-keys" aria-hidden="true">
        <span><kbd>↵</kbd>{zh ? '打开' : 'Open'}</span>
        {chosen?.staying && <span><kbd>⌘↵</kbd>{zh ? '播放，留在这里' : 'Play and stay here'}</span>}
        {chosen?.copyRef && <span><kbd>⌥C</kbd>{zh ? '复制引用' : 'Copy a reference'}</span>}
        <span><kbd>esc</kbd>{zh ? '关闭' : 'Close'}</span>
      </footer>
    </div>
  )
}

export function CommandPalette() {
  const { t } = useI18n()
  const open = useUIStore((s) => s.commandPaletteOpen)
  const setOpen = useUIStore((s) => s.setCommandPaletteOpen)
  const close = () => setOpen(false)
  return <Modal bare open={open} onClose={close} title={t('shortcuts.palette')} widthClass="max-w-[720px]"><PaletteSheet onClose={close} /></Modal>
}
