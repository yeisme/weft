import { useI18n, type StudioLocale } from './index'

export const CRAFT_EN = {
  // Tags Gallery & Governance
  'tags.viewGallery': 'Gallery',
  'tags.viewTable': 'Table',
  'tags.sortUsage': 'Most Used',
  'tags.sortName': 'Name A–Z',
  'tags.sortLabel': 'Sort tags',
  'tags.assetsCount': '{count} assets',
  'tags.moreAssets': '+{count} more',
  'tags.noPreview': 'No preview yet',
  'tags.filterTag': 'Filter in Library',
  'tags.paletteLabel': 'Dominant palette',

  // Magazine-Grade Markdown
  'md.words': '{count} words',
  'md.chars': '{count} chars',
  'md.readMin': '~{min} min read',
  'md.copyMarkdown': 'Copy Markdown',
  'md.copyPlain': 'Copy Text',
  'md.plainCopied': 'Plain text copied',
  'md.markdownCopied': 'Markdown copied',
  'md.frontmatter': 'Metadata',
  'md.calloutNote': 'Note',
  'md.calloutTip': 'Tip',
  'md.calloutWarn': 'Warning',
  'md.expandCode': 'Show all {count} lines',
  'md.collapseCode': 'Collapse code',
  'md.openAsset': 'Inspect asset',
  'md.taskProgress': '{done}/{total} tasks',
  'md.outlineJump': 'Jump to section',

  // Bilingual & AI Translation
  'bilingual.original': 'Original',
  'bilingual.zhCN': '中文',
  'bilingual.en': 'English',
  'bilingual.split': 'Bilingual',
  'bilingual.aiTranslate': 'AI Translate',
  'bilingual.translating': 'Translating…',
  'bilingual.glossary': 'Glossary',
  'bilingual.synced': 'Synced',
  'bilingual.stale': 'Source changed',
  'bilingual.staleTooltip': 'Original content changed since last translation',
  'bilingual.untranslated': 'Not translated yet',
  'bilingual.emptyHint': 'No {locale} version yet. Translate with AI or write directly.',
  'bilingual.translateNow': 'Translate to {locale}',
  'bilingual.saveVersion': 'Save {locale}',
  'bilingual.deleteVersion': 'Remove version',
  'bilingual.versionDeleted': 'Removed {locale} version',
  'bilingual.versionSaved': 'Saved {locale} version',
  'bilingual.translatedTokens': 'Translated · {count} code & ref tokens preserved',
  'bilingual.translatedSuccess': 'Translation saved',
  'bilingual.offlineNotice':
    'Offline glossary mode: configure a model provider or local Agent for full AI translation.',
  'bilingual.leftSource': 'Original',
  'bilingual.rightTarget': 'Translation',
  'bilingual.titleLabel': 'Title ({locale})',
  'bilingual.summaryLabel': 'Summary ({locale})',
  'bilingual.noteLabel': 'Notes ({locale})',
  'bilingual.markdownPlaceholder': 'Write or translate the {locale} blueprint markdown…',
  'bilingual.viewOriginalDoc': 'View original',
  'bilingual.translateToEn': 'Translate → EN',
  'bilingual.translateToZh': 'Translate → 中文',

  // Glossary Modal
  'glossary.title': 'Translation Glossary',
  'glossary.subtitle': 'Lock brand terms, commands, and product names so AI translation keeps them verbatim.',
  'glossary.sourceTerm': 'Source term',
  'glossary.sourcePlaceholder': 'e.g. Weft, SOOTY',
  'glossary.targetLocale': 'Target language',
  'glossary.targetTerm': 'Locked translation',
  'glossary.targetPlaceholder': 'Keep exact wording…',
  'glossary.addTerm': 'Lock term',
  'glossary.empty': 'No locked glossary terms yet.',
  'glossary.locked': 'Locked',
  'glossary.addedToast': 'Glossary term saved',
  'glossary.deletedToast': 'Glossary term removed',

  // Bilingual Storefront & Monetize
  'storefront.localeZh': '中文版',
  'storefront.localeEn': 'English',
  'storefront.localeBilingual': 'Bilingual',
  'storefront.localeLabel': 'Storefront language',
  'monetize.freeLabel': 'Free',
  'monetize.portableArchive': 'PORTABLE ARCHIVE',
  'monetize.archiveMeta': '.weftpack · SHA-256 · Sandboxed Storefront',
  'monetize.tierFree': 'MIT · Open License · Free ({price})',
  'monetize.tierPaid': 'Personal {personal} · Commercial {commercial} · Team {team}',

  // Interactive Pure-SVG Charts & Insights
  'charts.breakdownTitle': 'Vault Breakdown',
  'charts.modeMedia': 'Media',
  'charts.modeStage': 'Stage',
  'charts.modeSource': 'Source',
  'charts.velocity30d': '30-Day Capture Velocity',
  'charts.velocityAvg': '7d avg',
  'charts.velocityPeak': 'Peak',
  'charts.cooccurrenceTitle': 'Tag Co-occurrence Matrix',
  'charts.cooccurrenceHint': 'Click a cell to filter matching pair',
  'charts.cooccurrenceEmpty': 'Add 2+ tags to assets to reveal tag relationships.',
  'charts.cooccurrencePair': '#{a} × #{b} · {count} shared',
  'charts.totalLabel': 'Total',
  'charts.shareLabel': '{pct}% share',
  'charts.exportsShort': '{count} exports',
  'charts.errorsShort': '{count} err',
  'charts.itemsAffected': '{count} items',
  'charts.paletteSpectrum': 'Color & Tag Studio',
} as const

