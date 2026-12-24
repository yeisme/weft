import { BookmarkPlus, Star, X } from 'lucide-react'
import type { AssetSortMode } from '../../api/types.gen'
import { Tooltip } from '../../components/ui/Tooltip'
import { getSwatchLabel } from '../../design/swatches'
import { familyName } from '../../i18n/formatCopy'
import { useI18n } from '../../i18n'
import {
  extractPredicateTokens,
  parseQueryTokens,
  removeQueryToken,
  type QueryToken,
} from './querySyntax'

export interface LibraryActiveFilterBarProps {
  query: string
  sort: AssetSortMode
  total: number
  vaultTotal?: number
  readOnly: boolean
  onChangeQuery: (nextQ: string) => void
  onChangeSort: (nextSort: AssetSortMode) => void
  onClearAll: () => void
  onSaveSmartFolder: () => void
}

const VALID_MEDIA = new Set(['image', 'video', 'audio', 'document', 'interactive'])
const VALID_STAGE = new Set(['spark', 'curated', 'building', 'realized', 'monetized'])
const VALID_SOURCE = new Set(['local', 'web', 'ai_chat', 'cli'])

function resolveColorDot(value: string): string | null {
  const lower = value.toLowerCase()
  if (lower.startsWith('#') && (lower.length === 4 || lower.length === 7)) return value
  if (lower === 'warm') return '#bc7c40'
  if (lower === 'cool') return '#4894c9'
  if (lower === 'mono') return '#6b665e'
  return null
}

/** Human-readable localized label for a SOOTY predicate (zero raw enums). */
export function formatPredicateLabel(
  tok: QueryToken,
  locale: 'zh-CN' | 'en',
  t: (key: string) => string,
): string {
  const zh = locale === 'zh-CN'
  const negPrefix = tok.negated ? (zh ? '排除 ' : 'Not ') : ''
  const cleanVal = tok.value.replace(/^"|"$/g, '')

  if (tok.field === 'tag') {
    return `${negPrefix}#${cleanVal}`
  }
  if (tok.field === 'type') {
    const parts = cleanVal
      .split(',')
      .map((part) => {
        const key = part.trim().toLowerCase()
        return VALID_MEDIA.has(key) ? t(`media.${key}`) : familyName(key, locale) ?? part.trim()
      })
      .filter(Boolean)
    return `${negPrefix}${zh ? '类型：' : 'Type: '}${parts.join(zh ? ' / ' : ', ')}`
  }
  if (tok.field === 'stage') {
    const key = cleanVal.toLowerCase()
    const label = VALID_STAGE.has(key) ? t(`stage.${key}`) : cleanVal
    return `${negPrefix}${zh ? '阶段：' : 'Stage: '}${label}`
  }
  if (tok.field === 'source') {
    const key = cleanVal.toLowerCase()
    const label = VALID_SOURCE.has(key) ? t(`source.${key}`) : cleanVal
    return `${negPrefix}${zh ? '来源：' : 'Source: '}${label}`
  }
  if (tok.field === 'rating') {
    const pretty = cleanVal.replace('>=', '≥ ').replace('<=', '≤ ').replace('>', '> ').replace('<', '< ')
    return `${negPrefix}${zh ? '评分 ' : 'Rating '}${pretty}`
  }
  if (tok.field === 'color') {
    const lower = cleanVal.toLowerCase()
    const label =
      lower === 'warm'
        ? zh ? '暖色系' : 'Warm'
        : lower === 'cool'
          ? zh ? '冷色系' : 'Cool'
          : lower === 'mono'
            ? zh ? '单色系' : 'Mono'
            : getSwatchLabel(cleanVal, locale)
    return `${negPrefix}${zh ? '色系：' : 'Color: '}${label}`
  }
  if (tok.field === 'has') {
    if (cleanVal.toLowerCase() === 'tag') {
      return tok.negated ? (zh ? '未打标' : 'Untagged') : zh ? '已打标' : 'Tagged'
    }
    return `${negPrefix}${zh ? '包含：' : 'Has: '}${cleanVal}`
  }
  if (tok.field === 'added') {
    const m = cleanVal.match(/^(\d+)d$/i)
    if (m) return `${negPrefix}${zh ? `近 ${m[1]} 天` : `Last ${m[1]}d`}`
    return `${negPrefix}${zh ? '采集时间：' : 'Added: '}${cleanVal}`
  }
  if (tok.field === 'lang') {
    return `${negPrefix}${zh ? '语言：' : 'Lang: '}${cleanVal}`
  }
  if (tok.field === 'qa') {
    return `${negPrefix}${zh ? '状态：' : 'QA: '}${cleanVal}`
  }
  return `${negPrefix}${tok.field}${zh ? '：' : ': '}${cleanVal}`
}

export function formatSortLabel(sort: AssetSortMode, t: (key: string) => string): string {
  switch (sort) {
    case 'updated':
      return t('query.sortUpdated')
    case 'rating':
      return t('query.sortRating')
    case 'title':
      return t('query.sortTitle')
    case 'recent':
      return t('query.sortRecent')
    default:
      return t('query.sortNewest')
  }
}

/**
 * Single source of truth for active library filters: full, unclipped, wrapping human-readable
 * removable chips, live match count, Save as Smart Folder, and Clear All.
 */
