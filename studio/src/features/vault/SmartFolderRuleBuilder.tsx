import { useState } from 'react'
import { Plus, Star, X } from 'lucide-react'
import type { AssetStage } from '../../api/types.gen'
import { useI18n } from '../../i18n'
import { useM20VaultT } from '../../i18n/m20VaultCopy'
import { parseQueryTokens, toggleQueryPredicate } from './querySyntax'

const MEDIA_KINDS = ['image', 'audio', 'video', 'document'] as const
const STAGES: readonly AssetStage[] = ['spark', 'curated', 'building', 'realized', 'monetized']
const RATINGS = [3, 4, 5] as const

interface SmartFolderRuleBuilderProps {
  queryExpr: string
  onChangeQuery: (next: string) => void
}

function getPredicateValue(query: string, field: string): string | null {
  const tok = parseQueryTokens(query).find((t) => t.isPredicate && !t.negated && t.field === field)
  return tok ? tok.value : null
}

function setSinglePredicate(query: string, field: string, value: string | null): string {
  const kept = parseQueryTokens(query)
    .filter((t) => !(t.isPredicate && !t.negated && t.field === field))
    .map((t) => t.raw)
  if (value) kept.push(`${field}:${value}`)
  return kept.join(' ').trim()
}

export function SmartFolderRuleBuilder({ queryExpr, onChangeQuery }: SmartFolderRuleBuilderProps) {
  const { t } = useI18n()
  const v = useM20VaultT()
  const [tagInput, setTagInput] = useState('')

  const activeType = getPredicateValue(queryExpr, 'type')
  const activeStage = getPredicateValue(queryExpr, 'stage')
  const activeRating = getPredicateValue(queryExpr, 'rating')
  const activeTags = parseQueryTokens(queryExpr)
    .filter((tok) => tok.isPredicate && !tok.negated && (tok.field === 'tag' || tok.field === 'has'))
    .map((tok) => tok.value)

  const addTag = () => {
    const clean = tagInput.trim().replace(/^#/, '')
    if (!clean) return
    setTagInput('')
    onChangeQuery(toggleQueryPredicate(queryExpr, 'tag', clean))
  }

  const pillClass = (active: boolean) =>
    `inline-flex h-6 cursor-pointer items-center gap-1 rounded-full border px-2 text-[10.5px] font-medium transition-colors ${
      active
        ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--accent-fg)]'
        : 'border-[var(--line)] bg-[var(--bg-canvas)] text-[var(--ink-2)] hover:border-[var(--line-strong)] hover:text-[var(--ink)]'
    }`

  return (
    <div
      data-testid="smart-folder-rule-builder"
      className="space-y-2.5 rounded-[10px] border border-[var(--line)] bg-[var(--bg-rail)]/60 p-3 text-[11px]"
    >
      <div className="font-semibold text-[var(--ink-2)]">{v('smartBuilder.title')}</div>

      {/* Media kind */}
      <div className="space-y-1">
        <div className="text-[10px] font-medium text-[var(--ink-3)]">{v('smartBuilder.mediaKind')}</div>
        <div className="flex flex-wrap gap-1">
          <button
            type="button"
            onClick={() => onChangeQuery(setSinglePredicate(queryExpr, 'type', null))}
            className={pillClass(!activeType)}
          >
            {v('smartBuilder.any')}
          </button>
          {MEDIA_KINDS.map((kind) => (
            <button
              key={kind}
              type="button"
              data-testid={`rule-type-${kind}`}
              onClick={() =>
                onChangeQuery(setSinglePredicate(queryExpr, 'type', activeType === kind ? null : kind))
              }
              className={pillClass(activeType === kind)}
            >
              {t(`media.${kind}` as 'media.image')}
            </button>
          ))}
        </div>
      </div>

      {/* Stage */}
      <div className="space-y-1">
        <div className="text-[10px] font-medium text-[var(--ink-3)]">{v('smartBuilder.stage')}</div>
        <div className="flex flex-wrap gap-1">
          <button
            type="button"
            onClick={() => onChangeQuery(setSinglePredicate(queryExpr, 'stage', null))}
            className={pillClass(!activeStage)}
          >
            {v('smartBuilder.any')}
          </button>
          {STAGES.map((stage) => (
            <button
              key={stage}
              type="button"
              data-testid={`rule-stage-${stage}`}
              onClick={() =>
                onChangeQuery(setSinglePredicate(queryExpr, 'stage', activeStage === stage ? null : stage))
              }
              className={pillClass(activeStage === stage)}
            >
              {t(`stage.${stage}` as const)}
            </button>
          ))}
        </div>
      </div>

      {/* Minimum rating */}
      <div className="space-y-1">
        <div className="text-[10px] font-medium text-[var(--ink-3)]">{v('smartBuilder.minRating')}</div>
        <div className="flex flex-wrap gap-1">
          <button
            type="button"
            onClick={() => onChangeQuery(setSinglePredicate(queryExpr, 'rating', null))}
            className={pillClass(!activeRating)}
          >
            {v('smartBuilder.any')}
          </button>
          {RATINGS.map((stars) => {
            const val = `>=${stars}`
            const active = activeRating === val
            return (
              <button
                key={stars}
                type="button"
                data-testid={`rule-rating-${stars}`}
                onClick={() =>
                  onChangeQuery(setSinglePredicate(queryExpr, 'rating', active ? null : val))
                }
                className={pillClass(active)}
              >
                <Star className="h-2.5 w-2.5 fill-current" />
                <span>{v('smartBuilder.stars', { count: stars })}</span>
              </button>
            )
          })}
        </div>
      </div>

      {/* Tag include */}
      <div className="space-y-1">
        <div className="text-[10px] font-medium text-[var(--ink-3)]">{v('smartBuilder.tagInclude')}</div>
        <div className="flex items-center gap-1.5">
          <input
            value={tagInput}
            onChange={(e) => setTagInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                addTag()
              }
            }}
            placeholder={v('smartBuilder.tagPlaceholder')}
            className="h-7 min-w-0 flex-1 rounded-[6px] border border-[var(--line)] bg-[var(--bg-surface)] px-2 text-[11px] text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:border-[var(--line-strong)] focus:outline-none"
          />
          <button
            type="button"
            data-testid="rule-add-tag-btn"
            onClick={addTag}
            disabled={!tagInput.trim()}
            className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-[6px] border border-[var(--line)] bg-[var(--bg-surface)] px-2 text-[10.5px] font-medium text-[var(--ink)] hover:border-[var(--line-strong)] disabled:opacity-40"
          >
            <Plus className="h-3 w-3" />
          </button>
        </div>
        {activeTags.length > 0 && (
          <div className="flex flex-wrap gap-1 pt-1">
            {activeTags.map((tag) => (
              <span
                key={tag}
                className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-surface)] px-2 py-0.5 text-[10px] text-[var(--ink)] border border-[var(--line)]"
              >
                <span>#{tag}</span>
                <button
                  type="button"
                  onClick={() => onChangeQuery(toggleQueryPredicate(queryExpr, 'tag', tag))}
                  className="cursor-pointer text-[var(--ink-3)] hover:text-[var(--ink)]"
                >
                  <X className="h-2.5 w-2.5" />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      {queryExpr.trim() && (
        <div className="rounded-[6px] bg-[var(--bg-surface)] px-2 py-1 font-mono text-[10px] text-[var(--ink-2)]">
          <span className="mr-1.5 text-[var(--ink-3)]">{v('smartBuilder.preview')}:</span>
          <span data-testid="rule-builder-preview">{queryExpr}</span>
        </div>
      )}
    </div>
  )
}
