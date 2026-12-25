import { useI18n, type StudioLocale } from './index'

export const MD_BUILD_EN = {
  // Editor modes & Hybrid Live Preview
  'mode.live': 'Live',
  'mode.split': 'Split',
  'mode.source': 'Source',
  'mode.preview': 'Preview',
  'live.addBlock': 'Add paragraph',
  'live.clickToEdit': 'Click to edit · Type @ to mention or / for blocks',
  'live.editingHint': 'Type @ to mention · / for blocks · ⌘Enter to finish',
  'live.emptyHint': 'Click to start writing — type @ to mention assets, tasks, or topics, or / to insert blocks…',
  'live.doneEditing': 'Done',
  'live.blockEditAria': 'Edit markdown block',
  'live.richEditAria': 'Edit block',
  'live.sourceToggle': 'Edit as Markdown source · ⌘E',
  'live.richToggle': 'Back to rich text · ⌘E',
  'live.undo.split': 'Split block',

  // Rich-editor link micro-popover (caret in a link, or ⌘+Click)
  'link.edit': 'Edit link',
  'link.url': 'Link address',
  'link.open': 'Open link',
  'link.unlink': 'Remove link',
  'link.apply': 'Apply',
  'link.cancel': 'Cancel',
  'link.invalid': 'Use an http(s) or / address',

  // Universal @ Mention Popover
  'mention.title': 'Mention',
  'mention.tabAll': 'All',
  'mention.tabAsset': 'Assets',
  'mention.tabTask': 'Tasks',
  'mention.tabTopic': 'Topics',
  'mention.tabModule': 'Modules',
  'mention.tabTag': 'Tags',
  'mention.empty': 'No matching items',
  'mention.loading': 'Loading suggestions…',
  'mention.kbdHint': '↑↓ Select · Enter Insert · Esc Close',
  'mention.kindAsset': 'Asset',
  'mention.kindTask': 'Task',
  'mention.kindTopic': 'Topic',
  'mention.kindModule': 'Module',
  'mention.kindTag': 'Tag',
  'mention.taskTodo': 'To Do',
  'mention.taskInProgress': 'In Progress',
  'mention.taskReview': 'In Review',
  'mention.taskDone': 'Done',
  'mention.tagCount': '{count} items',

  // Universal / Slash Block Menu
  'slash.title': 'Insert block',
  'slash.h1': 'Heading 1',
  'slash.h1Desc': 'Main section heading',
  'slash.h2': 'Heading 2',
  'slash.h2Desc': 'Sub-section heading',
  'slash.checklist': 'Checklist',
  'slash.checklistDesc': 'Interactive task list item',
  'slash.code': 'Code block',
  'slash.codeDesc': 'Fenced snippet with syntax highlighting',
  'slash.callout': 'Tip callout',
  'slash.calloutDesc': 'Highlighted note or creator tip',
  'slash.details': 'Collapsible block',
  'slash.detailsDesc': 'Expandable details section',
  'slash.asset': 'Insert asset',
  'slash.assetDesc': 'Search and embed an asset with @',
  'slash.hr': 'Divider',
  'slash.hrDesc': 'Horizontal section rule',
  'slash.sampleDetailsTitle': 'More details',
  'slash.sampleDetailsBody': 'Add expandable notes here',

  // Entity Reference Chips & Quick Look
  'chip.openTask': 'Open task in Task Center',
  'chip.openTopic': 'Open topic workspace',
  'chip.openModule': 'Open topic module',
  'chip.openTag': 'Filter library by #{tag}',
  'chip.quickLookHint': 'Click to inspect',

  // Build 2-Row Top Chrome & Actions
  'build.syncTasks': 'Sync Tasks',
  'build.syncingTasks': 'Syncing…',
  'build.syncTasksSuccess': 'Synced {count} checklist items to Tasks',
  'build.syncTasksEmpty': 'No checklist items found to sync',
  'build.syncTasksError': 'Could not sync tasks',
  'build.linkedAssetsPill': 'Assets',
  'build.linkedAssetsEmpty': 'Nothing here yet. Add a file and place it in the text whenever you need it.',
  'build.formatBarToggle': 'Format',
  'build.moreActions': 'More actions',
  'build.editSummary': 'Edit summary',
  'build.hideSummary': 'Hide summary',

  // Asset Inspector @ Mentions
  'inspector.mentionHint': 'Type @ to link assets, tasks, topics, or modules',
} as const

export type MdBuildCopyKey = keyof typeof MD_BUILD_EN
export type MdBuildCopyDict = Record<MdBuildCopyKey, string>

