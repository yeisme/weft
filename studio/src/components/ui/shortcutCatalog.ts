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
    label: { 'zh-CN': '快速打开素材、页面，或者做一件事', en: 'Open anything by its name' },
  },
  {
    id: 'global-search',
    section: 'global',
    keys: ['/'],
    label: { 'zh-CN': '搜索', en: 'Search' },
  },
  {
    id: 'global-capture',
    section: 'global',
    keys: ['⌘N'],
    label: { 'zh-CN': '采集', en: 'Capture' },
  },
  {
    id: 'global-quick-create',
    section: 'global',
    keys: ['⌥N'],
    label: { 'zh-CN': '新建', en: 'New' },
  },
  {
    id: 'global-sidebar',
    section: 'global',
    keys: ['⌘B'],
    label: { 'zh-CN': '收起或展开左边一栏', en: 'Show or hide the left column' },
  },
  {
    id: 'global-inspector',
    section: 'global',
    keys: ['⌘.', 'I'],
    label: { 'zh-CN': '收起或展开右边一栏', en: 'Show or hide the right column' },
  },
  {
    id: 'global-agent',
    section: 'global',
    keys: ['⌘J', '⌘/'],
    label: { 'zh-CN': '问 Agent', en: 'Ask the Agent' },
  },
  {
    id: 'global-undo-redo',
    section: 'global',
    keys: ['⌘Z', '⇧⌘Z'],
    label: { 'zh-CN': '撤销 / 重做', en: 'Undo / redo' },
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
    label: { 'zh-CN': '看这张表', en: 'Show this list' },
  },

  // Library & Lightbox
  {
    id: 'library-navigate',
    section: 'library',
    keys: ['↑', '↓', '←', '→'],
    label: { 'zh-CN': '选中旁边的素材', en: 'Go to the next asset' },
  },
  {
    id: 'library-quicklook',
    section: 'library',
    keys: ['Space'],
    label: { 'zh-CN': '放大看', en: 'Look at it large' },
  },
  {
    id: 'library-rate',
    section: 'library',
    keys: ['0–5'],
    label: { 'zh-CN': '打几颗星，0 是清掉', en: 'Give it stars. 0 takes them away.' },
  },
  {
    id: 'library-pick',
    section: 'library',
    keys: ['X', '⌘A'],
    label: { 'zh-CN': '勾上这个 / 全部勾上', en: 'Tick this one / all of them' },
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
    label: { 'zh-CN': '拷贝勾上的素材', en: 'Copy what is ticked' },
  },
  {
    id: 'library-trash',
    section: 'library',
    keys: ['⌘⌫'],
    label: { 'zh-CN': '移到回收站；在回收站里是放回去', en: 'Move to the trash. In the trash: put back' },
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
    label: { 'zh-CN': '图片大一点 / 小一点', en: 'Larger / smaller pictures' },
  },
  {
    id: 'library-lightbox-nav',
    section: 'library',
    keys: ['←', '→', 'Esc'],
    label: { 'zh-CN': '放大看的时候：上一个 / 下一个 / 关掉', en: 'While looking at it large: previous / next / close' },
  },

  // Music
  {
    id: 'music-play-pause',
    section: 'music',
    keys: ['Space'],
    label: { 'zh-CN': '播放 / 暂停', en: 'Play / pause' },
  },
  {
    id: 'music-seek',
    section: 'music',
    keys: ['←', '→'],
    label: { 'zh-CN': '倒回 / 快进 5 秒', en: 'Back / forward 5 seconds' },
  },
  {
    id: 'music-sleep-timer',
    section: 'music',
    keys: ['M'],
    label: { 'zh-CN': '静音', en: 'Mute' },
  },

  // Build & Canvas
  {
    id: 'build-save',
    section: 'build',
    keys: ['⌘S'],
    label: { 'zh-CN': '现在就保存', en: 'Save now' },
  },
  {
    id: 'build-commit-block',
    section: 'build',
    keys: ['⌘↵'],
    label: { 'zh-CN': '写完这一段', en: 'Finish this block' },
  },
  {
    id: 'build-slash-mention',
    section: 'build',
    keys: ['/', '@'],
    label: { 'zh-CN': '插入内容 / 提到一个素材', en: 'Insert something / mention an asset' },
  },
  {
    id: 'build-zen',
    section: 'build',
    keys: ['⇧⌘F'],
    label: { 'zh-CN': '专心写，收起别的', en: 'Only the page, nothing else' },
  },
  {
    id: 'build-canvas-search',
    section: 'build',
    keys: ['⌘F'],
    label: { 'zh-CN': '在画布上找', en: 'Find on the canvas' },
  },
  {
    id: 'build-canvas-delete',
    section: 'build',
    keys: ['Delete'],
    label: { 'zh-CN': '从画布上拿掉选中的', en: 'Take what is selected off the canvas' },
  },
]
