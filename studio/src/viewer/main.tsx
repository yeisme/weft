import { StrictMode, useEffect, useRef, useState } from 'react'
import JSZip from 'jszip'
import { createRoot } from 'react-dom/client'
import './viewer.css'
import { decryptSealedArchive } from './viewerCrypto'
import { ShareMarkdown } from './markdown'
import { fetchShareResource, MAX_SHARE_CONTENT_BYTES, MAX_SHARE_METADATA_BYTES } from './resources'
import { parseShareSiteEnvelope, type ShareSiteEnvelope } from './siteEnvelope'

type PublicManifest = {
  projects?: Array<{ title?: string; summary?: string; markdown_doc?: string }>
  assets?: Array<{ id: string; title?: string; blob_sha256?: string; blob?: { size?: number; mime?: string; media_kind?: string } }>
  blobs?: Array<{ sha256: string; size?: number; mime?: string; media_kind?: string }>
}

const MAX_BROWSER_OBJECT_BYTES = 256 * 1024 * 1024

function useSiteEnvelope() {
  const [site, setSite] = useState<ShareSiteEnvelope | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    fetch('./weft/site.json', { cache: 'no-store' })
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error('Share metadata unavailable'))))
      .then((value: unknown) => setSite(parseShareSiteEnvelope(value)))
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : 'Share metadata unavailable'))
  }, [])
  return { site, error }
}

async function extractPackView(blob: Blob) {
  if (blob.size > MAX_SHARE_CONTENT_BYTES) throw new Error('Share content is too large')
  const archive = await JSZip.loadAsync(await blob.arrayBuffer())
  const entry = archive.file('manifest.json')
  if (!entry) throw new Error('Share manifest unavailable')
  const manifest = JSON.parse(await entry.async('text')) as PublicManifest
  const blobMeta = new Map((manifest.blobs ?? []).map((item) => [item.sha256, item]))
  const media: Array<{ title: string; kind: string; url: string; mime: string }> = []
  let materializedBytes = 0
  for (const asset of manifest.assets ?? []) {
    const sha = asset.blob_sha256
    if (!sha || !/^[a-f0-9]{64}$/.test(sha)) continue
    const object = archive.file(`objects/sha256/${sha.slice(0, 2)}/${sha.slice(2, 4)}/${sha}`)
    if (!object) continue
    const declaredSize = asset.blob?.size ?? blobMeta.get(sha)?.size ?? 0
    if (declaredSize > MAX_BROWSER_OBJECT_BYTES || materializedBytes + declaredSize > MAX_BROWSER_OBJECT_BYTES) {
      throw new Error('This share contains more than 256 MiB of browser media. Download the Weft pack to open it locally.')
    }
    const bytes = await object.async('uint8array')
    if (materializedBytes + bytes.byteLength > MAX_BROWSER_OBJECT_BYTES) {
      throw new Error('This share contains more than 256 MiB of browser media. Download the Weft pack to open it locally.')
    }
    materializedBytes += bytes.byteLength
    const meta = asset.blob ?? blobMeta.get(sha)
    const mime = meta?.mime || 'application/octet-stream'
    if (!mime.startsWith('image/') && !mime.startsWith('audio/')) continue
    media.push({ title: asset.title || 'Asset', kind: mime.startsWith('audio/') ? 'audio' : 'image', mime, url: URL.createObjectURL(new Blob([bytes.slice().buffer as ArrayBuffer], { type: mime })) })
  }
  return { manifest, media }
}

