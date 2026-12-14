import { useCallback } from 'react'
import { useI18nStore, type StudioLocale } from './index'

export const m18MusicCopy = {
  'zh-CN': {
    listenNow: '现在收听',
    continueListening: '继续收听',
    newlyAdded: '新加入的专辑',
    recentlyPlayed: '最近播放',
    curatedPlaylists: '歌单',
    playAlbum: '播放专辑',
    playTrack: '播放曲目',
    trackCount: '{count} 首',
    trackCountSingle: '1 首',
    albumColumn: '专辑',
    formatSpec: '音频规格',
    visualizerMode: '可视化模式',
    spectrumBars: '频谱',
    oscilloscope: '示波',
    vinyl: '黑胶',
    vinylArtwork: '黑胶唱片：{title}',
    volume: '音量',
    volumePercent: '音量 {percent}%',
    mute: '静音',
    unmute: '取消静音',
    sleepTimer: '睡眠定时',
    sleepOff: '关闭定时',
    sleep15m: '15 分钟',
    sleep30m: '30 分钟',
    sleep60m: '1 小时',
    sleepEndOfTrack: '播完本首',
    sleepRemaining: '还剩 {minutes} 分钟',
    sleepEndOfTrackActive: '本首播完后暂停',
    miniLyrics: '单行歌词',
    miniLyricsShow: '显示单行歌词',
    miniLyricsHide: '隐藏单行歌词',
    selectLyrics: '选择歌词',
    selectLyricsHint: '选择歌词（最多 4 行）',
    cancelSelect: '取消选择',
    createPoster: '生成海报',
    selectedLinesCount: '已选 {count}/4 行',
    lyricPoster: '歌词海报',
    downloadPng: '下载 PNG',
    saveToLibrary: '存入资产库',
    savedToLibrary: '已存入资产库',
    savePosterFailed: '保存海报失败',
    posterClose: '关闭',
    dragToDismiss: '向下拖动关闭',
    crateSubtitle:
      '整理视频 BGM、转场音效 SFX、人声独白与环境声景，一键将 @audio 线索插入 Build 文档或发给 Agent 编排配乐。',
    creativeRoleFilter: '创作角色筛选',
    roleAll: '全部',
    roleBgm: '视频配乐 BGM',
    roleSfx: '转场音效 SFX',
    roleVoiceover: '人声独白',
    roleAmbient: '环境氛围',
    roleBadgeBgm: 'BGM',
    roleBadgeSfx: 'SFX',
    roleBadgeVoiceover: '独白',
    roleBadgeAmbient: '氛围',
    insertDocCue: '插入文档 (@引用)',
    sendToAgentScore: '发给 Agent 配乐',
    quoteToDoc: '引用 @audio 线索',
    insertedToDocToast: '已插入 @audio 引用至「{title}」',
    copiedCueToast: '已复制 @audio 引用，可直接粘贴到 Build 文档',
    copiedCueProjectHint: '已复制「{title}」的 @audio 引用，可在 Build 编辑器中粘贴',
    copyCueFailedToast: '复制 @audio 引用失败',
    sentToAgentToast: '已将「{title}」附带到 Agent 配乐草稿',
    agentScorePrompt:
      '请结合音频素材 @{title}（{role}，时长 {duration}）编排视频配乐节奏、切入/淡出时间点及配套旁白脚本。',
    recentCrate: '最近取用',
  },
  en: {
    listenNow: 'Listen Now',
    continueListening: 'Continue listening',
    newlyAdded: 'Newly added',
    recentlyPlayed: 'Recently played',
    curatedPlaylists: 'Playlists',
    playAlbum: 'Play album',
    playTrack: 'Play track',
    trackCount: '{count} tracks',
    trackCountSingle: '1 track',
    albumColumn: 'Album',
    formatSpec: 'Audio format',
    visualizerMode: 'Visualizer mode',
    spectrumBars: 'Spectrum',
    oscilloscope: 'Waveform',
    vinyl: 'Vinyl',
    vinylArtwork: 'Vinyl record: {title}',
    volume: 'Volume',
    volumePercent: 'Volume {percent}%',
    mute: 'Mute',
    unmute: 'Unmute',
    sleepTimer: 'Sleep timer',
    sleepOff: 'Off',
    sleep15m: '15 min',
    sleep30m: '30 min',
    sleep60m: '1 hr',
    sleepEndOfTrack: 'End of track',
    sleepRemaining: '{minutes} min left',
    sleepEndOfTrackActive: 'Pauses after track',
    miniLyrics: 'Mini lyrics',
    miniLyricsShow: 'Show mini lyrics',
    miniLyricsHide: 'Hide mini lyrics',
    selectLyrics: 'Select lines',
    selectLyricsHint: 'Select lines (up to 4)',
    cancelSelect: 'Cancel',
    createPoster: 'Create poster',
    selectedLinesCount: '{count}/4 selected',
    lyricPoster: 'Lyric poster',
    downloadPng: 'Download PNG',
    saveToLibrary: 'Save to Library',
    savedToLibrary: 'Saved to Library',
    savePosterFailed: 'Could not save poster',
    posterClose: 'Close',
    dragToDismiss: 'Drag down to dismiss',
    crateSubtitle:
      'Curate video BGM, transition SFX, voiceover takes, and ambient soundscapes — insert @audio cues straight into Build docs or Agent prompts.',
    creativeRoleFilter: 'Creative role filter',
    roleAll: 'All',
    roleBgm: 'Video BGM',
    roleSfx: 'Transition SFX',
    roleVoiceover: 'Voiceover',
    roleAmbient: 'Ambient',
    roleBadgeBgm: 'BGM',
    roleBadgeSfx: 'SFX',
    roleBadgeVoiceover: 'Voiceover',
    roleBadgeAmbient: 'Ambience',
    insertDocCue: 'Insert @cue',
    sendToAgentScore: 'Score with Agent',
    quoteToDoc: 'Copy or insert @audio cue',
    insertedToDocToast: 'Inserted @audio cue into “{title}”',
    copiedCueToast: 'Copied @audio cue — ready to paste into Build',
    copiedCueProjectHint: 'Copied @audio cue for “{title}” — paste in Build editor',
    copyCueFailedToast: 'Could not copy @audio cue',
    sentToAgentToast: 'Staged “{title}” in Agent composer',
    agentScorePrompt:
      'Use @{title} ({role}, {duration}) as an audio cue — suggest pacing, entry/exit timestamps, and matching script beats.',
    recentCrate: 'Recent Crate',
  },
} as const

export type M18MusicKey = keyof (typeof m18MusicCopy)['zh-CN']
export type M18MusicT = (key: M18MusicKey, params?: Record<string, string | number>) => string

export function translateM18Music(
  locale: StudioLocale,
  key: M18MusicKey,
  params?: Record<string, string | number>,
): string {
  const dict = m18MusicCopy[locale] ?? m18MusicCopy.en
  let text: string = dict[key]
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      text = text.replaceAll(`{${k}}`, String(v))
    }
  }
  return text
}

export function useM18MusicT(): M18MusicT {
  const locale = useI18nStore((s) => s.locale)
  return useCallback(
    (key: M18MusicKey, params?: Record<string, string | number>) =>
      translateM18Music(locale, key, params),
    [locale],
  )
}
