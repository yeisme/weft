import { useEffect, useMemo, useState } from 'react'
import { fetchSharedPicture, type PublicShareViewResponse } from '../../api/endpoints/shares'

/** A browser image cannot set headers. Only fetch the pictures this document uses,
 * once each, and let the reader use short-lived object URLs instead of disclosing the code. */
export function useSharedPictures(token: string, code: string, data: PublicShareViewResponse) {
  const [pictures, setPictures] = useState<Record<string, string>>({})
  useEffect(() => {
    if (!code) return
    const controller = new AbortController()
    const { signal } = controller
    const sources = [data.markdown_doc, ...(data.translations ?? []).map((tr) => tr.markdown_doc)]
    const used = new Set(sources.flatMap((doc) => Array.from(doc.matchAll(/weft:\/\/asset\/([\w.-]+)/g), (m) => m[1])))
    const needed = new Set<string>()
    if (data.cover_url) needed.add(data.cover_url)
    for (const asset of data.assets) {
      const url = asset.preview_url || asset.content_url
      if (url && asset.media_kind === 'image' && used.has(asset.asset_id)) needed.add(url)
    }
    const queue = needed.values()
    const release: string[] = []
    const read = async () => {
      for (const path of queue) {
        if (signal.aborted) return
        try {
          const blob = await fetchSharedPicture(token, path, code, signal)
          if (signal.aborted) return
          const src = URL.createObjectURL(blob)
          release.push(src)
          setPictures((prev) => ({ ...prev, [path]: src }))
        } catch {
          // A missing picture keeps its text label. Never fall back to the private vault.
        }
      }
    }
    for (let n = 0; n < Math.min(4, needed.size); n++) void read()
    return () => {
      controller.abort()
      for (const url of release) URL.revokeObjectURL(url)
    }
  }, [token, code, data])

  return useMemo(() => (url?: string) => url ? (code ? pictures[url] : url) : undefined, [code, pictures])
}
