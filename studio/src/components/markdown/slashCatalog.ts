import {
  AlertTriangle,
  Asterisk,
  Bookmark,
  Calendar,
  CheckSquare,
  ChevronRightSquare,
  Code2,
  Film,
  Heading1,
  Heading2,
  Heading3,
  Info,
  LayoutGrid,
  Lightbulb,
  ListTree,
  Minus,
  Music,
  Shapes,
  Sigma,
  Table2,
} from 'lucide-react'
import type { TranslatorFn } from '../../i18n'
import { useI18n, useI18nStore } from '../../i18n'
import { translateDocs, useDocsT } from '../../i18n/m18DocsCopy'
import { formatM20EditorCopy, type M20EditorCopyKey } from '../../i18n/m20EditorCopy'
import type { SlashCommandItem } from './MarkdownMentionList'

interface SlashEntry {
  id: string
  labelKey?: Parameters<TranslatorFn>[0]
  descKey?: Parameters<TranslatorFn>[0]
  m20LabelKey?: M20EditorCopyKey
  m20DescKey?: M20EditorCopyKey
  localizedLabel?: { 'zh-CN': string; en: string }
  localizedDesc?: { 'zh-CN': string; en: string }
  /** zh + en search terms so `/标题`, `/heading` and `/h2` all land on the same block. */
  keywords: string
  icon: SlashCommandItem['icon']
  build: (t: TranslatorFn) => { snippet: string; caretOffset?: number; openMention?: boolean; openBookmark?: boolean }
}

/**
 * One `/` catalogue for both the Live block editor and the Source textarea (#30). Every option
 * keeps a stable id so `slash-option-<id>` test ids survive; `bookmark` opens the asset picker
 * filtered to web clips and inserts a standalone `@[Title](weft://asset/<id>)` reference.
 */
