import { ArrowRight, Check, ExternalLink, GitMerge, Tag as TagIcon, Tags } from 'lucide-react'
import type {
  AssetTagSuggestionDTO,
  TagGroupSuggestionDTO,
  TagMergeSuggestionDTO,
} from '../../api/endpoints/tags'
import type { TagsAiCopyKey } from './tagsAiCopy'

/** Shared shape of the bilingual copy accessor used by every section. */
export type TagsAiT = (key: TagsAiCopyKey, params?: Record<string, string | number>) => string

export interface SectionHeaderProps {
  icon: React.ReactNode
  title: string
  hint: string
  countLabel: string
  testId: string
  allSelected: boolean
  someSelected: boolean
  selectAllLabel: string
  clearLabel: string
  onToggleAll: () => void
}

/** Section title + hint + count, with a tri-state "select all / clear" control. */
export function SectionHeader({
  icon,
  title,
  hint,
  countLabel,
  testId,
  allSelected,
  someSelected,
  selectAllLabel,
  clearLabel,
  onToggleAll,
}: SectionHeaderProps) {
  return (
    <div className="mb-2 flex items-start justify-between gap-3">
      <div className="flex min-w-0 items-start gap-2">
        <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-[8px] bg-[var(--bg-well)] text-[var(--ink-2)]">
          {icon}
        </span>
        <div className="min-w-0">
          <h3 id={`${testId}-title`} className="text-xs font-semibold text-[var(--ink)]">
            {title}
          </h3>
          <p className="text-[11px] text-[var(--ink-3)]">{hint}</p>
          <p data-testid={`${testId}-count`} className="mt-0.5 text-[10.5px] text-[var(--ink-2)]">
            {countLabel}
          </p>
        </div>
      </div>
      <button
        type="button"
        onClick={onToggleAll}
        aria-pressed={allSelected}
        data-testid={`${testId}-toggle-all`}
        className="inline-flex h-6 shrink-0 items-center gap-1 rounded-full px-2 text-[11px] text-[var(--ink-2)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
      >
        <span
          aria-hidden
          className={`flex h-3 w-3 items-center justify-center rounded-[3px] border transition-colors ${
            allSelected || someSelected
              ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)]'
              : 'border-[var(--line-strong)] bg-transparent'
          } ${someSelected && !allSelected ? 'bg-[var(--accent)]/35' : ''}`}
        >
          {allSelected && <Check className="h-2.5 w-2.5" strokeWidth={3} />}
        </span>
        {allSelected ? clearLabel : selectAllLabel}
      </button>
    </div>
  )
}

/** A checkbox row. The optional trailing action is a sibling of the <label>, never nested. */
export function ProposalRow({
  testId,
  checked,
  onToggle,
  ariaLabel,
  leading,
  trailing,
  children,
}: {
  testId: string
  checked: boolean
  onToggle: () => void
  ariaLabel: string
  leading?: React.ReactNode
  trailing?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <div className="relative">
      <label
        data-testid={testId}
        data-checked={checked ? 'true' : 'false'}
        className={`flex cursor-pointer items-start gap-2.5 rounded-[10px] border py-2 transition-colors ${
          checked
            ? 'border-[var(--line-strong)] bg-[var(--bg-surface)]'
            : 'border-transparent bg-transparent hover:bg-[var(--bg-hover)]'
        } ${trailing ? 'pl-2.5 pr-9' : 'px-2.5'}`}
      >
        <input
          type="checkbox"
          checked={checked}
          onChange={onToggle}
          aria-label={ariaLabel}
          className="peer sr-only"
        />
        <span
          aria-hidden="true"
          className="mt-0.5 flex h-[15px] w-[15px] shrink-0 items-center justify-center rounded-[var(--radius-micro,4px)] border border-[var(--line-control)] bg-[var(--bg-surface)] text-transparent shadow-2xs transition-[background-color,border-color,color] duration-[var(--dur-micro)] peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--focus-ring)] peer-focus-visible:shadow-[0_0_0_4px_var(--focus-halo)] peer-checked:border-[var(--accent)] peer-checked:bg-[var(--accent)] peer-checked:text-[var(--accent-fg)] peer-checked:[&>svg]:scale-100 peer-checked:[&>svg]:opacity-100"
        >
          <Check
            className="h-3 w-3 scale-75 opacity-0 transition-[transform,opacity] duration-[var(--dur-micro)] ease-[var(--ease-spring)] motion-reduce:transition-none"
            strokeWidth={2.75}
          />
        </span>
        {leading}
        <div className="min-w-0 flex-1">{children}</div>
      </label>
      {trailing && <div className="absolute top-1.5 right-1.5 flex items-center">{trailing}</div>}
    </div>
  )
}

