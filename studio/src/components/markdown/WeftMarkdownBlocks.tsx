import { useMemo } from 'react'
import { AlertTriangle, ChevronRight, Copy, Info, Lightbulb, ShieldAlert } from 'lucide-react'
import { useI18n } from '../../i18n'
import { useCraftT } from '../../i18n/craftCopy'
import { AssetPreviewCard, type AssetPreviewMeta } from './AssetRefChip'
import { BookmarkBlock } from './BookmarkBlock'
import { CalloutShell, type CalloutTone } from './CalloutShell'
import { MarkdownAudioEmbed } from './MarkdownAudioEmbed'
import { MarkdownFootnotesBlock, type FootnoteItem } from './MarkdownFootnotesBlock'
import { isGenerativeFence, MarkdownGenerativeUiBlock } from './MarkdownGenerativeUiBlock'
import { MarkdownMath } from './MarkdownMath'
import { MarkdownSvgBlock } from './MarkdownSvgBlock'
import { MarkdownListBlock } from './MarkdownListBlock'
import { MarkdownTableBlock } from './MarkdownTableBlock'
import { MarkdownTocBlock, type TocHeading } from './MarkdownTocBlock'
import { MarkdownVideoEmbed } from './MarkdownVideoEmbed'
import { parseMarkdownBlocks, type CalloutKind, type MdBlock } from './markdownBlocks'
import {
  ALERT_META,
  resolveBlockHeadingIds,
  slugifyHeading,
  type AlertKind,
  type NonAssetEntityKind,
} from './markdownTokens'
import { WeftMarkdownCodeBlock } from './WeftMarkdownCodeBlock'
import { renderInlineMarkdown, type InlineMarkdownHandlers } from './WeftMarkdownInline'

interface WeftMarkdownBlocksProps {
  blocks: MdBlock[]
  foldTitle?: boolean
  sectionByTitle: Map<string, { id: string; rawMarkdown: string }>
  documentHeadings?: TocHeading[]
  lineOffset?: number
  assetTitleMap?: Record<string, string>
  assetMetaMap?: Record<string, AssetPreviewMeta>
  footnoteDefinitions?: Record<string, string>
  footnotesEditable?: boolean
  onUpdateFootnote?: (index: number, next: FootnoteItem) => void
  onAddFootnote?: (next: FootnoteItem) => void
  onDeleteFootnote?: (index: number) => void
  onVariableClick?: (varName: string) => void
  onAssetClick?: (assetId: string) => void
  onEntityClick?: (kind: NonAssetEntityKind, id: string) => void
  onTagClick?: (tag: string) => void
  onToggleTask?: (lineIndex: number, nextChecked: boolean) => void
  onCopySection?: (raw: string) => void
  keyPrefix?: string
}

function renderAlertIcon(kind: AlertKind) {
  switch (kind) {
    case 'TIP':
      return <Lightbulb className="h-3.5 w-3.5 shrink-0 stroke-[1.5]" />
    case 'WARNING':
      return <AlertTriangle className="h-3.5 w-3.5 shrink-0 stroke-[1.5]" />
    case 'CAUTION':
    case 'IMPORTANT':
      return <ShieldAlert className="h-3.5 w-3.5 shrink-0 stroke-[1.5]" />
    default:
      return <Info className="h-3.5 w-3.5 shrink-0 stroke-[1.5]" />
  }
}

const CALLOUT_TONE: Record<CalloutKind, CalloutTone> = { note: 'note', tip: 'tip', warn: 'warn' }
const ALERT_TONE: Record<AlertKind, CalloutTone> = {
  NOTE: 'note',
  TIP: 'tip',
  IMPORTANT: 'important',
  WARNING: 'warning',
  CAUTION: 'caution',
}

function isWebClip(meta: AssetPreviewMeta | undefined): boolean {
  return meta?.source_type === 'web' || (meta?.source_type === undefined && Boolean(meta?.source_url))
}

