import { useCallback } from 'react'
import { useI18nStore, type StudioLocale } from './index'

/**
 * Lane 5 private copy (M18 blueprint §3.1 rule 4): canvas precision + node family (#33/#34),
 * topic moodboards (#35), tag cloud & palette (#36), insights heatmap (#37) and dual-pane
 * search (#38). Consumed by `features/{tasks,topics,tags,insights,search}/**` only.
 */
export const m18SpacesCopy = {
  'zh-CN': {
    // #33 Spatial canvas precision — zoom island, smart guides
    zoomIslandAria: '缩放与小地图',
    zoomIslandMinimapToggle: '小地图',
    zoomIslandFit: '适配视图',
    zoomIslandReset: '重置为 100%',
    zoomIslandPercent: '{percent}%',
    guidesAria: '磁吸对齐参考线',
    guideAligned: '已对齐',
    frameChildCount: '框内 {count} 张卡片',
    frameMoveUndo: '移动画框与内容',

    // #34 Canvas node family — paper sticky tokens, audio nodes, delete & edge undo
    noteColorCream: '奶油',
    noteColorSage: '鼠尾草',
    noteColorMist: '雾蓝',
    noteColorClay: '陶土',
    noteColorAria: '便签颜色：{name}',
    noteColorCycle: '切换便签颜色',
    audioNodePlay: '播放 {title}',
    audioNodePause: '暂停 {title}',
    audioNodeWaveAria: '{title} 波形',
    edgeSelectedHint: '已选中连线 · 按 Delete 删除',
    edgeRemoveHint: '删除连线',
    edgeRemovedToast: '已移除连线',
    undoHint: '按 ⌘Z 撤销',
    nodesRemovedToast: '已移除 {count} 张卡片',
    undoDeleteSelected: '删除所选卡片',
    undoDeleteEdge: '删除画布连线',
    deleteSelectionAria: '删除所选',

    // #35 Topic moodboard cover & research watch status
    moodboardAria: '{name} 情绪板',
    moodboardTileAria: '参考 {index}',
    researchRunning: '研究监控运行中',
    researchFailed: '研究监控最近一次失败',
    topicsEmptyTitle: '还没有话题',
    topicsEmptyBody: '创建第一个话题，把模块、任务与资产串成一条线。',
    topicsNewFirst: '新建话题',

    // #36 Tag cloud, paper palette, magnetic merge confirmation
    tagCloudToggle: '标签云',
    tagCloudAria: '标签热度云',
    tagCloudItemAria: '#{tag}，{count} 项',
    tagCloudHide: '收起标签云',
    tagCloudShow: '展开标签云',
    tagColorLabel: '标签颜色',
    tagColorAria: '颜色：{name}',
    tagColorNone: '无颜色',
    tagMergeConfirmedToast: '已把 #{source} 合并到 #{target}',
    tagMergeConfirmedHint: '已保留撤销记录，可按 ⌘Z 撤销',
    tagPaletteAria: '纸感色板',

    // #37 Insights bento — KPI sparklines & 30-day activity heatmap
    heatmapTitle: '近 30 天活跃',
    heatmapCellAria: '{date}，新增 {count} 项',
    heatmapCellEmptyAria: '{date}，无新增',
    heatmapLegendLess: '少',
    heatmapLegendMore: '多',
    heatmapToday: '今天',
    kpiSparkAria: '近 7 天趋势：{points}',
    kpiTotalAssets: '资产总数',
    kpiTagged: '已打标',
    kpiVaultSize: '资产库体积',
    kpiSourceMix: '来源构成',
    kpiSevenDayTotal: '7 天新增 {count}',

    // #38 Dual-pane spotlight search
    searchResultsAria: '搜索结果',
    searchPreviewPaneAria: '结果预览',
    searchPreviewEmpty: '选择一条结果以查看预览',
    searchOpenHint: '↵ 打开',
    searchSelectedHint: '已选中',
    searchGroupCount: '{count} 条',
    searchRecentRecorded: '已记录到最近搜索',
  },
  en: {
    // #33
    zoomIslandAria: 'Zoom & minimap',
    zoomIslandMinimapToggle: 'Minimap',
    zoomIslandFit: 'Fit view',
    zoomIslandReset: 'Reset to 100%',
    zoomIslandPercent: '{percent}%',
    guidesAria: 'Magnetic alignment guides',
    guideAligned: 'Aligned',
    frameChildCount: '{count} cards inside',
    frameMoveUndo: 'Move frame with contents',

    // #34
    noteColorCream: 'Cream',
    noteColorSage: 'Sage',
    noteColorMist: 'Mist',
    noteColorClay: 'Clay',
    noteColorAria: 'Sticky color: {name}',
    noteColorCycle: 'Cycle sticky color',
    audioNodePlay: 'Play {title}',
    audioNodePause: 'Pause {title}',
    audioNodeWaveAria: '{title} waveform',
    edgeSelectedHint: 'Connector selected · press Delete to remove',
    edgeRemoveHint: 'Remove connector',
    edgeRemovedToast: 'Removed connector',
    undoHint: 'Press ⌘Z to undo',
    nodesRemovedToast: 'Removed {count} cards',
    undoDeleteSelected: 'Delete selected cards',
    undoDeleteEdge: 'Delete canvas connector',
    deleteSelectionAria: 'Delete selection',

    // #35
    moodboardAria: '{name} moodboard',
    moodboardTileAria: 'Reference {index}',
    researchRunning: 'Research watch running',
    researchFailed: 'Research watch last run failed',
    topicsEmptyTitle: 'No topics yet',
    topicsEmptyBody: 'Create your first topic to link modules, tasks and assets into one line.',
    topicsNewFirst: 'New topic',

    // #36
    tagCloudToggle: 'Tag cloud',
    tagCloudAria: 'Tag frequency cloud',
    tagCloudItemAria: '#{tag}, {count} items',
    tagCloudHide: 'Hide tag cloud',
    tagCloudShow: 'Show tag cloud',
    tagColorLabel: 'Tag color',
    tagColorAria: 'Color: {name}',
    tagColorNone: 'No color',
    tagMergeConfirmedToast: 'Merged #{source} into #{target}',
    tagMergeConfirmedHint: 'Undo record kept — press ⌘Z to revert',
    tagPaletteAria: 'Paper palette',

    // #37
    heatmapTitle: 'Last 30 days',
    heatmapCellAria: '{date}, {count} new items',
    heatmapCellEmptyAria: '{date}, no new items',
    heatmapLegendLess: 'Less',
    heatmapLegendMore: 'More',
    heatmapToday: 'Today',
    kpiSparkAria: '7-day trend: {points}',
    kpiTotalAssets: 'Total assets',
    kpiTagged: 'Tagged',
    kpiVaultSize: 'Vault size',
    kpiSourceMix: 'Source mix',
    kpiSevenDayTotal: '{count} added in 7 days',

    // #38
    searchResultsAria: 'Search results',
    searchPreviewPaneAria: 'Result preview',
    searchPreviewEmpty: 'Select a result to preview it',
    searchOpenHint: '↵ Open',
    searchSelectedHint: 'Selected',
    searchGroupCount: '{count} results',
    searchRecentRecorded: 'Saved to recent searches',
  },
} as const

export type M18SpacesKey = keyof (typeof m18SpacesCopy)['zh-CN']
export type M18SpacesT = (key: M18SpacesKey, params?: Record<string, string | number>) => string

export function translateM18Spaces(
  locale: StudioLocale,
  key: M18SpacesKey,
  params?: Record<string, string | number>,
): string {
  const dict = m18SpacesCopy[locale] ?? m18SpacesCopy.en
  let text: string = dict[key]
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      text = text.replaceAll(`{${k}}`, String(v))
    }
  }
  return text
}

export function useM18SpacesT(): M18SpacesT {
  const locale = useI18nStore((s) => s.locale)
  return useCallback(
    (key: M18SpacesKey, params?: Record<string, string | number>) =>
      translateM18Spaces(locale, key, params),
    [locale],
  )
}