export function Swatch({ hex, size = 'sm' }: { hex: string; size?: 'sm' | 'md' }) {
  const dims = size === 'md' ? 'h-2.5 w-2.5' : 'h-2 w-2'
  return (
    <span
      aria-hidden
      className={`${dims} shrink-0 rounded-full ring-1 ring-black/8`}
      style={{ backgroundColor: hex }}
    />
  )
}

export function KindBadge({ kind, label }: { kind: string; label: string }) {
  const tone =
    kind === 'synonym'
      ? 'bg-[var(--signal-bg)] text-[var(--signal)]'
      : 'bg-[var(--bg-well)] text-[var(--ink-2)]'
  return <span className={`rounded-full px-1.5 py-px text-[9.5px] font-medium ${tone}`}>{label}</span>
}

export interface GroupSectionProps {
  groups: TagGroupSuggestionDTO[]
  selectedCount: number
  isChecked: (id: string) => boolean
  onToggle: (id: string) => void
  onToggleAll: () => void
  t: TagsAiT
}

/** 1) Semantic tag groups: swatch + name + reuse/create hint + member tag pills. */
export function GroupSection({
  groups,
  selectedCount,
  isChecked,
  onToggle,
  onToggleAll,
  t,
}: GroupSectionProps) {
  const allSelected = selectedCount === groups.length
  return (
    <section aria-labelledby="tag-auto-classify-groups-title">
      <SectionHeader
        icon={<Tags className="h-3.5 w-3.5" />}
        title={t('tagsAi.groupsTitle')}
        hint={t('tagsAi.groupsHint')}
        countLabel={t('tagsAi.groupsCount', {
          count: groups.length,
          tags: groups.reduce((n, g) => n + g.tag_keys.length, 0),
        })}
        testId="tag-auto-classify-groups"
        selectAllLabel={t('tagsAi.selectAll')}
        clearLabel={t('tagsAi.clearAll')}
        allSelected={allSelected}
        someSelected={selectedCount > 0 && !allSelected}
        onToggleAll={onToggleAll}
      />
      <div data-testid="tag-auto-classify-groups-list" className="flex flex-col gap-0.5">
        {groups.map((g) => (
          <ProposalRow
            key={g.id}
            testId={`tag-auto-classify-group-${g.id}`}
            checked={isChecked(g.id)}
            onToggle={() => onToggle(g.id)}
            ariaLabel={t('tagsAi.groupAria', { name: g.name })}
            leading={<Swatch hex={g.color} size="md" />}
          >
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-semibold text-[var(--ink)]">{g.name}</span>
              <span className="text-[10.5px] text-[var(--ink-3)]">
                {g.existing_name
                  ? t('tagsAi.groupReuse', { name: g.existing_name })
                  : t('tagsAi.groupCreate')}
              </span>
              <span className="ml-auto text-[10.5px] tabular-nums text-[var(--ink-3)]">
                {t('tagsAi.groupMembers', { count: g.tag_keys.length, assets: g.asset_count })}
              </span>
            </div>
            <div className="mt-1 flex flex-wrap gap-1">
              {g.tag_keys.map((k) => (
                <span
                  key={k}
                  className="rounded-full border border-[var(--line)] bg-[var(--bg-well)] px-1.5 py-px font-mono text-[10.5px] text-[var(--ink-2)]"
                >
                  #{k}
                </span>
              ))}
            </div>
          </ProposalRow>
        ))}
      </div>
    </section>
  )
}

export interface MergeSectionProps {
  merges: TagMergeSuggestionDTO[]
  selectedCount: number
  isChecked: (id: string) => boolean
  onToggle: (id: string) => void
  onToggleAll: () => void
  kindLabel: (kind: string) => string
  t: TagsAiT
}

