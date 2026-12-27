import { useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Plus, Tag, X } from 'lucide-react'
import { listTags } from '../../api/endpoints/tags'
import { formatTagLabel } from '../../api/endpoints/vault'
import type { AssetStage } from '../../api/types.gen'
import { Choice } from '../../components/page/PageBar'
import { SetRow } from '../../components/page/Part'
import { Picker, type PickOption } from '../../components/ui/Picker'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { Stars } from './place/Stars'
import { isOwnTag } from './place/tagWords'
import { parseQueryTokens, toggleQueryPredicate } from './querySyntax'

const KINDS = ['image', 'video', 'audio', 'document'] as const
const STAGES: readonly AssetStage[] = ['spark', 'curated', 'building', 'realized', 'monetized']

const valueOf = (query: string, field: string) => parseQueryTokens(query).find((token) => token.isPredicate && !token.negated && token.field === field)?.value ?? ''

function withOnly(query: string, field: string, value: string): string {
  const others = parseQueryTokens(query).filter((token) => !(token.isPredicate && !token.negated && token.field === field)).map((token) => token.raw)
  return [...others, value && `${field}:${value}`].filter(Boolean).join(' ')
}

/** What has to be true of the things in a smart folder. Each line is one condition, and all of them count together. */
export function SmartFolderRuleBuilder({ queryExpr, onChangeQuery }: { queryExpr: string; onChangeQuery: (next: string) => void }) {
  const { t, locale } = useI18n()
  const zh = locale === 'zh-CN'
  const [picking, setPicking] = useState(false)
  const addRef = useRef<HTMLButtonElement>(null)
  const known = useQuery({ queryKey: queryKeys.tags, queryFn: ({ signal }) => listTags(signal), enabled: picking, staleTime: 30_000, retry: false })
  const tags = parseQueryTokens(queryExpr).filter((token) => token.isPredicate && !token.negated && token.field === 'tag').map((token) => token.value.replace(/^"|"$/g, ''))
  const least = Number(/^>=(\d)$/.exec(valueOf(queryExpr, 'rating'))?.[1] ?? 0)
  const any = { value: '', label: zh ? '都行' : 'Any' }
  const toggle = (tag: string) => onChangeQuery(toggleQueryPredicate(queryExpr, 'tag', tag))
  const options = (known.data?.items ?? []).map((tag): PickOption => {
    const label = formatTagLabel(tag)
    return { id: label, label, hint: tag.count, icon: <Tag size={14} strokeWidth={1.8} style={tag.color ? { color: tag.color } : undefined} />, has: tags.includes(label) ? 'all' : undefined }
  }).filter((option) => isOwnTag(option.label))
  return (
    <div data-testid="smart-folder-rule-builder">
      <SetRow name={zh ? '种类' : 'Kind'}>
        <Choice label={zh ? '种类' : 'Kind'} value={valueOf(queryExpr, 'type')} onChange={(kind) => onChangeQuery(withOnly(queryExpr, 'type', kind))}
          options={[any, ...KINDS.map((kind) => ({ value: kind, label: t(`media.${kind}`), testId: `rule-type-${kind}` }))]} />
      </SetRow>
      <SetRow name={zh ? '走到哪一步' : 'Stage'}>
        <Choice label={zh ? '走到哪一步' : 'Stage'} value={valueOf(queryExpr, 'stage')} onChange={(stage) => onChangeQuery(withOnly(queryExpr, 'stage', stage))}
          options={[any, ...STAGES.map((stage) => ({ value: stage, label: t(`stage.${stage}`), testId: `rule-stage-${stage}` }))]} />
      </SetRow>
      <SetRow name={zh ? '至少几星' : 'Stars, at least'}><Stars value={least} onRate={(stars) => onChangeQuery(withOnly(queryExpr, 'rating', stars ? `>=${stars}` : ''))} /></SetRow>
      <SetRow name={zh ? '带着标签' : 'With the tags'}>
        <div className="weft-tokens">
          {tags.map((tag) => <span key={tag} className="weft-token">{tag}<button type="button" aria-label={zh ? `去掉 ${tag}` : `Remove ${tag}`} onClick={() => toggle(tag)}><X size={12} strokeWidth={2.2} /></button></span>)}
          <button ref={addRef} type="button" className="weft-icon-btn" data-size="sm" data-testid="rule-add-tag" aria-label={zh ? '加一个标签' : 'Add a tag'} aria-expanded={picking} onClick={() => setPicking((on) => !on)}><Plus size={15} strokeWidth={2} /></button>
        </div>
        <Picker open={picking} anchorRef={addRef} onClose={() => setPicking(false)} name="rule-tags" align="end" stay label={zh ? '带着标签' : 'With the tags'} testId="rule-tag-picker"
          placeholder={zh ? '找标签' : 'Find a tag'} empty={known.isPending ? t('common.loading') : zh ? '还没有标签' : 'No tags yet'} options={options} onPick={(option) => toggle(option.id)} />
      </SetRow>
    </div>
  )
}
