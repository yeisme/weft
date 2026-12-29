import { useMemo } from 'react'
import { useI18nStore, type StudioLocale } from './index'

/**
 * Shared bilingual copy for M18 Wave 1 Lane 4 — the publishing-grade document experience
 * (#25–#32: single-row header, cover banner, typography popover, outline rail, zen mode,
 * warm chips, bookmark/callout 2.0, status bar and visual revision diff).
 * `en` is the source of truth for keys; `zhCN` is typed against it.
 */
const en = {
  // #25 single-row header · overflow menu · cover banner
  headerMoreActions: 'More actions',
  headerLanguage: 'Language',
  headerAppearance: 'Appearance',
  headerLinkedAssets: 'Linked assets',
  headerSyncTasks: 'Sync tasks',
  headerExport: 'Download Markdown',
  skipOne: 'Web pages, printouts and copied text will omit 1 private asset. Check {rights} on the asset.',
  skipMany: 'Web pages, printouts and copied text will omit {count} private assets. Check {rights} on each asset.',
  skipUnknown: 'Web pages, printouts and copied text leave out private assets. The count is unavailable.',
  skipResultUnknown: 'Private assets are excluded. The count for this export is unavailable.',
  printPage: 'Print / Save as PDF',
  printHint: 'Open the print dialog with the page laid out for paper.',
  printRequested: 'Print requested',
  printFailed: 'Could not open the print dialog. Download the web page and print it from your browser.',
  headerFormatBar: 'Format bar',
  headerHistory: 'History',
  headerEditSummary: 'Edit summary',
  headerHideSummary: 'Hide summary',
  headerNewProject: 'New project',
  coverChange: 'Change cover',
  coverRemove: 'Remove cover',
  coverReposition: 'Adjust position',
  coverRepositionHint: 'Arrow keys nudge the focus by 5%',
  coverPickTitle: 'Choose a cover',
  coverEmpty: 'No images linked to this project yet',
  coverFallbackAria: 'Cover gradient',
  pageIconLabel: 'Page icon',
  pageIconChoose: 'Choose icon',
  pageIconAria: 'Page icon: {icon}',
  summaryPlaceholder: 'Add a summary…',
  summaryToggle: 'Toggle summary',

  // #26 typography popover
  typographyAppearance: 'Appearance',
  typographyFamily: 'Font',
  typographySize: 'Text size',
  typographyMeasure: 'Measure',
  typographyFamilySans: 'Sans',
  typographyFamilySerif: 'Serif',
  typographyFamilyMono: 'Mono',
  typographySizeCompact: 'Compact',
  typographySizeComfortable: 'Comfortable',
  typographySizeGenerous: 'Generous',
  typographyMeasureNarrow: 'Narrow 680',
  typographyMeasureWide: 'Wide 820',
  typographyMeasureFull: 'Full width',
  typographyPreview: 'The quick brown fox jumps over the lazy dog.',
  typographyParagraphFocus: 'Paragraph focus (applies in Zen mode)',

  // #27 outline rail
  outlineRailLabel: 'Document outline',
  outlineRailEmpty: 'Add headings to see an outline',
  outlineRailJump: 'Jump to {title}',

  // #28 zen mode
  zenEntered: 'Zen mode on. Press Esc to exit.',
  zenExited: 'Zen mode off.',
  zenExitButton: 'Exit Zen mode',

  // #29 warm chips & hover preview
  chipPreviewOpen: 'Open asset',
  chipPreviewPlay: 'Play',
  chipPreviewPause: 'Pause',
  chipPreviewTags: 'Tags',
  chipPreviewExcerpt: 'Excerpt',
  chipPreviewNoPreview: 'No preview available',
  wikilinkChipAria: 'Link to {label}',

  // #30 bookmark block & callout 2.0
  bookmarkLabel: 'Bookmark',
  bookmarkOpen: 'Open original',
  bookmarkInLibrary: 'Show in the library',
  bookmarkClipHint: 'Only pages saved to the library',
  bookmarkClipHintShort: 'This is not a saved web page. Save the page to the library first, then it shows here.',
  bookmarkPickTitle: 'Choose a saved page',
  bookmarkPickEmpty: 'No saved page belongs to this document yet. Save one to the library and link it to the document first.',
  calloutCollapse: 'Collapse',
  calloutExpand: 'Expand',

  // #31 document status bar
  statusChar: '{count} character',
  statusWord: '{count} word',
  statusChars: '{count} characters',
  statusWords: '{count} words',
  statusReadTime: '~{min} min',
  statusLinkedAssets: '{count} linked',
  statusBacklinks: '{count} backlinks',
  statusBacklinkSingular: '1 backlink',
  statusBacklinksUnavailable: 'Backlinks unavailable',
  statusSaved: 'Saved',
  statusUnsaved: 'Unsaved',
  statusSaving: 'Saving…',
  statusToggleOutline: 'Toggle outline',
  statusToggleBacklinks: 'Toggle backlinks',

  // #32 visual revision diff
  revisionViewRendered: 'Rendered preview',
  revisionViewDiff: 'Visual line diff',
  revisionViewLabel: 'Revision view',
  diffAddedPrefix: 'Added',
  diffRemovedPrefix: 'Removed',
  diffUnchangedPrefix: 'Unchanged',
  diffTooLarge: 'This revision is too long for a line-by-line view. Showing the summary instead.',
  diffAddedLines: '{count} added',
  diffRemovedLines: '{count} removed',
  restoreConfirmTitle: 'Restore this version?',
  restoreConfirmBody:
    'Adds {added} line(s) and removes {removed} line(s). Your current draft is saved as a revision first.',
  restoreConfirmAccept: 'Restore',
  restoreConfirmCancel: 'Cancel',
  restoreConfirmShow: 'Restore this version',
  restoreReasonEdit: 'Edit',
  restoreReasonRestore: 'Restore',
  restoreReasonAutosave: 'Autosave',
  restoreReasonManual: 'Manual save',
  restoreReasonAgent: 'Agent',
  restoreReasonUnknown: 'Revision',

  // M19 Wave 1 · reading-first layout: sticky header title, outline rail, document drawer tab
  headerScrollToTop: 'Back to top: {title}',
  headerUntitled: 'Untitled',
  headerClosePanel: 'Close',
  outlineRailProgress: 'Reading progress',
  outlineRailCopyHeading: 'Copy section heading',
  outlineRailCopied: 'Section heading copied',
  drawerDocumentTab: 'Document',
  docInspectorEmpty: 'Open a document to see its backlinks, properties and linked assets here.',
  docInspectorProperties: 'Properties',
  docInspectorPropertiesEmpty: 'No properties yet. Point just below the title to add one.',
  docInspectorViewAssets: 'View in library',

  // M19 Wave 1 · Lane B: Notion-style document properties (bidirectional YAML frontmatter)
  propsTitle: 'Properties',
  propsAdd: 'Add property',
  propsCollapse: 'Collapse properties',
  propsExpand: 'Expand properties',
  propsKeyLabel: 'Property name',
  propsKeyTaken: 'That name is already used',
  propsKeyInvalid: 'Use letters, numbers, _ . -',
  propsValueEmpty: 'Empty',
  propsRemove: 'Remove property {key}',
  propsTypeLabel: 'Property type: {type}',
  propsTypeText: 'Text',
  propsTypeNumber: 'Number',
  propsTypeDate: 'Date',
  propsTypeTags: 'Tags',
  propsTypeCheckbox: 'Checkbox',
  propsTypeUrl: 'URL',
  propsTagAdd: 'Add tag…',
  propsTagRemove: 'Remove tag {tag}',
  propsOpenLink: 'Open link',
  propsStructured: 'Structured value — edit it in Source mode',
  propsUndoAdd: 'Add property',
  propsUndoEdit: 'Edit property',
  propsUndoRename: 'Rename property',
  propsUndoType: 'Change property type',
  propsUndoRemove: 'Remove property',
} as const