/** 2) Merge & normalize: struck-through sources → target, kind badge, affected count. */
export function MergeSection({
  merges,
  selectedCount,
  isChecked,
  onToggle,
  onToggleAll,
  kindLabel,
  t,
}: MergeSectionProps) {
  const allSelected = selectedCount === merges.length
  return (
    <section aria-labelledby="tag-auto-classify-merges-title">
      <SectionHeader
        icon={<GitMerge className="h-3.5 w-3.5" />}
        title={t('tagsAi.mergesTitle')}
        hint={t('tagsAi.mergesHint')}
        countLabel={t('tagsAi.mergesCount', {
          count: merges.length,
          affected: merges.reduce((n, m) => n + m.affected, 0),
        })}
        testId="tag-auto-classify-merges"
        selectAllLabel={t('tagsAi.selectAll')}
        clearLabel={t('tagsAi.clearAll')}
        allSelected={allSelected}
        someSelected={selectedCount > 0 && !allSelected}
        onToggleAll={onToggleAll}
      />
      <div data-testid="tag-auto-classify-merges-list" className="flex flex-col gap-0.5">
        {merges.map((m) => (
          <ProposalRow
            key={m.id}
            testId={`tag-auto-classify-merge-${m.id}`}
            checked={isChecked(m.id)}
            onToggle={() => onToggle(m.id)}
            ariaLabel={t('tagsAi.mergeAria', {
              sources: m.sources.map((s) => `#${s}`).join(', '),
              target: m.target,
            })}
          >
            <div className="flex flex-wrap items-center gap-1.5">
              {m.sources.map((s) => (
                <span
                  key={s}
                  className="rounded-full border border-[var(--danger-border)] bg-[var(--danger-bg)] px-1.5 py-px font-mono text-[10.5px] text-[var(--danger)] line-through"
                >
                  #{s}
                </span>
              ))}
              <ArrowRight className="h-3 w-3 text-[var(--ink-3)]" />
              <span className="rounded-full bg-[var(--signal-bg)] px-1.5 py-px font-mono text-[10.5px] font-semibold text-[var(--signal)]">
                #{m.target}
              </span>
              <KindBadge kind={m.kind} label={kindLabel(m.kind)} />
              <span className="ml-auto text-[10.5px] tabular-nums text-[var(--ink-3)]">
                {t('tagsAi.mergeAffected', { count: m.affected })}
              </span>
            </div>
            <p className="mt-0.5 text-[10.5px] text-[var(--ink-3)]">{m.reason}</p>
          </ProposalRow>
        ))}
      </div>
    </section>
  )
}

export interface AssetSectionProps {
  assets: AssetTagSuggestionDTO[]
  selectedCount: number
  isChecked: (id: string) => boolean
  onToggle: (id: string) => void
  onToggleAll: () => void
  onOpenAsset: (assetId: string) => void
  t: TagsAiT
}

/** 3) Untagged assets: title + proposed +tags, with an "open in library" shortcut. */
export function AssetSection({
  assets,
  selectedCount,
  isChecked,
  onToggle,
  onToggleAll,
  onOpenAsset,
  t,
}: AssetSectionProps) {
  const allSelected = selectedCount === assets.length
  return (
    <section aria-labelledby="tag-auto-classify-assets-title">
      <SectionHeader
        icon={<TagIcon className="h-3.5 w-3.5" />}
        title={t('tagsAi.assetsTitle')}
        hint={t('tagsAi.assetsHint')}
        countLabel={t('tagsAi.assetsCount', {
          count: assets.length,
          tags: assets.reduce((n, a) => n + a.tags.length, 0),
        })}
        testId="tag-auto-classify-assets"
        selectAllLabel={t('tagsAi.selectAll')}
        clearLabel={t('tagsAi.clearAll')}
        allSelected={allSelected}
        someSelected={selectedCount > 0 && !allSelected}
        onToggleAll={onToggleAll}
      />
      <ul
        data-testid="tag-auto-classify-assets-list"
        className="flex max-h-[260px] flex-col gap-0.5 overflow-y-auto"
      >
        {assets.map((a) => (
          <li key={a.id}>
            <ProposalRow
              testId={`tag-auto-classify-asset-${a.asset_id}`}
              checked={isChecked(a.id)}
              onToggle={() => onToggle(a.id)}
              ariaLabel={t('tagsAi.assetAria', { title: a.title || a.asset_id })}
              trailing={
                <button
                  type="button"
                  onClick={() => onOpenAsset(a.asset_id)}
                  aria-label={t('tagsAi.assetOpen')}
                  title={t('tagsAi.assetOpen')}
                  className="rounded-full p-1 text-[var(--ink-3)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
                >
                  <ExternalLink className="h-3 w-3" />
                </button>
              }
            >
              <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-xs font-medium text-[var(--ink)]">
                  {a.title || a.asset_id}
                </span>
                <span className="shrink-0 text-[10px] text-[var(--ink-3)]">
                  {a.source === 'llm' ? t('tagsAi.modeLLM') : t('tagsAi.modeLocal')}
                </span>
              </div>
              <div className="mt-1 flex flex-wrap gap-1">
                {a.tags.map((k) => (
                  <span
                    key={k}
                    className="rounded-full bg-[var(--accent)]/10 px-1.5 py-px font-mono text-[10.5px] text-[var(--ink)]"
                  >
                    +#{k}
                  </span>
                ))}
              </div>
            </ProposalRow>
          </li>
        ))}
      </ul>
    </section>
  )
}