export const SLASH_ENTRIES: readonly SlashEntry[] = [
  {
    id: 'h1',
    labelKey: 'mdx.slash.h1',
    descKey: 'mdx.slash.h1Desc',
    keywords: 'h1 heading title 一级标题 标题 大标题',
    icon: Heading1,
    build: () => ({ snippet: '# ' }),
  },
  {
    id: 'h2',
    labelKey: 'mdx.slash.h2',
    descKey: 'mdx.slash.h2Desc',
    keywords: 'h2 heading subtitle 二级标题 副标题',
    icon: Heading2,
    build: () => ({ snippet: '## ' }),
  },
  {
    id: 'h3',
    labelKey: 'mdx.slash.h3',
    descKey: 'mdx.slash.h3Desc',
    keywords: 'h3 heading 三级标题 小标题',
    icon: Heading3,
    build: () => ({ snippet: '### ' }),
  },
  {
    id: 'checklist',
    labelKey: 'mdx.slash.checklist',
    descKey: 'mdx.slash.checklistDesc',
    keywords: 'todo task checklist checkbox 待办 任务 清单 勾选',
    icon: CheckSquare,
    build: () => ({ snippet: '- [ ] ' }),
  },
  {
    id: 'callout-note',
    labelKey: 'mdx.slash.calloutNote',
    descKey: 'mdx.slash.calloutNoteDesc',
    keywords: 'callout note info 提示块 说明 备注',
    icon: Info,
    build: () => ({ snippet: '> [!note]\n> ' }),
  },
  {
    id: 'callout-tip',
    labelKey: 'mdx.slash.calloutTip',
    descKey: 'mdx.slash.calloutTipDesc',
    keywords: 'callout tip hint 提示 技巧 小贴士',
    icon: Lightbulb,
    build: () => ({ snippet: '> [!tip]\n> ' }),
  },
  {
    id: 'callout-warn',
    labelKey: 'mdx.slash.calloutWarn',
    descKey: 'mdx.slash.calloutWarnDesc',
    keywords: 'callout warning warn caution 注意 警告 警示',
    icon: AlertTriangle,
    build: () => ({ snippet: '> [!warning]\n> ' }),
  },
  {
    id: 'toggle',
    labelKey: 'mdx.slash.toggle',
    descKey: 'mdx.slash.toggleDesc',
    keywords: 'toggle collapse collapsible details fold 折叠 展开 收起 折叠块',
    icon: ChevronRightSquare,
    // Caret lands on the (empty) title so the user can name the toggle right away.
    build: () => ({ snippet: '> [!note]- \n> ', caretOffset: 11 }),
  },
  {
    id: 'table',
    labelKey: 'mdx.slash.table',
    descKey: 'mdx.slash.tableDesc',
    keywords: 'table grid 表格',
    icon: Table2,
    build: (t) => {
      const snippet = `| ${t('mdx.slash.tableCol1')} | ${t('mdx.slash.tableCol2')} |\n| --- | --- |\n|  |  |`
      return { snippet, caretOffset: snippet.lastIndexOf('|  |') + 2 }
    },
  },
  {
    id: 'code',
    labelKey: 'mdx.slash.code',
    descKey: 'mdx.slash.codeDesc',
    keywords: 'code snippet block 代码 代码块',
    icon: Code2,
    build: () => ({ snippet: '```\n\n```', caretOffset: 4 }),
  },
  {
    id: 'divider',
    labelKey: 'mdx.slash.divider',
    descKey: 'mdx.slash.dividerDesc',
    keywords: 'divider hr line rule 分割线 分隔线',
    icon: Minus,
    build: () => ({ snippet: '---\n' }),
  },
  {
    id: 'bookmark',
    labelKey: 'mdx.slash.asset',
    descKey: 'mdx.slash.assetDesc',
    keywords: 'bookmark link url web clip 页面 网页 链接 书签 剪藏',
    icon: Bookmark,
    build: () => ({ snippet: '', openBookmark: true }),
  },
  {
    id: 'asset',
    labelKey: 'mdx.slash.asset',
    descKey: 'mdx.slash.assetDesc',
    keywords: 'asset audio sound music embed image 音频 音乐 素材 引用 资产 图片',
    icon: Music,
    build: () => ({ snippet: '@', openMention: true }),
  },
  {
    id: 'math',
    m20LabelKey: 'slash.math',
    m20DescKey: 'slash.mathDesc',
    keywords: 'math latex katex formula equation 公式 数学',
    icon: Sigma,
    build: () => ({ snippet: '$$\nE = mc^2\n$$', caretOffset: 3 }),
  },
  {
    id: 'svg',
    m20LabelKey: 'slash.svg',
    m20DescKey: 'slash.svgDesc',
    keywords: 'svg weft-svg diagram vector chart 矢量图 图表',
    icon: Shapes,
    build: () => ({
      snippet:
        '```weft-svg\n<svg viewBox="0 0 240 120" xmlns="http://www.w3.org/2000/svg">\n  <rect x="16" y="16" width="208" height="88" rx="12" fill="none" stroke="currentColor" stroke-width="2" />\n  <text x="120" y="66" text-anchor="middle" font-size="14" fill="currentColor">Diagram</text>\n</svg>\n```',
      caretOffset: 12,
    }),
  },
  {
    id: 'ui',
    m20LabelKey: 'slash.ui',
    m20DescKey: 'slash.uiDesc',
    keywords: 'ui weft-ui metrics card dashboard 卡片 指标 面板',
    icon: LayoutGrid,
    build: () => ({
      snippet:
        '```weft-ui\n{\n  "type": "metrics",\n  "items": [\n    { "label": "Metric A", "value": "98%", "delta": "+4%" },\n    { "label": "Metric B", "value": "1.2s", "delta": "-0.3s" }\n  ]\n}\n```',
      caretOffset: 11,
    }),
  },
  {
    id: 'table-3x3',
    m20LabelKey: 'slash.table',
    m20DescKey: 'slash.tableDesc',
    keywords: 'table 3x3 grid 表格 三列',
    icon: Table2,
    build: (t) => {
      const c1 = t('mdx.slash.tableCol1')
      const c2 = t('mdx.slash.tableCol2')
      const c3 = 'Col 3'
      const snippet = `| ${c1} | ${c2} | ${c3} |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |`
      return { snippet, caretOffset: snippet.indexOf('|  |') + 2 }
    },
  },
  {
    id: 'toc',
    m20LabelKey: 'slash.toc',
    m20DescKey: 'slash.tocDesc',
    keywords: 'toc contents outline 目录 大纲',
    icon: ListTree,
    build: () => ({ snippet: '[TOC]\n' }),
  },
  {
    id: 'footnote',
    localizedLabel: { 'zh-CN': '脚注', en: 'Footnote' },
    localizedDesc: { 'zh-CN': '插入 [^1] 脚注引用与定义', en: 'Insert [^1] footnote reference & definition' },
    keywords: 'footnote fn note reference 脚注 注释 引用',
    icon: Asterisk,
    build: () => ({ snippet: '[^1]\n\n[^1]: ' }),
  },
  {
    id: 'date',
    m20LabelKey: 'slash.date',
    m20DescKey: 'slash.dateDesc',
    keywords: 'date today iso 日期 今天',
    icon: Calendar,
    build: () => {
      const now = new Date()
      const pad = (n: number) => String(n).padStart(2, '0')
      const iso = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
      return { snippet: iso }
    },
  },
  {
    id: 'video',
    m20LabelKey: 'slash.video',
    m20DescKey: 'slash.videoDesc',
    keywords: 'video movie mp4 embed 视频 影片 嵌入',
    icon: Film,
    build: () => ({ snippet: '@', openMention: true }),
  },
]

