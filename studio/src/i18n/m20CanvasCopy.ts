import { useMemo } from 'react'
import { useI18nStore, type StudioLocale } from './index'

const en = {
  // Feature 30: Canvas Search & Pan-to-Center
  'canvas.searchResultsLabel': 'Matching nodes',
  'canvas.searchFocusAction': 'Focus',

  // Feature 31: Canvas Auto-Arrange Layouts
  'canvas.arrangeMenu': 'Arrange',
  'canvas.arrangeMenuAria': 'Auto-arrange canvas nodes',
  'canvas.arrangeSnapGrid': 'Snap to Grid',
  'canvas.arrangeRowFlow': 'Row Flow',
  'canvas.arrangeColumns': 'Columns by Type/Color',
  'canvas.arrangeDone': 'Arranged {count} node(s)',

  // Feature 32: Canvas Multi-Select Marquee & Batch Floating Bar
  'canvas.batchSelected': '{count} selected',
  'canvas.batchColor': 'Recolor',
  'canvas.batchAlignLeft': 'Align Left',
  'canvas.batchAlignTop': 'Align Top',
  'canvas.batchDuplicate': 'Duplicate',
  'canvas.batchDelete': 'Delete',
  'canvas.batchClear': 'Clear selection',
  'canvas.batchDuplicatedToast': 'Duplicated {count} node(s)',
  'canvas.batchAlignedToast': 'Aligned {count} node(s)',

  // Feature 33: Canvas Connector Style & Node Variants
  'canvas.edgeStyleLabel': 'Connector style',
  'canvas.edgeStyleBezier': 'Bezier',
  'canvas.edgeStyleOrthogonal': 'Step',
  'canvas.edgeStyleDashed': 'Dashed',
  'canvas.nodeVariantLabel': 'Card style',
  'canvas.nodeVariantSticky': 'Sticky Note',
  'canvas.nodeVariantMilestone': 'Milestone Card',
  'canvas.nodeVariantChecklist': 'Checklist',
  'canvas.checklistCount': '{done}/{total} done',

  // Feature 34: Canvas Export High-Res SVG Snapshot
  'canvas.exportSvg': 'Export SVG Snapshot',
  'canvas.exportSvgToast': 'Downloaded {name}.svg',
  'canvas.saveSvgVault': 'Save SVG to Vault',
  'canvas.saveSvgVaultToast': 'Saved canvas snapshot to Vault',
  'canvas.savingSvg': 'Saving SVG…',
  'canvas.jsonShowSource': 'Source',
  'canvas.jsonShowCard': 'Card',

  // Feature 35: Tasks Kanban Board View
  'tasks.viewKanban': 'Kanban',
  'tasks.kanbanAria': 'Tasks Kanban board',
  'tasks.kanbanTodo': 'To Do',
  'tasks.kanbanInProgress': 'In Progress',
  'tasks.kanbanDone': 'Done',
  'tasks.kanbanQuickAddPlaceholder': 'Add task to {column}…',
  'tasks.kanbanEmpty': 'No tasks in this column',
  'tasks.kanbanMoveTo': 'Move to {status}',

  // Feature 36: Topics Moodboard Layout Switcher & Brief Export
  'topics.gridColsAria': 'Moodboard grid columns',
  'topics.gridCols2': '2 cols',
  'topics.gridCols3': '3 cols',
  'topics.gridCols4': '4 cols',
  'topics.aspectAria': 'Moodboard aspect ratio',
  'topics.aspectSquare': 'Square',
  'topics.aspectWide': '16:9',
  'topics.aspectAuto': 'Auto',
  'topics.createBrief': 'Create Project Brief',
  'topics.createBriefToast': 'Created project brief “{title}”',

  // Feature 37: Topic Watch Cadence Selector & Digest Summary
  'topics.watchCadenceAria': 'Watch cadence',
  'topics.cadenceRealtime': 'Realtime',
  'topics.cadenceDaily': 'Daily',
  'topics.cadenceWeekly': 'Weekly',
  'topics.cadenceUpdatedToast': 'Watch cadence set to {cadence}',
  'topics.linkedSummary': '{assets} assets · {tasks} tasks',
  'topics.digestCount': '{count} digests',

  // Feature 38: Insights Interactive Hover Tooltips & Window Switcher
  'insights.windowAria': 'Insights time window',
  'insights.window7d': '7d',
  'insights.window30d': '30d',
  'insights.window90d': '90d',
  'insights.windowAll': 'All',
  'insights.tooltipDelta': '{delta} vs prev',
  'insights.tooltipShare': '{pct}% of top',

  // Feature 39: Activity Heatmap Day Drill-Down
  'insights.heatmapSelectedDay': 'Activity on {date}',
  'insights.heatmapIngested': 'Ingested',
  'insights.heatmapTasksDone': 'Tasks Done',
  'insights.heatmapBuildsUpdated': 'Builds Updated',
  'insights.heatmapClearDay': 'Close',
  'insights.heatmapClickHint': 'Click any day cell to inspect its activity breakdown',

  // Feature 40: Tag Co-Occurrence Matrix Interactive Navigation
  'insights.cooccurrenceOpenLibrary': 'Open in Library ({count})',

  // Feature 41: Weekly Creative Goal Tracker Card
  'insights.goalTitle': 'Weekly Creative Goal',
  'insights.goalProgressLabel': '{done} / {target} assets this week',
  'insights.goalRemaining': '{remaining} left to hit target',
  'insights.goalReached': 'Weekly target reached! Keep the streak alive.',
  'insights.goalTargetLabel': 'Weekly target',
  'insights.goalStreak': '{days}d active streak',
  'insights.goalBuildsThisWeek': '{count} builds updated',

  // Feature 42: Insights CSV & JSON Snapshot Export
  'insights.exportCsv': 'Export CSV',
  'insights.exportJson': 'Export JSON',
  'insights.exportDoneToast': 'Exported {format} snapshot',
} as const

