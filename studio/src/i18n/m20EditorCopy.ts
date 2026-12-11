import { useI18n, type StudioLocale } from './index'

export const M20_EDITOR_EN = {
  // Feature 3: Slash command expansion
  'slash.math': 'Math block',
  'slash.mathDesc': 'Display math equation ($$...$$)',
  'slash.svg': 'SVG diagram',
  'slash.svgDesc': 'Starter weft-svg vector diagram',
  'slash.ui': 'Metrics UI card',
  'slash.uiDesc': 'Starter weft-ui metrics grid',
  'slash.table': 'Table (3×3)',
  'slash.tableDesc': 'Structured markdown data table',
  'slash.toc': 'Table of contents',
  'slash.tocDesc': 'Dynamic [TOC] outline',
  'slash.date': 'Today date',
  'slash.dateDesc': 'Insert current YYYY-MM-DD date',
  'slash.video': 'Video embed',
  'slash.videoDesc': 'Embed a video asset block',

  // Feature 4: Find & Replace Bar
  'find.title': 'Find & Replace',
  'find.placeholder': 'Find in document…',
  'replace.placeholder': 'Replace with…',
  'find.caseSensitive': 'Match case',
  'find.prev': 'Previous match',
  'find.next': 'Next match',
  'find.count': '{current}/{total}',
  'find.noMatches': '0/0',
  'find.replaceOne': 'Replace',
  'find.replaceAll': 'Replace All',
  'find.replacedCount': 'Replaced {count} matches',
  'find.close': 'Close (Esc)',
  'find.menuAction': 'Find & Replace (⌘F)',

  // Feature 5: Export Modal
  'export.menuAction': 'Export / Share…',
  'export.title': 'Export Document',
  'export.subtitle': 'Download or copy formatted output offline',
  'export.close': 'Close',
  'export.includeFrontmatter': 'Include YAML frontmatter',
  'export.mdLabel': 'Markdown (.md)',
  'export.mdDesc': 'Clean portable Markdown source file',
  'export.htmlLabel': 'Standalone HTML (.html)',
  'export.htmlDesc': 'Self-contained styled reader page',
  'export.outlineLabel': 'Outline Summary (.txt)',
  'export.outlineDesc': 'Indented heading hierarchy & stats',
  'export.richCopyLabel': 'Copy as Rich Text',
  'export.richCopyDesc': 'HTML + plain text for Notion / WeChat',
  'export.downloadBtn': 'Download',
  'export.copyBtn': 'Copy',
  'export.copied': 'Copied!',
  'export.downloaded': 'Downloaded',

  // Feature 6: Dynamic TOC
  'toc.title': 'Table of Contents',
  'toc.empty': 'No headings yet',
  'toc.headingCount': '{count} sections',

  // Feature 7: Table & Code Block Controls
  'table.copyCsv': 'Copy CSV',
  'table.copyMd': 'Copy Markdown',
  'table.copied': 'Copied',
  'table.addRow': '+ Row',
  'table.addCol': '+ Col',
  'table.alignLeft': 'Align left',
  'table.alignCenter': 'Align center',
  'table.alignRight': 'Align right',
  'code.wrapOn': 'Wrap',
  'code.wrapOff': 'No wrap',
  'code.toggleWrap': 'Toggle soft wrap',

  // Feature 8: Reading Progress & Detailed Stats Popover
  'stats.progressAria': 'Reading progress',
  'stats.detailsTitle': 'Document Statistics',
  'stats.cjkChars': 'CJK characters',
  'stats.englishWords': 'English words',
  'stats.lines': 'Lines',
  'stats.tasks': 'Tasks completed',
  'stats.readingTime': 'Est. reading time',
  'stats.minutes': '{count} min',

  // Feature 9: Footnotes
  'footnotes.title': 'Footnotes',
  'footnotes.backToRef': 'Back to reference',
  'footnotes.jumpToNote': 'Jump to footnote {id}',

  // Feature 10: Wikilink Rich Hover Card
  'wikilink.stage': 'Stage',
  'wikilink.openProject': 'Open linked project',
  'wikilink.noSummary': 'No summary yet',

  // Feature 11: Live Block Actions Menu
  'block.actionsAria': 'Block actions',
  'block.moveUp': 'Move up',
  'block.moveDown': 'Move down',
  'block.duplicate': 'Duplicate',
  'block.turnInto': 'Turn into',
  'block.turnParagraph': 'Paragraph',
  'block.turnH2': 'Heading 2',
  'block.turnH3': 'Heading 3',
  'block.turnQuote': 'Quote',
  'block.turnCallout': 'Tip Callout',
  'block.turnBullet': 'Bullet List',
  'block.delete': 'Delete block',

  // Feature 12: YAML Property Presets
  'props.templates': 'Templates',
  'props.templatesTitle': 'Apply property preset',
  'props.presetArticle': 'Article',
  'props.presetDesignSpec': 'Design Spec',
  'props.presetVideoScript': 'Video Script',
  'props.presetRelease': 'Release',
  'props.presetApplied': 'Applied {name} properties',

  // Feature 13: Diff Upgrades
  'diff.changesOnly': 'Changes only',
  'diff.showAll': 'Show context',

  // Feature 14: Outline Filter & Task Progress
  'outline.filterPlaceholder': 'Filter headings…',
  'outline.filterClear': 'Clear filter',
  'outline.noMatches': 'No matching headings',
  'outline.tasksProgress': '{done}/{total} tasks',

  // Feature 15: Quick Jump Top / Bottom
  'jump.top': 'Jump to top',
  'jump.bottom': 'Jump to bottom',
} as const

