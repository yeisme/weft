import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, ClipboardPaste, Search, X } from 'lucide-react'
import { listRepos } from '../../api/endpoints/repos'
import { formatPromptRepoRef, listSolutions } from '../../api/endpoints/solutions'
import { formatWeftAssetRef, listAssets } from '../../api/endpoints/vault'
import type { SolutionSummaryDTO } from '../../api/types.gen'
import { buildDesignerUrl, buildVaultUrl } from '../../app/router'
import { host, type HostAdapter } from '../../host'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { CapsuleResultRow, type CapsuleResultItem } from './CapsuleResultRow'

interface CapsuleAppProps {
  adapter?: HostAdapter
}

function solutionTitle(sol: SolutionSummaryDTO, locale: 'zh-CN' | 'en'): string {
  if (locale === 'zh-CN') {
    return sol.locales?.['zh-CN']?.title || sol.locales?.en?.title || sol.key.id
  }
  return sol.locales?.en?.title || sol.locales?.['zh-CN']?.title || sol.key.id
}

export function CapsuleApp({ adapter = host }: CapsuleAppProps) {
  const { locale, t } = useI18n()
  const qc = useQueryClient()
  const inputRef = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const [focused, setFocused] = useState(false)
  const [selectedIndex, setSelectedIndex] = useState(0)
  const [statusMessage, setStatusMessage] = useState<string | null>(null)

  const trimmed = query.trim()
  const expanded = focused || trimmed.length > 0

  useEffect(() => {
    if (!statusMessage) return
    const timer = setTimeout(() => setStatusMessage(null), 2200)
    return () => clearTimeout(timer)
  }, [statusMessage])

  const reposQuery = useQuery({
    queryKey: queryKeys.repos,
    queryFn: ({ signal }) => listRepos(signal),
    staleTime: 60_000,
  })
  const activeRepoId = reposQuery.data?.items[0]?.id

  const solutionsQuery = useQuery({
    queryKey: queryKeys.solutions(activeRepoId ?? '', { q: trimmed || undefined }),
    queryFn: ({ signal }) =>
      listSolutions(activeRepoId!, { q: trimmed || undefined }, signal),
    enabled: Boolean(activeRepoId && expanded),
  })

  const assetsQuery = useQuery({
    queryKey: queryKeys.vaultAssets({ q: trimmed || undefined }),
    queryFn: ({ signal }) => listAssets({ q: trimmed || undefined }, signal),
    enabled: expanded,
  })

  const results = useMemo<CapsuleResultItem[]>(() => {
    const items: CapsuleResultItem[] = []
    for (const sol of (solutionsQuery.data?.items ?? []).slice(0, 6)) {
      items.push({
        id: `sol:${sol.key.repo}/${sol.key.package}/${sol.key.id}`,
        kind: 'solution',
        title: solutionTitle(sol, locale),
        subtitle: `${sol.key.package}/${sol.key.id} · v${sol.version}`,
        refText: formatPromptRepoRef({
          repo: sol.key.repo,
          pkg: sol.key.package,
          id: sol.key.id,
          version: sol.version,
          role: 'main',
          locale: 'en',
        }),
        route: buildDesignerUrl({
          repo: sol.key.repo,
          pkg: sol.key.package,
          id: sol.key.id,
          role: 'main',
          locale: 'en',
          mode: 'prompt',
        }),
        solution: sol,
      })
    }

    for (const asset of (assetsQuery.data?.items ?? []).slice(0, 6)) {
      items.push({
        id: `ast:${asset.id}`,
        kind: 'asset',
        title: asset.title || asset.id,
        subtitle: `${asset.slot || asset.kind} · ${asset.qa_status}`,
        refText: formatWeftAssetRef(asset.id),
        route: buildVaultUrl({ asset: asset.id }),
        asset,
      })
    }
    return items
  }, [assetsQuery.data?.items, locale, solutionsQuery.data?.items])

  const safeIndex = results.length > 0 ? Math.min(selectedIndex, results.length - 1) : 0

  const handlePaste = useCallback(
    async (e?: ClipboardEvent) => {
      try {
        const res = await adapter.pasteToVault(e)
        if (!res) {
          setStatusMessage('No clipboard image')
          return
        }
        void qc.invalidateQueries({ queryKey: queryKeys.vaultAssetsAll })
        setStatusMessage(`Pasted ${res.asset.id}`)
      } catch (err) {
        setStatusMessage(err instanceof Error ? err.message : 'Paste failed')
      }
    },
    [adapter, qc],
  )

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const hasClipboardImage = Array.from(e.clipboardData?.files ?? []).some((f) =>
        f.type.startsWith('image/'),
      )
      if (adapter.kind === 'mygo' || hasClipboardImage) {
        e.preventDefault()
        void handlePaste(e)
      }
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [adapter.kind, handlePaste])

  const handleCopyItem = async (item: CapsuleResultItem) => {
    await adapter.copyText(item.refText)
    setStatusMessage(item.kind === 'solution' ? 'Copied promptrepo:// ref' : 'Copied asset ref')
  }

  const handleCopyAssetImage = async (assetId: string) => {
    try {
      await adapter.copyAsset(assetId)
      setStatusMessage(`Copied image ${assetId}`)
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Copy image failed')
    }
  }

  const handleOpenMain = async (route: string) => {
    if (adapter.openMain) {
      await adapter.openMain(route)
      setStatusMessage('Opened in Studio')
    }
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'v') {
      if (adapter.kind === 'mygo') {
        e.preventDefault()
        void handlePaste()
      }
      return
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setSelectedIndex((i) => (results.length ? (i + 1) % results.length : 0))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setSelectedIndex((i) => (results.length ? (i - 1 + results.length) % results.length : 0))
    } else if (e.key === 'Enter' && results[safeIndex]) {
      e.preventDefault()
      void handleCopyItem(results[safeIndex])
    } else if (e.key === 'Escape') {
      e.preventDefault()
      if (query) {
        setQuery('')
        setSelectedIndex(0)
      } else {
        setFocused(false)
        void adapter.toggleCapsule?.()
      }
    }
  }

  return (
    <div
      data-testid="capsule-shell"
      data-expanded={expanded ? 'true' : 'false'}
      className={`weft-float flex w-[360px] flex-col overflow-hidden rounded-xl border border-[var(--border-strong)] bg-[var(--bg-panel)]/95 text-[var(--text-primary)] backdrop-blur-md transition-[height] duration-150 ${
        expanded ? 'h-[420px]' : 'h-[64px]'
      }`}
    >
      {/* Frameless 360x64 Search Header */}
      <div
        style={{ ['--app-region' as string]: 'drag' }}
        className="flex h-[64px] shrink-0 items-center gap-2 px-3"
      >
        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)] font-mono text-xs font-bold">
          W
        </div>

        <div
          style={{ ['--app-region' as string]: 'no-drag' }}
          className="relative flex min-w-0 flex-1 items-center"
        >
          <Search className="pointer-events-none absolute left-2 h-3.5 w-3.5 text-[var(--text-muted)]" />
          <input
            ref={inputRef}
            aria-label={t('capsule.searchAria')}
            value={query}
            onFocus={() => setFocused(true)}
            onChange={(e) => {
              setQuery(e.target.value)
              setSelectedIndex(0)
            }}
            onKeyDown={handleKeyDown}
            placeholder={t('capsule.searchPlaceholder')}
            className="h-9 w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-input)] pl-7 pr-6 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-strong)] focus:outline-none"
          />
          {query && (
            <button
              type="button"
              aria-label={t('library.clearSearch')}
              onClick={() => setQuery('')}
              className="absolute right-1.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <button
          type="button"
          style={{ ['--app-region' as string]: 'no-drag' }}
          title={t('capsule.pasteTooltip')}
          aria-label="Paste clipboard image into Vault"
          onClick={() => void handlePaste()}
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] cursor-pointer"
        >
          <ClipboardPaste className="h-3.5 w-3.5" />
        </button>
      </div>

      {expanded && (
        <div className="flex min-h-0 flex-1 flex-col border-t border-[var(--border-hairline)]">
          <div className="flex-1 space-y-1 overflow-y-auto p-2">
            {results.length === 0 ? (
              <div className="py-12 text-center text-[11px] text-[var(--text-muted)]">
                {t('capsule.emptyHint')}
              </div>
            ) : (
              results.map((item, idx) => (
                <CapsuleResultRow
                  key={item.id}
                  item={item}
                  active={idx === safeIndex}
                  hostKind={adapter.kind}
                  onHover={() => setSelectedIndex(idx)}
                  onCopyRef={() => void handleCopyItem(item)}
                  onCopyAsset={(id) => void handleCopyAssetImage(id)}
                  onOpenMain={(route) => void handleOpenMain(route)}
                />
              ))
            )}
          </div>

          <footer className="flex items-center justify-between border-t border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-1.5 text-[10px] text-[var(--text-muted)]">
            {statusMessage ? (
              <span className="flex items-center gap-1 text-[var(--emerald)]">
                <Check className="h-3 w-3" />
                {statusMessage}
              </span>
            ) : (
              <span>{t('capsule.footerHint')}</span>
            )}
            <button
              type="button"
              onClick={() => void handleOpenMain('/vault')}
              className="text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              {t('capsule.openStudio')}
            </button>
          </footer>
        </div>
      )}
    </div>
  )
}
