import { useEffect, useRef, useState } from 'react'
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Search, X } from 'lucide-react'
import { acpQueryKeys, compareAssets } from '../../api/endpoints/acp'
import { getAsset, listAssets } from '../../api/endpoints/vault'
import { formatActionError } from '../../api/errorMessage'
import type { AssetDTO } from '../../api/types.gen'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore, type ComparisonChoice } from '../../state/ui'
import { kindName } from '../vault/objects/objectFacts'
import { CompareFace } from './CompareFace'
import { DecisionMatrix } from './DecisionMatrixModal'
import './compare.css'

const max = 6

/** What is known of a choice while the asset itself is still being read. */
function fallbackAssetDTO(choice: ComparisonChoice): AssetDTO {
  const now = new Date().toISOString()
  return {
    id: choice.id,
    blob_sha256: '',
    title: choice.title || choice.id,
    stage: 'spark',
    rating: 0,
    source_type: 'local',
    rights: 'user-private',
    sensitivity: choice.sensitivity === 'restricted' ? 'restricted' : 'normal',
    qa_status: 'pending',
    revision: 1,
    created_at: now,
    updated_at: now,
  }
}

/** One window to choose between things: pick two to six, then look at them two at a time or give them points. */
export function AssetComparisonDialog({ initial }: { initial: ComparisonChoice[] }) {
  const { t, locale } = useI18n()
  const zh = locale === 'zh-CN'
  const client = useQueryClient()
  const readOnly = useUIStore((s) => s.daemonReadonly)
  const candidates = initial.filter((item) => item.sensitivity !== 'restricted')
  const [chosen, setChosen] = useState(() => candidates.slice(0, max))
  const [picked, setPicked] = useState<Record<string, AssetDTO>>({})
  const [judging, setJudging] = useState(false)
  const [input, setInput] = useState('')
  const [term, setTerm] = useState('')
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const busy = useRef(false)
  const search = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!judging) search.current?.focus()
  }, [judging])
  useEffect(() => {
    const timer = window.setTimeout(() => setTerm(input.trim()), 160)
    return () => window.clearTimeout(timer)
  }, [input])

  const params = { q: term || undefined, sort: 'newest' as const, limit: 40 }
  const assets = useQuery({
    queryKey: queryKeys.vaultAssets(params),
    queryFn: ({ signal }) => listAssets(params, signal),
    retry: false,
    staleTime: 10_000,
  })

  const byId = new Map<string, AssetDTO>(Object.entries(picked))
  for (const item of assets.data?.items ?? []) byId.set(item.id, item)
  // What was chosen elsewhere may not be among the newest ones. It is read by itself, so that it can be looked at.
  const others = useQueries({
    queries: (assets.isPending ? [] : chosen.filter((item) => !byId.has(item.id))).map((item) => ({
      queryKey: queryKeys.vaultAsset(item.id),
      queryFn: ({ signal }: { signal: AbortSignal }) => getAsset(item.id, signal),
      staleTime: 30_000,
      retry: false,
    })),
  })
  for (const { data } of others) if (data?.id) byId.set(data.id, data)
  const of = (item: ComparisonChoice) => byId.get(item.id) ?? fallbackAssetDTO(item)

  const waiting = input.trim() !== term || assets.isPending
  const hasRestricted = chosen.some((item) => byId.get(item.id)?.sensitivity === 'restricted')
  const canPickPair = !pending && !hasRestricted && chosen.length >= 2 && chosen.length <= max
  const allowed = !readOnly && canPickPair

  const close = () => {
    if (!busy.current) useUIStore.setState({ comparisonChoices: null })
  }

  function toggle(item: ComparisonChoice | AssetDTO) {
    setError('')
    if ('blob_sha256' in item || 'stage' in item) {
      setPicked((prev) => ({ ...prev, [item.id]: item as AssetDTO }))
    }
    setChosen((prev) =>
      prev.some((entry) => entry.id === item.id)
        ? prev.filter((entry) => entry.id !== item.id)
        : prev.length < max
          ? [...prev, { id: item.id, title: item.title || item.id }]
          : prev,
    )
  }

  async function create() {
    if (!allowed || busy.current) return
    busy.current = true
    setPending(true)
    setError('')
    try {
      const session = await compareAssets(
        chosen.map((item) => item.id),
        locale,
      )
      if (!session.id || !session.messages?.some((m) => m.role === 'assistant')) {
        throw new Error(t('ai.dataUnavailable'))
      }
      client.setQueryData(acpQueryKeys.session(session.id), session)
      void client.invalidateQueries({ queryKey: acpQueryKeys.sessions })
      const ui = useUIStore.getState()
      if (ui.comparisonChoices !== initial) return
      useUIStore.setState({ comparisonChoices: null, floatingComposerOpen: false })
      ui.setActiveSessionId(session.id)
      ui.revealAiDrawer('thread')
    } catch (err) {
      const detail = formatActionError(err, t('common.actionFailed'))
      setError(detail.description || detail.title)
    } finally {
      busy.current = false
      setPending(false)
    }
  }

  const items = assets.data?.items ?? []
  return (
    <Modal
      open
      onClose={close}
      widthClass={judging ? 'max-w-5xl' : 'max-w-2xl'}
      title={zh ? '比一比' : 'Compare'}
      subtitle={judging ? undefined : zh ? `挑 2 到 ${max} 份放在一起看。` : `Pick 2 to ${max} to look at together.`}
    >
      {/* The page behind hears nothing typed here. Escape and Tab go on, to close the window and to stay inside it. */}
      <div onKeyDown={(e) => { if (e.key !== 'Escape' && e.key !== 'Tab') e.stopPropagation() }}>
        {judging ? <DecisionMatrix assets={chosen.map(of)} onClose={close} onBack={() => setJudging(false)} /> : (
          <div data-testid="asset-compare-dialog" className="weft-compare">
            {candidates.length < initial.length && <p role="status">{zh ? '受限素材不参与对比，已经拿掉了。' : 'Restricted assets were skipped.'}</p>}
            {hasRestricted && <p role="alert">{zh ? '请先移除受限素材。' : 'Remove restricted assets to continue.'}</p>}
            {candidates.length > max && <p>{zh ? `一次最多比 ${max} 份，先放了前 ${max} 份。` : `The first ${max} items are selected. Remove one to replace it.`}</p>}
            {chosen.length > 0 && (
              <ul className="weft-compare-picked" aria-label={zh ? '已经挑的' : 'Picked'}>
                {chosen.map((item) => (
                  <li key={item.id}>
                    <CompareFace asset={of(item)} large />
                    <span title={item.title}>{item.title}</span>
                    <button type="button" className="weft-icon-btn" data-size="sm" disabled={pending} aria-label={`${t('common.remove')} ${item.title}`} onClick={() => toggle(item)}><X size={13} /></button>
                  </li>
                ))}
              </ul>
            )}
            <label className="weft-search">
              <Search size={15} aria-hidden="true" />
              <input ref={search} type="search" value={input} disabled={pending} onChange={(e) => setInput(e.target.value)}
                placeholder={zh ? '在素材库里找' : 'Search the library'} aria-label={zh ? '找要比的素材' : 'Search assets to compare'} />
            </label>
            <div className="weft-compare-list" aria-busy={waiting}>
              {waiting ? <p className="weft-part-none">{zh ? '正在找…' : 'Searching…'}</p>
                : assets.isError ? <Button onClick={() => void assets.refetch()}>{t('ai.retryData')}</Button>
                  : !items.length ? <p className="weft-part-none">{zh ? '没有找到' : 'Nothing found'}</p>
                    : items.map((asset) => {
                      const selected = chosen.some((item) => item.id === asset.id)
                      const restricted = asset.sensitivity === 'restricted'
                      const off = !selected && (restricted || chosen.length >= max)
                      return (
                        <div key={asset.id} className="weft-line" data-tall="" data-chosen={selected || undefined} data-off={off || undefined}>
                          <CompareFace asset={asset} />
                          <div className="weft-line-words">
                            <button type="button" className="weft-line-reach" data-testid={'compare-option-' + asset.id} disabled={pending || off} aria-pressed={selected} onClick={() => toggle(asset)}>{asset.title || asset.id}</button>
                            <small>{restricted ? (zh ? '受限素材' : 'Restricted') : `${kindName(asset, zh)} · ${t(`stage.${asset.stage}`)}`}</small>
                          </div>
                          {selected && <Check size={16} className="weft-compare-tick" aria-hidden="true" />}
                        </div>
                      )
                    })}
            </div>
            {error && <p role="alert" className="weft-compare-error">{error}</p>}
            <footer className="weft-compare-foot">
              <span aria-live="polite">{zh ? '已选' : 'Selected'} {chosen.length} / {max}</span>
              <Button variant="ghost" disabled={!allowed} loading={pending} data-testid="create-asset-comparison" onClick={() => void create()}>{zh ? '列成一张表' : 'Make a table'}</Button>
              <Button variant="primary" disabled={!canPickPair} data-testid="open-decision-matrix" onClick={() => setJudging(true)}>{zh ? '两个两个地比' : 'Two at a time'}</Button>
            </footer>
          </div>
        )}
      </div>
    </Modal>
  )
}
