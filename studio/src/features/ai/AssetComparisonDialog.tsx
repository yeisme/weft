import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Columns2, FileText, Image, Music, Search, Swords, X } from 'lucide-react'
import { acpQueryKeys, compareAssets } from '../../api/endpoints/acp'
import { listAssets } from '../../api/endpoints/vault'
import { formatActionError } from '../../api/errorMessage'
import type { AssetDTO } from '../../api/types.gen'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore, type ComparisonChoice } from '../../state/ui'
import { pictureUrl, resolveAssetMediaKind } from '../vault/media/mediaKind'
import { DecisionMatrixModal } from './DecisionMatrixModal'

const max = 6

function FileIcon({ asset }: { asset: AssetDTO }) {
  const kind = resolveAssetMediaKind(asset)
  const thumbUrl = pictureUrl(asset)
  const Icon = kind === 'audio' ? Music : kind === 'image' ? Image : FileText
  return (
    <span
      aria-hidden
      className="relative grid size-9 shrink-0 place-items-center overflow-hidden rounded-md bg-[var(--bg-well)] text-[var(--ink-2)]"
    >
      <Icon size={16} />
      {thumbUrl && (thumbUrl.startsWith('/api/') || thumbUrl.startsWith('/media/')) && (
        <img
          alt=""
          className="absolute inset-0 size-full object-cover"
          src={thumbUrl}
          onError={(e) => {
            e.currentTarget.hidden = true
          }}
        />
      )}
    </span>
  )
}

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