export function WeftMarkdownBlocks({
  blocks,
  foldTitle,
  sectionByTitle,
  documentHeadings,
  lineOffset,
  assetTitleMap,
  assetMetaMap,
  footnoteDefinitions,
  footnotesEditable = false,
  onUpdateFootnote,
  onAddFootnote,
  onDeleteFootnote,
  onVariableClick,
  onAssetClick,
  onEntityClick,
  onTagClick,
  onToggleTask,
  onCopySection,
  keyPrefix = 'blk',
}: WeftMarkdownBlocksProps) {
  const { locale, t } = useI18n()
  const { ct } = useCraftT()
  const isZh = locale === 'zh-CN'

  const resolvedHeadingIds = useMemo(
    () => resolveBlockHeadingIds(blocks, documentHeadings, lineOffset, sectionByTitle),
    [blocks, documentHeadings, lineOffset, sectionByTitle],
  )

  const inlineHandlers: InlineMarkdownHandlers = {
    onVariableClick,
    onAssetClick,
    onEntityClick,
    onTagClick,
    assetTitleMap,
    assetMetaMap,
    footnoteDefinitions,
  }

  const renderNested = (body: string, nestedPrefix: string) => (
    <WeftMarkdownBlocks
      blocks={parseMarkdownBlocks(body, 1)}
      sectionByTitle={sectionByTitle}
      assetTitleMap={assetTitleMap}
      assetMetaMap={assetMetaMap}
      footnoteDefinitions={footnoteDefinitions}
      onVariableClick={onVariableClick}
      onAssetClick={onAssetClick}
      onEntityClick={onEntityClick}
      onTagClick={onTagClick}
      onCopySection={onCopySection}
      keyPrefix={nestedPrefix}
    />
  )

  return (
    <>
      {blocks.map((blk, bIdx) => {
        const k = `${keyPrefix}-${bIdx}`

        if (blk.type === 'frontmatter') {
          return (
            <div
              key={k}
              data-testid="weft-md-frontmatter"
              className="weft-frontmatter-card mb-3 flex flex-wrap gap-x-4 gap-y-1 text-[13px]"
            >
              {blk.entries.map((entry) => (
                <span
                  key={`${entry.key}-${entry.value}`}
                  className="inline-flex gap-1.5"
                >
                  <span className="text-[var(--ink-3)]">{entry.key}</span>
                  <span className="text-[var(--ink)]">{entry.value}</span>
                </span>
              ))}
            </div>
          )
        }

        if (blk.type === 'code') {
          // Agent-authored visuals are drawn, not shown as code: sanitized SVG, declarative cards, sandboxed HTML.
          const lang = blk.language.trim().toLowerCase()
          if (lang === 'svg' || lang === 'weft-svg') return <MarkdownSvgBlock key={k} code={blk.code} />
          if (isGenerativeFence(lang)) {
            return <MarkdownGenerativeUiBlock key={k} kind={lang} code={blk.code} sourceLine={blk.sourceLine} unclosed={Boolean(blk.unclosed)} />
          }
          return <WeftMarkdownCodeBlock key={k} code={blk.code} language={blk.language} />
        }

        if (blk.type === 'mdx_ui') {
          return <MarkdownGenerativeUiBlock key={k} kind="mdx-ui" code={blk.source} sourceLine={blk.sourceLine} unclosed={Boolean(blk.unclosed)} />
        }

        if (blk.type === 'hr') return <hr key={k} />

        if (blk.type === 'math') return <MarkdownMath key={k} formula={blk.formula} display />

        if (blk.type === 'asset_card') {
          const meta = assetMetaMap?.[blk.assetId]
          const cardTitle = blk.label || assetTitleMap?.[blk.assetId]
          if (isWebClip(meta)) {
            return <BookmarkBlock key={k} assetId={blk.assetId} title={cardTitle} meta={meta} onInspect={onAssetClick} />
          }
          // video → audio → plain preview card. Each embed decides from the known meta (or one cached asset
          // lookup, shared by key) and hands anything that is not its kind to the next.
          const preview = <AssetPreviewCard assetId={blk.assetId} title={cardTitle} meta={meta} onInspect={onAssetClick} />
          return (
            <MarkdownVideoEmbed
              key={k}
              assetId={blk.assetId}
              title={cardTitle}
              meta={meta}
              onInspect={onAssetClick}
              fallback={
                <MarkdownAudioEmbed assetId={blk.assetId} title={cardTitle} meta={meta} onInspect={onAssetClick} fallback={preview} />
              }
            />
          )
        }

        if (blk.type === 'callout') {
          const tone = CALLOUT_TONE[blk.kind]
          const defaultLabel = blk.kind === 'tip' ? ct('md.calloutTip') : blk.kind === 'warn' ? ct('md.calloutWarn') : ct('md.calloutNote')
          const Icon = blk.kind === 'tip' ? Lightbulb : blk.kind === 'warn' ? AlertTriangle : Info
          return (
            <CalloutShell
              key={k}
              tone={tone}
              fold={null}
              testId={`weft-callout-${blk.kind}`}
              label={blk.title || defaultLabel}
              icon={<Icon className="h-3.5 w-3.5 shrink-0 stroke-[1.5]" />}
              body={renderNested(blk.body, `${k}-c`)}
            />
          )
        }

        if (blk.type === 'details') {
          return (
            <details
              key={k}
              data-testid="weft-md-details"
              className="weft-md-details group"
            >
              <summary
                onClick={(e) => e.stopPropagation()}
                className="flex cursor-pointer list-none items-center gap-1.5 font-medium select-none [&::-webkit-details-marker]:hidden"
              >
                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--ink-3)] transition-transform group-open:rotate-90" />
                <span>{renderInlineMarkdown(blk.summary, `${k}-sum`, inlineHandlers)}</span>
              </summary>
              <div className="pl-5">
                {renderNested(blk.body, `${k}-d`)}
              </div>
            </details>
          )
        }

        if (blk.type === 'heading') {
          const sec = sectionByTitle.get(blk.text)
          const headingId = resolvedHeadingIds.get(bIdx) ?? sec?.id
          if (foldTitle && blk.level === 1 && bIdx === (blocks[0]?.type === 'frontmatter' ? 1 : 0)) {
            return <span key={k} id={headingId} aria-hidden="true" className="sr-only" />
          }
          const inline = renderInlineMarkdown(blk.text, `${k}-h`, inlineHandlers)
          if (blk.level === 1) return <h1 key={k} id={headingId}>{inline}</h1>
          if (blk.level === 2) {
            return (
              <h2 key={k} id={headingId} className="group flex items-center justify-between gap-2">
                <span>{inline}</span>
                {sec && onCopySection && (
                  <button
                    type="button"
                    data-testid={`weft-copy-section-${headingId ?? sec.id}`}
                    title={t('markdown.copySection')}
                    onClick={(e) => {
                      e.stopPropagation()
                      onCopySection(sec.rawMarkdown)
                    }}
                    className="weft-tool !h-[26px] !px-2 !font-sans !text-[12px] !tracking-normal opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                  >
                    <Copy size={13} />{t('markdown.copySection')}
                  </button>
                )}
              </h2>
            )
          }
          if (blk.level === 3) return <h3 key={k} id={headingId}>{inline}</h3>
          return <h4 key={k} id={headingId}>{inline}</h4>
        }

        if (blk.type === 'alert') {
          const meta = ALERT_META[blk.kind]
          const body = blk.body.trim() ? (
            renderNested(blk.body, `${k}-al`)
          ) : null
          return (
            <CalloutShell
              key={k}
              tone={ALERT_TONE[blk.kind]}
              fold={blk.fold}
              testId={`weft-alert-${blk.kind.toLowerCase()}`}
              label={blk.title ? renderInlineMarkdown(blk.title, `${k}-at`, inlineHandlers) : isZh ? meta.labelZh : meta.labelEn}
              icon={renderAlertIcon(blk.kind)}
              body={body}
              bodyClassName="empty:hidden"
            />
          )
        }

        if (blk.type === 'blockquote') {
          return (
            <blockquote
              key={k}
              data-testid="weft-md-quote-card"
              className="weft-pull-quote"
            >
              {renderInlineMarkdown(blk.text, `${k}-bq`, inlineHandlers)}
            </blockquote>
          )
        }

        if (blk.type === 'toc') {
          const tocHeadings =
            documentHeadings ??
            blocks
              .filter((b): b is Extract<MdBlock, { type: 'heading' }> => b.type === 'heading')
              .map((h, hIdx) => ({
                id: sectionByTitle.get(h.text)?.id ?? slugifyHeading(h.text, hIdx),
                level: h.level,
                title: h.text,
              }))
          return <MarkdownTocBlock key={k} headings={tocHeadings} />
        }

        if (blk.type === 'footnotes') {
          return (
            <MarkdownFootnotesBlock
              key={k}
              items={blk.items}
              renderInline={(txt, prefix) => renderInlineMarkdown(txt, prefix, inlineHandlers)}
              editable={footnotesEditable}
              onUpdateFootnote={onUpdateFootnote}
              onAddFootnote={onAddFootnote}
              onDeleteFootnote={onDeleteFootnote}
            />
          )
        }

        if (blk.type === 'table') {
          return (
            <MarkdownTableBlock
              key={k}
              headers={blk.headers}
              rows={blk.rows}
              aligns={blk.aligns}
              renderInline={(txt, prefix) => renderInlineMarkdown(txt, prefix, inlineHandlers)}
            />
          )
        }

        if (blk.type === 'list') {
          return <MarkdownListBlock key={k} ordered={blk.ordered} start={blk.start} items={blk.items} renderInline={(txt, prefix) => renderInlineMarkdown(txt, `${k}-${prefix}`, inlineHandlers)} onToggleTask={onToggleTask} />
        }

        return (
          <p key={k}>
            {renderInlineMarkdown(blk.text, `${k}-p`, inlineHandlers)}
          </p>
        )
      })}
    </>
  )
}
