import { useEffect, useRef, useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { AssetDTO } from '../../api/types.gen'
import { PAPER_SWATCHES } from '../../design/swatches'
import { useGalleryT } from '../../i18n/m18GalleryCopy'
import { useLibraryCraftT } from '../../i18n/libraryCraftCopy'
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
  return 'text-[var(--code-ink)]/85'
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

const RESET_MS = 1200

/**
 * Ink-stage code card (#12): the whole card is `--code-stage`, syntax is painted with
 * `--code-syn-*`, and a copy button in the top-right copies the complete source. After a copy the
 * button shows an `--ok` check for 1.2s and a live region announces it.
 */
export function CodeStageCard({ asset, isHero }: { asset: AssetDTO; isHero: boolean }) {
  const { lct } = useLibraryCraftT()
  const g = useGalleryT()
  const [copied, setCopied] = useState(false)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(
    () => () => {
      if (timerRef.current !== null) clearTimeout(timerRef.current)
    },
    [],
  )

  const language = asset.language || 'text'
  const lines = (asset.note || asset.excerpt || asset.summary || lct('card.emptySnippet'))
    .split('\n')
    .slice(0, isHero ? 11 : 7)

  const handleCopy = async (e: React.MouseEvent) => {
    e.stopPropagation()
    copyText(await resolveFullSource(asset))
    setCopied(true)
    if (timerRef.current !== null) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => setCopied(false), RESET_MS)
  }

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden bg-[var(--code-stage)] text-[var(--code-ink)]">
      <div className="flex min-w-0 items-center gap-1.5 px-2.5 pt-2 pr-10">
        <span
          aria-hidden="true"
          className="h-2 w-2 shrink-0 rounded-full"
          style={{ backgroundColor: languageSwatchHex(language) }}
        />
        <span className="shrink-0 font-mono text-[10px] uppercase tracking-wide text-[var(--code-ink)]/60">
          {language}
        </span>
        <span className="truncate text-[11.5px] font-medium text-[var(--code-ink)]">
          {asset.title || asset.id}
        </span>
      </div>

      <div className="weft-fade-bottom min-h-0 flex-1 overflow-hidden px-2.5 py-2 font-mono text-[10.5px]">
        {lines.map((line, idx) => (
          <div key={idx} className="flex gap-2 leading-[1.5]">
            <span className="w-4 shrink-0 select-none text-right text-[9.5px] tabular-nums text-[var(--code-ink)]/40">
              {idx + 1}
            </span>
            <span className={`min-w-0 flex-1 truncate ${syntaxClass(line)}`}>{line || ' '}</span>
          </div>
        ))}
      </div>

      <button
        type="button"
        aria-label={g('card.copySource')}
        title={g('card.copySource')}
        onClick={(e) => void handleCopy(e)}
        onKeyDown={(e) => e.stopPropagation()}
        className={`absolute right-1.5 top-1.5 z-10 flex h-11 w-11 cursor-pointer items-center justify-center rounded-full transition-all duration-[var(--dur-micro)] ease-[var(--ease-spring)] hover:bg-white/10 active:scale-95 md:h-7 md:w-7 md:opacity-0 md:focus-visible:opacity-100 md:group-hover:opacity-100 ${
          copied ? 'text-[var(--ok)] md:opacity-100' : 'text-[var(--code-ink)]/70'
        }`}
      >
        {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
      </button>
      <span role="status" aria-live="polite" className="sr-only">
        {copied ? g('card.sourceCopied') : ''}
      </span>
    </div>
  )
}