export const MD_BUILD_ZH_CN: MdBuildCopyDict = {
  // Editor modes & Hybrid Live Preview
  'mode.live': '实时',
  'mode.split': '分屏',
  'mode.source': '源码',
  'mode.preview': '预览',
  'live.addBlock': '新增段落',
  'live.clickToEdit': '点击编辑 · 输入 @ 引用或 / 插入块',
  'live.editingHint': '输入 @ 引用 · / 插入块 · ⌘Enter 完成',
  'live.emptyHint': '点击开始写作，输入 @ 引用素材、任务或话题，输入 / 插入排版块…',
  'live.doneEditing': '完成',
  'live.blockEditAria': '编辑 Markdown 段落',
  'live.richEditAria': '编辑段落',
  'live.sourceToggle': '以 Markdown 源码编辑 · ⌘E',
  'live.richToggle': '返回所见即所得 · ⌘E',
  'live.undo.split': '拆分块',

  'link.edit': '编辑链接',
  'link.url': '链接地址',
  'link.open': '打开链接',
  'link.unlink': '移除链接',
  'link.apply': '应用',
  'link.cancel': '取消',
  'link.invalid': '请输入 http(s) 或 / 开头的地址',

  // Universal @ Mention Popover
  'mention.title': '引用',
  'mention.tabAll': '全部',
  'mention.tabAsset': '素材',
  'mention.tabTask': '任务',
  'mention.tabTopic': '话题',
  'mention.tabModule': '模块',
  'mention.tabTag': '标签',
  'mention.empty': '没有匹配的候选项',
  'mention.loading': '正在载入候选项…',
  'mention.kbdHint': '↑↓ 选择 · Enter 插入 · Esc 关闭',
  'mention.kindAsset': '素材',
  'mention.kindTask': '任务',
  'mention.kindTopic': '话题',
  'mention.kindModule': '模块',
  'mention.kindTag': '标签',
  'mention.taskTodo': '待办',
  'mention.taskInProgress': '进行中',
  'mention.taskReview': '待审阅',
  'mention.taskDone': '已完成',
  'mention.tagCount': '{count} 项',

  // Universal / Slash Block Menu
  'slash.title': '插入块',
  'slash.h1': '一级标题',
  'slash.h1Desc': '章节主标题',
  'slash.h2': '二级标题',
  'slash.h2Desc': '子章节标题',
  'slash.checklist': '任务清单',
  'slash.checklistDesc': '可勾选的待办事项',
  'slash.code': '代码块',
  'slash.codeDesc': '带语法高亮的代码片段',
  'slash.callout': '提示块',
  'slash.calloutDesc': '高亮说明或创作提示',
  'slash.details': '折叠块',
  'slash.detailsDesc': '可展开收起的补充内容',
  'slash.asset': '插入素材',
  'slash.assetDesc': '切入 @ 浮窗检索并嵌入素材',
  'slash.hr': '分割线',
  'slash.hrDesc': '水平视觉分隔线',
  'slash.sampleDetailsTitle': '展开详情',
  'slash.sampleDetailsBody': '在此补充详细说明',

  // Entity Reference Chips & Quick Look
  'chip.openTask': '在任务中心查看任务',
  'chip.openTopic': '打开话题工作区',
  'chip.openModule': '查看对应话题模块',
  'chip.openTag': '按 #{tag} 筛选素材',
  'chip.quickLookHint': '点击查看详情',

  // Build 2-Row Top Chrome & Actions
  'build.syncTasks': '同步任务',
  'build.syncingTasks': '同步中…',
  'build.syncTasksSuccess': '已同步 {count} 条清单至任务中心',
  'build.syncTasksEmpty': '文档中暂无可同步的待办清单',
  'build.syncTasksError': '同步任务失败',
  'build.linkedAssetsPill': '关联资产',
  'build.linkedAssetsEmpty': '还没有素材。加进来以后，写的时候随时能放进正文。',
  'build.formatBarToggle': '排版',
  'build.moreActions': '更多操作',
  'build.editSummary': '编辑项目简介',
  'build.hideSummary': '收起项目简介',

  // Asset Inspector @ Mentions
  'inspector.mentionHint': '输入 @ 可引用关联素材、任务、话题或模块',
}

const MD_BUILD_DICTS: Record<StudioLocale, MdBuildCopyDict> = {
  'zh-CN': MD_BUILD_ZH_CN,
  en: MD_BUILD_EN,
}

export function formatMdBuildCopy(
  locale: StudioLocale,
  key: MdBuildCopyKey,
  params?: Record<string, string | number>,
): string {
  const dict = MD_BUILD_DICTS[locale] ?? MD_BUILD_ZH_CN
  const raw = dict[key] ?? MD_BUILD_EN[key] ?? key
  if (!params) return raw
  return raw.replace(/\{(\w+)\}/g, (_, token: string) =>
    params[token] !== undefined ? String(params[token]) : `{${token}}`,
  )
}

export function useMdBuildT() {
  const { locale } = useI18n()
  const mbt = (key: MdBuildCopyKey, params?: Record<string, string | number>) =>
    formatMdBuildCopy(locale, key, params)
  return { locale, isZh: locale === 'zh-CN', mbt }
}