export type CraftCopyKey = keyof typeof CRAFT_EN
export type CraftCopyDict = Record<CraftCopyKey, string>

export const CRAFT_ZH_CN: CraftCopyDict = {
  // Tags Gallery & Governance
  'tags.viewGallery': '画廊',
  'tags.viewTable': '表格',
  'tags.sortUsage': '按使用频次',
  'tags.sortName': '按名称排序',
  'tags.sortLabel': '标签排序',
  'tags.assetsCount': '{count} 项素材',
  'tags.moreAssets': '+{count} 项',
  'tags.noPreview': '暂无预览素材',
  'tags.filterTag': '在素材库筛选',
  'tags.paletteLabel': '主色带',

  // Magazine-Grade Markdown
  'md.words': '{count} 词',
  'md.chars': '{count} 字',
  'md.readMin': '约 {min} 分钟',
  'md.copyMarkdown': '复制源码',
  'md.copyPlain': '复制纯文本',
  'md.plainCopied': '纯文本已复制',
  'md.markdownCopied': 'Markdown 源码已复制',
  'md.frontmatter': '文档属性',
  'md.calloutNote': '说明',
  'md.calloutTip': '提示',
  'md.calloutWarn': '注意',
  'md.expandCode': '展开全部 {count} 行',
  'md.collapseCode': '收起代码',
  'md.openAsset': '查看素材',
  'md.taskProgress': '已完成 {done}/{total}',
  'md.outlineJump': '跳转章节',

  // Bilingual & AI Translation
  'bilingual.original': '原版',
  'bilingual.zhCN': '中文',
  'bilingual.en': 'English',
  'bilingual.split': '双语对照',
  'bilingual.aiTranslate': 'AI 翻译',
  'bilingual.translating': '翻译中…',
  'bilingual.glossary': '术语表',
  'bilingual.synced': '已同步',
  'bilingual.stale': '原文已改',
  'bilingual.staleTooltip': '原文已更新，建议重新翻译保持一致',
  'bilingual.untranslated': '尚未翻译',
  'bilingual.emptyHint': '当前还没有 {locale} 版本，可一键翻译或直接撰写。',
  'bilingual.translateNow': '翻译为 {locale}',
  'bilingual.saveVersion': '保存 {locale} 版',
  'bilingual.deleteVersion': '删除译文',
  'bilingual.versionDeleted': '已移除 {locale} 版本',
  'bilingual.versionSaved': '已保存 {locale} 版本',
  'bilingual.translatedTokens': '已翻译 · 无损保留 {count} 处代码与引用',
  'bilingual.translatedSuccess': '译文已保存',
  'bilingual.offlineNotice': '当前为离线术语模式：请先配置模型源或本机 Agent 获取完整译文。',
  'bilingual.leftSource': '原版内容',
  'bilingual.rightTarget': '译文对照',
  'bilingual.titleLabel': '标题（{locale}）',
  'bilingual.summaryLabel': '摘要（{locale}）',
  'bilingual.noteLabel': '笔记（{locale}）',
  'bilingual.markdownPlaceholder': '直接编写或使用 AI 翻译生成 {locale} 蓝图内容…',
  'bilingual.viewOriginalDoc': '查看原版',
  'bilingual.translateToEn': '译为英文',
  'bilingual.translateToZh': '译为中文',

  // Glossary Modal
  'glossary.title': '术语锁定表',
  'glossary.subtitle': '锁定品牌名、命令与专有名词，翻译时保持原样不被改写。',
  'glossary.sourceTerm': '原文术语',
  'glossary.sourcePlaceholder': '如 Weft、SOOTY',
  'glossary.targetLocale': '目标语言',
  'glossary.targetTerm': '固定译法',
  'glossary.targetPlaceholder': '输入锁定译文或保留原文…',
  'glossary.addTerm': '添加锁定',
  'glossary.empty': '暂未添加锁定术语。',
  'glossary.locked': '已锁定',
  'glossary.addedToast': '术语已锁定',
  'glossary.deletedToast': '已移除该术语',

  // Bilingual Storefront & Monetize
  'storefront.localeZh': '中文版',
  'storefront.localeEn': 'English',
  'storefront.localeBilingual': '双语版',
  'storefront.localeLabel': '展示页语言',
  'monetize.freeLabel': '免费',
  'monetize.portableArchive': '可迁移产品包',
  'monetize.archiveMeta': '.weftpack · SHA-256 校验 · 沙箱商品页',
  'monetize.tierFree': 'MIT · 开源免费（{price}）',
  'monetize.tierPaid': '个人版 {personal} · 商用版 {commercial} · 团队版 {team}',

  // Interactive Pure-SVG Charts & Insights
  'charts.breakdownTitle': '资产结构占比',
  'charts.modeMedia': '媒体类型',
  'charts.modeStage': '创作阶段',
  'charts.modeSource': '采集来源',
  'charts.velocity30d': '近 30 日采集趋势',
  'charts.velocityAvg': '7 日均值',
  'charts.velocityPeak': '单日峰值',
  'charts.cooccurrenceTitle': '标签共现矩阵',
  'charts.cooccurrenceHint': '点击色块即可联合检索两个标签',
  'charts.cooccurrenceEmpty': '为素材添加 2 个以上标签后即可查看共现关系。',
  'charts.cooccurrencePair': '#{a} × #{b} · 共现 {count} 次',
  'charts.totalLabel': '总计',
  'charts.shareLabel': '占比 {pct}%',
  'charts.exportsShort': '{count} 次导出',
  'charts.errorsShort': '{count} 错',
  'charts.itemsAffected': '影响 {count} 项',
  'charts.paletteSpectrum': '高频标签与主色谱',
}

const CRAFT_DICTS: Record<StudioLocale, CraftCopyDict> = {
  'zh-CN': CRAFT_ZH_CN,
  en: CRAFT_EN,
}

export function formatCraftCopy(
  locale: StudioLocale,
  key: CraftCopyKey,
  params?: Record<string, string | number>,
): string {
  const dict = CRAFT_DICTS[locale] ?? CRAFT_ZH_CN
  const raw = dict[key] ?? CRAFT_EN[key] ?? key
  if (!params) return raw
  return raw.replace(/\{(\w+)\}/g, (_, token: string) =>
    params[token] !== undefined ? String(params[token]) : `{${token}}`,
  )
}

export function useCraftT() {
  const { locale } = useI18n()
  const ct = (key: CraftCopyKey, params?: Record<string, string | number>) =>
    formatCraftCopy(locale, key, params)
  return { locale, isZh: locale === 'zh-CN', ct }
}