export type M18DocsKey = keyof typeof en

const zhCN: Record<M18DocsKey, string> = {
  headerMoreActions: '更多操作',
  headerLanguage: '语言',
  headerAppearance: '外观',
  headerLinkedAssets: '关联素材',
  headerSyncTasks: '同步任务',
  headerExport: '下载 Markdown',
  printPage: '打印 / 存为 PDF',
  skipOne: '网页、打印和复制会略过 1 件私密素材。可在素材的「{rights}」里调整。',
  skipMany: '网页、打印和复制会略过 {count} 件私密素材。可在素材的「{rights}」里调整。',
  skipUnknown: '网页、打印和复制会略过私密素材，暂时无法确认数量。',
  skipResultUnknown: '导出会略过私密素材。这次无法确认略过了几件。',
  printHint: '按纸张排好版，在打印窗口里选择打印机或存为 PDF',
  printRequested: '已请求打印',
  printFailed: '没能打开打印窗口。可以先下载网页，再用浏览器打印。',
  headerFormatBar: '格式栏',
  headerHistory: '历史版本',
  headerEditSummary: '编辑简介',
  headerHideSummary: '收起简介',
  headerNewProject: '新建项目',
  coverChange: '更换封面',
  coverRemove: '移除封面',
  coverReposition: '调整位置',
  coverRepositionHint: '方向键每次调整 5%',
  coverPickTitle: '选择封面',
  coverEmpty: '这个项目还没有关联图片',
  coverFallbackAria: '封面渐变',
  pageIconLabel: '页面图标',
  pageIconChoose: '选择图标',
  pageIconAria: '页面图标：{icon}',
  summaryPlaceholder: '补一句简介…',
  summaryToggle: '展开或收起简介',

  typographyAppearance: '外观',
  typographyFamily: '字体',
  typographySize: '字号',
  typographyMeasure: '版心',
  typographyFamilySans: '无衬线',
  typographyFamilySerif: '衬线',
  typographyFamilyMono: '等宽',
  typographySizeCompact: '紧凑',
  typographySizeComfortable: '舒适',
  typographySizeGenerous: '宽松',
  typographyMeasureNarrow: '窄 680',
  typographyMeasureWide: '宽 820',
  typographyMeasureFull: '满宽',
  typographyPreview: '天地玄黄，宇宙洪荒。The quick brown fox.',
  typographyParagraphFocus: '段落聚焦（禅模式下生效）',

  outlineRailLabel: '文档大纲',
  outlineRailEmpty: '添加标题后会显示大纲',
  outlineRailJump: '跳转到{title}',

  zenEntered: '已进入专注模式，按 Esc 退出。',
  zenExited: '已退出专注模式。',
  zenExitButton: '退出专注模式',

  chipPreviewOpen: '打开素材',
  chipPreviewPlay: '播放',
  chipPreviewPause: '暂停',
  chipPreviewTags: '标签',
  chipPreviewExcerpt: '摘要',
  chipPreviewNoPreview: '暂无预览',
  wikilinkChipAria: '链接到 {label}',

  bookmarkLabel: '书签',
  bookmarkOpen: '打开原文',
  bookmarkInLibrary: '在素材库里看',
  bookmarkClipHint: '这里只有存进素材库的网页',
  bookmarkClipHintShort: '这不是存下来的网页。先把网页存进素材库，这里才会显示它。',
  bookmarkPickTitle: '选一个存下来的网页',
  bookmarkPickEmpty: '这份文档还没有存下来的网页。先存进素材库，再关联到文档。',
  calloutCollapse: '收起',
  calloutExpand: '展开',

  statusChar: '{count} 字',
  statusWord: '{count} 词',
  statusChars: '{count} 字',
  statusWords: '{count} 词',
  statusReadTime: '约 {min} 分钟',
  statusLinkedAssets: '{count} 条关联',
  statusBacklinks: '{count} 条回链',
  statusBacklinkSingular: '1 条回链',
  statusBacklinksUnavailable: '回链暂时不可用',
  statusSaved: '已保存',
  statusUnsaved: '未保存',
  statusSaving: '保存中…',
  statusToggleOutline: '展开或收起大纲',
  statusToggleBacklinks: '展开或收起回链',

  revisionViewRendered: '渲染预览',
  revisionViewDiff: '逐行差异',
  revisionViewLabel: '版本视图',
  diffAddedPrefix: '新增',
  diffRemovedPrefix: '删除',
  diffUnchangedPrefix: '未变',
  diffTooLarge: '这个版本太长，无法逐行比较，已改用摘要。',
  diffAddedLines: '新增 {count} 行',
  diffRemovedLines: '删除 {count} 行',
  restoreConfirmTitle: '确认还原到此版本？',
  restoreConfirmBody: '将新增 {added} 行、删除 {removed} 行；当前草稿会先存为一个版本。',
  restoreConfirmAccept: '还原',
  restoreConfirmCancel: '取消',
  restoreConfirmShow: '还原此版本',
  restoreReasonEdit: '手动保存',
  restoreReasonRestore: '版本还原',
  restoreReasonAutosave: '自动保存',
  restoreReasonManual: '手动保存',
  restoreReasonAgent: '智能体',
  restoreReasonUnknown: '版本',

  headerScrollToTop: '回到顶部：{title}',
  headerUntitled: '未命名',
  headerClosePanel: '关闭',
  outlineRailProgress: '阅读进度',
  outlineRailCopyHeading: '复制章节标题',
  outlineRailCopied: '已复制章节标题',
  drawerDocumentTab: '文档',
  docInspectorEmpty: '打开一篇文档后，这里会显示它的反向链接、属性与关联素材。',
  docInspectorProperties: '属性',
  docInspectorPropertiesEmpty: '还没有属性。指向标题下方，就能加一条。',
  docInspectorViewAssets: '在素材库查看',

  propsTitle: '文档属性',
  propsAdd: '添加属性',
  propsCollapse: '收起属性',
  propsExpand: '展开属性',
  propsKeyLabel: '属性名',
  propsKeyTaken: '属性名已存在',
  propsKeyInvalid: '仅限字母、数字与 _ . -',
  propsValueEmpty: '空',
  propsRemove: '删除属性 {key}',
  propsTypeLabel: '属性类型：{type}',
  propsTypeText: '文本',
  propsTypeNumber: '数字',
  propsTypeDate: '日期',
  propsTypeTags: '标签',
  propsTypeCheckbox: '复选框',
  propsTypeUrl: '链接',
  propsTagAdd: '添加标签…',
  propsTagRemove: '移除标签 {tag}',
  propsOpenLink: '打开链接',
  propsStructured: '结构化内容，请在源码模式中编辑',
  propsUndoAdd: '添加属性',
  propsUndoEdit: '编辑属性',
  propsUndoRename: '重命名属性',
  propsUndoType: '更改属性类型',
  propsUndoRemove: '删除属性',
}

