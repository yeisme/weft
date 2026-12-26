import { useMemo } from 'react'
import { formatWeftAssetRef, openAsset, resolveAssetMediaUrl } from '../../api/endpoints/vault'
import { formatActionError } from '../../api/errorMessage'
import type { AssetDTO } from '../../api/types.gen'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { formatCopy } from '../../i18n/formatCopy'
import { useUIStore } from '../../state/ui'
import { copyAsset, copyWords, isWriting } from './copyAsset'

function save(asset: AssetDTO) {
  const original = asset.content_url || resolveAssetMediaUrl(asset.id, 'original')
  const link = document.createElement('a')
  link.href = `${original}${original.includes('?') ? '&' : '?'}download=1`
  link.download = asset.original_name || asset.title
  link.click()
}

/** What can be done with the files behind assets, the same in the panel, in the menu under the pointer and with ⌘C. */
export function useFileActions() {
  const { t, locale } = useI18n()
  const zh = locale === 'zh-CN'
  return useMemo(() => {
    const words = formatCopy(locale)
    const { pushToast } = useUIStore.getState()
    const attempt = (what: Promise<unknown>) => void what.catch((err: unknown) => pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) }))
    const copied = (title: string) => pushToast({ tone: 'success', title })
    return {
      canReveal: Boolean(host.caps.reveal && host.reveal),
      /** One thing is copied itself. Of several it is their links. */
      copy: (assets: readonly AssetDTO[]) => attempt(assets.length === 1
        ? copyAsset(assets[0]).then((how) => copied({ file: zh ? '已拷贝文件' : 'File copied', picture: zh ? '已拷贝图片' : 'Picture copied', words: zh ? '已拷贝全文' : 'Text copied', link: zh ? '已拷贝链接' : 'Link copied' }[how]))
        : host.copyText(assets.map((asset) => asset.source_url || formatWeftAssetRef(asset.id)).join('\n')).then(() => copied(zh ? `已拷贝 ${assets.length} 条链接` : `${assets.length} links copied`))),
      /** The desktop app copies files. For writing it offers the words as well. */
      offersWords: (asset: AssetDTO) => host.kind !== 'browser' && isWriting(asset),
      copyWords: (asset: AssetDTO) => attempt(copyWords(asset).then(() => copied(zh ? '已拷贝全文' : 'Text copied'))),
      copyReference: (asset: AssetDTO) => attempt(host.copyText(formatWeftAssetRef(asset.id)).then(() => copied(zh ? '已拷贝引用' : 'Reference copied'))),
      /** Browsers drop all but the last when several downloads start at once. */
      download: (assets: readonly AssetDTO[]) => assets.forEach((asset, i) => (i ? window.setTimeout(() => save(asset), i * 350) : save(asset))),
      open: (asset: AssetDTO) => void openAsset(asset.id).catch(() => pushToast({ tone: 'error', title: words.unavailable })),
      reveal: (asset: AssetDTO) => attempt(Promise.resolve(host.reveal?.({ kind: 'asset', assetId: asset.id }))),
      visit: (url: string) => attempt(host.openExternal(url)),
    }
  }, [locale, t, zh])
}
