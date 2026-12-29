import { Kinds } from '../page/PageBar'
import { useMdBuildT } from '../../i18n/mdBuildCopy'
import { BookmarkPicker } from './BookmarkPicker'
import { MentionCandidateList, SlashCommandList, type SlashCommandItem } from './MarkdownMentionList'
import type { MentionCandidate, MentionFilterTab } from './mentionSources'

/** What the menu behind `@` or `/` holds: the kinds and what was found, the blocks, or the saved web pages behind `/bookmark`. */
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
  if (mode === 'slash') return <SlashCommandList items={slashItems} activeIndex={activeIndex} onHoverIndex={onHoverIndex} onSelect={onPickSlash} />
  if (bookmarkPicking) return <BookmarkPicker assets={projectAssets ?? []} onPick={onPickBookmark} onCancel={onCancelBookmark} />
  return (
    <>
      <Kinds
        label={mbt('mention.title')}
        value={activeTab}
        onChange={onTabChange}
        options={[
          { value: 'all', label: mbt('mention.tabAll'), testId: 'mention-tab-all' },
          { value: 'asset', label: mbt('mention.tabAsset'), testId: 'mention-tab-asset' },
          { value: 'project', label: isZh ? '文档' : 'Documents', testId: 'mention-tab-project' },
          { value: 'task', label: mbt('mention.tabTask'), testId: 'mention-tab-task' },
          { value: 'topic', label: mbt('mention.tabTopic'), testId: 'mention-tab-topic' },
          { value: 'prototype', label: isZh ? '原型' : 'Prototypes', testId: 'mention-tab-prototype' },
          { value: 'module', label: mbt('mention.tabModule'), testId: 'mention-tab-module' },
          { value: 'tag', label: mbt('mention.tabTag'), testId: 'mention-tab-tag' },
        ]}
      />
      <MentionCandidateList items={candidates} loading={loading} activeTab={activeTab} activeIndex={activeIndex} onHoverIndex={onHoverIndex} onSelect={onPickCandidate} />
    </>
  )
}
