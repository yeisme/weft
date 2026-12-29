import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Download, FileCode2, FileImage, FileMusic, FileText, FileVideo2, Pause, Play } from 'lucide-react'
import { saveFile, type PackAsset } from './pack'
import '../components/markdown/embeds.css'

export function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / 1024 / 1024).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`
}

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`

function kindWord(asset: PackAsset, zh: boolean) {
  if (asset.kind === 'image') return zh ? '图片' : 'Picture'
  if (asset.kind === 'audio') return zh ? '声音' : 'Sound'
  if (asset.kind === 'video') return zh ? '视频' : 'Film'
  if (asset.mime === 'text/markdown') return 'Markdown'
  if (asset.mime === 'text/html') return zh ? '网页' : 'Web page'
  if (asset.mime === 'application/pdf') return 'PDF'
  if (asset.mime.startsWith('text/')) return zh ? '文本' : 'Text'
  return zh ? '文件' : 'File'
}

function KindSign({ asset }: { asset: PackAsset }) {
  const Sign = asset.kind === 'image' ? FileImage : asset.kind === 'audio' ? FileMusic : asset.kind === 'video' ? FileVideo2 : asset.mime === 'text/html' || asset.mime.includes('script') ? FileCode2 : FileText
  return <Sign size={20} strokeWidth={1.5} aria-hidden="true" />
}

const tooBig = (zh: boolean) => (zh ? '太大了，浏览器装不下。下载整包，用 Weft 打开。' : 'Too large for a browser. Download everything and open it in Weft.')

/** Saving one file that came with the share. */
function SaveFile({ asset, zh, onTooBig }: { asset: PackAsset; zh: boolean; onTooBig: () => void }) {
  return (
    <div className="weft-embed-acts">
      <button type="button" className="weft-tool" aria-label={zh ? `下载 ${asset.title}` : `Download ${asset.title}`}
        onClick={() => void asset.open().then((data) => (data ? saveFile(asset.file, data) : onTooBig()), onTooBig)}>
        <Download size={14} aria-hidden="true" />{zh ? '下载' : 'Download'}
      </button>
    </div>
  )
}

/** A file that is not looked at or listened to here: its name, what it is, and a way to have it. */
function FileLine({ asset, zh, id }: { asset: PackAsset; zh: boolean; id?: string }) {
  const [big, setBig] = useState(false)
  return (
    <div className="weft-embed weft-embed-row weft-file" id={id} data-file={asset.id}>
      <span className="weft-file-sign"><KindSign asset={asset} /></span>
      <div className="weft-file-words">
        <span className="weft-embed-name">{asset.title}</span>
        <span>{big ? tooBig(zh) : [kindWord(asset, zh), asset.size > 0 && formatSize(asset.size), asset.summary].filter(Boolean).join(' · ')}</span>
      </div>
      <SaveFile asset={asset} zh={zh} onTooBig={() => setBig(true)} />
    </div>
  )
}

function Picture({ asset, zh, id }: { asset: PackAsset; zh: boolean; id?: string }) {
  const [big, setBig] = useState(false)
  return (
    <figure className="weft-embed" id={id} data-file={asset.id}>
      <span className="weft-picture"><span className="weft-picture-face"><img src={asset.url} alt={asset.title} /></span></span>
      <figcaption className="weft-embed-line">
        <span className="weft-embed-name">{asset.title}</span>
        <span className="weft-embed-aside">{big ? tooBig(zh) : asset.summary}</span>
        <SaveFile asset={asset} zh={zh} onTooBig={() => setBig(true)} />
      </figcaption>
    </figure>
  )
}

/** One thing is heard at a time. */
function hush(but: HTMLMediaElement) {
  document.querySelectorAll<HTMLMediaElement>('audio, video').forEach((other) => { if (other !== but) other.pause() })
}