export const M20_EDITOR_ZH_CN: Record<keyof typeof M20_EDITOR_EN, string> = {
  // Feature 3: Slash command expansion
  'slash.math': '数学公式块',
  'slash.mathDesc': '块级 LaTeX 公式 ($$...$$)',
  'slash.svg': 'SVG 矢量图',
  'slash.svgDesc': '插入 weft-svg 矢量图示模板',
  'slash.ui': '指标数据卡片',
  'slash.uiDesc': '插入 weft-ui 指标网格卡片',
  'slash.table': '表格 (3×3)',
  'slash.tableDesc': '插入结构化 Markdown 表格',
  'slash.toc': '自动目录',
  'slash.tocDesc': '自动生成 [TOC] 目录',
  'slash.date': '今日日期',
  'slash.dateDesc': '插入当前 YYYY-MM-DD 日期',
  'slash.video': '视频嵌入',
  'slash.videoDesc': '插入视频素材嵌入块',

  // Feature 4: Find & Replace Bar
  'find.title': '查找与替换',
  'find.placeholder': '在文档中查找…',
  'replace.placeholder': '替换为…',
  'find.caseSensitive': '区分大小写',
  'find.prev': '上一个匹配',
  'find.next': '下一个匹配',
  'find.count': '{current}/{total}',
  'find.noMatches': '0/0',
  'find.replaceOne': '替换',
  'find.replaceAll': '全部替换',
  'find.replacedCount': '已替换 {count} 处',
  'find.close': '关闭 (Esc)',
  'find.menuAction': '查找与替换 (⌘F)',

  // Feature 5: Export Modal
  'export.menuAction': '导出 / 分享…',
  'export.title': '导出文档',
  'export.subtitle': '离线下载或复制格式化内容',
  'export.close': '关闭',
  'export.includeFrontmatter': '包含 YAML 属性头',
  'export.mdLabel': 'Markdown (.md)',
  'export.mdDesc': '标准可移植 Markdown 源码文件',
  'export.htmlLabel': '独立 HTML 阅读页 (.html)',
  'export.htmlDesc': '自带样式的单文件离线阅读页面',
  'export.outlineLabel': '大纲摘要 (.txt)',
  'export.outlineDesc': '缩进标题层级与文档统计摘要',
  'export.richCopyLabel': '复制为富文本',
  'export.richCopyDesc': '含 HTML 与纯文本，适配 Notion / 微信',
  'export.downloadBtn': '下载',
  'export.copyBtn': '复制',
  'export.copied': '已复制！',
  'export.downloaded': '已下载',

  // Feature 6: Dynamic TOC
  'toc.title': '文档目录',
  'toc.empty': '暂无标题',
  'toc.headingCount': '{count} 个章节',

  // Feature 7: Table & Code Block Controls
  'table.copyCsv': '复制 CSV',
  'table.copyMd': '复制 Markdown',
  'table.copied': '已复制',
  'table.addRow': '+ 加一行',
  'table.addCol': '+ 加一列',
  'table.alignLeft': '左对齐',
  'table.alignCenter': '居中对齐',
  'table.alignRight': '右对齐',
  'code.wrapOn': '自动换行',
  'code.wrapOff': '不换行',
  'code.toggleWrap': '切换自动换行',

  // Feature 8: Reading Progress & Detailed Stats Popover
  'stats.progressAria': '阅读进度',
  'stats.detailsTitle': '文档字数统计',
  'stats.cjkChars': '中文字符',
  'stats.englishWords': '英文单词',
  'stats.lines': '总行数',
  'stats.tasks': '任务完成度',
  'stats.readingTime': '预计阅读',
  'stats.minutes': '{count} 分钟',

  // Feature 9: Footnotes
  'footnotes.title': '脚注',
  'footnotes.backToRef': '返回正文引用',
  'footnotes.jumpToNote': '跳转到脚注 {id}',

  // Feature 10: Wikilink Rich Hover Card
  'wikilink.stage': '阶段',
  'wikilink.openProject': '打开关联项目',
  'wikilink.noSummary': '暂无摘要',

  // Feature 11: Live Block Actions Menu
  'block.actionsAria': '块操作菜单',
  'block.moveUp': '上移',
  'block.moveDown': '下移',
  'block.duplicate': '创建副本',
  'block.turnInto': '转换为',
  'block.turnParagraph': '正文段落',
  'block.turnH2': '二级标题',
  'block.turnH3': '三级标题',
  'block.turnQuote': '引用块',
  'block.turnCallout': '提示卡片',
  'block.turnBullet': '无序列表',
  'block.delete': '删除块',

  // Feature 12: YAML Property Presets
  'props.templates': '模板',
  'props.templatesTitle': '套用属性模板',
  'props.presetArticle': '文章稿件',
  'props.presetDesignSpec': '设计规范',
  'props.presetVideoScript': '视频脚本',
  'props.presetRelease': '发布清单',
  'props.presetApplied': '已套用「{name}」属性模板',

  // Feature 13: Diff Upgrades
  'diff.changesOnly': '仅看变更',
  'diff.showAll': '显示上下文',

  // Feature 14: Outline Filter & Task Progress
  'outline.filterPlaceholder': '筛选标题…',
  'outline.filterClear': '清空筛选',
  'outline.noMatches': '无匹配标题',
  'outline.tasksProgress': '{done}/{total} 任务',

  // Feature 15: Quick Jump Top / Bottom
  'jump.top': '回到顶部',
  'jump.bottom': '直达底部',
}

export type M20EditorCopyKey = keyof typeof M20_EDITOR_EN

export function formatM20EditorCopy(
  locale: StudioLocale,
  key: M20EditorCopyKey,
  params?: Record<string, string | number>,
): string {
  const dict = locale === 'zh-CN' ? M20_EDITOR_ZH_CN : M20_EDITOR_EN
  let text = dict[key]
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      text = text.replaceAll(`{${k}}`, String(v))
    }
  }
  return text
}

export function useM20EditorT() {
  const { locale } = useI18n()
  return (key: M20EditorCopyKey, params?: Record<string, string | number>) =>
    formatM20EditorCopy(locale, key, params)
}