export function LibraryActiveFilterBar({
  query,
  sort,
  total,
  vaultTotal,
  readOnly,
  onChangeQuery,
  onChangeSort,
  onClearAll,
  onSaveSmartFolder,
}: LibraryActiveFilterBarProps) {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const translate = (key: string) => t(key as Parameters<typeof t>[0])

  const tokens = parseQueryTokens(query)
  const predicates = extractPredicateTokens(query)
  const freeText = tokens
    .filter((tok) => !tok.isPredicate)
    .map((tok) => tok.raw)
    .join(' ')
    .trim()

  const hasCustomSort = sort !== 'newest'
  if (predicates.length === 0 && !freeText && !hasCustomSort) return null

  const removeFreeText = () => {
    onChangeQuery(predicates.map((p) => p.raw).join(' ').trim())
  }

  const countText =
    vaultTotal !== undefined && vaultTotal > total
      ? zh
        ? `${total.toLocaleString()} / ${vaultTotal.toLocaleString()} 项`
        : `${total.toLocaleString()} / ${vaultTotal.toLocaleString()} items`
      : t('common.itemsCount', { count: total })

  return (
    <div
      data-testid="library-active-filter-bar"
      className="mx-5 mt-1 mb-0.5 flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] pb-2 text-xs"
    >
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
        {predicates.map((tok, idx) => {
          const label = formatPredicateLabel(tok, locale, translate)
          const colorDot = tok.field === 'color' ? resolveColorDot(tok.value) : null
          const isRating = tok.field === 'rating' && !tok.negated
          const chipTone = tok.negated
            ? 'border-[var(--danger-border)] bg-[var(--danger-bg)] text-[var(--danger)]'
            : isRating
              ? 'border-[var(--star-border)] bg-[var(--star-bg)] text-[var(--star)]'
              : 'border-[var(--line-strong)] bg-[var(--bg-surface)] text-[var(--ink)]'

          return (
            <Tooltip key={`${tok.raw}-${idx}`} label={tok.raw} side="bottom">
              <span
                data-testid={`query-token-${tok.field}`}
                className={`inline-flex max-w-full items-center gap-1.5 rounded-[var(--radius-chip,6px)] border px-2 py-0.5 text-[11.5px] font-medium leading-tight ${chipTone}`}
              >
                {colorDot && (
                  <span
                    aria-hidden="true"
                    className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-black/15"
                    style={{ backgroundColor: colorDot }}
                  />
                )}
                {isRating && <Star aria-hidden="true" className="h-3 w-3 shrink-0 fill-current" />}
                <span className="whitespace-nowrap">{label}</span>
                <button
                  type="button"
                  aria-label={zh ? `移除筛选：${label}` : `Remove filter: ${label}`}
                  onClick={() => onChangeQuery(removeQueryToken(query, tok.raw))}
                  className="ml-0.5 inline-flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded-full text-current/70 transition-colors hover:bg-[var(--bg-hover)] hover:text-current"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            </Tooltip>
          )
        })}

        {freeText && (
          <span
            data-testid="query-token-text"
            className="inline-flex max-w-full items-center gap-1.5 rounded-[var(--radius-chip,6px)] border border-[var(--line-strong)] bg-[var(--bg-surface)] px-2 py-0.5 text-[11.5px] font-medium leading-tight text-[var(--ink)]"
          >
            <span className="truncate">
              {zh ? `关键词：“${freeText}”` : `Search: "${freeText}"`}
            </span>
            <button
              type="button"
              aria-label={zh ? '移除搜索关键词' : 'Remove search keyword'}
              onClick={removeFreeText}
              className="ml-0.5 inline-flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]"
            >
              <X className="h-3 w-3" />
            </button>
          </span>
        )}

        {hasCustomSort && (
          <span
            data-testid="query-token-sort"
            className="inline-flex items-center gap-1.5 rounded-[var(--radius-chip,6px)] border border-[var(--line)] bg-[var(--bg-well)] px-2 py-0.5 text-[11.5px] font-medium leading-tight text-[var(--ink-2)]"
          >
            <span className="whitespace-nowrap">
              {zh ? '排序：' : 'Sort: '}
              {formatSortLabel(sort, translate)}
            </span>
            <button
              type="button"
              aria-label={zh ? '恢复默认排序' : 'Reset sort'}
              onClick={() => onChangeSort('newest')}
              className="ml-0.5 inline-flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]"
            >
              <X className="h-3 w-3" />
            </button>
          </span>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <span
          data-testid="active-filter-count"
          className="font-mono text-[11px] tabular-nums text-[var(--ink-3)]"
        >
          {countText}
        </span>

        {!readOnly && query && (
          <button
            type="button"
            data-testid="active-filter-save-smart"
            onClick={onSaveSmartFolder}
            className="inline-flex cursor-pointer items-center gap-1 rounded-[var(--radius-chip,6px)] px-2 py-0.5 text-[11.5px] font-medium text-[var(--signal)] transition-colors hover:bg-[var(--signal-bg)]"
          >
            <BookmarkPlus className="h-3 w-3" />
            <span>{t('query.saveAsSmartFolder')}</span>
          </button>
        )}

        <button
          type="button"
          data-testid="active-filter-clear-all"
          onClick={onClearAll}
          className="cursor-pointer rounded-[var(--radius-chip,6px)] px-2 py-0.5 text-[11.5px] font-medium text-[var(--ink-2)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]"
        >
          {t('query.clearAll')}
        </button>
      </div>
    </div>
  )
}