export type M20CanvasKey = keyof typeof en

const zhCN: Record<M20CanvasKey, string> = {
  // Feature 30
  'canvas.searchResultsLabel': '匹配节点',
  'canvas.searchFocusAction': '定位',

  // Feature 31
  'canvas.arrangeMenu': '排列',
  'canvas.arrangeMenuAria': '自动排列画布节点',
  'canvas.arrangeSnapGrid': '网格对齐',
  'canvas.arrangeRowFlow': '横向流排列',
  'canvas.arrangeColumns': '分列整理',
  'canvas.arrangeDone': '已整理 {count} 个节点',

  // Feature 32
  'canvas.batchSelected': '已选 {count} 项',
  'canvas.batchColor': '改色',
  'canvas.batchAlignLeft': '左对齐',
  'canvas.batchAlignTop': '顶对齐',
  'canvas.batchDuplicate': '复制',
  'canvas.batchDelete': '删除',
  'canvas.batchClear': '取消选择',
  'canvas.batchDuplicatedToast': '已复制 {count} 个节点',
  'canvas.batchAlignedToast': '已对齐 {count} 个节点',

  // Feature 33
  'canvas.edgeStyleLabel': '连线样式',
  'canvas.edgeStyleBezier': '曲线',
  'canvas.edgeStyleOrthogonal': '折线',
  'canvas.edgeStyleDashed': '虚线',
  'canvas.nodeVariantLabel': '卡片形态',
  'canvas.nodeVariantSticky': '便签卡片',
  'canvas.nodeVariantMilestone': '里程碑卡片',
  'canvas.nodeVariantChecklist': '清单卡片',
  'canvas.checklistCount': '已完成 {done}/{total}',

  // Feature 34
  'canvas.exportSvg': '导出 SVG 快照',
  'canvas.exportSvgToast': '已下载 {name}.svg',
  'canvas.saveSvgVault': '存入资产库',
  'canvas.saveSvgVaultToast': '已将画布快照存入资产库',
  'canvas.savingSvg': '正在保存 SVG…',
  'canvas.jsonShowSource': '源码',
  'canvas.jsonShowCard': '卡片',

  // Feature 35
  'tasks.viewKanban': '看板',
  'tasks.kanbanAria': '任务看板视图',
  'tasks.kanbanTodo': '待办',
  'tasks.kanbanInProgress': '进行中',
  'tasks.kanbanDone': '已完成',
  'tasks.kanbanQuickAddPlaceholder': '添加到{column}…',
  'tasks.kanbanEmpty': '该列暂无任务',
  'tasks.kanbanMoveTo': '移至{status}',

  // Feature 36
  'topics.gridColsAria': '情绪板列数',
  'topics.gridCols2': '2 列',
  'topics.gridCols3': '3 列',
  'topics.gridCols4': '4 列',
  'topics.aspectAria': '情绪板比例',
  'topics.aspectSquare': '正方形',
  'topics.aspectWide': '16:9 宽屏',
  'topics.aspectAuto': '自适应',
  'topics.createBrief': '生成专题项目草稿',
  'topics.createBriefToast': '已生成项目草稿「{title}」',

  // Feature 37
  'topics.watchCadenceAria': '追踪频率',
  'topics.cadenceRealtime': '实时',
  'topics.cadenceDaily': '每日',
  'topics.cadenceWeekly': '每周',
  'topics.cadenceUpdatedToast': '追踪频率已切换为{cadence}',
  'topics.linkedSummary': '{assets} 资产 · {tasks} 任务',
  'topics.digestCount': '{count} 条摘要',

  // Feature 38
  'insights.windowAria': '洞察时间窗口',
  'insights.window7d': '7天',
  'insights.window30d': '30天',
  'insights.window90d': '90天',
  'insights.windowAll': '全部',
  'insights.tooltipDelta': '较前日 {delta}',
  'insights.tooltipShare': '占峰值 {pct}%',

  // Feature 39
  'insights.heatmapSelectedDay': '{date} 活动明细',
  'insights.heatmapIngested': '收录资产',
  'insights.heatmapTasksDone': '完成任务',
  'insights.heatmapBuildsUpdated': '项目更新',
  'insights.heatmapClearDay': '收起',
  'insights.heatmapClickHint': '点击任意日期格查看当日活动明细',

  // Feature 40
  'insights.cooccurrenceOpenLibrary': '在资产库查看 ({count})',

  // Feature 41
  'insights.goalTitle': '每周创作目标',
  'insights.goalProgressLabel': '本周已完成 {done} / {target} 项资产',
  'insights.goalRemaining': '距离目标还差 {remaining} 项',
  'insights.goalReached': '本周目标已达成！继续保持创作节奏。',
  'insights.goalTargetLabel': '每周目标',
  'insights.goalStreak': '连续活跃 {days} 天',
  'insights.goalBuildsThisWeek': '本周项目更新 {count} 次',

  // Feature 42
  'insights.exportCsv': '导出 CSV',
  'insights.exportJson': '导出 JSON',
  'insights.exportDoneToast': '已导出 {format} 洞察快照',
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
