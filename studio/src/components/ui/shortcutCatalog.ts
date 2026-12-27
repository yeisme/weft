import type { M18AgentKey } from '../../i18n/m18AgentCopy'

export type ShortcutSectionId = 'global' | 'library' | 'music' | 'build'

export interface ShortcutEntry {
  id: string
  section: ShortcutSectionId
  keys: string[]
  label: {
    'zh-CN': string
    en: string
  }
}

export const SHORTCUT_SECTIONS: ReadonlyArray<{
  id: ShortcutSectionId
  titleKey: M18AgentKey
}> = [
  { id: 'global', titleKey: 'sectionGlobal' },
  { id: 'library', titleKey: 'sectionLibrary' },
  { id: 'music', titleKey: 'sectionMusic' },
  { id: 'build', titleKey: 'sectionBuild' },
]

export const SHORTCUT_CATALOG: ReadonlyArray<ShortcutEntry> = [
  // Global
  {
    id: 'global-palette',
    section: 'global',
    keys: ['⌘K', '⌘P'],
    label: { 'zh-CN': '打开命令面板', en: 'Command palette' },
  },
  {
    id: 'global-search',
    section: 'global',
    keys: ['/'],
    label: { 'zh-CN': '聚焦顶部查询栏', en: 'Focus query bar' },
  },
  {
    id: 'global-capture',
    section: 'global',
    keys: ['⌘N'],
    label: { 'zh-CN': '打开快速采集弹窗', en: 'Quick Capture modal' },
  },
  {
    id: 'global-quick-create',
    section: 'global',
    keys: ['⌥N'],
    label: { 'zh-CN': '打开快速创建菜单', en: 'Quick create menu' },
  },
  {
    id: 'global-sidebar',
    section: 'global',
    keys: ['⌘B'],
    label: { 'zh-CN': '收起/展开左侧导航栏', en: 'Toggle left sidebar' },
  },
  {
    id: 'global-inspector',
    section: 'global',
    keys: ['⌘.', 'I'],
    label: { 'zh-CN': '切换右侧检视栏', en: 'Toggle right inspector' },
  },
  {
    id: 'global-agent',
    section: 'global',
    keys: ['⌘J', '⌘/'],
    label: { 'zh-CN': '打开底部悬浮 Agent 条', en: 'Focus floating Agent bar' },
  },
  {
    id: 'global-undo-redo',
    section: 'global',
    keys: ['⌘Z', '⇧⌘Z'],
    label: { 'zh-CN': '撤销 / 重做最近变更', en: 'Undo / Redo last change' },
  },
  {
    id: 'global-settings',
    section: 'global',
    keys: ['⌘,'],
    label: { 'zh-CN': '打开设置', en: 'Open the settings' },
  },
  {
    id: 'global-help',
    section: 'global',
    keys: ['?'],
    label: { 'zh-CN': '显示快捷键面板', en: 'Show shortcuts overlay' },
  },

  // Library & Lightbox
  {
    id: 'library-navigate',
    section: 'library',
    keys: ['↑', '↓', '←', '→'],
    label: { 'zh-CN': '方向键移动选中资产', en: 'Move grid selection' },
  },
  {
    id: 'library-quicklook',
    section: 'library',
    keys: ['Space'],
    label: { 'zh-CN': '空格键快速预览灯箱', en: 'Quick Look lightbox' },
  },
  {
    id: 'library-rate',
    section: 'library',
    keys: ['0–5'],
    label: { 'zh-CN': '星级评分（0 清除）', en: 'Rate asset (0 clears)' },
  },
  {
    id: 'library-pick',
    section: 'library',
    keys: ['X', '⌘A'],
    label: { 'zh-CN': '勾选当前素材 / 全选', en: 'Tick the current item / select all' },
  },
  {
    id: 'library-file',
    section: 'library',
    keys: ['F', 'T'],
    label: { 'zh-CN': '放进文件夹 / 加标签', en: 'Put in a folder / add tags' },
  },
  {
    id: 'library-copy',
    section: 'library',
    keys: ['⌘C'],
    label: { 'zh-CN': '拷贝选中的素材', en: 'Copy what is picked' },
  },
  {
    id: 'library-trash',
    section: 'library',
    keys: ['⌘⌫'],
    label: { 'zh-CN': '移到回收站；在回收站里是放回原处', en: 'Move to trash. In the trash: put back' },
  },
  {
    id: 'library-destroy',
    section: 'library',
    keys: ['⌥⌘⌫', '⇧⌘⌫'],
    label: { 'zh-CN': '在回收站里：永久删除 / 清空', en: 'In the trash: delete for good / empty it' },
  },
  {
    id: 'library-zoom',
    section: 'library',
    keys: ['⌘+', '⌘−'],
    label: { 'zh-CN': '缩放网格卡片密度', en: 'Zoom gallery density' },
  },
  {
    id: 'library-lightbox-nav',
    section: 'library',
    keys: ['←', '→', 'Esc'],
    label: { 'zh-CN': '灯箱切换或关闭', en: 'Lightbox next/prev or close' },
  },

  // Music
  {
    id: 'music-play-pause',
    section: 'music',
    keys: ['Space'],
    label: { 'zh-CN': '播放 / 暂停当前曲目', en: 'Play / Pause track' },
  },
  {
    id: 'music-seek',
    section: 'music',
    keys: ['←', '→'],
    label: { 'zh-CN': '快退 / 快进 5 秒', en: 'Seek backward / forward' },
  },
  {
    id: 'music-sleep-timer',
    section: 'music',
    keys: ['M'],
    label: { 'zh-CN': '静音 / 取消静音', en: 'Mute / Unmute audio' },
  },

  // Build & Canvas
  {
    id: 'build-save',
    section: 'build',
    keys: ['⌘S'],
    label: { 'zh-CN': '立即保存文档', en: 'Save document' },
  },
  {
    id: 'build-commit-block',
    section: 'build',
    keys: ['⌘↵'],
    label: { 'zh-CN': '完成当前块编辑', en: 'Commit active block' },
  },
  {
    id: 'build-slash-mention',
    section: 'build',
    keys: ['/', '@'],
    label: { 'zh-CN': '插入块或引用资产', en: 'Insert block or @reference' },
  },
  {
    id: 'build-zen',
    section: 'build',
    keys: ['⇧⌘F'],
    label: { 'zh-CN': '切换专注禅模式', en: 'Toggle Zen focus mode' },
  },
  {
    id: 'build-canvas-search',
    section: 'build',
    keys: ['⌘F'],
    label: { 'zh-CN': '画布内搜索节点', en: 'Search canvas nodes' },
  },
  {
    id: 'build-canvas-delete',
    section: 'build',
    keys: ['Delete'],
    label: { 'zh-CN': '删除选中画布节点', en: 'Delete selected canvas node' },
  },
]
