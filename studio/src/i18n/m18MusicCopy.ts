import { useCallback } from 'react'
import { useI18nStore, type StudioLocale } from './index'

export const m18MusicCopy = {
  'zh-CN': {
    trackCount: '{count} 首',
    visualizerMode: '可视化模式',
    spectrumBars: '频谱',
    oscilloscope: '示波',
    vinyl: '黑胶',
    vinylArtwork: '黑胶唱片：{title}',
    volume: '音量',
    volumePercent: '音量 {percent}%',
    mute: '静音',
    unmute: '取消静音',
    sleepOff: '关闭定时',
    sleepEndOfTrack: '播完本首',
    sleepRemaining: '还剩 {minutes} 分钟',
    sleepEndOfTrackActive: '本首播完后暂停',
    miniLyricsShow: '显示单行歌词',
    miniLyricsHide: '隐藏单行歌词',
    selectLyrics: '选择歌词',
    selectLyricsHint: '选择歌词（最多 4 行）',
    cancelSelect: '取消选择',
    createPoster: '生成海报',
    selectedLinesCount: '已选 {count}/4 行',
    lyricPoster: '歌词海报',
    downloadPng: '下载 PNG',
    saveToLibrary: '存入素材库',
    savedToLibrary: '已存入素材库',
    savePosterFailed: '保存海报失败',
    posterClose: '关闭',
    dragToDismiss: '向下拖动关闭',
    creativeRoleFilter: '哪一类声音',
    roleAll: '全部',
    roleBgm: '配乐',
    roleSfx: '音效',
    roleVoiceover: '人声',
    roleAmbient: '环境',
    roleBadgeBgm: '配乐',
    roleBadgeSfx: '音效',
    roleBadgeVoiceover: '人声',
    roleBadgeAmbient: '环境',
    sendToAgentScore: '让 Agent 用它配乐',
    quoteToDoc: '引用到文档',
    insertedToDocToast: '已引用到「{title}」',
    copiedCueToast: '已复制，粘贴到文档里就能播放',
    copiedCueProjectHint: '已复制，可以粘贴到「{title}」',
    copyCueFailedToast: '没能复制',
    agentScorePrompt: '我想用 {track}（{role}，{duration}）给视频配乐。从哪里进、哪里淡出、旁白怎么配合它，给我一个方案。',
  },
  en: {
    trackCount: '{count} tracks',
    visualizerMode: 'Visualizer mode',
    spectrumBars: 'Spectrum',
    oscilloscope: 'Waveform',
    vinyl: 'Vinyl',
    vinylArtwork: 'Vinyl record: {title}',
    volume: 'Volume',
    volumePercent: 'Volume {percent}%',
    mute: 'Mute',
    unmute: 'Unmute',
    sleepOff: 'Off',
    sleepEndOfTrack: 'End of track',
    sleepRemaining: '{minutes} min left',
    sleepEndOfTrackActive: 'Pauses after track',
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
    creativeRoleFilter: 'Kind of sound',
    roleAll: 'All',
    roleBgm: 'Score',
    roleSfx: 'Effects',
    roleVoiceover: 'Voice',
    roleAmbient: 'Ambient',
    roleBadgeBgm: 'Score',
    roleBadgeSfx: 'Effect',
    roleBadgeVoiceover: 'Voice',
    roleBadgeAmbient: 'Ambient',
    sendToAgentScore: 'Ask the assistant to score with it',
    quoteToDoc: 'Quote in the document',
    insertedToDocToast: 'Quoted in “{title}”',
    copiedCueToast: 'Copied. Paste it into a document to play it there.',
    copiedCueProjectHint: 'Copied. Paste it into “{title}”.',
    copyCueFailedToast: 'Could not copy it',
    agentScorePrompt: 'I want to score a video with {track} ({role}, {duration}). Suggest where it enters, where it fades out and how the narration goes with it.',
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
