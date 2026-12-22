import { useEffect, useRef, useState } from 'react'
import { Check, Copy, RotateCw } from 'lucide-react'
import { resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { AssetDTO } from '../../api/types.gen'
import { PAPER_SWATCHES } from '../../design/swatches'
import { useI18nStore } from '../../i18n'
import { useGalleryT } from '../../i18n/m18GalleryCopy'
import { useLibraryCraftT } from '../../i18n/libraryCraftCopy'
import { CardTags } from './AssetCardDocPreviews'
import { copyText } from './clipboard'

const CODE_KW_RE =
  /^(func|const|let|var|export|import|return|type|interface|class|def|async|await|if|else|for|fn|pub|struct|package)\b/

/** Stable per-language swatch for the 8px language dot: no hard-coded hex literals in this lane. */
export function languageSwatchHex(language: string): string {
  let hash = 0
  for (const ch of language.toLowerCase()) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0
  return PAPER_SWATCHES[hash % PAPER_SWATCHES.length].hex
}

function syntaxClass(line: string): string {
  const trimmed = line.trimStart()
  if (trimmed.startsWith('//') || trimmed.startsWith('#') || trimmed.startsWith('/*')) {
    return 'text-[var(--code-syn-comment)]'
  }
  if (CODE_KW_RE.test(trimmed)) return 'text-[var(--code-syn-keyword)]'
  if (/['"`]/.test(trimmed)) return 'text-[var(--code-syn-string)]'
  if (/\b\d+(\.\d+)?\b/.test(trimmed)) return 'text-[var(--code-syn-number)]'
  if (/\b[a-zA-Z_]\w*\(/.test(trimmed)) return 'text-[var(--code-syn-fn)]'
  return 'text-[var(--code-ink)]/90'
}

/** Full source for the clipboard: the stored document when reachable, else the longest inline text. */
async function resolveFullSource(asset: AssetDTO): Promise<string> {
  const inline = asset.note || asset.excerpt || asset.summary || ''
  try {
    const res = await fetch(asset.content_url || resolveAssetMediaUrl(asset.id, 'original'))
    if (!res.ok) return inline
    const text = await res.text()
    return text.trim().length > 0 ? text : inline
  } catch {
    return inline
  }
}

function looksLikeSource(text: string) {
  return CODE_KW_RE.test(text.trimStart()) || /[{}=]|^\s*(?:#|\/\/)|\w+\(/m.test(text)
}

const RESET_MS = 1200

/**
 * Ink-stage code card (#12): `--code-stage` surface, `--code-syn-*` syntax tinting, copy button
 * with `--ok` feedback and live announcement, plus tactile flip to inspect full snippet & metadata.
 */
interface CodeStageCardProps {
  asset: AssetDTO
  isHero: boolean
  topTags?: string[]
  extraTagCount?: number
}

export function CodeStageCard({ asset, isHero, topTags = [], extraTagCount }: CodeStageCardProps) {
  const { lct } = useLibraryCraftT()
  const g = useGalleryT()
  const zh = useI18nStore((s) => s.locale) === 'zh-CN'
  const [copied, setCopied] = useState(false)
  const [flipped, setFlipped] = useState(false)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(
    () => () => {
      if (timerRef.current !== null) clearTimeout(timerRef.current)
    },
    [],
  )

  const language = asset.language || 'text'
  // Prefer an inline source excerpt over a prose note. Never fetch originals while browsing.
  const source = [asset.note, asset.excerpt].find((text) => text && looksLikeSource(text))
  const rawBody = source || asset.note || asset.excerpt || asset.summary || lct('card.emptySnippet')
  const allLines = rawBody.split('\n')
  const showSource = Boolean(source)
  const lines = allLines.slice(0, isHero ? 11 : 7)
  const allTags = (asset.tags ?? []).map((t) => (typeof t === 'string' ? t : t.value)).filter(Boolean)

  const handleCopy = async (e: React.MouseEvent) => {
    e.stopPropagation()
    copyText(await resolveFullSource(asset))
    setCopied(true)
    if (timerRef.current !== null) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => setCopied(false), RESET_MS)
  }

  return (
    <div className="weft-doc-sheet weft-flip-scene h-full w-full">
      <div data-testid={`code-stage-flip-${asset.id}`} data-flipped={flipped ? 'true' : 'false'} className="weft-flip-card">
        <div
          className={`weft-flip-face weft-flip-front relative weft-doc-front h-full w-full bg-[var(--code-stage)] text-[var(--code-ink)] ${flipped ? 'pointer-events-none' : ''}`}
        >
          <div className="flex min-w-0 items-center gap-1.5 pr-14 h-5 shrink-0">
            <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: languageSwatchHex(language) }} />
            <span className="truncate font-mono text-[11px] uppercase tracking-wide text-[var(--code-ink)]/80">{language}</span>
          </div>
          <div className="weft-doc-title line-clamp-2">{asset.title || asset.id}</div>
          <div className="weft-doc-body text-[var(--code-ink)]/80">
            {showSource ? (
              <div className="weft-code-lines overflow-hidden font-mono text-[11px] leading-4">
                {lines.map((line, idx) => (
                  <div key={idx} className="flex gap-2">
                    <span className="w-3 shrink-0 select-none text-right tabular-nums text-[var(--code-ink)]/55">{idx + 1}</span>
                    <span className={`min-w-0 flex-1 whitespace-pre-wrap ${syntaxClass(line)}`}>{line || ' '}</span>
                  </div>
                ))}
              </div>
            ) : <p>{rawBody}</p>}
          </div>

          <div className="weft-doc-meta text-[var(--code-ink)]/75">
            {showSource && <span className="font-mono tabular-nums">{allLines.length}L</span>}
            <CardTags tags={topTags} extra={extraTagCount} />
            {!topTags.length && <span className="truncate">{asset.stage}</span>}
          </div>

          <div className="absolute right-1.5 top-0 md:top-1.5 z-10 flex items-center gap-0.5">
            <button
              type="button"
              data-testid={`code-stage-flip-btn-${asset.id}`}
              aria-label={zh ? '翻转代码卡片' : 'Flip code card'}
              title={zh ? '翻转代码卡片' : 'Flip code card'}
              onClick={(e) => { e.stopPropagation(); setFlipped(true) }}
              onDoubleClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => e.stopPropagation()}
              className="hidden h-7 w-7 cursor-pointer items-center justify-center rounded-full text-[var(--code-ink)]/70 opacity-0 transition-opacity duration-[var(--dur-micro)] ease-[var(--ease-spring)] hover:bg-white/10 hover:text-[var(--code-ink)] active:scale-95 md:flex md:focus-visible:opacity-100 md:group-hover:opacity-100"
            >
              <RotateCw className="h-3 w-3" />
            </button>
            <button
              type="button"
              aria-label={g('card.copySource')}
              title={g('card.copySource')}
              onClick={(e) => void handleCopy(e)}
              onDoubleClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => e.stopPropagation()}
              className={`flex h-11 w-11 cursor-pointer items-center justify-center rounded-full transition-opacity duration-[var(--dur-micro)] ease-[var(--ease-spring)] hover:bg-white/10 active:scale-95 md:h-7 md:w-7 md:opacity-0 md:focus-visible:opacity-100 md:group-hover:opacity-100 ${
                copied ? 'text-[var(--ok)] md:opacity-100' : 'text-[var(--code-ink)]/70'
              }`}
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>

        <div
          className={`weft-flip-face weft-flip-back flex h-full w-full flex-col justify-between gap-2 bg-[var(--code-stage)] p-3 text-[var(--code-ink)] ${flipped ? '' : 'pointer-events-none'}`}
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
        >
          {flipped && (
            <>
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--code-ink)]/70">
                  {language}{showSource && ` · ${allLines.length}L`}
                </span>
                <button
                  type="button"
                  data-testid={`code-stage-unflip-btn-${asset.id}`}
                  aria-label={zh ? '翻回正面' : 'Flip back'}
                  onKeyDown={(e) => e.stopPropagation()}
                  onClick={() => setFlipped(false)}
                  className="inline-flex h-5 cursor-pointer items-center gap-1 rounded-full bg-white/10 px-2 text-[10px] font-medium text-[var(--code-ink)] hover:bg-white/20"
                >
                  <RotateCw className="h-2.5 w-2.5" />
                  <span>{zh ? '正面' : 'Front'}</span>
                </button>
              </div>
              <div className="min-h-0 flex-1 overflow-auto break-words text-[11px] leading-relaxed text-[var(--code-ink)]/90">
                {asset.note && asset.note !== rawBody && <p className="mb-2">{asset.note}</p>}
                <pre className="whitespace-pre-wrap font-mono">{rawBody}</pre>
              </div>
              <div className="flex items-center justify-between gap-2 text-[10px] text-[var(--code-ink)]/65">
                <div className="flex min-w-0 flex-wrap gap-1">
                  {allTags.slice(0, 4).map((tag) => (
                    <span key={tag} className="rounded-full bg-white/10 px-1.5 py-0.5 text-[9.5px]">#{tag}</span>
                  ))}
                </div>
                <button
                  type="button"
                  data-testid={`code-stage-copy-back-${asset.id}`}
                  onKeyDown={(e) => e.stopPropagation()}
                  onClick={(e) => void handleCopy(e)}
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full bg-white/10 px-2 py-0.5 font-medium text-[var(--code-ink)] hover:bg-white/20"
                >
                  {copied ? <Check className="h-2.5 w-2.5 text-[var(--ok)]" /> : <Copy className="h-2.5 w-2.5" />}
                  <span>{copied ? (zh ? '已复制' : 'Copied') : zh ? '复制源码' : 'Copy'}</span>
                </button>
              </div>
            </>
          )}
        </div>
      </div>
      <span role="status" aria-live="polite" className="sr-only">
        {copied ? g('card.sourceCopied') : ''}
      </span>
    </div>
  )
}
