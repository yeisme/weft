import { useEffect, useMemo, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { Download, FileText, Globe, ListTree, Lock, Music, Pause, Play, Sparkles } from 'lucide-react'
import { fetchPublicShare, type PublicShareViewResponse } from '../../api/endpoints/shares'
import { WeftIconDisplay } from '../../components/icons/IconPicker'
import { readDocFrontmatter } from '../../components/markdown/markdownBlocks'
import { MarkdownOutlineRail } from '../../components/markdown/MarkdownOutlineRail'
import { WeftMarkdown } from '../../components/markdown/WeftMarkdown'
import type { AssetPreviewMeta } from '../../components/markdown/AssetRefChip'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { useUIStore, type StudioTheme } from '../../state/ui'

export function SharedDocumentPage() {
  const { token = '' } = useParams<{ token: string }>()
  const theme = useUIStore((s) => s.theme)
  const setTheme = useUIStore((s) => s.setTheme)

  const [passcodeInput, setPasscodeInput] = useState('')
  const [activePasscode, setActivePasscode] = useState<string>(() => {
    try {
      return typeof sessionStorage !== 'undefined' ? (sessionStorage.getItem(`weft-share-code:${token}`) ?? '') : ''
    } catch {
      return ''
    }
  })
  const requestKey = `${token}:${activePasscode}`
  const [resolved, setResolved] = useState<{
    key: string
    status: number
    data: PublicShareViewResponse | null
    errorMsg: string
    passcodeError: boolean
  } | null>(null)
  const [localeOverride, setLocaleOverride] = useState<string | null>(null)
  const [outlineOpen, setOutlineOpen] = useState(false)
  const [playingAudioUrl, setPlayingAudioUrl] = useState<string | null>(null)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const controller = new AbortController()
    const currentKey = `${token}:${activePasscode}`
    void fetchPublicShare(token, activePasscode || undefined, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return
        setResolved({
          key: currentKey,
          status: res.status,
          data: res.data ?? null,
          errorMsg: res.errorMessage || '',
          passcodeError: res.status === 401 && Boolean(activePasscode),
        })
      })
      .catch(() => {
        if (controller.signal.aborted) return
        setResolved({
          key: currentKey,
          status: 500,
          data: null,
          errorMsg: 'Network error',
          passcodeError: false,
        })
      })
    return () => controller.abort()
  }, [activePasscode, token])

  const loading = resolved?.key !== requestKey
  const status = resolved?.status ?? 200
  const data = resolved?.data ?? null
  const errorMsg = resolved?.errorMsg ?? ''
  const passcodeError = Boolean(resolved?.passcodeError)

  const activeLocale = useMemo(() => {
    if (localeOverride !== null) return localeOverride
    const pref = data?.share.locale
    if (pref === 'zh-CN' || pref === 'en') {
      if (data?.translations?.some((tr) => tr.locale === pref)) return pref
    }
    return 'original'
  }, [data, localeOverride])

  useEffect(() => {
    return () => {
      audioRef.current?.pause()
    }
  }, [])

  const activeTranslation = useMemo(() => {
    if (!data?.translations || activeLocale === 'original') return undefined
    return data.translations.find((tr) => tr.locale === activeLocale)
  }, [activeLocale, data])

  const renderedTitle = activeTranslation?.title?.trim() || data?.title || 'Weft Shared Document'
  const renderedSummary = activeTranslation?.summary?.trim() || data?.summary || ''
  const renderedMarkdown = activeTranslation?.markdown_doc?.trim() || data?.markdown_doc || ''
  const fm = useMemo(() => readDocFrontmatter(data?.markdown_doc ?? ''), [data?.markdown_doc])

  const assetTitleMap = useMemo(() => {
    const map: Record<string, string> = {}
    for (const a of data?.assets ?? []) map[a.asset_id] = a.title
    return map
  }, [data?.assets])

  const assetMetaMap = useMemo(() => {
    const map: Record<string, AssetPreviewMeta> = {}
    for (const a of data?.assets ?? []) {
      map[a.asset_id] = {
        title: a.title,
        summary: a.summary,
        media_kind: a.media_kind,
        thumb_url: a.thumb_url,
        preview_url: a.preview_url || a.content_url,
      }
    }
    return map
  }, [data?.assets])

  const toggleAudio = (url: string) => {
    if (playingAudioUrl === url) {
      audioRef.current?.pause()
      setPlayingAudioUrl(null)
      return
    }
    if (audioRef.current) audioRef.current.pause()
    const el = new Audio(url)
    audioRef.current = el
    el.onended = () => setPlayingAudioUrl(null)
    void el.play().then(() => setPlayingAudioUrl(url)).catch(() => setPlayingAudioUrl(null))
  }

  if (loading) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[var(--bg-canvas)] text-xs text-[var(--ink-3)]">
        Loading shared document…
      </div>
    )
  }

  if (status === 401 || data?.passcode_required) {
    return (
      <div
        data-testid="share-passcode-gate"
        className="flex min-h-dvh items-center justify-center bg-[var(--bg-shell)] p-4"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault()
            const code = passcodeInput.trim()
            if (!code) return
            try {
              sessionStorage.setItem(`weft-share-code:${token}`, code)
            } catch {
              // ignore storage errors
            }
            setActivePasscode(code)
          }}
          className="w-full max-w-sm rounded-[18px] border border-[var(--line-strong)] bg-[var(--bg-surface)] p-6 shadow-[var(--shadow-float)]"
        >
          <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-[12px] bg-[var(--signal-bg)] text-[var(--signal)]">
            <Lock className="h-5 w-5" />
          </div>
          <h1 className="text-[16px] font-semibold text-[var(--ink)]">{renderedTitle}</h1>
          <p className="mt-1 text-xs text-[var(--ink-3)]">
            该分享链接已开启口令保护，请输入访问口令继续阅读。
          </p>
          <input
            type="password"
            data-testid="share-unlock-input"
            value={passcodeInput}
            onChange={(e) => setPasscodeInput(e.target.value)}
            placeholder="输入访问口令…"
            autoFocus
            className="mt-4 h-9 w-full rounded-[9px] border border-[var(--line-strong)] bg-[var(--bg-canvas)] px-3 text-xs text-[var(--ink)]"
          />
          {passcodeError && (
            <p className="mt-1.5 text-[11px] text-[var(--danger)]">口令不正确，请重试。</p>
          )}
          <button
            type="submit"
            data-testid="share-unlock-submit"
            className="mt-4 h-9 w-full rounded-[9px] bg-[var(--accent)] text-xs font-semibold text-[var(--accent-fg)] cursor-pointer"
          >
            解锁阅读
          </button>
        </form>
      </div>
    )
  }

  if (status >= 400 || !data) {
    return (
      <div
        data-testid="share-unavailable-state"
        className="flex min-h-dvh items-center justify-center bg-[var(--bg-shell)] p-4"
      >
        <div className="at-paper max-w-sm rounded-[18px] border border-[var(--line)] bg-[var(--bg-surface)] p-6 text-center shadow-[var(--shadow-card)]">
          <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-[var(--bg-well)] text-[var(--ink-3)]">
            <FileText className="h-5 w-5" />
          </div>
          <h1 className="text-[15px] font-semibold text-[var(--ink)]">
            {status === 410 ? '分享链接已失效或被撤销' : '未找到该分享文档'}
          </h1>
          <p className="mt-1.5 text-xs text-[var(--ink-3)]">
            {errorMsg || '请联系文档作者获取最新链接。'}
          </p>
        </div>
      </div>
    )
  }

  const audioAssets = data.assets.filter((a) => a.media_kind === 'audio')

  return (
    <div
      data-testid="shared-document-page"
      className="flex h-dvh flex-col overflow-hidden bg-[var(--bg-canvas)] text-[var(--ink)]"
    >
      <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-[var(--line)] bg-[var(--bg-surface)]/90 px-4 backdrop-blur-md">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] bg-[var(--signal-bg)] text-[var(--signal)]">
            <WeftIconDisplay
              icon={fm.icon}
              fallback={<Sparkles className="h-3.5 w-3.5" />}
              iconClassName="h-3.5 w-3.5"
              emojiClassName="text-[13px] leading-none"
            />
          </span>
          <span className="truncate text-xs font-semibold text-[var(--ink)]">{renderedTitle}</span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {data.share.show_toc && (
            <button
              type="button"
              onClick={() => setOutlineOpen((v) => !v)}
              className={`hidden h-7 items-center gap-1 rounded-[8px] border px-2 text-[11px] font-medium md:inline-flex cursor-pointer ${
                outlineOpen
                  ? 'border-[var(--signal-border)] bg-[var(--signal-bg)] text-[var(--signal)]'
                  : 'border-[var(--line)] text-[var(--ink-2)] hover:text-[var(--ink)]'
              }`}
            >
              <ListTree className="h-3.5 w-3.5" />
              <span>目录</span>
            </button>
          )}

          {(data.translations?.length ?? 0) > 0 && (
            <CustomSelect
              value={activeLocale}
              onChange={setLocaleOverride}
              variant="compact"
              leadingIcon={<Globe className="h-3 w-3 text-[var(--ink-3)]" />}
              ariaLabel="Language"
              className="w-28"
              options={[
                { value: 'original', label: '原文' },
                ...(data.translations?.map((tr) => ({ value: tr.locale, label: tr.locale })) ?? []),
              ]}
            />
          )}

          <CustomSelect
            value={theme}
            onChange={(v) => setTheme(v as StudioTheme)}
            variant="compact"
            ariaLabel="Theme"
            className="w-28"
            options={[
              { value: 'light', label: 'Warm Paper' },
              { value: 'dark', label: 'Studio Dark' },
              { value: 'sage', label: 'Sage' },
              { value: 'sand', label: 'Sand' },
              { value: 'midnight', label: 'Midnight' },
            ]}
          />

          {data.share.allow_download && (
            <a
              href={`/api/v1/public/shares/${encodeURIComponent(token)}/download.md${
                activePasscode ? `?passcode=${encodeURIComponent(activePasscode)}` : ''
              }`}
              data-testid="share-download-md"
              className="inline-flex h-7 items-center gap-1 rounded-[8px] bg-[var(--accent)] px-2.5 text-[11px] font-semibold text-[var(--accent-fg)] hover:opacity-90"
            >
              <Download className="h-3 w-3" />
              <span>.md</span>
            </a>
          )}
        </div>
      </header>

      <div className="relative flex min-h-0 flex-1">
        {data.share.show_toc && (
          <MarkdownOutlineRail
            scrollRef={scrollRef}
            open={outlineOpen}
            onOpenChange={setOutlineOpen}
            side="left"
            className="hidden md:flex pl-2"
          />
        )}

        <div ref={scrollRef} className="at-sheet weft-paper min-h-0 flex-1 overflow-y-auto">
          {data.cover_url && (
            <div className="h-36 w-full overflow-hidden border-b border-[var(--line)] bg-[var(--bg-rail)] md:h-52">
              <img
                src={
                  activePasscode
                    ? `${data.cover_url}${data.cover_url.includes('?') ? '&' : '?'}passcode=${encodeURIComponent(activePasscode)}`
                    : data.cover_url
                }
                alt={renderedTitle}
                style={{ objectPosition: `center ${fm.coverY ?? 50}%` }}
                className="h-full w-full object-cover"
              />
            </div>
          )}

          <main className="mx-auto w-full max-w-[800px] px-6 py-8 pb-24">
            <div className="mb-6 border-b border-[var(--line)] pb-5">
              <h1 className="text-[28px] leading-[34px] font-[650] tracking-[-0.02em] text-[var(--ink)]">
                {renderedTitle}
              </h1>
              {renderedSummary && (
                <p className="mt-2 text-[14px] leading-relaxed text-[var(--ink-2)]">{renderedSummary}</p>
              )}
              {data.tags.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {data.tags.map((tag) => (
                    <span
                      key={tag}
                      className="rounded-full border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 py-0.5 text-[11px] text-[var(--ink-2)]"
                    >
                      #{tag}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {audioAssets.length > 0 && (
              <div className="mb-6 space-y-2 rounded-[12px] border border-[var(--line)] bg-[var(--bg-surface)] p-3">
                {audioAssets.map((track) => {
                  const audioUrl = activePasscode
                    ? `${track.content_url}?passcode=${encodeURIComponent(activePasscode)}`
                    : track.content_url
                  const playing = playingAudioUrl === audioUrl
                  return (
                    <div key={track.asset_id} className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <Music className="h-4 w-4 shrink-0 text-[var(--signal)]" />
                        <span className="truncate text-xs font-medium text-[var(--ink)]">{track.title}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => toggleAudio(audioUrl)}
                        className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--signal-bg)] px-2.5 text-[11px] font-medium text-[var(--signal)] cursor-pointer"
                      >
                        {playing ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                        <span>{playing ? '暂停' : '播放'}</span>
                      </button>
                    </div>
                  )
                })}
              </div>
            )}

            <WeftMarkdown
              content={renderedMarkdown}
              assetTitleMap={assetTitleMap}
              assetMetaMap={assetMetaMap}
              showToolbar={false}
            />
          </main>
        </div>
      </div>
    </div>
  )
}
