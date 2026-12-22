import { SegmentedPill } from '../ui/SegmentedPill'
import { useMdBuildT } from '../../i18n/mdBuildCopy'
import { BookmarkPicker } from './BookmarkPicker'
import { MentionCandidateList, SlashCommandList, type SlashCommandItem } from './MarkdownMentionList'
import type { MentionCandidate, MentionFilterTab } from './mentionSources'

/**
 * Presentational body of the `@` / `/` popover: tab strip, candidate list, slash list or the
 * `/bookmark` web-clip picker. Extracted so the host hook wiring stays small.
 */
export function MentionPickerBody({
  mode,
  bookmarkPicking,
  projectAssets,
  activeTab,
  onTabChange,
  candidates,
  loading,
  slashItems,
  activeIndex,
  onHoverIndex,
  onPickCandidate,
  onPickSlash,
  onPickBookmark,
  onCancelBookmark,
}: {
  mode: 'mention' | 'slash'
  bookmarkPicking: boolean
  projectAssets?: Parameters<typeof BookmarkPicker>[0]['assets']
  activeTab: MentionFilterTab
  onTabChange: (tab: MentionFilterTab) => void
  candidates: MentionCandidate[]
  loading: boolean
  slashItems: SlashCommandItem[]
  activeIndex: number
  onHoverIndex: (idx: number) => void
  onPickCandidate: (item: MentionCandidate) => void
  onPickSlash: (item: SlashCommandItem) => void
  onPickBookmark: (snippet: string) => void
  onCancelBookmark: () => void
}) {
  const { isZh, mbt } = useMdBuildT()

  if (mode === 'mention' && bookmarkPicking) {
    return (
      <BookmarkPicker
        assets={projectAssets ?? []}
        onPick={onPickBookmark}
        onCancel={onCancelBookmark}
      />
    )
  }

  if (mode === 'mention') {
    return (
      <>
        <div className="mb-2 overflow-x-auto pb-0.5 [scrollbar-width:none]">
          <SegmentedPill
            size="xs"
            value={activeTab}
            onChange={(next) => onTabChange(next)}
            ariaLabel={mbt('mention.title')}
            options={[
              { value: 'all', label: mbt('mention.tabAll'), testId: 'mention-tab-all' },
              { value: 'asset', label: mbt('mention.tabAsset'), testId: 'mention-tab-asset' },
              { value: 'project', label: isZh ? '项目' : 'Projects', testId: 'mention-tab-project' },
              { value: 'task', label: mbt('mention.tabTask'), testId: 'mention-tab-task' },
              { value: 'topic', label: mbt('mention.tabTopic'), testId: 'mention-tab-topic' },
              { value: 'prototype', label: isZh ? '原型' : 'Prototypes', testId: 'mention-tab-prototype' },
              { value: 'module', label: mbt('mention.tabModule'), testId: 'mention-tab-module' },
              { value: 'tag', label: mbt('mention.tabTag'), testId: 'mention-tab-tag' },
            ]}
          />
        </div>
        <MentionCandidateList
          items={candidates}
          loading={loading}
          activeTab={activeTab}
          activeIndex={activeIndex}
          onHoverIndex={onHoverIndex}
          onSelect={onPickCandidate}
        />
      </>
    )
  }

  return (
    <>
      <div className="mb-1.5 px-2 text-[10px] font-semibold tracking-wide text-[var(--ink-3)]">
        {mbt('slash.title')}
      </div>
      <SlashCommandList
        items={slashItems}
        activeIndex={activeIndex}
        onHoverIndex={onHoverIndex}
        onSelect={onPickSlash}
      />
    </>
  )
}
