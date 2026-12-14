import { useMemo } from 'react'
import { useI18nStore, type StudioLocale } from './index'

/**
 * Self-contained bilingual copy for the M17 audio library, persistent player and
 * mobile shell. Kept out of zh-CN.ts / en.ts on purpose (those belong to another lane).
 *
 * `en` is the source of truth for the key set; `zhCN` is typed against it so a missing
 * translation is a compile error, and m17MusicMobileCopy.test.ts re-checks parity at runtime.
 */
const en = {
  // Sections & shared verbs
  music: 'Music',
  eyebrow: 'Soundtrack & Audio Crate',
  songs: 'Songs',
  albums: 'Albums',
  artists: 'Artists',
  playlists: 'Playlists',
  sections: 'Music sections',
  shuffle: 'Shuffle',
  play: 'Play',
  pause: 'Pause',
  next: 'Next',
  previous: 'Previous',
  more: 'More',
  back: 'Back',
  close: 'Close',
  save: 'Save',
  cancel: 'Cancel',
  delete: 'Delete',
  retry: 'Retry',
  hires: 'Hi-Res',
  hiresOnly: 'Hi-Res only',

  // Library states
  loading: 'Loading music library…',
  libraryError: 'Music library is unavailable',
  emptyLibrary: 'No audio in your library yet',
  emptyLibraryHint:
    'Import audio in the Library and it shows up here with covers, lyrics and Hi-Res badges.',
  openLibrary: 'Open Library',
  noTracks: 'No tracks yet',

  // Detail hero
  kindAlbum: 'Album',
  kindArtist: 'Artist',
  kindPlaylist: 'Playlist',
  trackCount: '{count} tracks',
  albumCount: '{count} albums',
  minutes: '{count} min',
  disc: 'Disc {n}',
  notFound: 'This item is no longer in your library',

  // Track rows
  synced: 'Synced to {device}',
  device: 'device',
  trackActions: 'Track actions',
  addToQueue: 'Add to queue',
  playNext: 'Play next',
  addToPlaylist: 'Add to playlist',
  inspect: 'Inspect in Library',
  queuedToast: 'Added to queue',
  playNextToast: 'Will play next',
  alreadyQueued: 'Already in the queue',

  // Persistent player
  nowPlaying: 'Now playing',
  player: 'Player',
  lyrics: 'Lyrics',
  queue: 'Queue',
  upNext: 'Up next',
  closeSheet: 'Collapse player',
  closeLyrics: '× Close lyrics',
  closeQueue: '× Close queue',
  seek: 'Seek',
  speed: 'Playback speed',
  shuffleToggle: 'Shuffle queue',
  repeatOff: 'Repeat off',
  repeatAll: 'Repeat all',
  repeatOne: 'Repeat one',
  loop: 'A-B loop',
  loopSetA: 'Set A',
  loopSetB: 'Set B',
  loopClear: 'Clear loop',
  loopRange: 'Looping {a} → {b}',
  loopIdle: 'Mark a section to repeat',
  loopArmed: 'A set at {a} — now mark B',
  noLyrics: 'No synced lyrics',
  playbackError: 'Could not play “{title}”',

  // Lyrics / notes editor
  editLyrics: '✏️ Edit Lyrics / Notes',
  lyricsField: 'Lyrics (LRC)',
  lyricsPlaceholder: '[00:12.00] First line of the song',
  notesField: 'Notes',
  notesHint: 'Notes are stored on this device only.',
  insertTimestamp: 'Insert timestamp',
  lyricsSaved: 'Saved “{title}”',
  saveFailed: 'Could not save changes',
  undoEditLyrics: 'Edit lyrics · {title}',

  // Playlists
  createPlaylist: 'New playlist',
  editPlaylist: 'Edit playlist',
  deletePlaylist: 'Delete playlist',
  playlistName: 'Playlist name',
  playlistNamePlaceholder: 'My playlist',
  playlistTracks: 'In this playlist',
  playlistEmpty: 'No songs yet — add some below.',
  addSongs: 'Add songs',
  searchSongs: 'Search songs',
  noMatches: 'No matching songs',
  moveUp: 'Move up',
  moveDown: 'Move down',
  removeTrack: 'Remove',
  dragToReorder: 'Drag to reorder',
  savePlaylist: 'Save playlist',
  playlistSaved: 'Saved playlist “{name}”',
  playlistDeleted: 'Deleted playlist “{name}”',
  addedToPlaylist: 'Added to “{name}”',
  alreadyInPlaylist: 'Already in “{name}”',
  newPlaylistOption: 'New playlist…',
  undoCreatePlaylist: 'Create playlist · {name}',
  undoEditPlaylist: 'Edit playlist · {name}',
  undoDeletePlaylist: 'Delete playlist · {name}',
  undoAddToPlaylist: 'Add to playlist · {name}',

  // Mobile shell
  mainNav: 'Main navigation',
  menu: 'Menu',
  mobileHome: 'Home',
  mobileMusic: 'Music',
  mobileCreate: 'Create',
  mobileProfile: 'Me',
  openMenu: 'Open menu',
} as const

export type MusicMobileKey = keyof typeof en