export const m18DocsCopy = { 'zh-CN': zhCN, en } as const

export type M18DocsParams = Record<string, string | number>
export type M18DocsT = (key: M18DocsKey, params?: M18DocsParams) => string

export function translateDocs(locale: StudioLocale, key: M18DocsKey, params?: M18DocsParams): string {
  const raw: string = m18DocsCopy[locale]?.[key] ?? en[key]
  if (!params) return raw
  return raw.replace(/\{(\w+)\}/g, (placeholder, name: string) =>
    params[name] === undefined ? placeholder : String(params[name]),
  )
}

export function documentLengthLabel(locale: StudioLocale, units: number, words: boolean): string {
  const key = words ? (units === 1 ? 'statusWord' : 'statusWords') : (units === 1 ? 'statusChar' : 'statusChars')
  return translateDocs(locale, key, { count: units.toLocaleString(locale) })
}

export function useDocsT(): M18DocsT {
  const locale = useI18nStore((state) => state.locale)
  return useMemo<M18DocsT>(
    () => (key, params) => translateDocs(locale, key, params),
    [locale],
  )
}

/** Human label for a revision `reason` code; unknown codes fall back to a generic label. */
export function revisionReasonLabel(locale: StudioLocale, reason: string): string {
  const key = reason.trim().toLowerCase()
  if (key === 'edit' || key === 'manual') return translateDocs(locale, 'restoreReasonEdit')
  if (key === 'restore') return translateDocs(locale, 'restoreReasonRestore')
  if (key === 'autosave' || key === 'auto') return translateDocs(locale, 'restoreReasonAutosave')
  if (key === 'agent' || key === 'skill') return translateDocs(locale, 'restoreReasonAgent')
  return translateDocs(locale, 'restoreReasonUnknown')
}
