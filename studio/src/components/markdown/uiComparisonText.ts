import type { UiCompareAsset, UiSpec } from './generativeUiSpec'

type Comparison = Extract<UiSpec, { kind: 'asset-compare' }>

const zhMedia = { image: '图片', audio: '音频', video: '视频', document: '文档', interactive: '交互', '': '' }
const enMedia = { image: 'Picture', audio: 'Audio', video: 'Video', document: 'Document', interactive: 'Web page', '': '' }
const zhStage = { spark: '收集箱', curated: '已整理', building: '实现中', realized: '已定稿', monetized: '已交付' }
const enStage = { spark: 'Spark', curated: 'Curated', building: 'Building', realized: 'Ready', monetized: 'Shipped' }

function fileSize(bytes: number): string {
  if (bytes >= 1 << 20) return `${(bytes / (1 << 20)).toFixed(1)} MB`
  return bytes >= 1024 ? `${Math.round(bytes / 1024)} KB` : `${bytes} B`
}

/** The saved pair is always first. Other alternatives and internal IDs stay out of shared summaries. */
export function comparisonRows(spec: Comparison, locale: string) {
  const zh = locale === 'zh-CN'
  const [a, b] = spec.items
  const rows: [string, string, string][] = []
  const row = (label: string, read: (item: UiCompareAsset) => string | undefined) => {
    const left = read(a), right = read(b)
    if ((!left && !right) || (spec.differencesOnly && left === right)) return
    rows.push([label, left || '—', right || '—'])
  }
  row(zh ? '类型' : 'Type', item => (zh ? zhMedia : enMedia)[item.media])
  row(zh ? '尺寸' : 'Dimensions', item => item.width || item.height ? `${item.width || '—'} × ${item.height || '—'}` : undefined)
  row(zh ? '文件大小' : 'Size', item => item.size == null ? undefined : fileSize(item.size))
  row(zh ? '评分' : 'Rating', item => item.rating ? `${item.rating} / 5` : zh ? '未评分' : 'Unrated')
  row(zh ? '阶段' : 'Stage', item => (zh ? zhStage : enStage)[item.stage])
  row(zh ? '色板' : 'Palette', item => item.colors?.join(', '))
  row(zh ? '标签' : 'Tags', item => item.tags.filter(tag => !spec.differencesOnly || !(item === a ? b : a).tags.includes(tag)).join(zh ? '、' : ', '))
  return rows
}

export function compareText(spec: Comparison, locale: string) {
  const rows = comparisonRows(spec, locale)
  return [
    spec.items.slice(0, 2).map(a => a.title).join(' | '),
    ...rows.map(row => row.join(' | ')),
    ...(spec.differencesOnly && !rows.length ? [locale === 'zh-CN' ? '已提供的属性相同' : 'All supplied attributes match'] : []),
  ]
}
