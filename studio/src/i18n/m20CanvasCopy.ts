import { useMemo } from 'react'
import { useI18nStore, type StudioLocale } from './index'

const en = {
  // Feature 31: Canvas Auto-Arrange Layouts
  'canvas.arrangeSnapGrid': 'Snap to the grid',
  'canvas.arrangeRowFlow': 'In rows',
  'canvas.arrangeColumns': 'In columns by kind and colour',
  'canvas.arrangeDone': 'Tidied up {count} cards',

  // Feature 32: Canvas Multi-Select Marquee & Batch Floating Bar
  'canvas.batchSelected': '{count} selected',
  'canvas.batchAlignLeft': 'Left edges',
  'canvas.batchAlignTop': 'Top edges',
  'canvas.batchDuplicate': 'Duplicate',
  'canvas.batchDelete': 'Delete',
  'canvas.batchClear': 'Clear selection',
  'canvas.batchDuplicatedToast': 'Duplicated {count} cards',
  'canvas.batchAlignedToast': 'Aligned {count} cards',

  // Feature 33: Canvas Connector Style & Node Variants
  'canvas.edgeStyleBezier': 'curved',
  'canvas.edgeStyleOrthogonal': 'in steps',
  'canvas.edgeStyleDashed': 'dashed',

  // Feature 34: Canvas Export High-Res SVG Snapshot
  'canvas.exportSvg': 'Save as a picture (SVG)',
  'canvas.exportSvgToast': 'Saved {name}.svg',
  'canvas.saveSvgVault': 'Put a picture into the library',
  'canvas.saveSvgVaultToast': 'A picture of the board is in the library',
  'canvas.jsonShowSource': 'Show the source',
  'canvas.jsonShowCard': 'Show the figure',

  // Feature 35: Tasks Kanban Board View
  'tasks.viewKanban': 'Kanban',

  // Feature 36: Topics Moodboard Layout Switcher & Brief Export
  'topics.createBrief': 'Make a document',
  'topics.createBriefToast': 'Made the document “{title}”',

  // Feature 37: Topic Watch Cadence Selector & Digest Summary
  'topics.cadenceRealtime': 'Every 6 hours',
  'topics.cadenceDaily': 'Every day',
  'topics.cadenceWeekly': 'Every week',

  // Feature 41: Weekly Creative Goal Tracker Card
  'insights.goalProgressLabel': '{done} / {target} assets this week',
} as const

export type M20CanvasKey = keyof typeof en

const zhCN: Record<M20CanvasKey, string> = {
  // Feature 31
  'canvas.arrangeSnapGrid': '对齐到网格',
  'canvas.arrangeRowFlow': '排成几行',
  'canvas.arrangeColumns': '按种类和颜色分列',
  'canvas.arrangeDone': '排好了 {count} 张卡片',

  // Feature 32
  'canvas.batchSelected': '已选 {count} 项',
  'canvas.batchAlignLeft': '左边对齐',
  'canvas.batchAlignTop': '上边对齐',
  'canvas.batchDuplicate': '复制',
  'canvas.batchDelete': '删除',
  'canvas.batchClear': '取消选择',
  'canvas.batchDuplicatedToast': '复制了 {count} 张卡片',
  'canvas.batchAlignedToast': '对齐了 {count} 张卡片',

  // Feature 33
  'canvas.edgeStyleBezier': '曲线',
  'canvas.edgeStyleOrthogonal': '折线',
  'canvas.edgeStyleDashed': '虚线',

  // Feature 34
  'canvas.exportSvg': '存成图片（SVG）',
  'canvas.exportSvgToast': '已存成 {name}.svg',
  'canvas.saveSvgVault': '把图片存进素材库',
  'canvas.saveSvgVaultToast': '画布的图片已存进素材库',
  'canvas.jsonShowSource': '看源码',
  'canvas.jsonShowCard': '看图',

  // Feature 35
  'tasks.viewKanban': '看板',

  // Feature 36
  'topics.createBrief': '写成文档',
  'topics.createBriefToast': '已写成文档「{title}」',

  // Feature 37
  'topics.cadenceRealtime': '每 6 小时',
  'topics.cadenceDaily': '每天',
  'topics.cadenceWeekly': '每周',

  // Feature 41
  'insights.goalProgressLabel': '本周已完成 {done} / {target} 项素材',
}

export const m20CanvasCopy = { en, 'zh-CN': zhCN } as const

export function translateM20Canvas(
  locale: StudioLocale,
  key: M20CanvasKey,
  params?: Record<string, string | number>,
): string {
  const dict = locale === 'zh-CN' ? zhCN : en
  let text: string = dict[key] ?? en[key] ?? key
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      text = text.replaceAll(`{${k}}`, String(v))
    }
  }
  return text
}

export function useM20CanvasT() {
  const locale = useI18nStore((s) => s.locale)
  return useMemo(
    () => ({
      locale,
      m20t: (key: M20CanvasKey, params?: Record<string, string | number>) =>
        translateM20Canvas(locale, key, params),
    }),
    [locale],
  )
}
