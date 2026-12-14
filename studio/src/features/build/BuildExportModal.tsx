import { useState } from 'react'
import { Check, ClipboardCopy, Download, FileCode, FileText, ListTree, Share2, X } from 'lucide-react'
import { computeMarkdownStats, parseMarkdownBlocks } from '../../components/markdown/markdownBlocks'
import { extractMarkdownSections } from '../../components/markdown/markdownTokens'
import { sanitizeHtmlMarkup } from '../../components/markdown/svgSanitizer'
import { findFrontmatterEnd } from '../../components/markdown/yamlFrontmatter'
import { host } from '../../host'
import { useM20EditorT } from '../../i18n/m20EditorCopy'
import { useUIStore } from '../../state/ui'

export function stripYamlFrontmatter(markdown: string): string {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n')
  const end = findFrontmatterEnd(lines)
  if (end === -1) return markdown
  return lines.slice(end + 1).join('\n').replace(/^\n+/, '')
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

export function markdownToExportHtmlFragment(markdown: string): string {
  const blocks = parseMarkdownBlocks(stripYamlFrontmatter(markdown))
  const parts: string[] = []
  for (const b of blocks) {
    if (b.type === 'heading') {
      parts.push(`<h${b.level}>${escapeHtml(b.text)}</h${b.level}>`)
    } else if (b.type === 'code') {
      parts.push(`<pre><code>${escapeHtml(b.code)}</code></pre>`)
    } else if (b.type === 'blockquote') {
      parts.push(`<blockquote>${escapeHtml(b.text)}</blockquote>`)
    } else if (b.type === 'hr') {
      parts.push('<hr />')
    } else if (b.type === 'list') {
      const tag = b.ordered ? 'ol' : 'ul'
      const lis = b.items.map((it) => `<li>${it.checked !== undefined ? (it.checked ? '[x] ' : '[ ] ') : ''}${escapeHtml(it.text)}</li>`).join('')
      parts.push(`<${tag}>${lis}</${tag}>`)
    } else if (b.type === 'table') {
      const ths = b.headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('')
      const trs = b.rows.map((r) => `<tr>${r.map((c) => `<td>${escapeHtml(c)}</td>`).join('')}</tr>`).join('')
      parts.push(`<table><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table>`)
    } else if (b.type === 'paragraph') {
      parts.push(`<p>${escapeHtml(b.text)}</p>`)
    }
  }
  return sanitizeHtmlMarkup(parts.join('\n'))
}

export function buildStandaloneHtmlDocument(title: string, markdown: string): string {
  const body = markdownToExportHtmlFragment(markdown)
  const css =
    'body{max-width:740px;margin:40px auto;padding:0 20px;font:16px/1.7 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"PingFang SC","Noto Sans SC",sans-serif;color:#1c1917;background:#fafaf9}' +
    'h1,h2,h3,h4{line-height:1.3;margin-top:1.5em}pre{background:#f1f0ee;padding:12px;border-radius:8px;overflow:auto}table{border-collapse:collapse;width:100%}th,td{border:1px solid #d6d3d1;padding:6px 10px;text-align:left}blockquote{border-left:3px solid #a8a29e;margin:1em 0;padding-left:14px;color:#57534e}'
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title><style>${css}</style></head><body><h1>${escapeHtml(title)}</h1>${body}</body></html>`
}

export function buildOutlineSummaryText(title: string, markdown: string): string {
  const headings = extractMarkdownSections(markdown)
  const stats = computeMarkdownStats(markdown)
  const lines = [
    title,
    '='.repeat(Math.max(4, Math.min(40, title.length))),
    `Units: ${stats.totalUnits} | Reading: ${stats.readingMinutes} min | Tasks: ${stats.tasksDone}/${stats.tasksTotal}`,
    '',
    ...headings.map((h) => `${'  '.repeat(Math.max(0, h.level - 1))}- ${h.title}`),
  ]
  return lines.join('\n')
}

function triggerDownload(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

interface BuildExportModalProps {
  open: boolean
  title: string
  slug: string
  markdown: string
  onOpenShare?: () => void
  onClose: () => void
}

export function BuildExportModal({
  open,
  title,
  slug,
  markdown,
  onOpenShare,
  onClose,
}: BuildExportModalProps) {
  const mt = useM20EditorT()
  const pushToast = useUIStore((s) => s.pushToast)
  const [includeFrontmatter, setIncludeFrontmatter] = useState(true)
  const [copiedRich, setCopiedRich] = useState(false)

  if (!open) return null
  const safeName = (slug || title || 'document').replace(/[^a-zA-Z0-9_\u4e00-\u9fff-]+/g, '-').toLowerCase()

  const handleCopyRich = async () => {
    const html = markdownToExportHtmlFragment(markdown)
    const plain = stripYamlFrontmatter(markdown)
    try {
      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
        await navigator.clipboard.write([
          new ClipboardItem({
            'text/html': new Blob([html], { type: 'text/html' }),
            'text/plain': new Blob([plain], { type: 'text/plain' }),
          }),
        ])
      } else {
        await host.copyText(plain)
      }
      setCopiedRich(true)
      setTimeout(() => setCopiedRich(false), 1500)
      pushToast({ tone: 'success', title: mt('export.copied') })
    } catch (richCopyError) {
      try {
        await host.copyText(plain)
        pushToast({ tone: 'success', title: mt('export.copied') })
      } catch (plainCopyError) {
        pushToast({
          tone: 'error',
          title: plainCopyError instanceof Error ? plainCopyError.message : String(richCopyError),
        })
      }
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={mt('export.title')}
      data-testid="build-export-modal"
      onKeyDown={(e) => e.key === 'Escape' && onClose()}
      className="fixed inset-0 z-[var(--z-modal)] flex items-center justify-center bg-black/35 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-[14px] border border-[var(--line-strong)] bg-[var(--bg-surface)] p-4 shadow-[var(--shadow-float)]"
      >
        <div className="mb-3 flex items-start justify-between gap-2">
          <div>
            <h2 className="text-[14px] font-semibold text-[var(--ink)]">{mt('export.title')}</h2>
            <p className="text-[11px] text-[var(--ink-3)]">{mt('export.subtitle')}</p>
          </div>
          <button
            type="button"
            data-testid="build-export-close"
            aria-label={mt('export.close')}
            onClick={onClose}
            className="flex h-7 w-7 items-center justify-center rounded-[7px] text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <label className="mb-3 flex cursor-pointer items-center gap-2 rounded-[8px] border border-[var(--line)] bg-[var(--bg-well)] px-2.5 py-2 text-[12px] text-[var(--ink-2)]">
          <input
            type="checkbox"
            data-testid="build-export-include-fm"
            checked={includeFrontmatter}
            onChange={(e) => setIncludeFrontmatter(e.target.checked)}
            className="h-3.5 w-3.5 rounded-[3px] accent-[var(--signal)]"
          />
          <span>{mt('export.includeFrontmatter')}</span>
        </label>

        <div className="space-y-2">
          {onOpenShare && (
            <ExportRow
              icon={<Share2 className="h-4 w-4 text-[var(--signal)]" />}
              label="只读分享链接"
              desc="生成免登录局域网阅读链接与二维码"
              btnLabel="分享"
              testId="build-export-open-share"
              onClick={() => {
                onClose()
                onOpenShare()
              }}
            />
          )}
          <ExportRow
            icon={<FileText className="h-4 w-4 text-[var(--signal)]" />}
            label={mt('export.mdLabel')}
            desc={mt('export.mdDesc')}
            btnLabel={mt('export.downloadBtn')}
            testId="build-export-download-md"
            onClick={() => {
              const body = includeFrontmatter ? markdown : stripYamlFrontmatter(markdown)
              triggerDownload(`${safeName}.md`, body, 'text/markdown;charset=utf-8')
              pushToast({ tone: 'success', title: mt('export.downloaded') })
            }}
          />
          <ExportRow
            icon={<FileCode className="h-4 w-4 text-[var(--ok)]" />}
            label={mt('export.htmlLabel')}
            desc={mt('export.htmlDesc')}
            btnLabel={mt('export.downloadBtn')}
            testId="build-export-download-html"
            onClick={() => {
              const html = buildStandaloneHtmlDocument(title, markdown)
              triggerDownload(`${safeName}.html`, html, 'text/html;charset=utf-8')
              pushToast({ tone: 'success', title: mt('export.downloaded') })
            }}
          />
          <ExportRow
            icon={<ListTree className="h-4 w-4 text-[var(--star)]" />}
            label={mt('export.outlineLabel')}
            desc={mt('export.outlineDesc')}
            btnLabel={mt('export.downloadBtn')}
            testId="build-export-download-outline"
            onClick={() => {
              const txt = buildOutlineSummaryText(title, markdown)
              triggerDownload(`${safeName}-outline.txt`, txt, 'text/plain;charset=utf-8')
              pushToast({ tone: 'success', title: mt('export.downloaded') })
            }}
          />
          <ExportRow
            icon={copiedRich ? <Check className="h-4 w-4 text-[var(--ok)]" /> : <ClipboardCopy className="h-4 w-4 text-[var(--ink-2)]" />}
            label={mt('export.richCopyLabel')}
            desc={mt('export.richCopyDesc')}
            btnLabel={copiedRich ? mt('export.copied') : mt('export.copyBtn')}
            testId="build-export-copy-rich"
            onClick={() => void handleCopyRich()}
          />
        </div>
      </div>
    </div>
  )
}

function ExportRow({
  icon,
  label,
  desc,
  btnLabel,
  testId,
  onClick,
}: {
  icon: React.ReactNode
  label: string
  desc: string
  btnLabel: string
  testId: string
  onClick: () => void
}) {
  return (
    <div className="flex items-center justify-between gap-2 rounded-[10px] border border-[var(--line)] bg-[var(--bg-canvas)] px-3 py-2">
      <div className="flex min-w-0 items-center gap-2.5">
        <span className="shrink-0">{icon}</span>
        <div className="min-w-0">
          <div className="truncate text-[12px] font-medium text-[var(--ink)]">{label}</div>
          <div className="truncate text-[10.5px] text-[var(--ink-3)]">{desc}</div>
        </div>
      </div>
      <button
        type="button"
        data-testid={testId}
        onClick={onClick}
        className="inline-flex h-7 shrink-0 items-center gap-1 rounded-[7px] border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 text-[11px] font-medium text-[var(--ink)] hover:bg-[var(--bg-hover)] cursor-pointer"
      >
        <Download className="h-3 w-3" />
        <span>{btnLabel}</span>
      </button>
    </div>
  )
}
