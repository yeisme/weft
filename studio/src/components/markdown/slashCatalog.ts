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
import type { StudioLocale, TranslatorFn } from '../../i18n'
import { useI18n, useI18nStore } from '../../i18n'
import type { SlashCommandItem } from './MarkdownMentionList'

type Words = Record<StudioLocale, string>

interface SlashEntry {
  id: string
  /** What it is called: a key of the dictionary, or the words themselves. */
  name: Parameters<TranslatorFn>[0] | Words
  /** The signs it is written with, or a few words where the name does not say enough. */
  hint: string | Words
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
    name: 'mdx.slash.h1',
    hint: '#',
    keywords: 'h1 heading title 一级标题 标题 大标题',
    icon: Heading1,
    build: () => ({ snippet: '# ' }),
  },
  {
    id: 'h2',
    name: 'mdx.slash.h2',
    hint: '##',
    keywords: 'h2 heading subtitle 二级标题 副标题',
    icon: Heading2,
    build: () => ({ snippet: '## ' }),
  },
  {
    id: 'h3',
    name: 'mdx.slash.h3',
    hint: '###',
    keywords: 'h3 heading 三级标题 小标题',
    icon: Heading3,
    build: () => ({ snippet: '### ' }),
  },
  {
    id: 'checklist',
    name: 'mdx.slash.checklist',
    hint: '- [ ]',
    keywords: 'todo task checklist checkbox 待办 任务 清单 勾选',
    icon: CheckSquare,
    build: () => ({ snippet: '- [ ] ' }),
  },
  {
    id: 'callout-note',
    name: { 'zh-CN': '说明', en: 'Note' },
    hint: { 'zh-CN': '带底色的一段', en: 'On a tinted ground' },
    keywords: 'callout note info 提示块 说明 备注',
    icon: Info,
    build: () => ({ snippet: '> [!note]\n> ' }),
  },
  {
    id: 'callout-tip',
    name: { 'zh-CN': '提示', en: 'Tip' },
    hint: { 'zh-CN': '带底色的一段', en: 'On a tinted ground' },
    keywords: 'callout tip hint 提示 技巧 小贴士',
    icon: Lightbulb,
    build: () => ({ snippet: '> [!tip]\n> ' }),
  },
  {
    id: 'callout-warn',
    name: { 'zh-CN': '注意', en: 'Warning' },
    hint: { 'zh-CN': '带底色的一段', en: 'On a tinted ground' },
    keywords: 'callout warning warn caution 注意 警告 警示',
    icon: AlertTriangle,
    build: () => ({ snippet: '> [!warning]\n> ' }),
  },
  {
    id: 'toggle',
    name: 'mdx.slash.toggle',
    hint: { 'zh-CN': '点一下才展开', en: 'Opens with a click' },
    keywords: 'toggle collapse collapsible details fold 折叠 展开 收起 折叠块',
    icon: ChevronRightSquare,
    // Caret lands on the (empty) title so the user can name the toggle right away.
    build: () => ({ snippet: '> [!note]- \n> ', caretOffset: 11 }),
  },
  {
    id: 'table',
    name: 'mdx.slash.table',
    hint: { 'zh-CN': '两列', en: 'Two columns' },
    keywords: 'table grid 表格',
    icon: Table2,
    build: (t) => {
      const snippet = `| ${t('mdx.slash.tableCol1')} | ${t('mdx.slash.tableCol2')} |\n| --- | --- |\n|  |  |`
      return { snippet, caretOffset: snippet.lastIndexOf('|  |') + 2 }
    },
  },
  {
    id: 'code',
    name: 'mdx.slash.code',
    hint: '```',
    keywords: 'code snippet block 代码 代码块',
    icon: Code2,
    build: () => ({ snippet: '```\n\n```', caretOffset: 4 }),
  },
  {
    id: 'divider',
    name: 'mdx.slash.divider',
    hint: '---',
    keywords: 'divider hr line rule 分割线 分隔线',
    icon: Minus,
    build: () => ({ snippet: '---\n' }),
  },
  {
    id: 'bookmark',
    name: { 'zh-CN': '书签', en: 'Saved page' },
    hint: { 'zh-CN': '存下来的网页', en: 'A web page you saved' },
    keywords: 'bookmark link url web clip 页面 网页 链接 书签 剪藏',
    icon: Bookmark,
    build: () => ({ snippet: '', openBookmark: true }),
  },
  {
    id: 'asset',
    name: { 'zh-CN': '素材', en: 'Asset' },
    hint: { 'zh-CN': '图片、声音、文件', en: 'Picture, sound, file' },
    keywords: 'asset audio sound music embed image 音频 音乐 素材 引用 素材 图片',
    icon: Music,
    build: () => ({ snippet: '@', openMention: true }),
  },
  {
    id: 'math',
    name: { 'zh-CN': '公式', en: 'Formula' },
    hint: '$$',
    keywords: 'math latex katex formula equation 公式 数学',
    icon: Sigma,
    build: () => ({ snippet: '$$\nE = mc^2\n$$', caretOffset: 3 }),
  },
  {
    id: 'svg',
    name: { 'zh-CN': '矢量图', en: 'Drawing' },
    hint: 'SVG',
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
    name: { 'zh-CN': '指标', en: 'Figures' },
    hint: { 'zh-CN': '一排数字', en: 'A row of numbers' },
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
    name: 'mdx.slash.table',
    hint: { 'zh-CN': '三列', en: 'Three columns' },
    keywords: 'table 3x3 grid 表格 三列',
    icon: Table2,
    build: (t) => {
      const c1 = t('mdx.slash.tableCol1')
      const c2 = t('mdx.slash.tableCol2')
      const c3 = c2.replace('2', '3')
      const snippet = `| ${c1} | ${c2} | ${c3} |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |`
      return { snippet, caretOffset: snippet.indexOf('|  |') + 2 }
    },
  },
  {
    id: 'toc',
    name: { 'zh-CN': '目录', en: 'Contents' },
    hint: '[TOC]',
    keywords: 'toc contents outline 目录 大纲',
    icon: ListTree,
    build: () => ({ snippet: '[TOC]\n' }),
  },
  {
    id: 'footnote',
    name: { 'zh-CN': '脚注', en: 'Footnote' },
    hint: '[^1]',
    keywords: 'footnote fn note reference 脚注 注释 引用',
    icon: Asterisk,
    build: () => ({ snippet: '[^1]\n\n[^1]: ' }),
  },
  {
    id: 'date',
    name: { 'zh-CN': '今天的日期', en: 'Today' },
    hint: 'YYYY-MM-DD',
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
    name: { 'zh-CN': '视频', en: 'Video' },
    hint: { 'zh-CN': '从素材库里放进来', en: 'From the library' },
    keywords: 'video movie mp4 embed 视频 影片 嵌入',
    icon: Film,
    build: () => ({ snippet: '@', openMention: true }),
  },
]

const speak = (words: string | Words, locale: StudioLocale) => (typeof words === 'string' ? words : words[locale] ?? words.en)

/** The blocks one can put into a text, those that answer to `query`. */
export function buildSlashItems(t: TranslatorFn, query = ''): SlashCommandItem[] {
  const q = query.trim().toLowerCase()
  const locale = useI18nStore.getState().locale
  return SLASH_ENTRIES.map((entry) => {
    const built = entry.build(t)
    return {
      id: entry.id,
      label: typeof entry.name === 'string' ? t(entry.name) : speak(entry.name, locale),
      desc: speak(entry.hint, locale),
      keywords: entry.keywords,
      icon: entry.icon,
      run: () => ({
        snippet: built.snippet,
        caretOffset: built.caretOffset ?? built.snippet.length,
        switchToMentionAsset: built.openMention,
        switchToBookmark: built.openBookmark,
      }),
    }
  }).filter((item) => !q || [item.id, item.label, item.desc, item.keywords].some((words) => words.toLowerCase().includes(q)))
}

export function useSlashCatalog(): (query?: string) => SlashCommandItem[] {
  const { t } = useI18n()
  return (query = '') => buildSlashItems(t, query)
}
