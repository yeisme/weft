import { useCallback } from 'react'
import { useI18nStore, type StudioLocale } from './index'

/** Words of the board, of the first topic and of the last thirty days. */
export const m18SpacesCopy = {
  'zh-CN': {
    zoomIslandAria: '缩放与小地图',
    frameMoveUndo: '移动分组和里面的卡片',
    edgeRemovedToast: '连线去掉了',
    undoHint: '按 ⌘Z 撤销',
    nodesRemovedToast: '从画布上拿走了 {count} 张卡片',
    undoDeleteSelected: '拿走所选卡片',
    undoDeleteEdge: '去掉连线',
    topicsEmptyBody: '创建第一个话题，把模块、任务与素材串成一条线。',
    topicsNewFirst: '新建话题',
    heatmapTitle: '近 30 天活跃',
  },
  en: {
    zoomIslandAria: 'Zoom & minimap',
    frameMoveUndo: 'Move a group with its cards',
    edgeRemovedToast: 'Line removed',
    undoHint: 'Press ⌘Z to undo',
    nodesRemovedToast: 'Took {count} cards off the board',
    undoDeleteSelected: 'Take chosen cards off',
    undoDeleteEdge: 'Remove a line',
    topicsEmptyBody: 'Create your first topic to link modules, tasks and assets into one line.',
    topicsNewFirst: 'New topic',
    heatmapTitle: 'Last 30 days',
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
