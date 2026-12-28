import type { ReactNode } from 'react'
import { X } from 'lucide-react'
import type { AssetSortMode } from '../../api/types.gen'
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

/** One condition in words, and the cross that takes it away. */
function Token({ id, raw, dot, remove, onRemove, children }: { id: string; raw?: string; dot?: string | null; remove: string; onRemove: () => void; children: ReactNode }) {
  return (
    <span data-testid={`query-token-${id}`} className="weft-token" title={raw}>
      {dot && <i aria-hidden="true" style={{ background: dot }} />}
      <span>{children}</span>
      <button type="button" aria-label={remove} onClick={onRemove}><X size={12} strokeWidth={2.2} /></button>
    </span>
  )
}

/** What the library is narrowed down to, in words that can be taken away one by one, how much is left, and a way to keep it. */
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

  const count = vaultTotal !== undefined && vaultTotal > total
    ? (zh ? `${total.toLocaleString()} / ${vaultTotal.toLocaleString()} 项` : `${total.toLocaleString()} / ${vaultTotal.toLocaleString()} items`)
    : t('common.itemsCount', { count: total })

  return (
    <div data-testid="library-active-filter-bar" className="weft-narrowed">
      <div className="weft-tokens">
        {predicates.map((token, i) => {
          const label = formatPredicateLabel(token, locale, translate)
          return (
            <Token key={`${token.raw}-${i}`} id={token.field} raw={token.raw} dot={token.field === 'color' ? resolveColorDot(token.value) : null}
              remove={zh ? `移除筛选：${label}` : `Remove filter: ${label}`} onRemove={() => onChangeQuery(removeQueryToken(query, token.raw))}>{label}</Token>
          )
        })}
        {freeText && <Token id="text" remove={zh ? '移除搜索关键词' : 'Remove search keyword'} onRemove={removeFreeText}>{zh ? `关键词：“${freeText}”` : `Search: "${freeText}"`}</Token>}
        {hasCustomSort && <Token id="sort" remove={zh ? '恢复默认排序' : 'Reset sort'} onRemove={() => onChangeSort('newest')}>{zh ? '排序：' : 'Sort: '}{formatSortLabel(sort, translate)}</Token>}
      </div>
      <div className="weft-narrowed-acts">
        <span data-testid="active-filter-count">{count}</span>
        {!readOnly && query && <button type="button" data-testid="active-filter-save-smart" onClick={onSaveSmartFolder}>{t('query.saveAsSmartFolder')}</button>}
        <button type="button" data-testid="active-filter-clear-all" onClick={onClearAll}>{t('query.clearAll')}</button>
      </div>
    </div>
  )
}
