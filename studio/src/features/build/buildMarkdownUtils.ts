import { formatTagLabel } from '../../api/endpoints/vault'
import type { AssetDTO, ProjectAssetLinkDTO } from '../../api/types.gen'
import type { AssetPreviewMeta } from '../../components/markdown/AssetRefChip'
import { pictureUrl } from '../vault/media/mediaKind'

export type MarkdownInsertAction =
  | 'h1'
  | 'h2'
  | 'bold'
  | 'code'
  | 'checklist'
  | 'callout'
  | 'collapse'

export interface FormatSampleLabels {
  heading: string
  bold: string
  task: string
  tip: string
  collapseTitle: string
  collapseBody: string
}

export function applyMarkdownSnippet(
  value: string,
  selStart: number,
  selEnd: number,
  snippet: string,
  cursorStartOffset: number,
  cursorEndOffset: number,
): { nextValue: string; nextStart: number; nextEnd: number } {
  const before = value.slice(0, selStart)
  const after = value.slice(selEnd)
  return {
    nextValue: `${before}${snippet}${after}`,
    nextStart: before.length + cursorStartOffset,
    nextEnd: before.length + cursorEndOffset,
  }
}

export function buildFormatSnippet(
  action: MarkdownInsertAction,
  selected: string,
  needsBreak: boolean,
  samples: FormatSampleLabels,
): { snippet: string; selectFrom: number; selectTo: number } {
  const nl = needsBreak ? '\n' : ''
  if (action === 'h1') {
    const body = selected || samples.heading
    return {
      snippet: `${nl}# ${body}\n`,
      selectFrom: nl.length + 2,
      selectTo: nl.length + 2 + body.length,
    }
  }
  if (action === 'h2') {
    const body = selected || samples.heading
    return {
      snippet: `${nl}## ${body}\n`,
      selectFrom: nl.length + 3,
      selectTo: nl.length + 3 + body.length,
    }
  }
  if (action === 'bold') {
    const body = selected || samples.bold
    return { snippet: `**${body}**`, selectFrom: 2, selectTo: 2 + body.length }
  }
  if (action === 'code') {
    if (selected && !selected.includes('\n')) {
      return { snippet: `\`${selected}\``, selectFrom: 1, selectTo: 1 + selected.length }
    }
    const body = selected || 'const weft = true'
    const prefixLen = nl.length + 6
    return {
      snippet: `${nl}\`\`\`ts\n${body}\n\`\`\`\n`,
      selectFrom: prefixLen,
      selectTo: prefixLen + body.length,
    }
  }
  if (action === 'checklist') {
    const body = selected || samples.task
    return {
      snippet: `${nl}- [ ] ${body}\n`,
      selectFrom: nl.length + 6,
      selectTo: nl.length + 6 + body.length,
    }
  }
  if (action === 'callout') {
    const body = selected || samples.tip
    const prefixLen = nl.length + 7
    return {
      snippet: `${nl}:::tip\n${body}\n:::\n`,
      selectFrom: prefixLen,
      selectTo: prefixLen + body.length,
    }
  }
  const body = selected || samples.collapseBody
  const prefix = `${nl}<details>\n<summary>${samples.collapseTitle}</summary>\n\n`
  return {
    snippet: `${prefix}${body}\n</details>\n`,
    selectFrom: prefix.length,
    selectTo: prefix.length + body.length,
  }
}

export function buildProjectAssetMaps(
  vaultAssets: AssetDTO[],
  projectAssets: ProjectAssetLinkDTO[],
): {
  assetTitleMap: Record<string, string>
  assetMetaMap: Record<string, AssetPreviewMeta>
} {
  const assetTitleMap: Record<string, string> = {}
  const assetMetaMap: Record<string, AssetPreviewMeta> = {}
  for (const a of vaultAssets) {
    if (a.title) assetTitleMap[a.id] = a.title
    assetMetaMap[a.id] = toAssetMeta(a)
  }
  for (const link of projectAssets) {
    const a = link.asset
    if (a?.title) assetTitleMap[link.asset_id] = a.title
    if (a) assetMetaMap[link.asset_id] = toAssetMeta(a)
  }
  return { assetTitleMap, assetMetaMap }
}

/** Preview metadata for inline chips, hover cards and bookmark blocks. */
export function toAssetMeta(a: AssetDTO): AssetPreviewMeta {
  return {
    title: a.title,
    media_kind: a.blob?.media_kind,
    tags: (a.tags ?? []).map(formatTagLabel),
    thumb_url: pictureUrl(a),
    summary: a.summary,
    source_type: a.source_type,
    source_url: a.source_url,
    excerpt: a.excerpt,
    preview_url: pictureUrl(a, 'preview1024'),
    width: a.blob?.width,
    height: a.blob?.height,
    duration_ms: a.blob?.duration_ms,
  }
}

export function downloadMarkdownFile(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename.endsWith('.md') ? filename : `${filename}.md`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}
