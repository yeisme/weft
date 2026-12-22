import { useEffect, useRef, useState } from 'react'
import { Check, Copy, RotateCw } from 'lucide-react'
import { resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { AssetDTO } from '../../api/types.gen'
import { PAPER_SWATCHES } from '../../design/swatches'
import { useI18nStore } from '../../i18n'
import { useGalleryT } from '../../i18n/m18GalleryCopy'
import { useLibraryCraftT } from '../../i18n/libraryCraftCopy'
import { CARD_BUTTON_CLASS, CARD_BUTTON_TOUCH_CLASS, CardBack, CardFooter, CardHeader } from './CardChrome'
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
 * Code card (#12): the shared paper card with the source on an ink window (`--code-stage`, `--code-syn-*`), a copy
 * button with `--ok` feedback and a live announcement, and a flip side with the full snippet and metadata.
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
        <div inert={flipped} className={`weft-flip-face weft-flip-front weft-doc-front at-fold h-full w-full ${flipped ? 'pointer-events-none' : ''}`}>
          <CardHeader
            asset={asset}
            icon="code"
            label={language}
            mono
            glyph={<span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: languageSwatchHex(language) }} />}
          >
            <button
              type="button"
              data-testid={`code-stage-flip-btn-${asset.id}`}
              aria-label={zh ? '翻转代码卡片' : 'Flip code card'}
              title={zh ? '翻转代码卡片' : 'Flip code card'}
              onClick={(e) => { e.stopPropagation(); setFlipped(true) }}
              onDoubleClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => e.stopPropagation()}
              className={`${CARD_BUTTON_CLASS} max-md:hidden`}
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
              className={`${CARD_BUTTON_CLASS} ${CARD_BUTTON_TOUCH_CLASS} ${copied ? '!text-[var(--ok)] !opacity-100' : ''}`}
            >
              {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
            </button>
          </CardHeader>
          <div className="weft-doc-title line-clamp-1 text-[var(--ink)]" title={asset.title || asset.id}>{asset.title || asset.id}</div>
          {showSource ? (
            <div className="flex min-h-0 flex-1 flex-col rounded-[var(--radius-control-sm)] bg-[var(--code-stage)] px-3 py-2.5 text-[var(--code-ink)]">
              <div className="weft-doc-body">
                <div className="weft-code-lines overflow-hidden font-mono text-[11px] leading-4">
                  {lines.map((line, idx) => (
                    <div key={idx} className="flex gap-2">
                      <span className="w-3 shrink-0 select-none text-right tabular-nums text-[var(--code-ink)]/55">{idx + 1}</span>
                      <span className={`min-w-0 flex-1 whitespace-pre-wrap ${syntaxClass(line)}`}>{line || ' '}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="weft-doc-body text-[var(--ink-2)]"><p>{rawBody}</p></div>
          )}
          <CardFooter asset={asset} tags={topTags} extra={extraTagCount} detail={showSource ? `${allLines.length}L` : undefined} />
        </div>

        <CardBack
          flipped={flipped}
          onReturn={() => setFlipped(false)}
          returnTestId={`code-stage-unflip-btn-${asset.id}`}
          copyTestId={`code-stage-copy-back-${asset.id}`}
          copied={copied}
          copyLabel={zh ? '复制源码' : 'Copy'}
          onCopy={handleCopy}
          meta={language}
          detail={showSource ? `${allLines.length}L` : undefined}
          tags={allTags.slice(0, 4)}
        >
          {asset.note && asset.note !== rawBody && <p className="mb-1.5">{asset.note}</p>}
          <pre className="whitespace-pre-wrap break-words rounded-[var(--radius-control-sm)] bg-[var(--code-stage)] px-3 py-2.5 font-mono text-[11px] leading-relaxed text-[var(--code-ink)]">{rawBody}</pre>
        </CardBack>
      </div>
      <span role="status" aria-live="polite" className="sr-only">
        {copied ? g('card.sourceCopied') : ''}
      </span>
    </div>
  )
}
