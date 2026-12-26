import { formatWeftAssetRef } from '../../api/endpoints/vault'
import type { AssetDTO } from '../../api/types.gen'
import { host } from '../../host'
import { documentUrl, isSandboxedHtmlOrSvg, isTextFormat, pictureUrl, resolveAssetMediaKind } from './media/mediaKind'

const canCopyPictures = () => typeof ClipboardItem !== 'undefined' && Boolean(navigator.clipboard?.write)

/** Browsers take pictures as PNG only, so it is drawn once more. The promise goes in as it is: Safari wants the write to start with the click. */
async function pictureAsPng(url: string): Promise<Blob> {
  const image = new Image()
  image.src = url
  await image.decode()
  const canvas = document.createElement('canvas')
  canvas.width = image.naturalWidth
  canvas.height = image.naturalHeight
  canvas.getContext('2d')?.drawImage(image, 0, 0)
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('No picture'))), 'image/png'))
}

/** Notes, code and tables: what somebody wants to copy of them is the words. A saved page is its address. */
export function isWriting(asset: AssetDTO): boolean {
  const b = asset.blob
  return Boolean(b) && !asset.source_url && resolveAssetMediaKind(asset) === 'document' && Boolean(isTextFormat(b!.format)) && !isSandboxedHtmlOrSvg(b!.mime, b!.media_kind)
}

async function wordsOf(asset: AssetDTO): Promise<string> {
  const res = await fetch(documentUrl(asset), { credentials: 'same-origin' })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res.text()
}

export async function copyWords(asset: AssetDTO): Promise<void> {
  if (host.kind === 'browser' && canCopyPictures()) {
    await navigator.clipboard.write([new ClipboardItem({ 'text/plain': wordsOf(asset).then((text) => new Blob([text], { type: 'text/plain' })) })])
  } else await host.copyText(await wordsOf(asset))
}

/** Copies the thing itself: the file in the desktop app, in a browser the picture or the words, else the link to it. Says which one it was. */
export async function copyAsset(asset: AssetDTO): Promise<'file' | 'picture' | 'words' | 'link'> {
  if (host.kind !== 'browser') {
    await host.copyAsset(asset.id)
    return 'file'
  }
  const url = resolveAssetMediaKind(asset) === 'image' ? asset.display_url || pictureUrl(asset, 'preview1024') : ''
  if (url && canCopyPictures()) {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': pictureAsPng(url) })])
    return 'picture'
  }
  if (isWriting(asset)) {
    await copyWords(asset)
    return 'words'
  }
  await host.copyText(asset.source_url || formatWeftAssetRef(asset.id))
  return 'link'
}
