import { useRef, useState } from 'react'
import { Code2, Columns2, FileText, Film, Monitor, Music, Play, Smartphone } from 'lucide-react'
import type { TemplateDemoDTO } from '../../api/types.gen'
import { WeftMarkdown } from '../../components/markdown/WeftMarkdown'
import { Badge } from '../../components/ui/Badge'
import { useI18n } from '../../i18n'
import { inferMediaKindFromMime, isSandboxedHtmlOrSvg } from '../vault/media/mediaKind'

interface DemoMediaPreviewProps {
  demo: TemplateDemoDTO
  mode: 'card' | 'stage'
}

export function DemoMediaPreview({ demo, mode }: DemoMediaPreviewProps) {
  const { t } = useI18n()
  const videoRef = useRef<HTMLVideoElement>(null)
  const [viewport, setViewport] = useState<'desktop' | 'vertical'>('desktop')
  const [showCompare, setShowCompare] = useState(false)

  const kind = inferMediaKindFromMime(demo.media_mime, demo.media_kind)
  const isHtmlOrSvg = isSandboxedHtmlOrSvg(demo.media_mime, kind)

  if (mode === 'card') {
    if (kind === 'image' && !isHtmlOrSvg) {
      return (
        <div
          data-testid={`demo-cover-${demo.id}`}
          className="relative aspect-[16/10] w-full overflow-hidden bg-[var(--bg-canvas)]"
        >
          <img
            src={demo.thumb_url || demo.media_url}
            alt={demo.title}
            loading="lazy"
            className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
          />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#090a0c]/80 via-transparent to-transparent" />
          <div className="absolute bottom-2.5 left-3 right-3 flex items-center justify-between gap-2">
            <span className="weft-glass truncate rounded-full px-2.5 py-0.5 text-[10px] font-medium text-[#f2efe9]">
              {demo.title}
            </span>
            {demo.target_model && (
              <Badge tone="amber" className="shrink-0 font-mono text-[9px] uppercase">
                {demo.target_model}
              </Badge>
            )}
          </div>
        </div>
      )
    }

    if (kind === 'video') {
      return (
        <div
          data-testid={`demo-cover-${demo.id}`}
          onMouseEnter={() => void videoRef.current?.play().catch(() => undefined)}
          onMouseLeave={() => {
            if (videoRef.current) {
              videoRef.current.pause()
              videoRef.current.currentTime = 0
            }
          }}
          className="relative aspect-[16/10] w-full overflow-hidden bg-[#090a0c]"
        >
          <video
            ref={videoRef}
            src={demo.media_url}
            poster={demo.poster_url || undefined}
            muted
            loop
            playsInline
            preload="metadata"
            className="h-full w-full object-cover"
          />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#090a0c]/80 via-transparent to-transparent" />
          <span className="weft-glass absolute left-3 top-3 inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-medium text-[#f2efe9]">
            <Play className="h-2.5 w-2.5 fill-current" />
            {t('demos.mediaVideo')}
          </span>
          <span className="weft-glass absolute bottom-2.5 left-3 max-w-[85%] truncate rounded-full px-2.5 py-0.5 text-[10px] text-[#f2efe9]">
            {demo.title}
          </span>
        </div>
      )
    }

    if (kind === 'audio') {
      return (
        <div
          data-testid={`demo-cover-${demo.id}`}
          className="relative flex aspect-[16/10] w-full flex-col justify-between overflow-hidden bg-[var(--bg-elevated)]/80 p-4"
        >
          <div className="flex items-center justify-between gap-2">
            <Badge tone="emerald">
              <Music className="h-3 w-3" />
              {t('demos.mediaAudio')}
            </Badge>
            {demo.target_model && (
              <Badge tone="neutral" className="font-mono text-[9px] uppercase">
                {demo.target_model}
              </Badge>
            )}
          </div>
          <div className="flex h-12 items-end justify-between gap-1 px-1" aria-hidden="true">
            {[28, 62, 44, 88, 70, 96, 52, 74, 40, 82, 66, 92, 48, 76, 58, 36].map((h, i) => (
              <span
                key={i}
                className="flex-1 rounded-full bg-[var(--pal-teal)]/75"
                style={{ height: `${h}%` }}
              />
            ))}
          </div>
          <div className="truncate text-xs font-medium text-[var(--text-primary)]">{demo.title}</div>
        </div>
      )
    }

    if (isHtmlOrSvg) {
      return (
        <div
          data-testid={`demo-cover-${demo.id}`}
          className="relative flex aspect-[16/10] w-full flex-col justify-between overflow-hidden bg-[var(--bg-elevated)]/80 p-4"
        >
          <div className="flex items-center justify-between gap-2">
            <Badge tone="info">
              <Code2 className="h-3 w-3" />
              {t('demos.mediaInteractive')}
            </Badge>
            {demo.target_model && (
              <Badge tone="neutral" className="font-mono text-[9px] uppercase">
                {demo.target_model}
              </Badge>
            )}
          </div>
          <div className="space-y-1">
            <div className="line-clamp-1 text-xs font-semibold text-[var(--text-primary)]">
              {demo.title}
            </div>
            {demo.summary && (
              <p className="line-clamp-2 text-[11px] text-[var(--text-secondary)]">{demo.summary}</p>
            )}
          </div>
        </div>
      )
    }

    return (
      <div
        data-testid={`demo-cover-${demo.id}`}
        className="relative flex aspect-[16/10] w-full flex-col justify-between overflow-hidden bg-[var(--bg-elevated)]/80 p-4"
      >
        <div className="flex items-center justify-between gap-2">
          <Badge tone="amber">
            <FileText className="h-3 w-3" />
            {t('demos.mediaDocument')}
          </Badge>
          {demo.target_model && (
            <Badge tone="neutral" className="font-mono text-[9px] uppercase">
              {demo.target_model}
            </Badge>
          )}
        </div>
        <div className="space-y-1">
          <div className="line-clamp-1 text-xs font-semibold text-[var(--text-primary)]">
            {demo.title}
          </div>
          <p className="line-clamp-2 font-mono text-[10px] text-[var(--text-secondary)]">
            {demo.compiled_preview || demo.summary || demo.media_mime}
          </p>
        </div>
      </div>
    )
  }

  // Stage mode inside SolutionDrawer
  if (kind === 'video') {
    return (
      <div className="overflow-hidden rounded-2xl bg-[#090a0c]">
        <video
          src={demo.media_url}
          poster={demo.poster_url || undefined}
          controls
          loop
          playsInline
          className="max-h-64 w-full object-contain"
        />
      </div>
    )
  }

  if (kind === 'audio') {
    return (
      <div className="space-y-3 rounded-2xl bg-[var(--bg-well)] p-4">
        <div className="flex items-center gap-2 text-xs font-medium text-[var(--text-primary)]">
          <Music className="h-4 w-4 text-[var(--pal-teal)]" />
          <span className="truncate">{demo.title}</span>
        </div>
        <audio src={demo.media_url} controls className="w-full" />
      </div>
    )
  }

  if (isHtmlOrSvg) {
    return (
      <div className="space-y-2 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1 text-[10px] font-medium text-[var(--emerald)]">
            <Film className="h-3 w-3" />
            {t('lightbox.sandboxBadge')}
          </span>
          <div className="inline-flex rounded-full bg-[var(--bg-well)] p-0.5 text-[10px]">
            <button
              type="button"
              onClick={() => setViewport('desktop')}
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 cursor-pointer ${
                viewport === 'desktop'
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              <Monitor className="h-2.5 w-2.5" />
              100%
            </button>
            <button
              type="button"
              onClick={() => setViewport('vertical')}
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 cursor-pointer ${
                viewport === 'vertical'
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              <Smartphone className="h-2.5 w-2.5" />
              390px
            </button>
          </div>
        </div>
        <div className="flex justify-center overflow-x-auto">
          <iframe
            data-testid={`demo-sandbox-iframe-${demo.id}`}
            title={demo.title}
            src={demo.media_url}
            sandbox="allow-scripts"
            style={{ width: viewport === 'vertical' ? '390px' : '100%' }}
            className="h-60 rounded-xl border border-[var(--border-hairline)] bg-white"
          />
        </div>
      </div>
    )
  }

  if (kind === 'document') {
    return (
      <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5">
        <WeftMarkdown
          content={demo.compiled_preview || demo.summary || ''}
          compact
          showToolbar
          maxHeightClass="max-h-64"
        />
      </div>
    )
  }

  return (
    <div className="space-y-2">
      <div className="relative overflow-hidden rounded-2xl bg-[var(--bg-canvas)]">
        <img
          src={showCompare && demo.compare_url ? demo.compare_url : demo.media_url}
          alt={demo.title}
          className="max-h-64 w-full object-contain"
        />
        {demo.compare_url && (
          <button
            type="button"
            onClick={() => setShowCompare((v) => !v)}
            className="weft-glass absolute right-2.5 top-2.5 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-medium text-[#f2efe9] cursor-pointer"
          >
            <Columns2 className="h-3 w-3" />
            <span>{showCompare ? 'Before' : 'After'}</span>
          </button>
        )}
      </div>
    </div>
  )
}