export function AssetComparisonDialog({ initial }: { initial: ComparisonChoice[] }) {
  const { t, locale } = useI18n()
  const zh = locale === 'zh-CN'
  const client = useQueryClient()
  const readOnly = useUIStore((s) => s.daemonReadonly)
  const candidates = initial.filter((item) => item.sensitivity !== 'restricted')
  const [chosen, setChosen] = useState(() => candidates.slice(0, max))
  const [cachedAssets, setCachedAssets] = useState<Record<string, AssetDTO>>({})
  const [matrixOpen, setMatrixOpen] = useState(false)
  const [input, setInput] = useState('')
  const [term, setTerm] = useState('')
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const busy = useRef(false)
  const search = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!matrixOpen) search.current?.focus()
  }, [matrixOpen])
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

  const byId = useMemo(() => {
    const map = new Map<string, AssetDTO>(Object.entries(cachedAssets))
    for (const item of assets.data?.items ?? []) map.set(item.id, item)
    return map
  }, [assets.data?.items, cachedAssets])

  const selectedAssets = useMemo(
    () => chosen.map((item) => byId.get(item.id) ?? fallbackAssetDTO(item)),
    [byId, chosen],
  )

  const waiting = input.trim() !== term || assets.isPending
  const hasRestricted = chosen.some((item) =>
    assets.data?.items?.some((a) => a.id === item.id && a.sensitivity === 'restricted'),
  )
  const canPickPair = !pending && !hasRestricted && chosen.length >= 2 && chosen.length <= max
  const allowed = !readOnly && canPickPair

  const close = () => {
    if (!busy.current) useUIStore.setState({ comparisonChoices: null })
  }

  function toggle(item: ComparisonChoice | AssetDTO) {
    setError('')
    if ('blob_sha256' in item || 'stage' in item) {
      setCachedAssets((prev) => ({ ...prev, [item.id]: item as AssetDTO }))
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

  if (matrixOpen) {
    return (
      <DecisionMatrixModal
        open
        assets={selectedAssets}
        onClose={close}
        onBack={() => setMatrixOpen(false)}
      />
    )
  }

  return (
    <Modal
      open
      onClose={close}
      widthClass="max-w-[520px]"
      title={zh ? '素材对照与决策 PK' : 'Compare & decide assets'}
      subtitle={
        zh
          ? '选 2–6 项，可生成本机属性对照表，或直接进入两两 PK 与雷达决策矩阵。'
          : 'Pick 2–6 assets for a local comparison table or pairwise PK & radar decision matrix.'
      }
    >
      <div
        data-testid="asset-compare-dialog"
        className="space-y-3 text-xs"
        onKeyDown={(e) => {
          if (e.key !== 'Escape') e.stopPropagation()
        }}
      >
        <label className="flex h-10 items-center gap-2 weft-field rounded-[var(--radius-control)] px-3">
          <Search className="size-4 text-[var(--ink-3)]" />
          <input
            ref={search}
            type="search"
            className="weft-bare-input min-w-0 flex-1 bg-transparent outline-none"
            value={input}
            disabled={pending}
            onChange={(e) => setInput(e.target.value)}
            placeholder={zh ? '在素材库中搜索' : 'Search the library'}
            aria-label={zh ? '搜索对照素材' : 'Search assets to compare'}
          />
        </label>
        {candidates.length < initial.length && (
          <p role="status">{zh ? '已跳过受限素材。' : 'Restricted assets were skipped.'}</p>
        )}
        {hasRestricted && (
          <p role="alert">{zh ? '请先移除受限素材。' : 'Remove restricted assets to continue.'}</p>
        )}
        {candidates.length > max && (
          <p className="text-[var(--ink-2)]">
            {zh ? '已预选前 6 项，可移除后替换。' : 'The first 6 items are selected. Remove one to replace it.'}
          </p>
        )}
        {chosen.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {chosen.map((item, i) => (
              <button
                key={item.id}
                type="button"
                disabled={pending}
                onClick={() => toggle(item)}
                className="inline-flex min-h-7 min-w-0 max-w-full items-center gap-1.5 rounded-md bg-[var(--bg-active)] px-2 text-[11px] hover:bg-[var(--bg-hover)]"
                aria-label={t('common.remove') + ' ' + item.title}
              >
                <span className="font-mono text-[var(--signal)]">{i + 1}</span>
                <span className="max-w-36 truncate">{item.title}</span>
                <X size={12} />
              </button>
            ))}
          </div>
        )}
        <div className="max-h-[min(35dvh,310px)] min-h-16 overflow-y-auto overscroll-contain" aria-busy={waiting}>
          {waiting ? (
            <p className="py-4 text-center">{zh ? '正在搜索…' : 'Searching…'}</p>
          ) : assets.isError ? (
            <Button onClick={() => void assets.refetch()}>{t('ai.retryData')}</Button>
          ) : !assets.data?.items?.length ? (
            <p className="py-4 text-center">{zh ? '未找到素材' : 'No assets found'}</p>
          ) : (
            assets.data.items.map((asset) => {
              const selected = chosen.some((item) => item.id === asset.id)
              const restricted = asset.sensitivity === 'restricted'
              return (
                <button
                  key={asset.id}
                  data-testid={'compare-option-' + asset.id}
                  type="button"
                  disabled={pending || (!selected && (restricted || chosen.length >= max))}
                  aria-pressed={selected}
                  onClick={() => toggle(asset)}
                  className="flex min-h-12 w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left hover:bg-[var(--bg-hover)] aria-pressed:bg-[var(--bg-well)] disabled:opacity-50"
                >
                  <FileIcon asset={asset} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{asset.title || asset.id}</span>
                    <span className="block truncate text-[11px] text-[var(--ink-2)]">
                      {restricted
                        ? zh
                          ? '受限素材'
                          : 'Restricted'
                        : [t(`stage.${asset.stage}`), asset.blob?.mime, asset.source_label]
                            .filter(Boolean)
                            .join(' · ')}
                    </span>
                  </span>
                  {selected && <Check className="size-4 text-[var(--signal)]" />}
                </button>
              )
            })
          )}
        </div>
        {error && (
          <p role="alert" className="wrap-anywhere text-[var(--danger)]">
            {error}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] pt-3">
          <span aria-live="polite" className="tabular-nums text-[var(--ink-2)]">
            {zh ? '已选' : 'Selected'} {chosen.length} / {max}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              disabled={!canPickPair}
              data-testid="open-decision-matrix"
              onClick={() => setMatrixOpen(true)}
            >
              <Swords size={14} />
              {zh ? '进入决策 PK 矩阵' : 'Decision PK Matrix'}
            </Button>
            <Button
              variant="primary"
              disabled={!allowed}
              loading={pending}
              data-testid="create-asset-comparison"
              onClick={() => void create()}
            >
              <Columns2 size={14} />
              {zh ? '生成对照表' : 'Compare'}
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  )
}