/** A film. A large one is only taken out of the share when somebody wants to see it. */
function Film({ asset, zh, id }: { asset: PackAsset; zh: boolean; id?: string }) {
  const [asked, setAsked] = useState('')
  const [big, setBig] = useState(false)
  const [ratio, setRatio] = useState(0)
  useEffect(() => () => { if (asked) URL.revokeObjectURL(asked) }, [asked])
  const show = () => void asset.open().then((data) => (data ? setAsked(URL.createObjectURL(data)) : setBig(true)), () => setBig(true))
  const src = asset.url || asked
  return (
    <figure className="weft-embed" id={id} data-file={asset.id}>
      {src
        ? (
          <video className="weft-film" src={src} controls playsInline preload="metadata" autoPlay={Boolean(asked)} aria-label={asset.title}
            style={ratio ? ({ '--ratio': ratio } as CSSProperties) : undefined} onPlay={(e) => hush(e.currentTarget)}
            onLoadedMetadata={(e) => { const { videoWidth: w, videoHeight: h } = e.currentTarget; if (w && h) setRatio(w / h) }} />
        ) : (
          <button type="button" className="weft-film-none weft-share-film" onClick={show} disabled={big} aria-label={zh ? `播放 ${asset.title}` : `Play ${asset.title}`}>
            <Play size={28} aria-hidden="true" /><span>{big ? tooBig(zh) : formatSize(asset.size)}</span>
          </button>
        )}
      <figcaption className="weft-embed-line">
        <span className="weft-embed-name">{asset.title}</span>
        <span className="weft-embed-aside">{asset.summary}</span>
        <SaveFile asset={asset} zh={zh} onTooBig={() => setBig(true)} />
      </figcaption>
    </figure>
  )
}

/** A sound: play, its name, how far it has run, how long it is. */
function Sound({ asset, zh, id }: { asset: PackAsset; zh: boolean; id?: string }) {
  const audio = useRef<HTMLAudioElement>(null)
  const [playing, setPlaying] = useState(false)
  const [now, setNow] = useState(0)
  const [length, setLength] = useState(0)
  const share = length > 0 ? (now / length) * 100 : 0
  const toggle = () => {
    const el = audio.current
    if (!el) return
    if (!el.paused) return el.pause()
    hush(el)
    void el.play()
  }
  return (
    <div className="weft-embed weft-embed-row weft-sound" id={id} data-file={asset.id} role="group" aria-label={asset.title}>
      <button type="button" className="weft-sound-key" aria-pressed={playing} aria-label={playing ? (zh ? '暂停' : 'Pause') : (zh ? '播放' : 'Play')} onClick={toggle}>
        {playing ? <Pause size={14} fill="currentColor" /> : <Play size={14} fill="currentColor" />}
      </button>
      <div className="weft-sound-words">
        <span className="weft-embed-name">{asset.title}</span>
        {asset.summary && <span>{asset.summary}</span>}
      </div>
      <div className="weft-sound-wave" style={{ '--share': `${share}%` } as CSSProperties}>
        <i />
        <input type="range" aria-label={zh ? '进度' : 'Position'} aria-valuetext={`${clock(now)} / ${clock(length)}`} min={0} max={length || 1} step={0.1} value={now} disabled={length <= 0}
          onChange={(e) => {
            const at = Number(e.target.value)
            if (audio.current) audio.current.currentTime = at
            setNow(at)
          }} />
      </div>
      <span className="weft-sound-time">{length > 0 ? (playing || now > 0 ? `${clock(now)} / ${clock(length)}` : clock(length)) : ''}</span>
      <SaveFile asset={asset} zh={zh} onTooBig={() => undefined} />
      <audio ref={audio} src={asset.url} preload="metadata"
        onLoadedMetadata={(e) => setLength(Number.isFinite(e.currentTarget.duration) ? e.currentTarget.duration : 0)}
        onTimeUpdate={(e) => setNow(e.currentTarget.currentTime)} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setNow(0)} />
    </div>
  )
}

/** A file that came with the share, shown as what it is. */
export function AssetBlock({ asset, zh, id }: { asset: PackAsset; zh: boolean; id?: string }) {
  if (asset.kind === 'image' && asset.url) return <Picture asset={asset} zh={zh} id={id} />
  if (asset.kind === 'audio' && asset.url) return <Sound asset={asset} zh={zh} id={id} />
  if (asset.kind === 'video') return <Film asset={asset} zh={zh} id={id} />
  return <FileLine asset={asset} zh={zh} id={id} />
}

/** What came along and is not already in the text: the pictures two abreast, the rest a line each. */
export function Files({ assets, zh }: { assets: PackAsset[]; zh: boolean }) {
  if (assets.length === 0) return null
  const pictures = assets.filter((asset) => asset.kind === 'image' && asset.url)
  const rest = assets.filter((asset) => !pictures.includes(asset))
  return (
    <section className="weft-share-files">
      <h2 id="share-files">{zh ? '随附的文件' : 'Files that came with it'}</h2>
      {pictures.length > 0 && <div className="weft-share-gallery">{pictures.map((asset) => <AssetBlock key={asset.id} asset={asset} zh={zh} id={`file-${asset.id}`} />)}</div>}
      {rest.map((asset) => <AssetBlock key={asset.id} asset={asset} zh={zh} id={`file-${asset.id}`} />)}
    </section>
  )
}