function initialCode() {
  const value = new URLSearchParams(window.location.hash.replace(/^#/, '')).get('c') ?? ''
  if (value) window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`)
  return value
}

function Viewer() {
  const { site, error } = useSiteEnvelope()
  const [code, setCode] = useState(initialCode)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [manifest, setManifest] = useState<PublicManifest | null>(null)
  const [media, setMedia] = useState<Array<{ title: string; kind: string; url: string; mime: string }>>([])
  const [english, setEnglish] = useState(false)
  useEffect(() => { document.documentElement.lang = english ? 'en' : 'zh-CN' }, [english])
  const autoUnlockAttempted = useRef(false)
  const title = english ? site?.teaser?.title?.en || site?.teaser?.title?.['zh-CN'] : site?.teaser?.title?.['zh-CN'] || site?.teaser?.title?.en
  const summary = english ? site?.teaser?.summary?.en || site?.teaser?.summary?.['zh-CN'] : site?.teaser?.summary?.['zh-CN'] || site?.teaser?.summary?.en
  const sealed = site?.visibility === 'sealed'
  useEffect(() => {
    if (!site || sealed) return
    fetchShareResource('./weft/content.weftpack', MAX_SHARE_CONTENT_BYTES)
      .then((bytes) => new Blob([bytes], { type: 'application/zip' }))
      .then(async (blob) => {
        const extracted = await extractPackView(blob)
        setManifest(extracted.manifest)
        setMedia(extracted.media)
      })
      .catch((reason: unknown) => setMessage(reason instanceof Error ? reason.message : 'Share content unavailable'))
  }, [sealed, site])
  useEffect(() => () => media.forEach((item) => URL.revokeObjectURL(item.url)), [media])
  const project = manifest?.projects?.[0]
  const renderedTitle = project?.title || title
  const renderedSummary = project?.summary || summary

  async function downloadPublicPack() {
    setBusy(true)
    setMessage('')
    try {
      const bytes = await fetchShareResource('./weft/content.weftpack', MAX_SHARE_CONTENT_BYTES)
      const url = URL.createObjectURL(new Blob([bytes], { type: 'application/zip' }))
      const link = document.createElement('a')
      link.href = url
      link.download = 'weft-share.weftpack'
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000)
      setMessage(english ? 'Download started.' : '下载已开始。')
    } catch (reason: unknown) {
      setMessage(reason instanceof Error ? reason.message : 'Share archive unavailable')
    } finally {
      setBusy(false)
    }
  }

  async function unlock() {
    if (!code.trim()) return
    if (!window.isSecureContext || !globalThis.crypto?.subtle) {
      setMessage(english ? 'Sealed shares require HTTPS or localhost.' : '加密分享需要通过 HTTPS 或 localhost 打开。')
      return
    }
    setBusy(true)
    setMessage('')
    try {
      const [keysBytes, contentBytes] = await Promise.all([
        fetchShareResource('./weft/sealed/keys.json', MAX_SHARE_METADATA_BYTES),
        fetchShareResource('./weft/sealed/content.enc', MAX_SHARE_CONTENT_BYTES),
      ])
      const archiveZip = new JSZip()
      archiveZip.file('weft/site.json', JSON.stringify(site))
      archiveZip.file('weft/sealed/keys.json', new TextDecoder().decode(keysBytes))
      archiveZip.file('weft/sealed/content.enc', contentBytes)
      const archive = await decryptSealedArchive(await archiveZip.generateAsync({ type: 'blob' }), code)
      const extracted = await extractPackView(archive)
      setManifest(extracted.manifest)
      setMedia(extracted.media)
      const url = URL.createObjectURL(archive)
      const link = document.createElement('a')
      link.href = url
      link.download = 'weft-decrypted.weftpack'
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000)
      setMessage(english ? 'Unlocked. The Weft pack download has started.' : '已解锁，Weft 包下载已开始。')
    } catch (reason: unknown) {
      setMessage(reason instanceof Error ? reason.message : 'Invalid or revoked share code')
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    if (sealed && site && code && !autoUnlockAttempted.current) {
      autoUnlockAttempted.current = true
      void unlock()
    }
  // `unlock` is intentionally kept out of the dependency list. Recreating it
  // for every render would make a fragment code retrigger decryption.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, sealed, site])

  if (error) return <main className="viewer-card at-card at-stack at-bound"><h1>Weft Share</h1><p>{error}</p></main>
  return (
    <main className="viewer-card at-card at-stack at-bound">
      <header className="viewer-actions">
        <span className="viewer-kicker">WEFT SHARE</span>
        <button type="button" onClick={() => setEnglish((value) => !value)}>{english ? '中文' : 'EN'}</button>
      </header>
      <h1>{renderedTitle || 'Weft Share'}</h1>
      {renderedSummary && <p className="viewer-summary">{renderedSummary}</p>}
      {project?.markdown_doc && <article className="viewer-document"><ShareMarkdown content={project.markdown_doc} locale={english ? 'en' : 'zh-CN'} /></article>}
      {media.length > 0 && <section className="viewer-media" aria-label={english ? 'Media' : '媒体'}>{media.map((item) => item.kind === 'image' ? <figure key={item.url}><img src={item.url} alt={item.title} /><figcaption>{item.title}</figcaption></figure> : <figure key={item.url}><audio controls src={item.url} /><figcaption>{item.title}</figcaption></figure>)}</section>}
      {sealed ? (
        <section className="viewer-unlock">
          <p>{english ? 'This share is sealed. Your code stays in this browser.' : '此分享已加密，访问码只会保留在当前浏览器。'}</p>
          {window.location.protocol === 'file:' && <p className="viewer-warning">{english ? 'Serve this folder over HTTPS or localhost to unlock.' : '请通过 HTTPS 或 localhost 托管此文件夹后解锁。'}</p>}
          <input aria-label="Share code" value={code} onChange={(event) => setCode(event.target.value)} placeholder="XXXX-XXXX-XXXX-XXXX" autoComplete="off" />
          <button type="button" disabled={busy} onClick={() => void unlock()}>{busy ? '…' : english ? 'Unlock' : '解锁'}</button>
          {message && <p role="status">{message}</p>}
        </section>
      ) : (
        <section className="viewer-unlock">
          <p>{english ? 'This share is available to anyone with the link.' : '持有此链接的任何人都可以访问此分享。'}</p>
          <button type="button" disabled={busy} onClick={() => void downloadPublicPack()}>{busy ? '…' : english ? 'Download Weft pack' : '下载 Weft 包'}</button>
          {message && <p role="status">{message}</p>}
        </section>
      )}
    </main>
  )
}

const appearance = window.matchMedia('(prefers-color-scheme: dark)')
const applyAppearance = () => {
  let theme = appearance.matches ? 'dark' : 'light'
  try {
    // A same-origin Studio may have a preference. Exported archives never carry sender settings.
    const saved = localStorage.getItem('weft-studio-theme')
    if (saved && ['light', 'dark', 'sand', 'sage', 'midnight'].includes(saved)) theme = saved
  } catch { /* Sandboxed and file origins may disable storage. */ }
  document.documentElement.dataset.theme = theme
}
applyAppearance()
appearance.addEventListener('change', applyAppearance)
createRoot(document.getElementById('root')!).render(<StrictMode><Viewer /></StrictMode>)
