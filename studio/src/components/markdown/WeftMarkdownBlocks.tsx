import { AlertTriangle, ChevronRight, Copy, Info, Lightbulb, ShieldAlert } from 'lucide-react'
import { useI18n } from '../../i18n'
import { useCraftT } from '../../i18n/craftCopy'
import { AssetPreviewCard, type AssetPreviewMeta } from './AssetRefChip'
import { MarkdownAudioEmbed } from './MarkdownAudioEmbed'
import { parseMarkdownBlocks, type CalloutKind, type MdBlock } from './markdownBlocks'
import { ALERT_META, type AlertKind, type NonAssetEntityKind } from './markdownTokens'
import { WeftMarkdownCodeBlock } from './WeftMarkdownCodeBlock'
import { renderInlineMarkdown, type InlineMarkdownHandlers } from './WeftMarkdownInline'

interface WeftMarkdownBlocksProps {
  blocks: MdBlock[]
  sectionByTitle: Map<string, { id: string; rawMarkdown: string }>
  assetTitleMap?: Record<string, string>
  assetMetaMap?: Record<string, AssetPreviewMeta>
  onVariableClick?: (varName: string) => void
  onAssetClick?: (assetId: string) => void
  onEntityClick?: (kind: NonAssetEntityKind, id: string) => void
  onTagClick?: (tag: string) => void
  onToggleTask?: (lineIndex: number, nextChecked: boolean) => void
  onCopySection: (raw: string) => void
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

const CALLOUT_STYLE: Record<CalloutKind, { border: string; bg: string; color: string }> = {
  note: { border: 'var(--signal-border)', bg: 'var(--signal-bg)', color: 'var(--signal)' },
  tip: { border: 'var(--ok-border)', bg: 'var(--ok-bg)', color: 'var(--ok)' },
  warn: { border: 'var(--star-border)', bg: 'var(--star-bg)', color: 'var(--star)' },
}

export function WeftMarkdownBlocks({
  blocks,
  sectionByTitle,
  assetTitleMap,
  assetMetaMap,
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

  const inlineHandlers: InlineMarkdownHandlers = {
    onVariableClick,
    onAssetClick,
    onEntityClick,
    onTagClick,
    assetTitleMap,
  }

  const renderNested = (body: string, nestedPrefix: string) => (
    <WeftMarkdownBlocks
      blocks={parseMarkdownBlocks(body, 1)}
      sectionByTitle={sectionByTitle}
      assetTitleMap={assetTitleMap}
      assetMetaMap={assetMetaMap}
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
              className="mb-3 flex flex-wrap items-center gap-1.5 rounded-[6px] border border-[var(--line)] bg-[var(--bg-canvas)] px-2.5 py-2"
            >
              {blk.entries.map((entry) => (
                <span
                  key={`${entry.key}-${entry.value}`}
                  className="inline-flex items-center gap-1 rounded-[4px] border border-[var(--line)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[11px]"
                >
                  <span className="font-mono text-[10px] text-[var(--ink-3)]">{entry.key}</span>
                  <span className="font-medium text-[var(--ink)]">{entry.value}</span>
                </span>
              ))}
            </div>
          )
        }

        if (blk.type === 'code') {
          return <WeftMarkdownCodeBlock key={k} code={blk.code} language={blk.language} />
        }

        if (blk.type === 'hr') return <hr key={k} />

        if (blk.type === 'asset_card') {
          const cardTitle = blk.label || assetTitleMap?.[blk.assetId]
          return (
            <MarkdownAudioEmbed
              key={k}
              assetId={blk.assetId}
              title={cardTitle}
              meta={assetMetaMap?.[blk.assetId]}
              onInspect={onAssetClick}
              fallback={
                <AssetPreviewCard
                  assetId={blk.assetId}
                  title={cardTitle}
                  meta={assetMetaMap?.[blk.assetId]}
                  onInspect={onAssetClick}
                />
              }
            />
          )
        }

        if (blk.type === 'callout') {
          const style = CALLOUT_STYLE[blk.kind]
          const defaultLabel =
            blk.kind === 'tip'
              ? ct('md.calloutTip')
              : blk.kind === 'warn'
                ? ct('md.calloutWarn')
                : ct('md.calloutNote')
          const CalloutIcon =
            blk.kind === 'tip' ? Lightbulb : blk.kind === 'warn' ? AlertTriangle : Info
          return (
            <div
              key={k}
              data-testid={`weft-callout-${blk.kind}`}
              className="my-2.5 rounded-[6px] border p-3 text-xs leading-relaxed"
              style={{ borderColor: style.border, backgroundColor: style.bg }}
            >
              <div
                className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold"
                style={{ color: style.color }}
              >
                <CalloutIcon className="h-3.5 w-3.5 shrink-0 stroke-[1.5]" />
                <span>{blk.title || defaultLabel}</span>
              </div>
              <div className="text-[var(--ink)]">{renderNested(blk.body, `${k}-c`)}</div>
            </div>
          )
        }

        if (blk.type === 'details') {
          return (
            <details
              key={k}
              data-testid="weft-md-details"
              className="group my-2.5 rounded-[6px] border border-[var(--line)] bg-[var(--bg-canvas)]"
            >
              <summary
                onClick={(e) => e.stopPropagation()}
                className="flex cursor-pointer list-none items-center gap-1.5 px-3 py-2 text-xs font-medium text-[var(--ink)] select-none"
              >
                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--ink-3)] transition-transform group-open:rotate-90" />
                <span>{renderInlineMarkdown(blk.summary, `${k}-sum`, inlineHandlers)}</span>
              </summary>
              <div className="border-t border-[var(--line)] px-3 py-2.5 text-xs">
                {renderNested(blk.body, `${k}-d`)}
              </div>
            </details>
          )
        }

        if (blk.type === 'heading') {
          const sec = sectionByTitle.get(blk.text)
          const inline = renderInlineMarkdown(blk.text, `${k}-h`, inlineHandlers)
          if (blk.level === 1) return <h1 key={k} id={sec?.id}>{inline}</h1>
          if (blk.level === 2) {
            return (
              <h2 key={k} id={sec?.id} className="group flex items-center justify-between gap-2">
                <span>{inline}</span>
                {sec && (
                  <button
                    type="button"
                    data-testid={`weft-copy-section-${sec.id}`}
                    title={t('markdown.copySection')}
                    onClick={(e) => {
                      e.stopPropagation()
                      onCopySection(sec.rawMarkdown)
                    }}
                    className="inline-flex shrink-0 items-center gap-1 rounded-[4px] border border-[var(--line)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[10px] font-normal text-[var(--ink-3)] opacity-0 transition-opacity hover:text-[var(--ink)] group-hover:opacity-100 cursor-pointer"
                  >
                    <Copy className="h-2.5 w-2.5" />
                    <span>{t('markdown.copySection')}</span>
                  </button>
                )}
              </h2>
            )
          }
          if (blk.level === 3) return <h3 key={k} id={sec?.id}>{inline}</h3>
          return <h4 key={k}>{inline}</h4>
        }

        if (blk.type === 'alert') {
          const meta = ALERT_META[blk.kind]
          const collapsible = blk.fold !== null
          const header = (
            <>
              {renderAlertIcon(blk.kind)}
              <span className="min-w-0 flex-1 truncate">
                {blk.title
                  ? renderInlineMarkdown(blk.title, `${k}-at`, inlineHandlers)
                  : isZh
                    ? meta.labelZh
                    : meta.labelEn}
              </span>
              {collapsible && (
                <ChevronRight className="h-3 w-3 shrink-0 transition-transform group-open:rotate-90" />
              )}
            </>
          )
          const headerClass = 'flex items-center gap-1.5 text-[11px] font-semibold tracking-wide'
          const body = blk.body.trim() ? (
            <div className="text-[var(--ink)] [&>p:first-child]:mt-0 [&>p:last-child]:mb-0">
              {renderNested(blk.body, `${k}-al`)}
            </div>
          ) : null
          const testId = `weft-alert-${blk.kind.toLowerCase()}`
          const style = { borderColor: meta.border, backgroundColor: meta.bg }
          if (!collapsible) {
            return (
              <div
                key={k}
                data-testid={testId}
                className="my-2.5 rounded-[6px] border p-2.5 text-xs leading-relaxed"
                style={style}
              >
                <div className={`${headerClass} ${body ? 'mb-1' : ''}`} style={{ color: meta.color }}>
                  {header}
                </div>
                {body}
              </div>
            )
          }
          return (
            <details
              key={k}
              open={blk.fold === 'open'}
              data-testid={testId}
              data-collapsible="true"
              className="group my-2.5 rounded-[6px] border text-xs leading-relaxed"
              style={style}
            >
              <summary
                title={t('mdx.calloutToggle')}
                onClick={(e) => e.stopPropagation()}
                className={`${headerClass} cursor-pointer list-none p-2.5 select-none`}
                style={{ color: meta.color }}
              >
                {header}
              </summary>
              {body && <div className="px-2.5 pb-2.5">{body}</div>}
            </details>
          )
        }

        if (blk.type === 'blockquote') {
          return (
            <blockquote key={k}>
              {renderInlineMarkdown(blk.text, `${k}-bq`, inlineHandlers)}
            </blockquote>
          )
        }

        if (blk.type === 'table') {
          return (
            <table key={k}>
              <thead>
                <tr>
                  {blk.headers.map((h, hIdx) => (
                    <th key={hIdx}>
                      {renderInlineMarkdown(h, `${k}-th-${hIdx}`, inlineHandlers)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {blk.rows.map((row, rIdx) => (
                  <tr key={rIdx}>
                    {row.map((cell, cIdx) => (
                      <td key={cIdx}>
                        {renderInlineMarkdown(cell, `${k}-td-${rIdx}-${cIdx}`, inlineHandlers)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          )
        }

        if (blk.type === 'list') {
          const ListTag = blk.ordered ? 'ol' : 'ul'
          return (
            <ListTag key={k}>
              {blk.items.map((item, iIdx) => (
                <li
                  key={iIdx}
                  className={item.checked !== undefined ? 'task-list-item flex items-center gap-2' : undefined}
                >
                  {item.checked !== undefined && (
                    <input
                      type="checkbox"
                      data-testid={`weft-task-checkbox-${item.lineIndex}`}
                      checked={item.checked}
                      readOnly={!onToggleTask}
                      onClick={(e) => e.stopPropagation()}
                      onChange={
                        onToggleTask
                          ? () => onToggleTask(item.lineIndex, !item.checked)
                          : undefined
                      }
                      className={`h-3.5 w-3.5 rounded-[3px] accent-[var(--signal)] ${
                        onToggleTask ? 'cursor-pointer' : ''
                      }`}
                    />
                  )}
                  <span className={item.checked ? 'text-[var(--ink-3)] line-through' : undefined}>
                    {renderInlineMarkdown(item.text, `${k}-li-${iIdx}`, inlineHandlers)}
                  </span>
                </li>
              ))}
            </ListTag>
          )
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
