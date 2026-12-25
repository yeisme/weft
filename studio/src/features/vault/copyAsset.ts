import { formatWeftAssetRef } from '../../api/endpoints/vault'
import type { AssetDTO } from '../../api/types.gen'
import { host } from '../../host'
import { pictureUrl, resolveAssetMediaKind } from './media/mediaKind'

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

/** Copies the thing itself: the file in the desktop app, the picture in a browser, else the link to it. Says which one it was. */
export async function copyAsset(asset: AssetDTO): Promise<'file' | 'picture' | 'link'> {
  if (host.kind !== 'browser') {
    await host.copyAsset(asset.id)
    return 'file'
  }
  const url = resolveAssetMediaKind(asset) === 'image' ? asset.display_url || pictureUrl(asset, 'preview1024') : ''
  if (url && canCopyPictures()) {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': pictureAsPng(url) })])
    return 'picture'
  }
  await host.copyText(asset.source_url || formatWeftAssetRef(asset.id))
  return 'link'
}
