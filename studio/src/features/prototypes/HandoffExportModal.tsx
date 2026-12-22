import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Check, Copy, Download, FileCode2 } from 'lucide-react'
import { exportPrototypeHandoff } from '../../api/endpoints/prototypes'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { host } from '../../host'
import { useI18nStore } from '../../i18n'
import { useProtoPlaybookT } from '../../i18n/protoPlaybookCopy'

function sanitizeFilename(raw: string): string {
  const base = raw
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5_-]+/gi, '-')
    .replace(/^-+|-+$/g, '')
  return base || 'weft-prototype'
}

function buildFallbackStandaloneHTML(title: string, rawHtml: string, tokensCss?: string): string {
  const trimmed = rawHtml.trim()
  const tokenStyle = tokensCss ? `<style data-weft-tokens="1">\n${tokensCss}\n</style>` : ''
  if (/<html[\s>]/i.test(trimmed) || /<!doctype/i.test(trimmed)) {
    if (tokenStyle && /<head[^>]*>/i.test(trimmed)) {
      return trimmed.replace(/<head[^>]*>/i, (m) => `${m}\n${tokenStyle}`)
    }
    return trimmed
  }
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${title}</title>
  ${tokenStyle}
</head>
<body>
${trimmed}
</body>
</html>`
}

export function HandoffExportModal({
  open,
  prototypeId,
  activeScreenSlug,
  activeScreenHtml,
  tokensCss,
  onClose,
}: {
  open: boolean
  prototypeId: string
  activeScreenSlug?: string
  activeScreenHtml?: string
  tokensCss?: string
  onClose: () => void
}) {
  const t = useProtoPlaybookT()
  const locale = useI18nStore((s) => s.locale)
  const isZh = locale === 'zh-CN'
  const [activeFile, setActiveFile] = useState('')
  const [copied, setCopied] = useState(false)
  const [downloaded, setDownloaded] = useState(false)

  const { data, isLoading } = useQuery({
    queryKey: ['prototype-handoff', prototypeId],
    queryFn: () => exportPrototypeHandoff(prototypeId),
    enabled: open && Boolean(prototypeId),
  })

  const fileNames = Object.keys(data?.files ?? {}).sort()

  const resolvedActiveFile =
    activeFile && data?.files?.[activeFile]
      ? activeFile
      : fileNames.includes('PROTOTYPE.md')
        ? 'PROTOTYPE.md'
        : (fileNames[0] ?? '')
  const content = resolvedActiveFile ? (data?.files?.[resolvedActiveFile] ?? '') : ''

  const resolveStandaloneHtml = (): { filename: string; html: string } | null => {
    const files = data?.files ?? {}
    if (resolvedActiveFile.endsWith('.html') && files[resolvedActiveFile]) {
      const base = resolvedActiveFile.split('/').pop() || 'prototype.html'
      return { filename: base, html: files[resolvedActiveFile] }
    }
    if (activeScreenSlug) {
      const matched = fileNames.find(
        (name) => name.endsWith(`-${activeScreenSlug}.html`) || name.endsWith(`/${activeScreenSlug}.html`),
      )
      if (matched && files[matched]) {
        return { filename: matched.split('/').pop() || `${activeScreenSlug}.html`, html: files[matched] }
      }
    }
    const firstHtml = fileNames.find((name) => name.endsWith('.html'))
    if (firstHtml && files[firstHtml]) {
      return { filename: firstHtml.split('/').pop() || 'prototype.html', html: files[firstHtml] }
    }
    if (activeScreenHtml) {
      const title = data?.title || activeScreenSlug || 'Weft Prototype'
      return {
        filename: `${sanitizeFilename(activeScreenSlug || title)}.html`,
        html: buildFallbackStandaloneHTML(title, activeScreenHtml, tokensCss || files['tokens.css']),
      }
    }
    return null
  }

  const standaloneTarget = resolveStandaloneHtml()

  const handleCopy = async () => {
    if (!content) return
    await host.copyText(content).catch(() => {})
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  const handleDownloadHtml = () => {
    if (!standaloneTarget) return
    const blob = new Blob([standaloneTarget.html], { type: 'text/html;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = standaloneTarget.filename
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
    setDownloaded(true)
    setTimeout(() => setDownloaded(false), 1800)
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('proto.handoffTitle')}
      subtitle={data?.title}
      widthClass="max-w-3xl"
    >
      {isLoading ? (
        <div className="py-10 text-center text-xs text-[var(--ink-3)]">Building bundle…</div>
      ) : (
        <div data-testid="proto-handoff-modal" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {fileNames.map((name) => (
                <button
                  key={name}
                  type="button"
                  data-testid={`handoff-file-${name}`}
                  onClick={() => setActiveFile(name)}
                  className={`inline-flex items-center gap-1 rounded-[7px] border px-2 py-1 font-mono text-[11px] transition-colors cursor-pointer ${
                    resolvedActiveFile === name
                      ? 'border-[var(--signal-border)] bg-[var(--signal-bg)] text-[var(--signal)] font-medium'
                      : 'border-[var(--line)] bg-[var(--bg-surface)] text-[var(--ink-2)] hover:text-[var(--ink)]'
                  }`}
                >
                  <FileCode2 className="h-3 w-3" />
                  <span>{name}</span>
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5">
              <Button
                size="xs"
                variant="secondary"
                disabled={!standaloneTarget}
                data-testid="proto-download-html-btn"
                onClick={handleDownloadHtml}
              >
                {downloaded ? <Check className="h-3 w-3 text-[var(--ok)]" /> : <Download className="h-3 w-3" />}
                <span>
                  {downloaded
                    ? isZh
                      ? '已下载 HTML'
                      : 'Downloaded'
                    : isZh
                      ? '下载独立 HTML 原型 (.html)'
                      : 'Download Standalone HTML (.html)'}
                </span>
              </Button>

              <Button size="xs" variant="primary" data-testid="handoff-copy-btn" onClick={handleCopy}>
                {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                <span>{copied ? t('proto.copied') : t('proto.copyFile')}</span>
              </Button>
            </div>
          </div>

          <pre className="max-h-[52vh] overflow-auto rounded-[10px] border border-[var(--line)] bg-[var(--bg-well)] p-3 font-mono text-[11px] leading-relaxed text-[var(--ink)]">
            {content}
          </pre>
        </div>
      )}
    </Modal>
  )
}