const zhCN: Record<MusicMobileKey, string> = {
  music: '音乐',
  eyebrow: '创作声景与配乐库',
  songs: '歌曲',
  albums: '专辑',
  artists: '艺术家',
  playlists: '歌单',
  sections: '音乐分区',
  shuffle: '随机播放',
  play: '播放',
  pause: '暂停',
  next: '下一首',
  previous: '上一首',
  more: '更多',
  back: '返回',
  close: '关闭',
  save: '保存',
  cancel: '取消',
  delete: '删除',
  retry: '重试',
  hires: 'Hi-Res',
  hiresOnly: '仅 Hi-Res',

  loading: '加载音乐库…',
  libraryError: '音乐库暂时不可用',
  emptyLibrary: '资料库里还没有音频',
  emptyLibraryHint: '在资料库中导入音频后，这里会显示封面、歌词和 Hi-Res 标识。',
  openLibrary: '打开资料库',
  noTracks: '还没有歌曲',

  kindAlbum: '专辑',
  kindArtist: '艺术家',
  kindPlaylist: '歌单',
  trackCount: '{count} 首歌曲',
  albumCount: '{count} 张专辑',
  minutes: '{count} 分钟',
  disc: '碟 {n}',
  notFound: '该项目已不在你的资料库中',

  synced: '同步于 {device}',
  device: '设备',
  trackActions: '歌曲操作',
  addToQueue: '加入队列',
  playNext: '下一首播放',
  addToPlaylist: '加入歌单',
  inspect: '在资料库中查看',
  queuedToast: '已加入队列',
  playNextToast: '将在下一首播放',
  alreadyQueued: '已在队列中',

  nowPlaying: '正在播放',
  player: '播放器',
  lyrics: '歌词',
  queue: '播放队列',
  upNext: '接下来播放',
  closeSheet: '收起播放器',
  closeLyrics: '× 关闭歌词',
  closeQueue: '× 关闭队列',
  seek: '播放进度',
  speed: '播放速度',
  shuffleToggle: '随机播放队列',
  repeatOff: '关闭循环',
  repeatAll: '列表循环',
  repeatOne: '单曲循环',
  loop: 'A-B 循环',
  loopSetA: '设置 A 点',
  loopSetB: '设置 B 点',
  loopClear: '清除循环',
  loopRange: '循环 {a} → {b}',
  loopIdle: '标记一段需要重复的区间',
  loopArmed: '已标记 A 点 {a}，再标记 B 点',
  noLyrics: '暂无同步歌词',
  playbackError: '无法播放「{title}」',

  editLyrics: '✏️ 编辑歌词 / 笔记',
  lyricsField: '歌词（LRC）',
  lyricsPlaceholder: '[00:12.00] 这首歌的第一句',
  notesField: '笔记',
  notesHint: '笔记仅保存在本机。',
  insertTimestamp: '插入时间戳',
  lyricsSaved: '已保存「{title}」',
  saveFailed: '保存失败',
  undoEditLyrics: '编辑歌词 · {title}',

  createPlaylist: '新建歌单',
  editPlaylist: '编辑歌单',
  deletePlaylist: '删除歌单',
  playlistName: '歌单名称',
  playlistNamePlaceholder: '我的歌单',
  playlistTracks: '歌单内歌曲',
  playlistEmpty: '还没有歌曲，请在下方添加。',
  addSongs: '添加歌曲',
  searchSongs: '搜索歌曲',
  noMatches: '没有匹配的歌曲',
  moveUp: '上移',
  moveDown: '下移',
  removeTrack: '移除',
  dragToReorder: '拖动排序',
  savePlaylist: '保存歌单',
  playlistSaved: '已保存歌单「{name}」',
  playlistDeleted: '已删除歌单「{name}」',
  addedToPlaylist: '已加入「{name}」',
  alreadyInPlaylist: '「{name}」中已有这首歌',
  newPlaylistOption: '新建歌单…',
  undoCreatePlaylist: '新建歌单 · {name}',
  undoEditPlaylist: '编辑歌单 · {name}',
  undoDeletePlaylist: '删除歌单 · {name}',
  undoAddToPlaylist: '加入歌单 · {name}',

  mainNav: '主导航',
  menu: '菜单',
  mobileHome: '首页',
  mobileMusic: '音乐',
  mobileCreate: '创建',
  mobileProfile: '我的',
  openMenu: '打开菜单',
}

export const m17MusicMobileCopy = { 'zh-CN': zhCN, en } as const

export type MusicMobileParams = Record<string, string | number>
export type MusicMobileT = (key: MusicMobileKey, params?: MusicMobileParams) => string

/** Pure translator, usable from event handlers and undo labels. */
export function translateMusic(
  locale: StudioLocale,
  key: MusicMobileKey,
  params?: MusicMobileParams,
): string {
  const raw: string = m17MusicMobileCopy[locale]?.[key] ?? en[key]
  if (!params) return raw
  return raw.replace(/\{(\w+)\}/g, (placeholder, name: string) =>
    params[name] === undefined ? placeholder : String(params[name]),
  )
}

/** Locale-bound translator with a stable identity per locale. */
export function useMusicMobileT(): MusicMobileT {
  const locale = useI18nStore((state) => state.locale)
  return useMemo<MusicMobileT>(
    () => (key, params) => translateMusic(locale, key, params),
    [locale],
  )
}