export interface SlashCatalogDeps {
  t: TranslatorFn
  bookmarkLabel: string
  bookmarkDesc: string
}

/** Localised, filterable catalogue. Exported so the filter rules are unit-testable. */
export function buildSlashCatalog({ t, bookmarkLabel, bookmarkDesc }: SlashCatalogDeps, query = ''): SlashCommandItem[] {
  const q = query.trim().toLowerCase()
  const locale = useI18nStore.getState().locale
  return SLASH_ENTRIES.map((entry) => {
    const built = entry.build(t)
    const isBookmark = entry.id === 'bookmark'
    const label = isBookmark
      ? bookmarkLabel
      : entry.localizedLabel
        ? (entry.localizedLabel[locale] ?? entry.localizedLabel.en)
        : entry.m20LabelKey
          ? formatM20EditorCopy(locale, entry.m20LabelKey)
          : t(entry.labelKey!)
    const desc = isBookmark
      ? bookmarkDesc
      : entry.localizedDesc
        ? (entry.localizedDesc[locale] ?? entry.localizedDesc.en)
        : entry.m20DescKey
          ? formatM20EditorCopy(locale, entry.m20DescKey)
          : t(entry.descKey!)
    return {
      id: entry.id,
      label,
      desc,
      keywords: entry.keywords,
      icon: entry.icon,
      run: () => ({
        snippet: built.snippet,
        caretOffset: built.caretOffset ?? built.snippet.length,
        switchToMentionAsset: built.openMention,
        switchToBookmark: built.openBookmark,
      }),
    }
  }).filter(
    (item) =>
      !q ||
      item.id.includes(q) ||
      item.label.toLowerCase().includes(q) ||
      item.desc.toLowerCase().includes(q) ||
      item.keywords.toLowerCase().includes(q),
  )
}

/** Hook form used by both hosts so the catalogue is rebuilt only when the locale changes. */
export function useSlashCatalog(): (query?: string) => SlashCommandItem[] {
  const { t } = useI18n()
  const dt = useDocsT()
  return (query = '') =>
    buildSlashCatalog(
      { t, bookmarkLabel: dt('bookmarkSlashLabel'), bookmarkDesc: dt('bookmarkSlashDesc') },
      query,
    )
}

export function filterSlashItems(items: SlashCommandItem[], query: string): SlashCommandItem[] {
  const q = query.trim().toLowerCase()
  if (!q) return items
  return items.filter(
    (item) =>
      item.id.includes(q) ||
      item.label.toLowerCase().includes(q) ||
      item.desc.toLowerCase().includes(q) ||
      item.keywords.toLowerCase().includes(q),
  )
}

/**
 * Backward-compatible builder used by unit tests: the full catalogue with the `/bookmark` label
 * resolved from the shared docs copy in the *current* studio locale.
 */
export function buildSlashItems(t: TranslatorFn, query = ''): SlashCommandItem[] {
  const locale = useI18nStore.getState().locale
  return buildSlashCatalog(
    { t, bookmarkLabel: translateDocs(locale, 'bookmarkSlashLabel'), bookmarkDesc: translateDocs(locale, 'bookmarkSlashDesc') },
    query,
  )
}
