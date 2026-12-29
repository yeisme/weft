import { useMemo } from 'react'
import type { AssetDTO } from '../../api/types.gen'
import { modKeyLabel } from '../../app/platform'
import type { ClipboardInspection } from '../../host'
import { useI18n } from '../../i18n'

/** What was taken in from the clipboard or from a link, so that it can be said in the language of the window. */
export type Kept = 'media' | 'url' | 'swatch' | 'snippet' | 'thought' | 'nothing'

export function formatSize(size: number): string {
  if (size < 1024) return `${size} B`
  if (size < 1024 * 1024) return `${Math.max(1, Math.round(size / 1024))} KB`
  return `${(size / (1024 * 1024)).toFixed(1)} MB`
}

/** Every sentence of the little window. */
export function capsuleWords(zh: boolean, mod: '⌘' | 'Ctrl' = modKeyLabel()) {
  const say = (chinese: string, english: string) => (zh ? chinese : english)
  const paste = mod === '⌘' ? '⌘V' : 'Ctrl+V'
  const shiftEnter = `${mod === '⌘' ? '⇧' : 'Shift+'}${say('回车', 'Enter')}`
  const kept: Record<Kept, string> = {
    media: say('收进来了', 'Added to the library'),
    url: say('链接收进来了', 'Link added'),
    swatch: say('颜色收进来了', 'Color added'),
    snippet: say('代码收进来了', 'Code added'),
    thought: say('记下了', 'Written down'),
    nothing: say('没有可收的内容', 'There was nothing to add'),
  }

  return {
    // The first line
    views: say('小窗里看什么', 'What the window shows'),
    search: say('搜索', 'Search'),
    collect: say('暂存', 'Collect'),
    recent: say('最近', 'Recent'),
    screenshot: say('截一块屏幕', 'Capture part of the screen'),
    eyedropper: say('在屏幕上取色', 'Pick a color from the screen'),
    pasteClipboard: say('把剪贴板里的图片收进来', 'Add the picture on the clipboard'),
    pin: say('固定小窗', 'Keep the window open'),
    pinTitle: say('固定小窗：点别处也不收起', 'Keep the window open when you click elsewhere'),
    pinnedTitle: say('已固定，点一下取消', 'The window stays open. Click to let it close again'),

    // Find
    findLabel: say('搜索素材，或记一句话', 'Search the library, or write a line down'),
    findHint: say('搜索素材，或记一句话', 'Search, or write something down'),
    clear: say('清掉', 'Clear'),
    writeDown: say('记下这句话', 'Write this down'),
    looking: say('正在找…', 'Looking…'),
    nothingFound: say('没有找到', 'Nothing found'),
    nothingYet: say('还没有素材', 'Nothing here yet'),
    searchFailed: say('没找成，再试一次', 'The search failed. Try again.'),
    untitled: say('未命名', 'Untitled'),
    restricted: say('受限', 'Restricted'),
    restrictedPicture: say('受限内容，不显示缩略图', 'Restricted: its picture is not shown'),
    copyRef: say('拷贝引用', 'Copy reference'),
    copyRefNamed: (name: string) => say(`拷贝引用 · ${name}`, `Copy reference · ${name}`),
    copyRefOf: (name: string) => say(`拷贝「${name}」的引用`, `Copy a reference to ${name}`),
    copyPicture: say('拷贝图片', 'Copy picture'),
    copyPictureOf: (name: string) => say(`拷贝「${name}」的图片`, `Copy the picture of ${name}`),
    openThere: say('在 Weft 里打开', 'Open in Weft'),
    openNamed: (name: string) => say(`在 Weft 里打开「${name}」`, `Open ${name} in Weft`),

    // What was copied, and a link that wants to be kept
    keep: say('收进来', 'Add'),
    similar: say('找相近色', 'Similar colors'),
    notNow: say('不用了', 'Not now'),
    linkAsks: say('有内容想收进来', 'Something asks to be added'),
    discard: say('不收', 'Discard'),
    copied: (info: ClipboardInspection): string => {
      if (info.kind === 'image') return info.byteLength ? `${say('一张图片', 'A picture')} · ${formatSize(info.byteLength)}` : say('一张图片', 'A picture')
      if (info.kind === 'files') {
        // The desktop says "a.png +2 more"; only the name is wanted from it.
        const first = (info.preview ?? '').replace(/ \+\d+ more$/, '')
        const count = info.fileCount ?? 1
        if (count < 2) return first || say('一个文件', 'A file')
        return say(`${first} 等 ${count} 个文件`, `${first} and ${count - 1} more`)
      }
      if (info.kind === 'code') return `${say('代码', 'Code')} · ${info.preview ?? ''}`
      if (info.kind === 'color') return info.colorRaw || info.colorHex || info.preview || say('一个颜色', 'A color')
      return info.preview || info.url || ''
    },

    // Collect
    chooseFiles: say('选择文件', 'Choose files'),
    dropHere: (pinned: boolean) => pinned
      ? say('把文件拖到这里，可以分几次拖。', 'Drop files here, a few at a time if you like.')
      : say('把文件拖到这里；要分几次拖，先点上面的图钉。', 'Drop files here. To drop a few at a time, pin the window first.'),
    fileCount: (n: number) => say(`${n} 个文件`, `${n} ${n === 1 ? 'file' : 'files'}`),
    addMore: say('再加几个', 'Add more'),
    clearAll: say('清空', 'Clear all'),
    takeOut: say('拿掉', 'Remove'),
    takeOutNamed: (name: string) => say(`拿掉「${name}」`, `Remove ${name}`),
    folder: say('放进哪个文件夹', 'Folder'),
    inbox: say('收集箱', 'Inbox'),
    tags: say('标签', 'Tags'),
    tagsHint: say('标签，用逗号分开', 'Tags, separated by commas'),
    addAll: (n: number) => say(`收进素材库（${n}）`, `Add to library (${n})`),
    adding: (done: number, total: number) => say(`正在收 ${done}/${total}…`, `Adding ${done}/${total}…`),
    added: (ok: number, total: number) => ok === total
      ? say(`收进来了 ${ok} 个`, `Added ${ok} ${ok === 1 ? 'file' : 'files'}`)
      : say(`收进来了 ${ok} 个，还有 ${total - ok} 个没收成`, `Added ${ok} of ${total}. The rest are still here.`),
    addedNone: say('一个都没收进来，再试一次', 'Nothing was added. Try again.'),

    // Recent
    recentEmpty: say('还没有收进来的素材。截图、粘贴或把文件拖进来。', 'Nothing yet. Capture, paste or drop a file.'),
    recentFailed: say('没取到最近的素材，再试一次', 'Could not load. Try again.'),

    // The foot
    openWeft: say('打开 Weft', 'Open Weft'),
    findKeys: say(`回车拷贝引用 · ${shiftEnter}记下 · ${paste} 粘贴`, `Enter copy · ${shiftEnter} save · ${paste} paste`),
    collectKeys: say(`${paste} 粘贴图片`, `${paste} paste a picture`),
    recentKeys: say('点一下拷贝引用', 'Click one to copy its reference'),

    // What happened
    kept: (what: Kept) => kept[what],
    captured: kept.media,
    keepFailed: say('没收进来，再试一次', 'Not added. Try again.'),
    noPicture: say('没有可以粘贴的图片', 'There is no picture to paste'),
    pasteFailed: say('没能粘贴进来', 'Could not paste it in'),
    pinFailed: say('没能固定', 'Could not pin the window'),
    desktopOnly: say('这个要在桌面版里用', 'This needs the desktop app'),
    shot: say('截图收进来了', 'Screenshot added'),
    shotElsewhere: say(`这个系统不能框选截图；用系统截图后按 ${paste}`, `Cannot capture here. Take a screenshot, then press ${paste}`),
    shotFailed: say('截图没成功', 'The screenshot failed'),
    pickUnsupported: say('这个系统不能取色', 'This system cannot pick colors'),
    pickFailed: say('取色没成功', 'Could not pick a color'),
    copiedValue: (value: string) => say(`已拷贝 ${value}`, `Copied ${value}`),
    lineFailed: say('没记下来，再试一次', 'Not written down. Try again.'),
    refCopied: say('已拷贝引用', 'Reference copied'),
    copyFailed: say('没能拷贝', 'Could not copy'),
    pictureCopied: say('已拷贝图片', 'Picture copied'),
    pictureFailed: say('没能拷贝图片', 'Could not copy the picture'),
    openFailed: say('没打开 Weft', 'Could not open Weft'),

    // The eyedropper over the whole screen
    gettingScreen: say('正在取屏幕画面…', 'Getting the screen…'),
    stopPicking: say('取消取色', 'Stop picking'),
    frozenScreen: say('定住的屏幕画面', 'The screen, held still'),
    lensHint: say('点一下拷贝 HEX\n按住 Shift 点拷贝 OKLCH\nEsc 关闭', 'Click copies HEX\nShift+click copies OKLCH\nEsc closes'),
    pickedColor: say('取到的颜色', 'The picked color'),
    copyAs: (notation: string) => say(`拷贝 ${notation}`, `Copy ${notation}`),
    close: say('关闭', 'Close'),
  }
}

export type CapsuleWords = ReturnType<typeof capsuleWords>

export function useCapsuleWords(): CapsuleWords {
  const zh = useI18n().locale === 'zh-CN'
  return useMemo(() => capsuleWords(zh), [zh])
}

/** Whether the desktop can put the thing itself on the clipboard: it reads PNG, JPEG and GIF, nothing else. */
export function copiesAsPicture(asset: Pick<AssetDTO, 'blob'>): boolean {
  return !asset.blob || /^image\/(png|jpe?g|gif)$/.test(asset.blob.mime)
}

/** What a thing is called where there is one line for it: never its id. */
export function nameOf(asset: Pick<AssetDTO, 'title' | 'original_name'>, words: CapsuleWords): string {
  return asset.title || asset.original_name || words.untitled
}
